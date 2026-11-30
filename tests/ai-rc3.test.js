import test from 'node:test'
import assert from 'node:assert/strict'
import {validateAiSettings} from '../src/utils/aiSettings.js'
import {safeTranscriptEdit} from '../src/utils/transcriptEdit.js'
import {requestedState,isControlledState} from '../src/utils/aiQueueControl.js'
test('AI settings bounded and edit preserves lexical evidence',()=>{
 assert.equal(validateAiSettings({prompt:'акт-допуск',vad:'1',vadThreshold:'0.5'}).vad,true)
 assert.throws(()=>validateAiSettings({prompt:'x',vadThreshold:'2'}))
 assert.equal(safeTranscriptEdit('да это акт-допуск','Да, это акт-допуск.'),'Да, это акт-допуск.')
 assert.equal(safeTranscriptEdit('не делать 10','делать 10'),'не делать 10')
 assert.equal(safeTranscriptEdit('1,8 метра','18 метра'),'1,8 метра')
})
test('queue control states',()=>{assert.equal(requestedState('pause'),'paused');assert.equal(requestedState('cancel'),'cancelled');assert.equal(requestedState('resume'),null);assert.equal(isControlledState('pending'),false)})
