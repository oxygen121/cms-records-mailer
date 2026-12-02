import {mongoClient,getHistoryCollection,getLatestHistory} from '../utils/db.js'
import {retentionPolicy,syncServiceTtl} from './retentionSettings.js'
import {day,due,idleFilter,liveFilter,sourceKey} from '../utils/retentionPolicy.js'
import {checkedMedia} from '../utils/retentionMediaPath.js'
import {blockRecording,unblockRecording} from '../utils/recordingUse.js'
import {purgeRecordingCache} from './faststart.js'
import {randomUUID} from 'node:crypto'
import logger from '../utils/logger.js'
import fs from 'node:fs/promises'
const db=()=>mongoClient.db(),history=()=>getHistoryCollection()
const root=()=>process.env.RECORDER_STORAGE_PATH||'/mnt/records/spaces/'
const aiFields=['diarization','diarizationRequested','diarizationStatus','diarizationError','transcript','transcriptSegments','rawTranscript','rawTranscriptSegments','editedTranscript','summary','speakerAttribution','transcriptFormatVersion','aiJobSettings','aiRevision','aiProgress','aiStatusError','aiNext','aiPriority','aiMailNext','aiMailStatusError','speakerSummaryStale']
const audit=(id,action,actor,extra={})=>db().collection('retention_audit').insertOne({recordingId:id,action,actor,timestamp:new Date(),...extra})
export async function requestRemoval(id,kind,actor,{automatic=false}={}){
 if(!['ai','full'].includes(kind))return 'invalid'
 if(!blockRecording(id))return 'busy'
 try{
  const filter={id,...liveFilter,...idleFilter,isLocked:false}
  const row=await history().findOne(filter)
  if(!row)return 'locked-busy-or-missing'
  if(kind==='ai'&&row.aiDeletedAt)return 'already-deleted'
  if(await db().collection('recording_events').countDocuments({_id:id,status:{$in:['active','pending','processing']}}))return 'busy'
  if(kind==='full'&&row.coSpaceId&&row.fileName){
   const shared=await history().countDocuments({id:{$ne:id},coSpaceId:row.coSpaceId,fileName:row.fileName,deletedAt:{$exists:false}})
   if(!shared){
    let f;try{f=await checkedMedia(root(),row.coSpaceId,row.fileName)}catch{}
    if(f&&!await purgeRecordingCache(f.file,{size:f.size,mtimeMs:f.mtimeMs}))return 'media-busy'
   }
  }
  const job={id:randomUUID(),kind,actor,automatic,created:new Date(),state:'finalize'}
  const updated=await history().updateOne(filter,{$set:{retentionJob:job}})
  if(!updated.modifiedCount)return 'busy'
  await audit(id,'requested',actor,{kind,jobId:job.id,automatic})
  return 'queued'
 }finally{unblockRecording(id)}
}
async function finish(row){
 const j=row.retentionJob,filter={_id:row._id,'retentionJob.id':j.id,'retentionJob.state':'finalize'}
 const full=j.kind==='full'||j.kind==='archive'
 if(j.kind==='ai'||full)await db().collection('ai_checkpoints').deleteMany({recordingId:row.id})
 if(full){
  const key=sourceKey(row.coSpaceId,row.fileName)
  const keep={_id:row._id,id:row.id,...(key?{sourceKey:key}:{}),deletedAt:new Date(),isLocked:true}
  await db().collection('recording_events').deleteOne({_id:row.id})
  await db().collection('access_changes').deleteMany({recordingId:row.id})
  if(key&&!await history().countDocuments({id:{$ne:row.id},coSpaceId:row.coSpaceId,fileName:row.fileName,deletedAt:{$exists:false}})){
   await db().collection('audit_log').deleteMany({coSpaceId:row.coSpaceId,fileName:row.fileName})
  }
  await audit(row.id,'completed',j.actor,{kind:j.kind,jobId:j.id})
  await history().replaceOne(filter,keep)
 }else if(j.kind==='ai'){
  const unset=Object.fromEntries(aiFields.map(k=>[k,'']));unset.retentionJob=''
  await audit(row.id,'completed',j.actor,{kind:j.kind,jobId:j.id})
  await history().updateOne(filter,{$set:{aiDeletedAt:new Date(),aiStatus:'skipped',aiMailStatus:'skipped',aiAttempts:0},$unset:unset})
 }else await history().updateOne(filter,{$unset:{retentionJob:''}})

}
export async function recoverRemoval(id,actor,action){
 if(action!=='cancel')return false
 const r=await history().updateOne({id,'retentionJob.state':{$in:['failed','physical-pending','physical-running']}},{$unset:{retentionJob:''}})
 if(r.modifiedCount)await audit(id,'cancelled',actor)
 return Boolean(r.modifiedCount)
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
   if(p.archiveDays)clauses.push({timestamp:{$lte:new Date(Date.now()-p.archiveDays*day)}})
   if(p.aiDays)clauses.push({aiDeletedAt:{$exists:false},timestamp:{$lte:new Date(Date.now()-p.aiDays*day)}})
   if(clauses.length)for await(const row of history().find({...liveFilter,...idleFilter,isLocked:false,$or:clauses}).sort({timestamp:1}).limit(100)){
    const kind=due(row,p)[0];if(kind&&await requestRemoval(row.id,kind,'retention-worker',{automatic:true})==='queued')changed=true
   }
   if(p.auditDays){const q={timestamp:{$lt:new Date(Date.now()-p.auditDays*day)}};for(const c of ['audit_log','access_changes','retention_audit'])await db().collection(c).deleteMany(q)}
  }
  if(changed)io?.emit('update_dashboard_history',await getLatestHistory(10))
 }catch(e){logger.error('Retention: '+(e.code||e.name))}finally{busy=false}
}
export async function retentionOverview(){
 const p=retentionPolicy(),rows=await history().aggregate([{$match:{deletedAt:{$exists:false}}},{$group:{_id:null,records:{$sum:1},locked:{$sum:{$cond:[{$eq:['$isLocked',false]},0,1]}},video:{$sum:{$cond:[{$eq:[{$type:'$videoDeletedAt'},'missing']},1,0]}},bytes:{$sum:{$bsonSize:'$$ROOT'}},jobs:{$sum:{$cond:[{$eq:[{$type:'$retentionJob'},'missing']},0,1]}}}}]).next()
 const candidates=[],clauses=[]
 if(p.aiDays)clauses.push({aiDeletedAt:{$exists:false},timestamp:{$lte:new Date(Date.now()-p.aiDays*day)}})
 if(p.archiveDays)clauses.push({timestamp:{$lte:new Date(Date.now()-p.archiveDays*day)}})
 if(clauses.length)for await(const row of history().find({...liveFilter,...idleFilter,isLocked:false,$or:clauses},{projection:{id:1,name:1,timestamp:1,isLocked:1,videoDeletedAt:1,aiDeletedAt:1,fileSize:1}}).sort({timestamp:1}).limit(100)){const kinds=due(row,p);if(kinds.length)candidates.push({...row,kinds})}
 const jobs=await history().find({'retentionJob':{$exists:true}},{projection:{id:1,name:1,retentionJob:1}}).limit(100).toArray()
 const collections=await Promise.all(['history','ai_checkpoints','cms_roster_samples','cms_cdr_legs','cms_call_map','recording_events','audit_log','retention_audit'].map(async name=>{try{const s=await db().command({collStats:name});return {name,count:s.count,bytes:s.size}}catch{return {name,count:0,bytes:0}}}))
 const audits=await db().collection('retention_audit').find({}).sort({timestamp:-1}).limit(50).toArray()
 let storage=null;try{const s=await fs.statfs(root());storage={total:s.blocks*s.bsize,free:s.bavail*s.bsize}}catch{}
 return {storage,policy:p,totals:rows||{records:0,locked:0,video:0,bytes:0,jobs:0},candidates,jobs,collections,audits}
}
export async function startRetention(io){
 await history().updateMany({'retentionJob.state':{$in:['physical-pending','physical-running','failed']},'retentionJob.kind':{$in:['video','full']}},{$set:{'retentionJob.state':'failed','retentionJob.error':'Старое задание RC8 остановлено. Отмените его.'}})
 await syncServiceTtl().catch(e=>logger.error('Retention TTL: '+(e.code||e.name)))
 setInterval(()=>void retentionTick(io),30000).unref();void retentionTick(io)
}
