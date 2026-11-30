// SPDX-License-Identifier: Apache-2.0
import path from 'node:path'
export function configuredWhisper(env=process.env){
 const file=env.WHISPER_MODEL_FILE?path.basename(env.WHISPER_MODEL_FILE):''
 const label=env.WHISPER_MODEL_NAME||''
 const name=file?file.replace(/^ggml-/,'').replace(/\.bin$/i,''):label||'whisper'
 const normalized=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
 return {model:name,file:file||null,modelSource:file?'config-file':label?'config-label':'unknown',labelMismatch:Boolean(file&&label&&normalized(name)!==normalized(label)),threads:env.WHISPER_THREADS||null,language:env.WHISPER_LANGUAGE||null,vadModelConfigured:/(?:^|\s)--vad-model\s+\S+/.test(env.WHISPER_VAD_ARGS||'')}
}
export function reportedLlama(data){
 const id=data?.data?.[0]?.id
 return typeof id==='string'&&id.trim()?path.basename(id).replace(/\.gguf$/i,''):null
}
