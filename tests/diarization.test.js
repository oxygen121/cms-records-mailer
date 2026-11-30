import test from 'node:test'
import assert from 'node:assert/strict'
import {validateDiarization,matchClusters,clusterResolver} from '../src/utils/diarization.js'
import {attributeTranscript} from '../src/utils/speakerAttribution.js'
import {recordingTranscript} from '../src/utils/recordingTranscript.js'
const t=(cluster,start,end)=>({cluster,start,end})
const a=(start,end)=>({participantId:'a',name:'Алексей',start,end})
const b=(start,end)=>({participantId:'b',name:'Борис',start,end})
const turns=[t('S0',0,4),t('S1',4,8),t('S0',8,12),t('S1',12,16),t('S0',16,26)]
const data=validateDiarization({duration:26,turns,regular:turns})
test('voice cluster fills a long CMS gap only after repeated unambiguous calibration',()=>{
 const cms=[a(0,4),b(4,8),a(8,12),b(12,16)]
 const result=attributeTranscript([{start:18,end:21,text:'Продолжение речи',timingExact:true}],cms,[],data)
 assert.equal(result.segments[0].speaker.name,'Алексей')
 assert.equal(result.segments[0].speaker.diarized,true)
 assert.equal(result.speakerAttribution.percent,100)
 assert.match(recordingTranscript({transcriptSegments:result.segments}),/CMS \+ Pyannote/)
})
test('no CMS evidence gives recording-local anonymous clusters, not fabricated names',()=>{
 const result=attributeTranscript([{start:0,end:3,text:'Первый',timingExact:true},{start:5,end:7,text:'Второй',timingExact:true}],[],[],data)
 assert.deepEqual(result.segments.map(s=>s.speaker.name),['Спикер 1','Спикер 2'])
 assert.equal(result.speakerAttribution.percent,0)
 assert.equal(result.speakerAttribution.diarization.anonymousUnits,2)
})
test('ambiguous and single-turn anchors are not named',()=>{
 assert.equal(matchClusters(data,[a(0,4)]).size,0)
 assert.equal(matchClusters(data,[a(0,4),b(8,12)]).size,0)
 assert.equal(matchClusters(data,[a(0,4),a(8,12),a(4,8),a(12,16)]).size,0)
})
test('conflict, overlapping audio, and invalid timing do not propagate names',()=>{
 const cms=[a(0,4),a(8,12),b(20,21)]
 const r=clusterResolver(data,cms)
 assert.equal(r.resolve({start:20,end:21}).anonymous,true)
 assert.equal(r.resolve({start:18,end:19,timingExact:false}),null)
 const overlapping={...data,regular:[...turns,t('S1',18,19)]}
 assert.equal(clusterResolver(overlapping,cms).resolve({start:18,end:19}).anonymous,true)
 assert.equal(clusterResolver(data,[...cms,{start:22,end:23,blocked:true}]).resolve({start:22,end:23}).anonymous,true)
})
test('invalid input and excessive audio are rejected',()=>{
 assert.throws(()=>validateDiarization({duration:20000,turns:[],regular:[]}))
 assert.throws(()=>validateDiarization({duration:10,turns:[t('A',0,6),t('B',5,9)],regular:[]}))
})
