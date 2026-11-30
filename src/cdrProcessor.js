// SPDX-License-Identifier: Apache-2.0
import path from 'node:path'
import fs from 'node:fs/promises'
import { mongoClient, dbReady, getHistoryCollection, saveToArchive, getLatestHistory } from './utils/db.js'
import { waitForFileReady } from './utils/fileHelper.js'
import { parseCdrPath } from './utils/pathParser.js'
import { resolveRecordingRecipient } from './utils/recipientResolver.js'
import { formatDuration } from './utils/durationHelper.js'
import logger from './utils/logger.js'
import {collectRecordingTimeline,collectCdrParticipants} from './services/cmsEvents.js'
import {normalizeLeg} from './utils/cdrParticipants.js'
import {queueOptimization} from './services/faststart.js'
import {sourceKey} from './utils/retentionPolicy.js'

const host = (process.env.RECORDER_STORAGE_SERVER || 'localhost').replace(/^https:\/\//,'').replace(/\/$/,'')
const storage = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'
const maxAttempts = 10
export const recordingsCache = new Map()
const events = () => mongoClient.db().collection('recording_events')
let busy = false
export async function handleCdrRecord(record,io) {
  if(process.env.CMS_EVENTS_ENABLED==='true' && record.type==='callStart' && typeof record.call?.id==='string' && typeof record.call?.callCorrelator==='string'){
    await dbReady
    await mongoClient.db().collection('cms_call_map').updateOne({_id:record.call.id},{$set:{callKey:record.call.callCorrelator,updated:new Date()}},{upsert:true})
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
    recordingsCache.set(id,{path:current.rawPath,name:'Recording',owner:'Pending',startTime:current.started?.getTime() || now.getTime()})
  } else recordingsCache.delete(id)
  io?.emit('update_active',Array.from(recordingsCache.entries()))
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
  const {confName,recipient,userName,ownerMissing}=await resolveRecordingRecipient(coSpaceId)
  const timeline=await collectRecordingTimeline(job).catch(e=>{logger.warn('Speaker timeline unavailable: '+(e.code||e.name));return {intervals:[],participants:[],observedSeconds:0}})
  const duration=formatDuration(Math.max(0,Math.floor((job.ended-job.started)/1000)))
  const cdrParticipants=await collectCdrParticipants(job).catch(e=>{logger.warn('CDR participants unavailable: '+(e.code||e.name));return []})
  await saveToArchive({id:job._id,name:confName,recipient:Array.isArray(recipient)?recipient.join(', '):recipient,userName,ownerMissing,accessEmails:ownerMissing?[]:(Array.isArray(recipient)?recipient:[recipient]).filter(v=>typeof v==='string'&&v.includes('@')).map(v=>v.trim().toLowerCase()),coSpaceId,fileName,callId:job.callId||null,recordingStarted:job.started,recordingClock:job.recordingClock,speakerIntervals:timeline.intervals,participants:timeline.participants,cdrParticipants,speakerObservedSeconds:timeline.observedSeconds,path:'https://'+host+'/recordings/'+job._id,time:job.ended.toLocaleString('ru-RU'),timestamp:job.ended,duration,reason:job.reason,fileSize:(size/1048576).toFixed(1)+' MB',mailStatus:'pending',mailAttempts:0,aiStatus:process.env.AI_ENABLED==='true'?'pending':'skipped',aiAttempts:0,summary:null,transcript:null})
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
  for await(const row of events().find({status:'active',rawPath:{$exists:true},ended:{$exists:false}})) recordingsCache.set(row._id,{path:row.rawPath,name:'Recording',owner:'Pending',startTime:row.started?.getTime()})
  setInterval(()=>void tick(io),5000)
  void tick(io)
}
