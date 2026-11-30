import test from 'node:test'
import assert from 'node:assert/strict'
import {listenerUrls} from '../src/utils/listenerUrls.js'
import {configuredWhisper,reportedLlama} from '../src/utils/aiModelInfo.js'
test('public origin and CDR listener never append duplicate ports',()=>{
 const r=listenerUrls({publicHost:'192.0.2.10:8443',webPort:8443,cdrPort:5000,cdrBindIp:'192.0.2.10'})
 assert.equal(r.web,'https://192.0.2.10:8443');assert.equal(r.cdr,'https://192.0.2.10:5000')
 const p=listenerUrls({publicHost:'records.example.org',webPort:8443,cdrPort:5000,cdrBindIp:'192.0.2.10'})
 assert.equal(p.web,'https://records.example.org');assert.equal(p.cdr,'https://192.0.2.10:5000')
 assert.equal(listenerUrls({publicHost:'[2001:db8::1]:8443',cdrPort:5000}).cdr,'https://[2001:db8::1]:5000')
})
test('Whisper filename wins over stale label; Llama model comes from API',()=>{
 const v=configuredWhisper({WHISPER_MODEL_FILE:'ggml-large-v3-q5_0.bin',WHISPER_MODEL_NAME:'Large V3 Turbo Q8_0',WHISPER_THREADS:'12'})
 assert.equal(v.model,'large-v3-q5_0');assert.equal(v.labelMismatch,true);assert.equal(v.modelSource,'config-file')
 assert.equal(configuredWhisper({WHISPER_MODEL_NAME:'custom'}).modelSource,'config-label')
 assert.equal(reportedLlama({data:[{id:'/models/gemma.gguf'}]}),'gemma')
})
