// SPDX-License-Identifier: Apache-2.0
import {excludedParticipant,identityKey} from './participantIdentity.js'
export function parseWhisperSegments(data,offset=0){
 const segments=Array.isArray(data.segments)?data.segments.flatMap(s=>{
  const start=s.start,end=s.end,text=typeof s.text==='string'?s.text.trim():''
  return Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>start&&text?[{start:offset+start,end:offset+end,text}]:[]
 }):[]
 if(segments.length)return segments
 const text=typeof data.text==='string'?data.text.trim():''
 return text?[{start:offset,end:null,text}]:[]
}
// CMS activity is observational, not voice identification. Reject competing speakers.
export function identifySpeaker(segment,intervals){
 const {start,end}=segment
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||segment.timingExact===false)return null
 const groups=new Map()
 for(const i of intervals||[]){
  if(!i.participantId||!i.name||excludedParticipant(i)||!Number.isFinite(i.start)||!Number.isFinite(i.end))continue
  const a=Math.max(start,i.start),b=Math.min(end,i.end)
  if(b<=a)continue
  const g=groups.get(i.participantId)||{name:i.name,ranges:[]}
  g.ranges.push([a,b]);groups.set(i.participantId,g)
 }
 if(groups.size!==1)return null
 const [participantId,g]=groups.entries().next().value
 let covered=0,last=-Infinity
 for(const [a,b] of g.ranges.sort((a,b)=>a[0]-b[0])){
  covered+=Math.max(0,b-Math.max(a,last));last=Math.max(last,b)
 }
 const required=end-start>8?0.9:0.6
 if(covered/(end-start)<required||covered<Math.min(0.35,end-start))return null
 return {participantId,name:g.name}
}
export function formatTimecode(seconds){
 const t=Math.max(0,Math.floor(seconds))
 return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(v=>String(v).padStart(2,'0')).join(':')
}
export function renderTranscript(segments){
 return segments.map(s=>'['+formatTimecode(s.start)+'] '+(s.speaker?s.speaker.name+' (CMS, приблизительно)':'Говорящий не определён')+': '+s.text).join('\n\n')
}

export function normalizeSamples(rows,recordingStart,recordingEnd,offset=0){
 const intervals=[],participants=new Map()
 let observedSeconds=0
 const sorted=rows.map(row=>({row,start:new Date(row.from).getTime(),end:new Date(row.to).getTime()})).filter(x=>Number.isFinite(x.start)&&Number.isFinite(x.end)&&x.end>x.start).sort((a,b)=>a.start-b.start)
 const safe=[]
 for(let i=0;i<sorted.length;){
  let j=i+1,end=sorted[i].end
  while(j<sorted.length&&sorted[j].start<end){end=Math.max(end,sorted[j].end);j++}
  if(j===i+1)safe.push(sorted[i].row)
  i=j
 }
 for(const row of safe){
  const start=Math.max(0,(new Date(row.from).getTime()+offset-recordingStart)/1000)
  const end=Math.min((recordingEnd-recordingStart)/1000,(new Date(row.to).getTime()+offset-recordingStart)/1000)
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue
  observedSeconds+=end-start
  const seen=new Set()
  const speakerRow=(row.participants||[]).find(p=>p.participantId===row.speaker?.participantId)
  const speaker=speakerRow&&!excludedParticipant(speakerRow)&&!excludedParticipant(row.speaker)?{...row.speaker,...(speakerRow.uri?{uri:speakerRow.uri}:{})}:null
  for(const p of row.participants||[]){
   if(!p.participantId||excludedParticipant(p))continue
   const key=identityKey(p)
   const item=participants.get(key)||{participantId:key,name:p.name,presentSeconds:0,activeSeconds:0,connectionIds:[]}
   if(p.uri)item.uri=p.uri
   if(!item.connectionIds.includes(p.participantId))item.connectionIds.push(p.participantId)
   item.name=p.name||item.name
   if(!seen.has(key)){item.presentSeconds+=end-start;if(speaker&&identityKey(speaker)===key)item.activeSeconds+=end-start;seen.add(key)}
   participants.set(key,item)
  }
  const p=speaker?{participantId:identityKey(speaker),name:speaker.name}:null
  const prev=intervals.at(-1)
  if(prev&&prev.end===start&&prev.participantId===(p?.participantId||null)&&prev.name===(p?.name||null))prev.end=end
  else intervals.push({start,end,participantId:p?.participantId||null,name:p?.name||null})
 }
 // Keep observed boundaries. Partial coverage is evaluated against each ASR unit;
 // never extrapolate an interval or fill gaps with a guessed speaker.
 return {intervals:intervals.filter(i=>i.name&&i.end>i.start),participants:[...participants.values()],observedSeconds}
}
