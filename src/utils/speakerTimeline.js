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
export function identifySpeaker(segment,intervals){
 if(!Number.isFinite(segment.end)||segment.end<=segment.start)return null
 // Require a single participant covering the entire segment, with no competing observations.
 const overlapping=intervals.filter(i=>i.start<segment.end&&i.end>segment.start)
 if(overlapping.length!==1)return null
 const i=overlapping[0]
 if(i.start>segment.start||i.end<segment.end||!i.participantId||!i.name)return null
 return {participantId:i.participantId,name:i.name}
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
 // Trim one second from each identified interval to account for transition jitter.
 return {intervals:intervals.filter(i=>i.name&&i.end-i.start>2).map(i=>({...i,start:i.start+1,end:i.end-1})),participants:[...participants.values()],observedSeconds}
}
