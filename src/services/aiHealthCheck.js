// SPDX-License-Identifier: Apache-2.0
import {diarizationHealth} from './diarizationClient.js'
import logger from '../utils/logger.js'
import {configuredWhisper,reportedLlama} from '../utils/aiModelInfo.js'
const enabled=process.env.AI_ENABLED==='true'
const whisperBase=(process.env.WHISPER_API_URL||'http://127.0.0.1:8080').replace(/\/+$/,'').replace(/\/inference$/,'')
const llamaBase=(process.env.LLAMA_API_URL||'http://127.0.0.1:8081').replace(/\/+$/,'').replace(/\/v1\/chat\/completions$/,'')
const llamaLabel=process.env.LLAMA_MODEL_NAME||'llama'
export const aiStatusState={enabled,whisper:{online:false,...configuredWhisper()},llama:{online:false,model:llamaLabel,modelSource:'config-label'}}
let busy=false
const probe=async url=>fetch(url,{signal:AbortSignal.timeout(3000),redirect:'error'})
async function check(io){
 if(busy||!enabled)return
 busy=true
 try{
  await Promise.all([
   (async()=>{try{
    let res=await probe(whisperBase+'/health')
    // Older whisper.cpp builds only expose the root page.
    if([404,405].includes(res.status)){await res.body?.cancel();res=await probe(whisperBase+'/')}
    aiStatusState.whisper.online=res.ok;await res.body?.cancel()
   }catch{aiStatusState.whisper.online=false}})(),
   (async()=>{
    try{const res=await probe(llamaBase+'/health');aiStatusState.llama.online=res.ok;await res.body?.cancel()}catch{aiStatusState.llama.online=false}
    aiStatusState.llama.model=llamaLabel;aiStatusState.llama.modelSource='config-label'
    if(aiStatusState.llama.online)try{
     const res=await probe(llamaBase+'/v1/models')
     if(res.ok){const model=reportedLlama(await res.json());if(model){aiStatusState.llama.model=model;aiStatusState.llama.modelSource='server-api'}}
     else await res.body?.cancel()
    }catch{}
   })()
  ])
  aiStatusState.pyannote=await diarizationHealth()
  io?.emit('update_ai_health',aiStatusState)
 }finally{busy=false}
}
export function startAiHealthCheck(io){
 if(!enabled)return
 if(aiStatusState.whisper.labelMismatch)logger.warn('Whisper: WHISPER_MODEL_NAME отличается от WHISPER_MODEL_FILE; отображается имя файла из конфигурации')
 void check(io);setInterval(()=>void check(io),15000).unref()
}
