// SPDX-License-Identifier: Apache-2.0
import path from 'node:path'
import fs from 'node:fs/promises'
import { mongoClient, dbReady, getHistoryCollection, saveToArchive, getLatestHistory } from './utils/db.js'
import { waitForFileReady } from './utils/fileHelper.js'
import { parseCdrPath } from './utils/pathParser.js'
import { resolveRecordingRecipient,captureConference } from './utils/recipientResolver.js'
import { formatDuration } from './utils/durationHelper.js'
import logger from './utils/logger.js'
import {collectRecordingTimeline,collectCdrParticipants} from './services/cmsEvents.js'
import {normalizeLeg} from './utils/cdrParticipants.js'
import {queueOptimization} from './services/faststart.js'
import {sourceKey} from './utils/retentionPolicy.js'
import {callMetadata,validCallId,spaceId} from './utils/conferenceMetadata.js'

const host = (process.env.RECORDER_STORAGE_SERVER || 'localhost').replace(/^https:\/\//,'').replace(/\/$/,'')
const storage = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'
const maxAttempts = 10
export const recordingsCache = new Map()
const events = () => mongoClient.db().collection('recording_events')
let busy = false,metadataBusy=false
const calls=()=>mongoClient.db().collection('cms_call_map')
async function earlyMetadata(io){
 if(metadataBusy)return
 metadataBusy=true
 try{
  const row=await events().findOne({status:{$in:['active','pending','processing']},rawPath:{$exists:true},metadataAttempted:{$ne:true}},{sort:{created:1}})
  if(!row)return
  const cdr=validCallId(row.callId)?await calls().findOne({_id:row.callId}):null
  const pathId=parseCdrPath(row.rawPath).coSpaceId
  const id=cdr?.callType==='adHoc'?null:spaceId(cdr?.coSpaceId)||spaceId(pathId)
  const persist=async snapshot=>{await events().updateOne({_id:row._id,status:{$in:['active','pending','processing']}},{$set:{metadataSnapshot:snapshot}})}
  const snapshot=await captureConference(id,persist)
  await events().updateOne({_id:row._id,status:{$in:['active','pending','processing']}},{$set:{metadataAttempted:true,metadataSnapshot:snapshot}})
  const active=recordingsCache.get(row._id)
  if(active){active.name=cdr?.callName||snapshot.name||active.name;active.owner=cdr?.ownerName||snapshot.ownerName||active.owner;io?.emit('update_active',Array.from(recordingsCache.entries()))}
 }catch(e){logger.warn('CMS metadata snapshot: '+e.name)}finally{metadataBusy=false}
}
export async function handleCdrRecord(record,io) {
  if(record.type==='callStart'&&validCallId(record.call?.id)){
    await dbReady
    const metadata=callMetadata(record.call)
    await calls().updateOne({_id:record.call.id},{$set:{...metadata,...(validCallId(record.call.callCorrelator)?{callKey:record.call.callCorrelator}:{}),updated:new Date()}},{upsert:true})
    for(const [id,active] of recordingsCache)if(active.callId===record.call.id){if(metadata.callName)active.name=metadata.callName;if(metadata.ownerName)active.owner=metadata.ownerName}
    io?.emit('update_active',Array.from(recordingsCache.entries()))
  }
  if(process.env.CMS_EVENTS_ENABLED==='true'){
    const leg=normalizeLeg(record)
    if(leg){await dbReady;await mongoClient.db().collection('cms_cdr_legs').updateOne({_id:leg._id},{$setOnInsert:{...leg,created:new Date()}},{upsert:true});return}
  }
  const id = record.recording?.id
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(id)) return
  if (!['recordingStart','recordingEnd'].includes(record.type)) return
  await dbReady
  if(await getHistoryCollection().findOne({id,deletedAt:{$exists:true}},{projection:{_id:1}}))return
  const received = new Date()
  const parsed = typeof record.time==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(record.time) ? new Date(record.time) : null
  const now = parsed && Number.isFinite(parsed.getTime()) ? parsed : received
  if (record.type === 'recordingStart') {
    const rawPath = record.recording.path
    parseCdrPath(rawPath)
    await events().updateOne({_id:id},{$setOnInsert:{created:now,attempts:0,status:'active'},$set:{rawPath,callId:typeof record.recording.call==='string'?record.recording.call:null,recordingClock:parsed&&Number.isFinite(parsed.getTime())?'cdr':'receive'},$min:{started:now}},{upsert:true})
  } else {
    await events().updateOne({_id:id},{$setOnInsert:{created:now,attempts:0,status:'active'},$min:{ended:now},$set:{reason:String(record.reason || 'normal'),recordingEndClock:parsed&&Number.isFinite(parsed.getTime())?'cdr':'receive'}},{upsert:true})
  }
  await events().updateOne({_id:id,status:'active',rawPath:{$exists:true},ended:{$exists:true}},{$set:{status:'pending',nextAttempt:new Date(Date.now()+(process.env.CMS_EVENTS_ENABLED==='true'?20000:0))}})
  const current = await events().findOne({_id:id})
  if (current.status==='active' && current.rawPath && !current.ended) {
    const cdr=validCallId(current.callId)?await calls().findOne({_id:current.callId}):null
    recordingsCache.set(id,{callId:current.callId,path:current.rawPath,name:cdr?.callName||current.metadataSnapshot?.name||'Запись конференции',owner:cdr?.ownerName||current.metadataSnapshot?.ownerName||'Не определён',startTime:current.started?.getTime() || now.getTime()})
  } else recordingsCache.delete(id)
  io?.emit('update_active',Array.from(recordingsCache.entries()))
  if(record.type==='recordingStart')void earlyMetadata(io)
}
export async function resolveMedia(coSpaceId,fileName) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(coSpaceId || '') || typeof fileName!=='string' || path.basename(fileName)!==fileName || !/\.mp4$/i.test(fileName)) throw new Error('Invalid media path')
  const root=await fs.realpath(storage)
  const file=await fs.realpath(path.join(root,coSpaceId,fileName))
  if (!file.startsWith(root+path.sep) || !(await fs.stat(file)).isFile()) throw new Error('Invalid media file')
  return file
}
async function finalize(job) {
  if (await getHistoryCollection().findOne({id:job._id},{projection:{_id:1}})) return
  const {coSpaceId,fileName}=parseCdrPath(job.rawPath)
  if(await getHistoryCollection().findOne({deletedAt:{$exists:true},$or:[{sourceKey:sourceKey(coSpaceId,fileName)},{coSpaceId,fileName}]}))return
  const file=await resolveMedia(coSpaceId,fileName)
  const size=await waitForFileReady(file)
  if (!size) throw new Error('Recording is not ready')
  const cdr=validCallId(job.callId)?await calls().findOne({_id:job.callId}):null
  const latest=await events().findOne({_id:job._id},{projection:{metadataSnapshot:1}})
  const apiSpaceId=cdr?.callType==='adHoc'?null:spaceId(cdr?.coSpaceId)||coSpaceId
  const {confName,recipient,userName,ownerMissing,metadata}=await resolveRecordingRecipient(apiSpaceId,{cdr:cdr||{},snapshot:latest?.metadataSnapshot})
  const timeline=await collectRecordingTimeline(job).catch(e=>{logger.warn('Speaker timeline unavailable: '+(e.code||e.name));return {intervals:[],participants:[],observedSeconds:0}})
  const duration=formatDuration(Math.max(0,Math.floor((job.ended-job.started)/1000)))
  const cdrParticipants=await collectCdrParticipants(job).catch(e=>{logger.warn('CDR participants unavailable: '+(e.code||e.name));return []})
  await saveToArchive({id:job._id,name:confName,conferenceMetadata:metadata,apiCoSpaceId:apiSpaceId,recipient:Array.isArray(recipient)?recipient.join(', '):recipient,userName,ownerMissing,accessEmails:ownerMissing?[]:(Array.isArray(recipient)?recipient:[recipient]).filter(v=>typeof v==='string'&&v.includes('@')).map(v=>v.trim().toLowerCase()),coSpaceId,fileName,callId:job.callId||null,recordingStarted:job.started,recordingClock:job.recordingClock,speakerIntervals:timeline.intervals,participants:timeline.participants,cdrParticipants,speakerObservedSeconds:timeline.observedSeconds,path:'https://'+host+'/recordings/'+job._id,time:job.ended.toLocaleString('ru-RU'),timestamp:job.ended,duration,reason:job.reason,fileSize:(size/1048576).toFixed(1)+' MB',mailStatus:'pending',mailAttempts:0,aiStatus:process.env.AI_ENABLED==='true'?'pending':'skipped',aiAttempts:0,summary:null,transcript:null})
  await queueOptimization(file)
}
async function tick(io) {
  if(busy)return
  busy=true
  try {
    const job=await events().findOneAndUpdate({status:'pending',nextAttempt:{$lte:new Date()}},{$set:{status:'processing'},$inc:{attempts:1}},{sort:{created:1},returnDocument:'after'})
    if(!job)return
    try {
      await finalize(job)
      await events().updateOne({_id:job._id},{$set:{status:'done'},$unset:{error:''}})
      io?.emit('update_dashboard_history',await getLatestHistory(10))
    } catch(err) {
      await events().updateOne({_id:job._id},{$set:{status:job.attempts>=maxAttempts?'failed':'pending',error:err.message,nextAttempt:new Date(Date.now()+Math.min(3600000,30000*2**job.attempts))}})
      logger.error('Recording finalization: '+err.message)
    }
  } catch(err){logger.error('CDR worker: '+err.message)} finally {busy=false}
}
export async function startCdrWorker(io) {
  await dbReady
  await events().updateMany({status:'processing'},{$set:{status:'pending',nextAttempt:new Date()}})
  for await(const row of events().find({status:'active',rawPath:{$exists:true},ended:{$exists:false}})){
    const cdr=validCallId(row.callId)?await calls().findOne({_id:row.callId}):null
    recordingsCache.set(row._id,{callId:row.callId,path:row.rawPath,name:cdr?.callName||row.metadataSnapshot?.name||'Запись конференции',owner:cdr?.ownerName||row.metadataSnapshot?.ownerName||'Не определён',startTime:row.started?.getTime()})
  }
  setInterval(()=>void earlyMetadata(io),5000)
  void earlyMetadata(io)
  setInterval(()=>void tick(io),5000)
  void tick(io)
}
