import test from 'node:test'
import assert from 'node:assert/strict'
import {subscribeMessage,ackMessage,applyCallUpdates,applyRosterUpdates,rosterSnapshot,closedSample,chooseRosters} from '../src/utils/cmsEventsProtocol.js'
import {normalizeSamples,identifySpeaker} from '../src/utils/speakerTimeline.js'
test('CMS subscription indices and ACK',()=>{
 const m=subscribeMessage(7,[{index:2,call:'call-a'}])
 assert.equal(m.message.subscriptions[0].type,'calls')
 assert.equal(m.message.subscriptions[1].call,'call-a')
 assert.equal(ackMessage(9).messageAck.messageId,9)
})
test('partial roster changes, unknown state and ambiguity',()=>{
 let r=applyRosterUpdates(new Map(),[{participant:'a',updateType:'add',state:'connected',name:'Иван',activeSpeaker:true,audioMuted:false}])
 assert.equal(rosterSnapshot(r,1).speaker.name,'Иван')
 assert.equal(rosterSnapshot(r,2).speaker,null)
 r=applyRosterUpdates(r,[{participant:'b',updateType:'add',state:'connected',name:'Анна',activeSpeaker:true}])
 assert.equal(rosterSnapshot(r,2).speaker,null)
 r=applyRosterUpdates(r,[{participant:'a',updateType:'update',activeSpeaker:false}])
 assert.equal(rosterSnapshot(r,2).speaker.name,'Анна')
 assert.throws(()=>applyRosterUpdates(r,[{updateType:'add',name:'Unknown'}]))
 assert.equal(closedSample({...rosterSnapshot(r,2),at:1000},25000),null)
})
test('cluster selects one roster and fails over',()=>{
 const make=(call)=>({online:true,blocked:new Map(),calls:applyCallUpdates(new Map(),[{call,callCorrelator:'group',updateType:'add',recording:'active'}])})
 const a=make('a'),b=make('b')
 const first=chooseRosters([a,b],new Map(),new Set(),0)
 assert.equal(first.size,1);assert.equal(first.get('group').node,a)
 a.online=false
 assert.equal(chooseRosters([a,b],first,new Set(),0).get('group').node,b)
})
test('timeline clips, merges and keeps gaps unknown',()=>{
 const p={participantId:'a',name:'Иван'}
 const rows=[{from:new Date(1000),to:new Date(5000),participants:[p],speaker:p},{from:new Date(5000),to:new Date(10000),participants:[p],speaker:p},{from:new Date(14000),to:new Date(18000),participants:[p],speaker:null}]
 const t=normalizeSamples(rows,0,20000)
 assert.equal(t.intervals.length,1);assert.deepEqual(t.intervals[0],{start:1,end:10,...p})
 assert.equal(identifySpeaker({start:3,end:8},t.intervals).name,'Иван')
 assert.equal(identifySpeaker({start:10,end:13},t.intervals),null)
 assert.equal(t.participants[0].activeSeconds,9)
})

import {normalizeLeg,summarizeLegs} from '../src/utils/cdrParticipants.js'
test('CDR leg times and names are independent of speaker attribution',()=>{
 const rows=[normalizeLeg({type:'callLegStart',time:'2026-01-01T00:00:00Z',callLeg:{id:'leg1',displayName:'Иван'}}),normalizeLeg({type:'callLegUpdate',time:'2026-01-01T00:00:02Z',callLeg:{id:'leg1',call:'call1',state:'connected'}}),normalizeLeg({type:'callLegEnd',time:'2026-01-01T00:00:10Z',callLeg:{id:'leg1'}})]
 const start=Date.parse('2026-01-01T00:00:00Z')
 assert.equal(summarizeLegs(rows,new Set(['call1']),start,start+20000)[0].confirmedSeconds,8)
 assert.equal(normalizeLeg({type:'callLegStart',time:'invalid',callLeg:{id:'a'}}),null)
})
test('overlapping agreeing sources are merged without double counting',()=>{
 const p={participantId:'a',name:'A'},row=(a,b)=>({from:new Date(a),to:new Date(b),participants:[p],speaker:p})
 const t=normalizeSamples([row(0,10000),row(1000,2000),row(9000,12000)],0,15000)
 assert.equal(t.intervals.length,1);assert.equal(t.intervals[0].end,12);assert.equal(t.observedSeconds,12);assert.equal(t.participants[0].activeSeconds,12)
})
