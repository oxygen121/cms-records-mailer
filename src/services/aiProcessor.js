// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises'
import path from 'node:path'
import { transcribeAudioChunk } from './whisperClient.js'
import { parseWhisperSegments,identifySpeaker,renderTranscript } from '../utils/speakerTimeline.js'
import logger from '../utils/logger.js'
const CHUNK_DURATION_SEC=Number(process.env.AI_CHUNK_DURATION_SEC)||900
export async function transcribeDirectoryChunks(recId,chunksDir,intervals=[]){
 const files=(await fs.readdir(chunksDir)).filter(f=>/^chunk_\d+\.wav$/.test(f)).sort((a,b)=>Number(a.match(/\d+/)[0])-Number(b.match(/\d+/)[0]))
 if(!files.length)throw new Error('No audio chunks found')
 const segments=[]
 for(let i=0;i<files.length;i++){
  logger.info('Whisper chunk '+(i+1)+'/'+files.length+' '+recId)
  const data=await transcribeAudioChunk(path.join(chunksDir,files[i]))
  for(const s of parseWhisperSegments(data,i*CHUNK_DURATION_SEC))segments.push({...s,speaker:identifySpeaker(s,intervals)})
 }
 if(!segments.length)throw new Error('Transcribed text is empty')
 return {segments,transcript:renderTranscript(segments)}
}
