// SPDX-License-Identifier: Apache-2.0
export function defaultAiSettings(env=process.env){
 const threshold=Number(env.WHISPER_VAD_THRESHOLD||0.5)
 return {prompt:String(env.WHISPER_INITIAL_PROMPT||'').slice(0,1500),vad:env.WHISPER_VAD_ENABLED==='true',vadThreshold:Number.isFinite(threshold)&&threshold>=0.1&&threshold<=0.9?threshold:0.5,edit:env.AI_TRANSCRIPT_EDIT_ENABLED==='true'}
}
export function validateAiSettings(body){
 if(typeof body.prompt!=='string'||body.prompt.length>1500||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(body.prompt))throw Error('Словарь: максимум 1500 символов')
 const vadThreshold=Number(body.vadThreshold)
 if(!Number.isFinite(vadThreshold)||vadThreshold<0.1||vadThreshold>0.9)throw Error('VAD: порог от 0.1 до 0.9')
 return {prompt:body.prompt.trim(),vad:body.vad==='1',vadThreshold,edit:body.edit==='1'}
}
