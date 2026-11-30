import test from 'node:test'
import assert from 'node:assert/strict'
import {parseRawWhisperSegments,normalizeTranscriptSegments,renderReadableTranscript} from '../src/utils/transcriptNormalization.js'
import {checkpointed,checkpointId} from '../src/utils/aiCheckpoint.js'
const make=(texts)=>texts.map((text,i)=>({start:i*4,end:(i+1)*4,text}))
test('joins only ASR-supported word boundaries and preserves timing',()=>{
 const texts=[' я являюсь руковод','ителем службы охраны труда',' и стара','емся её автоматизировать.']
 const raw=parseRawWhisperSegments({text:texts.join(''),segments:make(texts)},120)
 assert.equal(raw[1].joinPrevious,true)
 assert.equal(raw[2].joinPrevious,false)
 assert.equal(raw[3].joinPrevious,true)
 assert.equal(raw[1].rawText,'ителем службы охраны труда')
 const out=normalizeTranscriptSegments(raw)
 assert.equal(out.length,1)
 assert.equal(out[0].text,'я являюсь руководителем службы охраны труда и стараемся её автоматизировать.')
 assert.equal(out[0].start,120)
 assert.equal(out[0].end,136)
 assert.match(renderReadableTranscript(out),/^\[00:02:00\] я/)
})
test('no invented joins when original boundary evidence is absent',()=>{
 const raw=parseRawWhisperSegments({segments:make(['работа','будет выполнена'])})
 assert.equal(normalizeTranscriptSegments(raw)[0].text,'работа будет выполнена')
})
test('never joins across confirmed speakers or pauses',()=>{
 const [a,b,c]=make(['руковод','ителем','другой текст']).map(s=>({...s,joinPrevious:true}))
 a.speaker={participantId:'1',name:'A'};b.speaker={participantId:'2',name:'B'};c.start=25;c.end=28
 assert.equal(normalizeTranscriptSegments([a,b,c]).length,3)
})
test('checkpoint reuse and revision isolation',async()=>{
 const values=new Map()
 const cache={read:async(k,v)=>values.get(k+v),write:async(k,v,x)=>values.set(k+v,x)}
 let n=0
 const run=()=>++n
 assert.equal(await checkpointed(cache,'whisper','a',run),1)
 assert.equal(await checkpointed(cache,'whisper','a',run),1)
 await assert.rejects(checkpointed(cache,'whisper','b',()=>{throw Error('failed')}))
 assert.equal(await checkpointed(cache,'whisper','b',run),2)
 assert.notEqual(checkpointId('r','one','whisper','a'),checkpointId('r','two','whisper','a'))
})

test('whisper.cpp injected newlines are not word boundaries',()=>{
 const texts=[' я являюсь руковод','ителем службы',' охраны труда.']
 const raw=parseRawWhisperSegments({text:texts.join('\n')+'\n',segments:make(texts)})
 assert.equal(normalizeTranscriptSegments(raw)[0].text,'я являюсь руководителем службы охраны труда.')
})
test('trimmed legacy server output with no boundary evidence is not glued',()=>{
 const texts=['работа','будет выполнена']
 const raw=parseRawWhisperSegments({text:texts.join('\n'),segments:make(texts)})
 assert.equal(normalizeTranscriptSegments(raw)[0].text,'работа будет выполнена')
})
