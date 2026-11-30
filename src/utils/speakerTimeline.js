// SPDX-License-Identifier: Apache-2.0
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
