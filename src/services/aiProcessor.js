// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {repairWhisperLoops} from '../utils/whisperLoops.js'
import {transcribeAudioChunk} from './whisperClient.js'
import {renderTranscript} from '../utils/speakerTimeline.js'
import {attributeTranscript} from '../utils/speakerAttribution.js'
import {parseRawWhisperSegments} from '../utils/transcriptNormalization.js'
import {checkpointed,hash} from '../utils/aiCheckpoint.js'
import logger from '../utils/logger.js'
const runFile = promisify(execFile)
const CHUNK_DURATION_SEC=Number(process.env.AI_CHUNK_DURATION_SEC)||180
export async function transcribeDirectoryChunks(recId,chunksDir,intervals=[],{cache,progress=async()=>{},settings,participants=[]}={}){
 const files=(await fs.readdir(chunksDir)).filter(f=>/^chunk_\d+\.wav$/.test(f)).sort((a,b)=>Number(a.match(/\d+/)[0])-Number(b.match(/\d+/)[0]))
 if(!files.length)throw Error('No audio chunks found')
 const offsets=new Map()
 try{for(const line of (await fs.readFile(path.join(chunksDir,'segments.csv'),'utf8')).split(/\r?\n/)){const [name,start,end]=line.split(',');if(/^chunk_\d+\.wav$/.test(name)&&start!==''&&end!==''&&Number.isFinite(Number(start))&&Number(end)>Number(start))offsets.set(name,Number(start))}}catch{}
 const rawSegments=[]
 await progress('whisper',0,files.length)
 for(let i=0;i<files.length;i++){
  const file=path.join(chunksDir,files[i]),exact=offsets.has(files[i]),offset=exact?offsets.get(files[i]):i*CHUNK_DURATION_SEC
  const key=hash(JSON.stringify(['asr-v6-loop-repair',settings,i,offset,process.env.WHISPER_MODEL_NAME||'',process.env.WHISPER_MODEL_FILE||'',process.env.WHISPER_VAD_ARGS||'',process.env.WHISPER_API_URL||'',process.env.WHISPER_LANGUAGE||'',hash(await fs.readFile(file))]))
  const parts=await checkpointed(cache,'whisper',key,async()=>{
   logger.info('Whisper chunk '+(i+1)+'/'+files.length+' '+recId)
   const segments = parseRawWhisperSegments(await transcribeAudioChunk(file,settings),offset)
   return repairWhisperLoops(segments, async (start, end) => {
     const temp = await fs.mkdtemp(path.join(chunksDir, 'whisper-retry-'))
     try {
       const clip = path.join(temp, 'speech.wav')
       logger.info('Whisper retry '+start.toFixed(2)+'–'+end.toFixed(2)+' s '+recId)
       await runFile('ffmpeg', ['-nostdin','-v','error','-ss',String(start-offset),'-i',file,
         '-t',String(end-start),'-map','0:a:0','-c:a','pcm_s16le',clip])
       return parseRawWhisperSegments(await transcribeAudioChunk(clip,settings),start)
     } finally {
       await fs.rm(temp,{recursive:true,force:true})
     }
   })
  })
  for(const s of parts)rawSegments.push({...s,timingExact:exact,speaker:null})
  await progress('whisper',i+1,files.length)
 }
 if(!rawSegments.length)throw Error('Transcribed text is empty')
 const attributed=attributeTranscript(rawSegments,intervals,participants)
 return {rawSegments,rawTranscript:renderTranscript(rawSegments),...attributed}
}
