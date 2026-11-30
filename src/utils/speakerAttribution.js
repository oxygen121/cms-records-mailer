// SPDX-License-Identifier: Apache-2.0
import {identifySpeaker} from './speakerTimeline.js'
import {normalizeTranscriptSegments,renderReadableTranscript} from './transcriptNormalization.js'
export function attributeTranscript(raw,intervals){
 const atoms=[]
 for(const s of raw||[]){
  if(!s.text?.trim())continue
  const units=Array.isArray(s.timedUnits)&&s.timedUnits.length?s.timedUnits:[s]
  for(let i=0;i<units.length;i++){
   const u=units[i]
   atoms.push({...u,joinPrevious:i===0&&Boolean(s.joinPrevious),timingExact:s.timingExact,speaker:identifySpeaker({...u,timingExact:s.timingExact},intervals)})
  }
 }
 const segments=normalizeTranscriptSegments(atoms,{maxSeconds:30,maxChars:420,maxGap:1.5})
 const assigned=atoms.filter(s=>s.speaker).length
 const timed=atoms.filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>s.start&&s.timingExact!==false).length
 return {segments,transcript:renderReadableTranscript(segments),speakerAttribution:{version:1,totalUnits:atoms.length,timedUnits:timed,assignedUnits:assigned,percent:atoms.length?Math.round(100*assigned/atoms.length):0,hasTokenTiming:raw.some(s=>s.timedUnits?.length>1),legacyTiming:raw.some(s=>s.timingExact===undefined),intervalCount:intervals.length}}
}
