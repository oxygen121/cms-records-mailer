// SPDX-License-Identifier: Apache-2.0
import fsp from 'node:fs/promises'
import path from 'node:path'
import {aiJson} from './aiHttp.js'
import {defaultAiSettings} from '../utils/aiSettings.js'
const base=(process.env.WHISPER_API_URL||'http://127.0.0.1:8080').replace(/\/+$/,'')
const url=base.endsWith('/inference')?base:base+'/inference'
export async function transcribeAudioChunk(wavPath,settings=defaultAiSettings()){
 const form=new FormData()
 form.append('file',new Blob([await fsp.readFile(wavPath)],{type:'audio/wav'}),path.basename(wavPath))
 form.append('response_format','verbose_json')
 form.append('temperature','0.0')
 // whisper.cpp otherwise wraps at token boundaries (often inside Cyrillic words).
 form.append('split_on_word','true')
 form.append('token_timestamps','true')
 form.append('max_len','160')
 form.append('prompt',settings.prompt||'')
 form.append('vad',String(settings.vad===true))
 form.append('vad_threshold',String(settings.vadThreshold??0.5))
 form.append('vad_min_silence_duration_ms','300')
 form.append('vad_speech_pad_ms','200')
 const encoded=new Request(url,{method:'POST',body:form})
 return aiJson('Whisper',url,{headers:{'content-type':encoded.headers.get('content-type')},body:Buffer.from(await encoded.arrayBuffer())})
}
