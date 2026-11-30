import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeSamples} from '../src/utils/speakerTimeline.js'
import {rosterSnapshot} from '../src/utils/cmsEventsProtocol.js'
test('service filtering and overlap-safe roster grouping',()=>{
 const old=process.env.CMS_EXCLUDED_PARTICIPANTS
 process.env.CMS_EXCLUDED_PARTICIPANTS='recorder@example.org'
 try{
  const a={participantId:'a',name:'Иван',uri:'sip:ivan@example.org'},b={participantId:'b',name:'Иван',uri:'ivan@example.org'},c={participantId:'c',name:'Иван'},rec={participantId:'rec',name:'Recorder',uri:'recorder@example.org'}
  const row=(from,to,participants,speaker)=>({from:new Date(from),to:new Date(to),participants,speaker})
  const t=normalizeSamples([row(0,10000,[a,b,c,rec],b),row(10000,15000,[b,rec],rec)],0,15000)
  assert.equal(t.participants.length,2)
  const p=t.participants.find(x=>x.uri)
  assert.equal(p.presentSeconds,15);assert.equal(p.activeSeconds,10);assert.equal(p.connectionIds.length,2)
  assert.equal(t.intervals.length,1);assert.equal(t.intervals[0].participantId,'uri:ivan@example.org')
 }finally{if(old===undefined)delete process.env.CMS_EXCLUDED_PARTICIPANTS;else process.env.CMS_EXCLUDED_PARTICIPANTS=old}
})
test('raw roster preserves URI',()=>{
 const r=new Map([['a',{participantId:'a',name:'A',uri:'a@example.org',state:'connected',activeSpeaker:true}]])
 assert.equal(rosterSnapshot(r,1).participants[0].uri,'a@example.org')
})
