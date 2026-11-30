// SPDX-License-Identifier: Apache-2.0
import {clusterResolver} from './diarization.js'
import {identifySpeaker,bridgeSpeakerGaps} from './speakerTimeline.js'
import {normalizeTranscriptSegments,renderReadableTranscript} from './transcriptNormalization.js'
// Distinguish same-name connections without inventing personal identities.
export function participantLabels(participants=[],intervals=[]){
 const names=new Map()
 for(const p of [...participants,...intervals]){
  if(!p?.participantId||!p.name)continue
  const ids=names.get(p.name)||new Set();ids.add(p.participantId);names.set(p.name,ids)
 }
 const labels=new Map()
 for(const [name,ids] of names){
  const sorted=[...ids].sort()
  sorted.forEach((id,i)=>labels.set(id,sorted.length>1?name+' (подключение '+(i+1)+')':name))
 }
 return labels
}
export function attributeTranscript(raw,intervals,participants=[],diarization=null){
 const clusters=diarization?clusterResolver(diarization,intervals):null
 const labels=participantLabels(participants,intervals)
 const evidence=bridgeSpeakerGaps(intervals)
 const atoms=[]
 for(const s of raw||[]){
  if(!s.text?.trim())continue
  const units=(intervals.length||clusters)&&Array.isArray(s.timedUnits)&&s.timedUnits.length?s.timedUnits:[s]
  for(let i=0;i<units.length;i++){
   const u=units[i]
   const unit={...u,timingExact:s.timingExact}
   const direct=identifySpeaker(unit,evidence)
   const voice=clusters?.resolve(unit)
   const speaker=voice?.confirmed ? voice : direct&&!direct.inferred ? direct : voice||direct
   atoms.push({...u,joinPrevious:i===0&&Boolean(s.joinPrevious),timingExact:s.timingExact,speaker:speaker?{...speaker,label:labels.get(speaker.participantId)||speaker.name}:null})
  }
 }
 const segments=normalizeTranscriptSegments(atoms,{maxSeconds:30,maxChars:420,maxGap:1.5})
 const assigned=atoms.filter(s=>s.speaker&&!s.speaker.anonymous).length
 const unknown={timing:0,conflict:0,coverage:0,noObservation:0}
 for(const a of atoms.filter(s=>!s.speaker)){
  if(a.timingExact===false||!Number.isFinite(a.start)||!Number.isFinite(a.end)||a.end<=a.start){unknown.timing++;continue}
  const overlap=evidence.filter(i=>i.start<a.end&&i.end>a.start)
  if(overlap.some(i=>i.blocked)||new Set(overlap.map(i=>i.participantId).filter(Boolean)).size>1)unknown.conflict++
  else if(overlap.length)unknown.coverage++
  else unknown.noObservation++
 }
 const inferred=atoms.filter(s=>s.speaker?.inferred).length
 const timed=atoms.filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>s.start&&s.timingExact!==false).length
 return {segments,transcript:renderReadableTranscript(segments),speakerAttribution:{version:3,diarization:clusters?{clusters:clusters.clusters,mapped:clusters.mapped,anonymousUnits:atoms.filter(s=>s.speaker?.anonymous).length,diarizedUnits:atoms.filter(s=>s.speaker?.diarized&&!s.speaker.anonymous).length}:null,totalUnits:atoms.length,timedUnits:timed,assignedUnits:assigned,inferredUnits:inferred,directUnits:assigned-inferred-atoms.filter(s=>s.speaker?.diarized&&!s.speaker.anonymous).length,unknown,percent:atoms.length?Math.round(100*assigned/atoms.length):0,hasTokenTiming:raw.some(s=>s.timedUnits?.length>1),legacyTiming:raw.some(s=>s.timingExact===undefined),intervalCount:intervals.filter(i=>i.participantId&&!i.blocked).length}}
}
