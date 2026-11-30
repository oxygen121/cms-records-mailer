import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults,due,day,validatePolicy} from '../src/utils/retentionPolicy.js'
import {enterRecording,blockRecording,unblockRecording} from '../src/utils/recordingUse.js'
test('independent expiry and protected records',()=>{
 const row={isLocked:false,timestamp:new Date(0)}
 assert.deepEqual(due(row,defaults,100*day),['video'])
 assert.deepEqual(due({...row,isLocked:true},defaults,500*day),[])
 assert.deepEqual(due({...row,videoDeletedAt:new Date(),aiDeletedAt:new Date()},defaults,500*day),['archive'])
 assert.deepEqual(due(row,{...defaults,videoDays:0},100*day),[])
})
test('strict policy validation',()=>{
 const body=Object.fromEntries(Object.entries(defaults).filter(([k])=>k.endsWith('Days')).map(([k,v])=>[k,String(v)]))
 assert.equal(validatePolicy(body).automatic,false)
 assert.throws(()=>validatePolicy({...body,videoDays:'-1'}))
 assert.throws(()=>validatePolicy({...body,eventDays:'0'}))
})
test('active transfers prevent claiming deletion',()=>{
 const release=enterRecording('x');assert.equal(blockRecording('x'),false);release();assert.equal(blockRecording('x'),true);assert.equal(enterRecording('x'),null);unblockRecording('x')
})
