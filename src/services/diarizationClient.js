// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {request} from 'undici'
import path from 'node:path'
import {validateDiarization} from '../utils/diarization.js'
export const diarizationEnabled=process.env.PYANNOTE_ENABLED==='true'
const base='http://pyannote:8090'
const run=promisify(execFile)
const inferenceTimeout=2*60*60*1000
export function failureDetail(error){
 const code=error?.cause?.code??error?.code
 if(typeof code==='number'||(typeof code==='string'&&/^[A-Z][A-Z0-9_]{1,60}$/.test(code)))return String(code)
 if(/^(Pyannote HTTP \d{3}|Pyannote: (oversized result|audio exceeds four-hour limit)|Pyannote returned no speech|Invalid diarization (result|turn)|Overlapping exclusive diarization)$/.test(error?.message))return error.message
 return error?.name||'Error'
}
export async function diarizeFile(file){
 const root=process.env.AI_TMP_DIR||'/app/ai_tmp'
 await fs.mkdir(root,{recursive:true})
 const dir=await fs.mkdtemp(path.join(root,'diarization-'))
 const wav=path.join(dir,'audio.wav')
 let stage='конвертация WAV'
 try{
  // Reject over-limit files instead of silently diarizing only the beginning.
  await run('ffmpeg',['-nostdin','-v','error','-i',file,'-map','0:a:0','-vn','-acodec','pcm_s16le','-ar','16000','-ac','1','-fs',String(14400*32000+65536),wav],{timeout:900000,maxBuffer:65536})
  const stat=await fs.stat(wav)
  if(stat.size>=14400*32000)throw Error('Pyannote: audio exceeds four-hour limit')
  stage='запрос к модели'
  const response=await request(base+'/diarize',{method:'POST',headers:{'Content-Type':'audio/wav','Content-Length':String(stat.size)},body:createReadStream(wav),headersTimeout:inferenceTimeout,bodyTimeout:inferenceTimeout,signal:AbortSignal.timeout(inferenceTimeout)})
  if(response.statusCode!==200){await response.body.dump();throw Error('Pyannote HTTP '+response.statusCode)}
  stage='проверка результата'
  const length=Number(response.headers['content-length'])
  if(!Number.isFinite(length)||length<=0||length>4*1024*1024){await response.body.dump();throw Error('Pyannote: oversized result')}
  const data=await response.body.json()
  return validateDiarization(data)
 }catch(error){
  error.diarizationStage=stage
  throw error
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
export async function diarizationHealth(){
 if(!diarizationEnabled)return {enabled:false,online:false}
 try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(3000),redirect:'error'});if(!r.ok){await r.body?.cancel();throw Error('health')};const d=await r.json();return {enabled:true,online:true,busy:d.busy===true,model:'Community-1'}}catch{return {enabled:true,online:false}}
}
