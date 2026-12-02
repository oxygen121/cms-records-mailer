// SPDX-License-Identifier: Apache-2.0
// Clusters are scoped to one recording, never enrolled or compared across recordings.
import {identifySpeaker} from './speakerTimeline.js'
import {excludedParticipant} from './participantIdentity.js'
const valid=t=>Number.isFinite(t?.start)&&Number.isFinite(t?.end)&&t.start>=0&&t.end>t.start&&typeof t.cluster==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(t.cluster)
const overlap=(a,b)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start))
function indexOf(rows){
 const sorted=[...rows].filter(x=>Number.isFinite(x.start)&&Number.isFinite(x.end)&&x.end>x.start).sort((a,b)=>a.start-b.start)
 const maxEnd=[];for(const x of sorted)maxEnd.push(Math.max(x.end,maxEnd.at(-1)||-Infinity))
 return s=>{let lo=0,hi=sorted.length;while(lo<hi){const m=(lo+hi)>>1;if(maxEnd[m]<=s.start)lo=m+1;else hi=m}
 const out=[];for(let i=lo;i<sorted.length&&sorted[i].start<s.end;i++)if(sorted[i].end>s.start)out.push(sorted[i]);return out}
}
export function validateDiarization(data){
 if(!Number.isFinite(data?.duration)||data.duration<=0||data.duration>14400||!Array.isArray(data.turns)||!Array.isArray(data.regular)||data.turns.length>50000||data.regular.length>50000)throw Error('Invalid diarization result')
 for(const list of [data.turns,data.regular])if(list.some(t=>!valid(t)||t.end>data.duration+0.1))throw Error('Invalid diarization turn')
 const turns=[...data.turns].sort((a,b)=>a.start-b.start)
 if(turns.some((t,i)=>i&&t.start<turns[i-1].end-0.01))throw Error('Overlapping exclusive diarization')
 return {duration:data.duration,turns,regular:data.regular}
}
// Calibrate a cluster only against direct, non-conflicting CMS intervals.
// Require a clear winner, >= 5 seconds and evidence from >= 2 separate turns.
// Reject two clusters competing for one identity; never infer identity from display name.
export function matchClusters(data,intervals){
 const evidence=intervals.filter(i=>i.participantId&&i.name&&!i.blocked&&!i.inferred&&!excludedParticipant(i))
 const scores=new Map(),names=new Map()
 const direct=indexOf(evidence),cms=indexOf(intervals),regular=indexOf(data.regular)
 for(const t of data.turns){
  const m=scores.get(t.cluster)||new Map();scores.set(t.cluster,m)
  for(const i of direct(t)){
   const n=overlap(t,i)
   if(n<=0)continue
   // Ignore overlapping CMS contradictions and overlapping voices when calibrating.
   const a={start:Math.max(t.start,i.start),end:Math.min(t.end,i.end)}
   if(cms(a).some(x=>x!==i&&(x.blocked||x.participantId&&x.participantId!==i.participantId)&&overlap(a,x)>0)||regular(a).some(x=>x.cluster!==t.cluster&&overlap(a,x)>0))continue
   const score=m.get(i.participantId)||{seconds:0,turns:new Set()}
   score.seconds+=n;score.turns.add(t);m.set(i.participantId,score);names.set(i.participantId,i.name)
  }
 }
 const candidates=new Map()
 for(const [cluster,m] of scores){
  const ranked=[...m].sort((a,b)=>b[1].seconds-a[1].seconds)
  const [id,score]=ranked[0]||[]
  const total=ranked.reduce((n,x)=>n+x[1].seconds,0)
  if(score&&score.seconds>=5&&score.turns.size>=2&&score.seconds/total>=0.9)candidates.set(cluster,{participantId:id,name:names.get(id)})
 }
 const counts=new Map()
 for(const p of candidates.values())counts.set(p.participantId,(counts.get(p.participantId)||0)+1)
 return new Map([...candidates].filter(([,p])=>counts.get(p.participantId)===1))
}
export function clusterResolver(data,intervals){
 const mapped=matchClusters(data,intervals),labels=new Map(),turnIndex=indexOf(data.turns),cms=indexOf(intervals),regular=indexOf(data.regular)
 for(const t of data.turns)if(!labels.has(t.cluster))labels.set(t.cluster,'Спикер '+(labels.size+1))
 // A single uninterrupted voice turn can have a reliable local CMS identity
 // even before the voice has enough evidence for a recording-wide mapping.
 const turnNames=new Map()
 for(const turn of data.turns){
  if(mapped.has(turn.cluster)||regular(turn).some(other=>other.cluster!==turn.cluster&&overlap(other,turn)>0))continue
  const observations=cms(turn).filter(i=>!i.inferred&&overlap(i,turn)>0)
  const person=identifySpeaker(turn,observations)
  if(person)turnNames.set(turn,person)
 }
 function resolve(s){
  if(s.timingExact===false||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.end<=s.start)return null
  const groups=new Map()
  for(const t of turnIndex(s)){const n=overlap(s,t);if(n>0)groups.set(t.cluster,(groups.get(t.cluster)||0)+n)}
  const rank=[...groups].sort((a,b)=>b[1]-a[1])
  if(!rank.length||rank[0][1]/(s.end-s.start)<0.7||rank.slice(1).some(x=>x[1]>0.05))return null
  const [cluster]=rank[0],p=mapped.get(cluster)
  const confirmed=data.confirmedSpeakers?.find(person=>person.cluster===cluster)
  // The exclusive timeline already selected one voice for this unit.
  // An administrator's label applies to that voice even during background speech.
  if(confirmed){
   return {participantId:confirmed.participantId,name:confirmed.name,diarized:true,confirmed:true}
  }
  // Never apply a mapped name where direct evidence contradicts it.
  if(p&&!cms(s).some(i=>overlap(s,i)>0&&(i.blocked||i.participantId&&i.participantId!==p.participantId))&&!regular(s).some(t=>t.cluster!==cluster&&overlap(s,t)>0))return {...p,diarized:true}
  if(!p&&!confirmed){
   const containing=turnIndex(s).find(t=>t.cluster===cluster&&t.start<=s.start&&t.end>=s.end)
   const person=turnNames.get(containing)
   if(person)return {...person,diarized:true}
  }
  return {participantId:'voice:'+cluster,name:labels.get(cluster),anonymous:true,diarized:true}
 }
 return {resolve,clusters:labels.size,mapped:mapped.size}
}
