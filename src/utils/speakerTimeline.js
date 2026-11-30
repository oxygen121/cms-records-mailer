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
  if(!Number.isFinite(i.start)||!Number.isFinite(i.end))continue
  const a=Math.max(start,i.start),b=Math.min(end,i.end)
  if(b<=a)continue
  if(i.blocked)return null
  if(!i.participantId||!i.name||excludedParticipant(i))continue
  const g=groups.get(i.participantId)||{name:i.name,ranges:[],direct:[]}
  g.ranges.push([a,b]);if(!i.inferred)g.direct.push([a,b]);groups.set(i.participantId,g)
 }
 if(groups.size!==1)return null
 const [participantId,g]=groups.entries().next().value
 const coverage=ranges=>{let covered=0,last=-Infinity;for(const [a,b] of ranges.sort((a,b)=>a[0]-b[0])){covered+=Math.max(0,b-Math.max(a,last));last=Math.max(last,b)}return covered}
 const required=end-start>8?0.9:0.6
 const enough=n=>n/(end-start)>=required-1e-9&&n>=Math.min(0.15,(end-start)*required)-1e-9
 if(!enough(coverage(g.ranges)))return null
 return {participantId,name:g.name,...(!enough(coverage(g.direct))?{inferred:true}:{})}
}
// Bridge only short internal gaps between two observations of the same identity.
export function bridgeSpeakerGaps(intervals,maxGap=2){
 const sorted=(intervals||[]).filter(i=>Number.isFinite(i.start)&&Number.isFinite(i.end)&&i.end>i.start).sort((a,b)=>a.start-b.start||a.end-b.end)
 const out=[]
 let prev=null
 for(const i of sorted){
  if(prev&&prev.participantId&&i.participantId===prev.participantId&&!prev.blocked&&!i.blocked&&i.start>prev.end&&i.start-prev.end<=maxGap&&!excludedParticipant(i)&&!excludedParticipant(prev)){
   const a=prev.end,b=i.start
   // Check all overlapping evidence, not just immediate neighbours.
   if(!sorted.some(x=>x.start<b&&x.end>a&&(x.blocked||x.participantId&&x.participantId!==i.participantId)))out.push({start:a,end:b,participantId:i.participantId,name:i.name,inferred:true})
  }
  out.push(i)
  // Never bridge backwards through overlapping or competing intervals.
  if(!prev||i.end>=prev.end)prev=i
 }
 return out.sort((a,b)=>a.start-b.start||a.end-b.end)
}
export function formatTimecode(seconds){
 const t=Math.max(0,Math.floor(seconds))
 return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(v=>String(v).padStart(2,'0')).join(':')
}
export function renderTranscript(segments){
 return segments.map(s=>'['+formatTimecode(s.start)+'] '+(s.speaker?s.speaker.name+' (CMS, приблизительно)':'Говорящий не определён')+': '+s.text).join('\n\n')
}

export function normalizeSamples(rows,recordingStart,recordingEnd,offset=0){
 const intervals=[],participants=new Map(),edges=[]
 let observedSeconds=0
 for(const row of rows){
  const start=Math.max(0,(new Date(row.from).getTime()+offset-recordingStart)/1000)
  const end=Math.min((recordingEnd-recordingStart)/1000,(new Date(row.to).getTime()+offset-recordingStart)/1000)
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue
  const people=(row.participants||[]).filter(p=>p.participantId&&!excludedParticipant(p))
  const speakerRow=people.find(p=>p.participantId===row.speaker?.participantId)
  const speaker=speakerRow&&!excludedParticipant(row.speaker)?{...row.speaker,...(speakerRow.uri?{uri:speakerRow.uri}:{})}:null
  const sample={people,speaker,key:speaker?identityKey(speaker):null,complete:row.complete!==false,blocked:row.complete===false||['conflict','unresolved'].includes(row.speakerState)}
  edges.push({at:start,add:true,sample},{at:end,add:false,sample})
 }
 edges.sort((a,b)=>a.at-b.at)
 const active=new Set()
 let previous=null
 const push=(start,end,p)=>{
  const last=intervals.at(-1)
  if(last&&last.end===start&&last.participantId===p.participantId&&last.name===p.name&&Boolean(last.blocked)===Boolean(p.blocked))last.end=end
  else intervals.push({start,end,...p})
 }
 function consume(start,end){
  if(!active.size||end<=start)return
  if(active.size>8){push(start,end,{participantId:null,name:null,blocked:true});return}
  const samples=[...active],keys=new Set(samples.map(s=>s.key))
  if(samples.some(s=>s.complete))observedSeconds+=end-start
  const blocked=samples.some(s=>s.blocked)||keys.size>1
  const speaker=!blocked&&keys.size===1&&samples[0].key?samples[0].speaker:null
  const key=speaker?identityKey(speaker):null
  const people=new Map()
  for(const s of samples)for(const p of s.people){
   const id=identityKey(p);if(!people.has(id))people.set(id,[])
   people.get(id).push(p)
  }
  for(const [id,list] of people){
   const item=participants.get(id)||{participantId:id,name:list[0].name,presentSeconds:0,activeSeconds:0,connectionIds:[]}
   for(const p of list){if(p.uri)item.uri=p.uri;if(p.name)item.name=p.name;if(!item.connectionIds.includes(p.participantId))item.connectionIds.push(p.participantId)}
   item.presentSeconds+=end-start;if(id===key)item.activeSeconds+=end-start
   participants.set(id,item)
  }
  if(blocked)push(start,end,{participantId:null,name:null,blocked:true})
  else if(speaker)push(start,end,{participantId:key,name:speaker.name})
 }
 for(let i=0;i<edges.length;){
  const at=edges[i].at
  if(previous!==null)consume(previous,at)
  while(i<edges.length&&edges[i].at===at){const e=edges[i++];if(e.add)active.add(e.sample);else active.delete(e.sample)}
  previous=at
 }
 return {intervals,participants:[...participants.values()],observedSeconds}
}
