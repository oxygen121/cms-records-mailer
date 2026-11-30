import test from 'node:test'
import assert from 'node:assert/strict'
import {bridgeSpeakerGaps,identifySpeaker,normalizeSamples} from '../src/utils/speakerTimeline.js'
import {attributeTranscript} from '../src/utils/speakerAttribution.js'
import {rosterSnapshot} from '../src/utils/cmsEventsProtocol.js'
import {recordingTranscript} from '../src/utils/recordingTranscript.js'
import {callMetadata,mergeMetadata,exactUserEmail} from '../src/utils/conferenceMetadata.js'
const a={participantId:'a',name:'Участник A'},b={participantId:'b',name:'Участник B'}
const span=(p,start,end)=>({...p,start,end})
test('short internal gaps are estimated only between the same speaker, never over a conflict',()=>{
 const intervals=[span(a,0,2),span(a,3.5,5)]
 const direct={start:2.1,end:3.4,timingExact:true}
 assert.equal(identifySpeaker(direct,intervals),null)
 assert.equal(identifySpeaker(direct,bridgeSpeakerGaps(intervals)).inferred,true)
 assert.equal(identifySpeaker(direct,bridgeSpeakerGaps([span(a,0,2),span(b,3.5,5)])),null)
 assert.equal(identifySpeaker(direct,bridgeSpeakerGaps([...intervals,{start:2.5,end:3,blocked:true}])),null)
 assert.equal(identifySpeaker({start:5,end:6},bridgeSpeakerGaps(intervals)),null)
 assert.equal(identifySpeaker({start:2,end:6},bridgeSpeakerGaps([span(a,0,2),span(a,6,9)])),null)
 assert.equal(identifySpeaker({...direct,timingExact:false},bridgeSpeakerGaps(intervals)),null)
})
test('overlapping conflicting sources create a barrier but preserve non-overlap',()=>{
 const row=(p,start,end)=>({from:new Date(start*1000),to:new Date(end*1000),participants:[a,b],speaker:p})
 const t=normalizeSamples([row(a,0,3),row(b,2,4)],0,4000)
 assert.equal(t.observedSeconds,4)
 assert.equal(t.intervals.length,3);assert.equal(t.intervals[1].blocked,true)
 assert.equal(identifySpeaker({start:2,end:3},t.intervals),null)
 assert.equal(identifySpeaker({start:3,end:4},t.intervals).participantId,'b')
})
test('excluded recorder and duplicate URI are not competing speakers',()=>{
 const old=process.env.CMS_EXCLUDED_PARTICIPANTS
 process.env.CMS_EXCLUDED_PARTICIPANTS='rec@example.test'
 try{
  const roster=new Map([['a',{...a,uri:'a@example.test',state:'connected',activeSpeaker:true}],['a2',{...a,participantId:'a2',uri:'sip:a@example.test',state:'connected',activeSpeaker:true}],['r',{participantId:'r',name:'Recorder',uri:'rec@example.test',state:'connected',activeSpeaker:true}]])
  assert.equal(rosterSnapshot(roster,3).speaker.participantId,'a')
  roster.set('b',{...b,state:'connected',activeSpeaker:true})
  assert.equal(rosterSnapshot(roster,4).speakerState,'conflict')
 }finally{if(old===undefined)delete process.env.CMS_EXCLUDED_PARTICIPANTS;else process.env.CMS_EXCLUDED_PARTICIPANTS=old}
})
test('raw and attributed exports stay distinct; legacy stored text cannot override named segments',()=>{
 const out=attributeTranscript([{start:0,end:1,text:'Первый',timingExact:true},{start:1.2,end:2,text:'Продолжение',timingExact:true}],[span(a,0,1.1),span(a,2.1,3)])
 assert.equal(out.speakerAttribution.inferredUnits,1)
 const text=recordingTranscript({callId:'call',transcript:'старый текст',transcriptSegments:out.segments})
 assert.match(text,/Участник A/);assert.match(text,/по непрерывности/);assert.doesNotMatch(text,/старый текст/)
 assert.match(recordingTranscript({callId:'call',transcriptSegments:[{start:1,text:'неизвестно'}]}),/Говорящий не определён/)
})
test('CDR display owner is never treated as an access identity',()=>{
 const cdr=callMetadata({name:'Temporary',ownerName:'scheduler@example.test',coSpace:'00000000-0000-0000-0000-000000000001'})
 const result=mergeMetadata(cdr,{})
 assert.equal(result.name,'Temporary');assert.equal(result.ownerEmail,null)
 assert.equal(exactUserEmail('owner@example.test',{userJid:'other@example.test',email:'other@example.test'}),null)
 assert.equal(exactUserEmail('owner@example.test',{userJid:'owner@example.test',email:'verified@example.test'}),'verified@example.test')
 assert.equal(mergeMetadata(cdr,{ownerEmail:'verified@example.test'}).ownerEmail,'verified@example.test')
})
