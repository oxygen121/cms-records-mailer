// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import path from 'node:path'
import {validateDiarization} from '../utils/diarization.js'
export const diarizationEnabled=process.env.PYANNOTE_ENABLED==='true'
const base='http://pyannote:8090'
const run=promisify(execFile)
export async function diarizeFile(file){
 const root=process.env.AI_TMP_DIR||'/app/ai_tmp'
 await fs.mkdir(root,{recursive:true})
 const dir=await fs.mkdtemp(path.join(root,'diarization-'))
 const wav=path.join(dir,'audio.wav')
 try{
  // Reject over-limit files instead of silently diarizing only the beginning.
  await run('ffmpeg',['-nostdin','-v','error','-i',file,'-map','0:a:0','-vn','-acodec','pcm_s16le','-ar','16000','-ac','1','-fs',String(14400*32000+65536),wav],{timeout:900000,maxBuffer:65536})
  const stat=await fs.stat(wav)
  if(stat.size>=14400*32000)throw Error('Pyannote: audio exceeds four-hour limit')
  const response=await fetch(base+'/diarize',{method:'POST',headers:{'Content-Type':'audio/wav','Content-Length':String(stat.size)},body:createReadStream(wav),duplex:'half',redirect:'error',signal:AbortSignal.timeout(7200000)})
  if(!response.ok){await response.body?.cancel();throw Error('Pyannote HTTP '+response.status)}
  const length=Number(response.headers.get('content-length'))
  if(!Number.isFinite(length)||length<=0||length>4*1024*1024){await response.body?.cancel();throw Error('Pyannote: oversized result')}
  const data=await response.json()
  return validateDiarization(data)
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
export async function diarizationHealth(){
 if(!diarizationEnabled)return {enabled:false,online:false}
 try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(3000),redirect:'error'});if(!r.ok){await r.body?.cancel();throw Error('health')};const d=await r.json();return {enabled:true,online:true,busy:d.busy===true,model:'Community-1'}}catch{return {enabled:true,online:false}}
}
