import test from 'node:test'
import assert from 'node:assert/strict'
import {storedDurationMs,speedGroups} from '../src/utils/processingSpeed.js'

test('CMS labels, clock times and missing durations',()=>{
  assert.equal(storedDurationMs('1h 2m 3s'),3723000)
  assert.equal(storedDurationMs('30m 0s'),1800000)
  assert.equal(storedDurationMs('00:05:00'),300000)
  assert.equal(storedDurationMs('—'),null)
  assert.equal(storedDurationMs('0s'),null)
})

test('speed uses paired totals, prefers MP4 and separates task types',()=>{
  const row=(kind,totalMs,duration)=>({duration,aiTiming:{kind,totalMs}})
  const [full,resume]=speedGroups([
    row('full',7200000,'1h 0m 0s'),
    {...row('full',2400000,'10s'),mediaDurationMs:3600000},
    row('full',10000,'—'),row('full',0,'30s'),row('resume',10000,'10s')
  ])
  assert.equal(full.items[0].speed,0.5)
  assert.equal(full.items[1].speed,1.5)
  assert.equal(full.items[2].speed,null)
  assert.equal(full.count,2)
  assert.equal(full.speed,0.75)
  assert.equal(resume.speed,1)
})
