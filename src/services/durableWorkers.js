// SPDX-License-Identifier: Apache-2.0
import { getHistoryCollection, dbReady, getLatestHistory, mongoClient } from '../utils/db.js'
import { sendRecordingEmail, sendAiSummaryEmail } from './mailer.js'
import { extractAudioChunks } from '../utils/fileHelper.js'
import { transcribeDirectoryChunks } from './aiProcessor.js'
import { generateMeetingSummary } from './llmSummarizer.js'
import { resolveMedia } from '../cdrProcessor.js'
import fs from 'node:fs/promises'
import logger from '../utils/logger.js'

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
      const row=await db.findOneAndUpdate({[status]:'pending',...due(next),...filter},{$set:{[status]:'processing'},$inc:{[attempts]:1}},{sort:{timestamp:1},returnDocument:'after'})
      if(!row)return
      try {
        const fields=await run(row)
        await db.updateOne({_id:row._id},{$set:{[status]:success,...fields},$unset:{[status+'Error']:'',[next]:''}})
      } catch(err) {
        await db.updateOne({_id:row._id},{$set:{[status]:row[attempts]>=maxAttempts?'failed':'pending',[status+'Error']:err.message,[next]:retryAt(row[attempts])}})
        logger.error(status+': '+err.message)
      }
      io?.emit('update_dashboard_history',await getLatestHistory(10))
    } catch(err){logger.error('Worker '+status+': '+err.message)}finally{busy=false}
  }
}
export async function startDurableWorkers(io) {
  await dbReady
  const db=getHistoryCollection()
  for(const field of ['mailStatus','aiStatus','aiMailStatus']) await db.updateMany({[field]:'processing'},{$set:{[field]:'pending'}})
  const mail=worker('mailStatus','mailAttempts','mailNext',{},async row=>{
    if(!row.recipient) return {mailStatus:'skipped'}
    await sendRecordingEmail(row.recipient,row.path,row.name,row.ownerMissing,row.duration,row.userName || 'Colleague',row.fileSize,row.path+'?download=1')
  },'success',io)
  const ai=worker('aiStatus','aiAttempts','aiNext',{},async row=>{
    const file=await resolveMedia(row.coSpaceId,row.fileName)
    let chunks
    try {
      let transcript=row.transcript
      if(!transcript) {
        chunks=await extractAudioChunks(file)
        if(!chunks)throw new Error('Audio extraction failed')
        const timeline=await mongoClient.db().collection('speaker_intervals').find({recordingId:row.id}).sort({start:1}).limit(100000).toArray()
        const result=await transcribeDirectoryChunks(row.id,chunks,timeline)
        transcript=result.transcript
        await db.updateOne({_id:row._id},{$set:{transcript,transcriptSegments:result.segments}})
      }
      const summary=await generateMeetingSummary(row.name,transcript)
      if(!summary)throw new Error('Empty summary')
      return {summary,transcript,aiMailStatus:process.env.AI_EMAIL_ENABLED==='false'||!row.recipient?'skipped':'pending',aiMailAttempts:0}
    } finally {if(chunks)await fs.rm(chunks,{recursive:true,force:true})}
  },'done',io)
  const aiMail=worker('aiMailStatus','aiMailAttempts','aiMailNext',{aiStatus:'done'},async row=>{
    if(process.env.AI_EMAIL_ENABLED==='false'||!row.recipient)return {aiMailStatus:'skipped'}
    await sendAiSummaryEmail(row.recipient,row.name,row.duration,row.summary,row.transcript)
  },'success',io)
  const tick=()=>{void mail();if(process.env.AI_ENABLED==='true')void ai();void aiMail()}
  setInterval(tick,5000);tick()
}
