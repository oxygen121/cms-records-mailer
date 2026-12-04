import {measureDuration} from './mediaDuration.js'
import {countTask} from './performance.js'
// SPDX-License-Identifier: Apache-2.0
import { getHistoryCollection, dbReady, getLatestHistory, mongoClient } from '../utils/db.js'
import { sendRecordingEmail, sendAiSummaryEmail } from './mailer.js'
import { extractAudioChunks } from '../utils/fileHelper.js'
import { transcribeDirectoryChunks } from './aiProcessor.js'
import { generateMeetingSummary } from './llmSummarizer.js'
import { resolveMedia } from '../cdrProcessor.js'
import fs from 'node:fs/promises'
import logger from '../utils/logger.js'
import {checkpointId} from '../utils/aiCheckpoint.js'
import {renderTranscript} from '../utils/speakerTimeline.js'
import {getAiSettings} from './aiSettingsStore.js'
import {editTranscript} from './transcriptEditor.js'
import {AiControlError,isControlledState} from '../utils/aiQueueControl.js'
import {excludedParticipant} from '../utils/participantIdentity.js'
import {recordingTranscript} from '../utils/recordingTranscript.js'
import {diarizeFile,diarizationEnabled,failureDetail} from './diarizationClient.js'
import {attributeTranscript} from '../utils/speakerAttribution.js'

const retryAt = attempts => new Date(Date.now()+Math.min(3600000,30000*2**attempts))
const maxAttempts = 5
const due = field => ({$or:[{[field]:{$exists:false}},{[field]:{$lte:new Date()}}]})
function worker(status,attempts,next,filter,run,success,io) {
  let busy=false
  return async()=>{
    if(busy)return
    busy=true
    const db=getHistoryCollection()
    try {
      const row=await db.findOneAndUpdate({[status]:'pending',deletedAt:{$exists:false},retentionJob:{$exists:false},...due(next),...filter,...(status==='aiStatus'?{aiControl:{$exists:false}}:{})},{$set:{[status]:'processing'},$inc:{[attempts]:1}},{sort:status==='aiStatus'?{aiPriority:-1,timestamp:1}:{timestamp:1},returnDocument:'after'})
      if(!row)return
      try {
        const fields=await run(row)
        const result=await db.updateOne({_id:row._id,...(status==='aiStatus'?{aiControl:{$exists:false}}:{})},{$set:{[status]:success,...fields},$unset:{[status+'Error']:'',[next]:''}})
        if(status==='aiStatus'&&!result.matchedCount){const current=await db.findOne({_id:row._id},{projection:{aiControl:1}});throw new AiControlError(current?.aiControl||'cancelled')}
        if(result.matchedCount)countTask(true)
      } catch(err) {
        if(status==='aiStatus'){
          const controlled=await db.findOneAndUpdate({_id:row._id,aiControl:{$in:['paused','cancelled']}},[{$set:{aiStatus:'$aiControl',aiAttempts:{$max:[0,{$subtract:['$aiAttempts',1]}]}}},{$unset:['aiControl','aiNext','aiStatusError']}],{returnDocument:'after'})
          if(controlled)return
        }
        await db.updateOne({_id:row._id,...(status==='aiStatus'?{aiControl:{$exists:false}}:{})},{$set:{[status]:row[attempts]>=maxAttempts?'failed':'pending',[status+'Error']:err.message,[next]:retryAt(row[attempts])}})
        if(status==='aiStatus')await db.updateOne({_id:row._id,aiControl:{$in:['paused','cancelled']}},[{$set:{aiStatus:'$aiControl',aiAttempts:{$max:[0,{$subtract:['$aiAttempts',1]}]}}},{$unset:['aiControl','aiNext','aiStatusError']}])
        countTask(false)
        logger.error(status+': '+err.message)
      }
      io?.emit('update_dashboard_history',await getLatestHistory(10))
    } catch(err){logger.error('Worker '+status+': '+err.message)}finally{busy=false}
  }
}
export async function startDurableWorkers(io) {
  await dbReady
  const db=getHistoryCollection()
  const checkpoints=mongoClient.db().collection('ai_checkpoints')
  await checkpoints.createIndex({recordingId:1})
  await db.updateMany({aiStatus:'processing',aiControl:{$in:['paused','cancelled']}},[{$set:{aiStatus:'$aiControl'}},{$unset:['aiControl','aiNext','aiStatusError']}])
  for(const field of ['mailStatus','aiStatus','aiMailStatus']) await db.updateMany({[field]:'processing'},{$set:{[field]:'pending'}})
  const mail=worker('mailStatus','mailAttempts','mailNext',{videoDeletedAt:{$exists:false}},async row=>{
    if(!row.recipient) return {mailStatus:'skipped'}
    await sendRecordingEmail(row.recipient,row.path,row.name,row.ownerMissing,row.duration,row.userName || 'Colleague',row.fileSize,row.path+'?download=1')
  },'success',io)
  const ai=worker('aiStatus','aiAttempts','aiNext',{aiDeletedAt:{$exists:false},videoDeletedAt:{$exists:false}},async row=>{
    void measureDuration(row)
    const started=performance.now()
    const stages={}
    async function measure(stage,work){
      const start=performance.now()
      try{return await work()}finally{stages[stage]=Math.round(performance.now()-start)}
    }
    const timing=()=>({finished:new Date(),kind:row.diarizationRequested?'diarization':row.transcript?'resume':'full',totalMs:Math.round(performance.now()-started),stages})
    const revision=row.aiRevision||'legacy'
    const settings=row.aiJobSettings||await getAiSettings()
    await db.updateOne({_id:row._id},{$set:{aiJobSettings:settings}})
    const cache={read:async(kind,key)=>(await checkpoints.findOne({_id:checkpointId(row.id,revision,kind,key)}))?.value,write:async(kind,key,value)=>{await checkpoints.updateOne({_id:checkpointId(row.id,revision,kind,key)},{$set:{value,recordingId:row.id,created:new Date()}},{upsert:true})}}
    const progress=async(stage,completed,total)=>{const current=await db.findOne({_id:row._id},{projection:{aiControl:1}});if(isControlledState(current?.aiControl))throw new AiControlError(current.aiControl);await db.updateOne({_id:row._id},{$set:{aiProgress:{stage,completed,total,percent:total?Math.floor(completed*100/total):null,updated:new Date()}}})}
    let chunks
    try {
      let transcript=row.transcript,segments=row.transcriptSegments||[]
      let rawSegments=row.rawTranscriptSegments
      if(row.diarizationRequested&&!transcript)throw Error('Pyannote: отсутствует сохранённая транскрипция')
      if(!transcript) {
        await progress('extract',0,1)
        const file=await resolveMedia(row.coSpaceId,row.fileName)
        chunks=await measure('extract',()=>extractAudioChunks(file))
        if(!chunks)throw new Error('Audio extraction failed')
        const timeline=Array.isArray(row.speakerIntervals)?row.speakerIntervals.filter(p=>!excludedParticipant(p)):[]
        const result=await measure('whisper',()=>transcribeDirectoryChunks(row.id,chunks,timeline,{cache,progress,settings,participants:row.participants||[]}))
        rawSegments=result.rawSegments
        segments=result.segments
        transcript=result.transcript
        await db.updateOne({_id:row._id},{$set:{transcript,transcriptSegments:result.segments,rawTranscript:result.rawTranscript,rawTranscriptSegments:result.rawSegments,speakerAttribution:result.speakerAttribution,transcriptFormatVersion:3}})
      }else if(!([2,3].includes(row.transcriptFormatVersion))&&Array.isArray(row.transcriptSegments)&&row.transcriptSegments.length){
        const raw=row.rawTranscriptSegments||row.transcriptSegments
        rawSegments=raw
        const result=attributeTranscript(raw,row.speakerIntervals||[],row.participants||[],row.diarization)
        segments=result.segments;transcript=result.transcript
        await db.updateOne({_id:row._id},{$set:{transcript,transcriptSegments:segments,rawTranscript:row.rawTranscript||row.transcript||renderTranscript(raw),rawTranscriptSegments:raw,speakerAttribution:result.speakerAttribution,transcriptFormatVersion:3}})
      }
      if (!row.diarizationRequested && row.diarization?.confirmedSpeakers?.length && rawSegments?.length) {
        const attributed = attributeTranscript(rawSegments, row.speakerIntervals || [], row.participants || [], row.diarization)
        segments = attributed.segments
        transcript = attributed.transcript
        await db.updateOne({_id: row._id}, {$set: {
          transcript, transcriptSegments: segments, speakerAttribution: attributed.speakerAttribution,
          transcriptFormatVersion: 3
        }})
      }
      if(diarizationEnabled&&(row.diarizationRequested||!row.diarization&&row.diarizationStatus!=='failed')){
        const fresh=await db.findOne({_id:row._id},{projection:{rawTranscriptSegments:1}})
        if(fresh?.rawTranscriptSegments?.length){
          await progress('diarization',0,1)
          let stage='доступ к записи'
          try{
            const file=await resolveMedia(row.coSpaceId,row.fileName)
            stage='подготовка WAV'
            const data=await measure('pyannote',()=>diarizeFile(file))
            stage='сопоставление говорящих'
            await progress('diarization',1,1)
            if(!data.turns.length)throw Error('Pyannote returned no speech')
            const attributed=attributeTranscript(fresh.rawTranscriptSegments,row.speakerIntervals||[],row.participants||[],data)
            segments=attributed.segments;transcript=attributed.transcript
            const changed=transcript!==row.transcript
            stage='сохранение результата'
            await db.updateOne({_id:row._id},{$set:{diarization:data,diarizationStatus:'done',transcript,transcriptSegments:segments,speakerAttribution:attributed.speakerAttribution,editedTranscript:null,...(row.diarizationRequested?{speakerSummaryStale:Boolean(row.speakerSummaryStale||changed&&row.summary)}:{})},$unset:{diarizationError:''}})
            if(row.diarizationRequested)return {aiTiming:timing(),diarizationRequested:false,aiMailStatus:'skipped',aiProgress:{stage:'done',completed:1,total:1,percent:100,updated:new Date()}}
          }catch(e){
            if(e instanceof AiControlError)throw e
            const reason=`Pyannote: ${e.diarizationStage||stage}: ${failureDetail(e)}`
            logger.warn(reason)
            await db.updateOne({_id:row._id},{$set:{diarizationStatus:'failed',diarizationError:reason}})
            if(row.diarizationRequested)throw Error(reason)
            logger.warn('Pyannote: fallback to CMS attribution')
          }
        }else if(row.diarizationRequested)throw Error('Pyannote: нет исходных сегментов')
      }
      if(row.diarizationRequested)throw Error('Pyannote отключён')
      if(settings.edit&&segments.length){const editedTranscript=await measure('edit',()=>editTranscript(segments,{cache,progress}));await db.updateOne({_id:row._id},{$set:{editedTranscript}})}
      transcript=recordingTranscript({...row,transcript,transcriptSegments:segments})
      const summary=await measure('summary',()=>generateMeetingSummary(row.name,transcript,{cache,progress}))
      if(!summary)throw new Error('Empty summary')
      return {aiTiming:timing(),summary,transcript,speakerSummaryStale:false,aiProgress:{stage:'done',completed:1,total:1,percent:100,updated:new Date()},aiMailStatus:process.env.AI_EMAIL_ENABLED==='false'||!row.recipient?'skipped':'pending',aiMailAttempts:0}
    } finally {if(chunks)await fs.rm(chunks,{recursive:true,force:true})}
  },'done',io)
  const aiMail=worker('aiMailStatus','aiMailAttempts','aiMailNext',{aiStatus:'done',aiDeletedAt:{$exists:false},speakerSummaryStale:{$ne:true}},async row=>{
    if(process.env.AI_EMAIL_ENABLED==='false'||!row.recipient)return {aiMailStatus:'skipped'}
    await sendAiSummaryEmail(row.recipient,row.name,row.duration,row.summary,recordingTranscript(row))
  },'success',io)
  const tick=()=>{void mail();if(process.env.AI_ENABLED==='true')void ai();void aiMail()}
  setInterval(tick,5000);tick()
}
