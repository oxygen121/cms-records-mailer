import test from 'node:test'
import assert from 'node:assert/strict'
import {parseWhisperSegments,identifySpeaker,renderTranscript} from '../src/utils/speakerTimeline.js'
test('segments preserve timing and unknown fallback',()=>{
 const s=parseWhisperSegments({segments:[{start:1,end:3,text:' привет '}]},900)
 assert.deepEqual(s,[{start:901,end:903,text:'привет'}])
 assert.equal(parseWhisperSegments({text:'fallback'})[0].end,null)
 assert.match(renderTranscript(s),/Говорящий не определён/)
})
test('only unambiguous sufficient coverage is attributed',()=>{
 const s={start:2,end:4}
 const a={start:1,end:5,participantId:'a',name:'Иван'}
 assert.equal(identifySpeaker(s,[a]).name,'Иван')
 assert.equal(identifySpeaker(s,[a,{...a,participantId:'b'}]),null)
 assert.equal(identifySpeaker(s,[{...a,end:3}]),null)
 assert.equal(identifySpeaker({...s,end:null},[a]),null)
})
