import test from 'node:test'
import assert from 'node:assert/strict'
import {identifySpeaker,normalizeSamples} from '../src/utils/speakerTimeline.js'
import {parseRawWhisperSegments} from '../src/utils/transcriptNormalization.js'
import {attributeTranscript} from '../src/utils/speakerAttribution.js'
const a={participantId:'a',name:'Иван'},b={participantId:'b',name:'Иван'}
test('partial coverage, union without double counting, and competing identities',()=>{
 assert.equal(identifySpeaker({start:0,end:2},[{...a,start:0.3,end:1.7}])?.participantId,'a')
 assert.equal(identifySpeaker({start:0,end:2},[{...a,start:0,end:0.7},{...a,start:0,end:0.7}]),null)
 assert.equal(identifySpeaker({start:0,end:2},[{...a,start:0,end:1.8},{...b,start:1.8,end:2}]),null)
 assert.equal(identifySpeaker({start:0,end:2,timingExact:false},[{...a,start:0,end:2}]),null)
})
test('subword tokens preserve text and distinguish two sessions with same display name',()=>{
 const raw=parseRawWhisperSegments({text:'Привет коллеги да',segments:[{start:0,end:6,text:'Привет коллеги да',words:[{word:'При',start:0,end:.5},{word:'вет',start:.5,end:1},{word:' кол',start:2,end:2.5},{word:'леги',start:2.5,end:3},{word:' да',start:4,end:5}]}]},10).map(s=>({...s,timingExact:true}))
 assert.equal(raw[0].timedUnits.length,3)
 const result=attributeTranscript(raw,[{...a,start:10,end:11},{...b,start:12,end:13}])
 assert.deepEqual(result.segments.map(s=>[s.text,s.speaker?.participantId]),[['Привет','a'],['коллеги','b'],['да',undefined]])
 assert.equal(result.speakerAttribution.percent,67)
 assert.equal(result.speakerAttribution.hasTokenTiming,true)
})
test('invalid tokens cannot be used to fabricate times; long ambiguous segment stays unknown',()=>{
 const raw=parseRawWhisperSegments({segments:[{start:0,end:30,text:'один два',words:[{word:'другой',start:0,end:1}]}]})
 assert.equal(raw[0].timedUnits.length,0)
 const r=attributeTranscript(raw,[{...a,start:0,end:14},{...b,start:20,end:26}])
 assert.equal(r.segments[0].speaker,null)
 assert.equal(r.speakerAttribution.percent,0)
})
test('short observed speaker intervals are retained',()=>{
 const r=normalizeSamples([{from:new Date(1000),to:new Date(1500),participants:[a],speaker:a}],0,3000)
 assert.equal(r.intervals.length,1)
 assert.equal(identifySpeaker({start:1,end:1.5},r.intervals)?.participantId,'a')
})

test('long partially observed segments require higher coverage',()=>{
 assert.equal(identifySpeaker({start:0,end:30},[{...a,start:0,end:20}]),null)
})
test('unobserved imported recordings retain original segment grouping',()=>{
 const raw=[{start:0,end:4,text:'раз два',timedUnits:[{start:0,end:1,text:'раз'},{start:3,end:4,text:'два'}],timingExact:true}]
 const out=attributeTranscript(raw,[])
 assert.equal(out.segments.length,1);assert.equal(out.segments[0].text,'раз два')
})
