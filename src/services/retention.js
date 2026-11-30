import {mongoClient,getHistoryCollection,getLatestHistory} from '../utils/db.js'
import {retentionPolicy,syncServiceTtl} from './retentionSettings.js'
import {day,due,idleFilter,liveFilter} from '../utils/retentionPolicy.js'
import {checkedMedia} from '../utils/retentionMediaPath.js'
import {blockRecording,unblockRecording} from '../utils/recordingUse.js'
import {purgeRecordingCache} from './faststart.js'
import {randomUUID} from 'node:crypto'
import logger from '../utils/logger.js'
import fs from 'node:fs/promises'
const db=()=>mongoClient.db(),history=()=>getHistoryCollection()
export const physicalEnabled=()=>process.env.RETENTION_PHYSICAL_DELETE==='true'
const root=()=>process.env.RECORDER_STORAGE_PATH||'/mnt/records/spaces/'
const aiFields=['transcript','transcriptSegments','rawTranscript','rawTranscriptSegments','editedTranscript','summary','speakerAttribution','transcriptFormatVersion','aiJobSettings','aiRevision','aiProgress','aiStatusError','aiNext','aiPriority','aiMailNext','aiMailStatusError','speakerSummaryStale']
const audit=(id,action,actor,extra={})=>db().collection('retention_audit').insertOne({recordingId:id,action,actor,timestamp:new Date(),...extra})
export async function requestRemoval(id,kind,actor,{automatic=false}={}){
 if(!['video','ai','full','archive'].includes(kind))return 'invalid'
 if(!blockRecording(id))return 'busy'
 try{
  const filter={id,...liveFilter,...idleFilter,isLocked:false}
  const row=await history().findOne(filter)
  if(!row)return 'locked-busy-or-missing'
  if(kind==='archive'&&(!row.videoDeletedAt||!row.aiDeletedAt))return 'retained-data'
  if(kind==='video'&&row.videoDeletedAt||kind==='ai'&&row.aiDeletedAt)return 'already-deleted'
  const wantsVideo=(kind==='video'||kind==='full')&&!row.videoDeletedAt
  if(wantsVideo&&!physicalEnabled())return 'physical-disabled'
  let fingerprint=null
  if(wantsVideo){
   if(await history().countDocuments({id:{$ne:id},coSpaceId:row.coSpaceId,fileName:row.fileName,deletedAt:{$exists:false},videoDeletedAt:{$exists:false}}))return 'shared-file'
   try{fingerprint=await checkedMedia(root(),row.coSpaceId,row.fileName)}catch{return 'source-unavailable'}
   if(Date.now()-fingerprint.mtimeMs<60000)return 'source-recent'
   if(!await purgeRecordingCache(fingerprint.file,{size:fingerprint.size,mtimeMs:fingerprint.mtimeMs}))return 'media-busy'
  }
  const job={id:randomUUID(),kind,actor,automatic,created:new Date(),state:wantsVideo?'physical-pending':'finalize',...(fingerprint?{size:fingerprint.size,mtimeMs:fingerprint.mtimeMs}:{})}
  const updated=await history().updateOne(filter,{$set:{retentionJob:job}})
  if(!updated.modifiedCount)return 'busy'
  await audit(id,'requested',actor,{kind,jobId:job.id,automatic})
  return 'queued'
 }finally{unblockRecording(id)}
}
async function finish(row){
 const j=row.retentionJob,filter={_id:row._id,'retentionJob.id':j.id,'retentionJob.state':'finalize'}
 const ai=['ai','full','archive'].includes(j.kind)
 const full=['full','archive'].includes(j.kind)
 const video=j.kind==='video'||full
 if(ai)await db().collection('ai_checkpoints').deleteMany({recordingId:row.id})
 if(full){
  const keep={_id:row._id,id:row.id,coSpaceId:row.coSpaceId,fileName:row.fileName,deletedAt:new Date(),videoDeletedAt:row.videoDeletedAt||new Date(),aiDeletedAt:row.aiDeletedAt||new Date(),isLocked:true}
  await audit(row.id,'completed',j.actor,{kind:j.kind,jobId:j.id})
  await db().collection('recording_events').updateOne({_id:row.id},{$set:{status:'done'},$unset:{rawPath:'',callId:'',reason:'',error:'',started:'',ended:''}})
  await history().replaceOne(filter,keep)
 }else{
  const set={},unset={retentionJob:''}
  if(ai){for(const k of aiFields)unset[k]='';Object.assign(set,{aiDeletedAt:new Date(),aiStatus:'skipped',aiMailStatus:'skipped',aiAttempts:0})}
  if(video){set.videoDeletedAt=new Date();unset.guestHash='';unset.guestExpires=''}
  await audit(row.id,'completed',j.actor,{kind:j.kind,jobId:j.id})
  await history().updateOne(filter,{$set:set,$unset:unset})
 }
}
export async function recoverRemoval(id,actor,action){
 const row=await history().findOne({id,'retentionJob.state':{$in:['failed','physical-pending']}})
 if(!row)return false
 const j=row.retentionJob,filter={id,'retentionJob.id':j.id,'retentionJob.state':j.state}
 if(action==='cancel'){
  // Only cancel when the exact original still exists.
  let f;try{f=await checkedMedia(root(),row.coSpaceId,row.fileName)}catch{return false}
  if(f.size!==j.size||Math.abs(f.mtimeMs-j.mtimeMs)>1)return false
  const r=await history().updateOne(filter,{$unset:{retentionJob:''}})
  if(r.modifiedCount)await audit(id,'cancelled',actor,{jobId:j.id});return Boolean(r.modifiedCount)
 }
 if(action==='retry'&&j.state==='failed'&&physicalEnabled()){
  const r=await history().updateOne(filter,{$set:{'retentionJob.state':'physical-pending'},$unset:{'retentionJob.error':''}})
  if(r.modifiedCount)await audit(id,'retried',actor,{jobId:j.id});return Boolean(r.modifiedCount)
 }
 return false
}
let busy=false
export async function retentionTick(io){
 if(busy)return
 busy=true
 try{
  let changed=false
  for await(const row of history().find({'retentionJob.state':'finalize'}).limit(50)){await finish(row);changed=true}
  const p=retentionPolicy()
  if(p.automatic){
   const clauses=[]
   if(p.videoDays&&physicalEnabled())clauses.push({videoDeletedAt:{$exists:false},timestamp:{$lte:new Date(Date.now()-p.videoDays*day)}})
   if(p.aiDays)clauses.push({aiDeletedAt:{$exists:false},timestamp:{$lte:new Date(Date.now()-p.aiDays*day)}})
   if(p.archiveDays)clauses.push({videoDeletedAt:{$exists:true},aiDeletedAt:{$exists:true},timestamp:{$lte:new Date(Date.now()-p.archiveDays*day)}})
   if(clauses.length)for await(const row of history().find({...liveFilter,...idleFilter,isLocked:false,$or:clauses}).sort({timestamp:1}).limit(100)){
    const kind=due(row,p).find(k=>k!=='video'||physicalEnabled());if(kind&&await requestRemoval(row.id,kind,'retention-worker',{automatic:true})==='queued')changed=true
   }
   if(p.auditDays){const q={timestamp:{$lt:new Date(Date.now()-p.auditDays*day)}};for(const c of ['audit_log','access_changes','retention_audit'])await db().collection(c).deleteMany(q)}
  }
  if(changed)io?.emit('update_dashboard_history',await getLatestHistory(10))
 }catch(e){logger.error('Retention: '+(e.code||e.name))}finally{busy=false}
}
export async function retentionOverview(){
 const p=retentionPolicy(),rows=await history().aggregate([{$match:{deletedAt:{$exists:false}}},{$group:{_id:null,records:{$sum:1},locked:{$sum:{$cond:[{$eq:['$isLocked',false]},0,1]}},video:{$sum:{$cond:[{$eq:[{$type:'$videoDeletedAt'},'missing']},1,0]}},bytes:{$sum:{$bsonSize:'$$ROOT'}},jobs:{$sum:{$cond:[{$eq:[{$type:'$retentionJob'},'missing']},0,1]}}}}]).next()
 const candidates=[],clauses=[]
 for(const [key,field] of [['videoDays','videoDeletedAt'],['aiDays','aiDeletedAt']])if(p[key])clauses.push({[field]:{$exists:false},timestamp:{$lte:new Date(Date.now()-p[key]*day)}})
 if(p.archiveDays)clauses.push({videoDeletedAt:{$exists:true},aiDeletedAt:{$exists:true},timestamp:{$lte:new Date(Date.now()-p.archiveDays*day)}})
 if(clauses.length)for await(const row of history().find({...liveFilter,...idleFilter,isLocked:false,$or:clauses},{projection:{id:1,name:1,timestamp:1,isLocked:1,videoDeletedAt:1,aiDeletedAt:1,fileSize:1}}).sort({timestamp:1}).limit(100)){const kinds=due(row,p);if(kinds.length)candidates.push({...row,kinds})}
 const jobs=await history().find({'retentionJob':{$exists:true}},{projection:{id:1,name:1,retentionJob:1}}).limit(100).toArray()
 const collections=await Promise.all(['history','ai_checkpoints','cms_roster_samples','cms_cdr_legs','cms_call_map','recording_events','audit_log','retention_audit'].map(async name=>{try{const s=await db().command({collStats:name});return {name,count:s.count,bytes:s.size}}catch{return {name,count:0,bytes:0}}}))
 const audits=await db().collection('retention_audit').find({}).sort({timestamp:-1}).limit(50).toArray()
 let storage=null;try{const s=await fs.statfs(root());storage={total:s.blocks*s.bsize,free:s.bavail*s.bsize}}catch{}
 return {storage,policy:p,totals:rows||{records:0,locked:0,video:0,bytes:0,jobs:0},candidates,jobs,collections,audits,physical:physicalEnabled()}
}
export async function startRetention(io){
 await syncServiceTtl().catch(e=>logger.error('Retention TTL: '+(e.code||e.name)))
 setInterval(()=>void retentionTick(io),30000).unref();void retentionTick(io)
}
