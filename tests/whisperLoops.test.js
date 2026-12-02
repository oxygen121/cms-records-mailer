import test from 'node:test'
import assert from 'node:assert/strict'
import {repeatedRanges,repairWhisperLoops} from '../src/utils/whisperLoops.js'

const row = (start, text, duration=1) => ({start,end:start+duration,text})
test('loop detection uses words across boundaries and punctuation', () => {
  const rows = Array.from({length:10}, (_,i) => row(i, i%2 ? 'Вторую часть.' : 'Повторяет первую часть,'))
  assert.deepEqual(repeatedRanges(rows), [{first:0,last:9}])
  assert.deepEqual(repeatedRanges([row(0,'Снова эти слова. '.repeat(5))]), [{first:0,last:0}])
  assert.deepEqual(repeatedRanges(rows.slice(0,8)), [])
  assert.deepEqual(repeatedRanges(rows.map((s,i)=>row(i*30,s.text))), [])
})
test('retry only suspect media, keeping surrounding objects and recording timestamps', async () => {
  const before = row(1500,'Начало реплики'), after = row(1560,'Следующая реплика')
  const rows = [before,...Array.from({length:50},(_,i)=>row(1501+i,'Одна и та же строка')),after]
  const calls = []
  const repaired = await repairWhisperLoops(rows,async (a,b)=>{
    calls.push([a,b])
    return [row(a,'Восстановлено '+a,b-a)]
  })
  assert.deepEqual(calls,[[1501,1526],[1526,1551]])
  assert.equal(repaired[0],before)
  assert.equal(repaired.at(-1),after)
  assert.equal(repaired[2].start,1526)
})
test('an empty or looping second pass preserves the initial text',async()=>{
  const rows=Array.from({length:7},(_,i)=>row(i,'Одна и та же строка'))
  for (const retry of [[],rows]) assert.deepEqual(await repairWhisperLoops(rows,async()=>retry),rows)
})
