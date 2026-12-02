// SPDX-License-Identifier: Apache-2.0
import {parseWhisperSegments,formatTimecode} from './speakerTimeline.js'
import {timedTextUnits} from './timedTextUnits.js'

// Preserve original whitespace; only trust a no-space boundary when supported by
// the full ASR text AND evidence that other word boundaries were preserved.
export function parseRawWhisperSegments(data,offset=0){
 const segments=parseWhisperSegments(data,offset)
 const source=Array.isArray(data.segments)?data.segments.filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.start>=0&&s.end>s.start&&typeof s.text==='string'&&s.text.trim()):[]
 if(!source.length||source.length!==segments.length)return segments
 const full=typeof data.text==='string'?data.text.trim():''
 let cursor=0,valid=Boolean(full),hasSpace=false
 const joins=[]
 for(let i=0;i<source.length;i++){
  const before=cursor
  while(cursor<full.length&&/\s/u.test(full[cursor]))cursor++
  if(i&&cursor>before)hasSpace=true
  joins.push(i>0&&cursor===before)
  const part=source[i].text.trim()
  if(!full.startsWith(part,cursor)){valid=false;break}
  cursor+=part.length
 }
 valid=valid&&cursor===full.length&&hasSpace
 // whisper.cpp output_str inserts a newline after every segment, even
 // inside a word. In this case the untrimmed segment text is authoritative.
 const newlineFormat=full===source.map(s=>s.text).join('\n').trim()
 const hasRawBoundaries=source.some((s,i)=>i>0&&(/^\s/u.test(s.text)||/\s$/u.test(source[i-1].text)))
 return segments.map((s,i)=>{
  const rawJoin=i>0&&!/^\s/u.test(source[i].text)&&!/\s$/u.test(source[i-1].text)
  const supported=newlineFormat&&hasRawBoundaries?rawJoin:valid&&joins[i]
  return {...s,rawText:source[i].text,timedUnits:timedTextUnits(s,source[i].words,offset),joinPrevious:Boolean(supported&&/[\p{L}]$/u.test(source[i-1]?.text.trim()||'')&&/^\p{Ll}/u.test(s.text))}
 })
}

const speakerKey=s=>s.speaker?.participantId||null
const sentenceEnd=s=>/[.!?…]["»”)]*$/u.test(s)
function spacing(text){return text.replace(/\s+/gu,' ').replace(/\s+([,.;:!?…»)\]])/gu,'$1').replace(/([«(\[])\s+/gu,'$1').trim()}
export function normalizeTranscriptSegments(segments,{maxSeconds=30,maxChars=420,maxGap=1.5}={}){
 const result=[]
 let current=null,previous=null
 for(const s of segments){
  const part=spacing(s.text||'')
  if(!part)continue
  const gap=previous&&Number.isFinite(previous.end)?s.start-previous.end:Infinity
  const same=previous&&speakerKey(previous)===speakerKey(s)
  const contiguous=gap>=-0.25&&gap<=maxGap
  const shortContinuation=current&&part.split(/\s+/).length<=3&&gap<=0.35&&!/[?!…]$/.test(current.text)
  const join=Boolean(s.joinPrevious&&same&&contiguous&&gap<=0.5&&/\p{L}$/u.test(current?.text||'')&&/^\p{Ll}/u.test(part))
  const merge=current&&same&&contiguous&&Number.isFinite(s.end)&&(join||((!sentenceEnd(current.text)||shortContinuation)&&s.end-current.start<=maxSeconds&&current.text.length+part.length+1<=maxChars))
  if(merge){
   current.text=spacing(current.text+(join?'':' ')+part)
   current.end=Math.max(current.end,s.end)
   if(s.speaker?.inferred&&current.speaker)current.speaker={...current.speaker,inferred:true}
   if(s.speaker?.diarized&&current.speaker)current.speaker={...current.speaker,diarized:true}
  }else{
   current={start:s.start,end:s.end,text:part,speaker:s.speaker||null}
   result.push(current)
  }
  previous=s
 }
 return result
}
export function renderReadableTranscript(segments){
 return segments.map(s=>'['+formatTimecode(s.start)+'] '+(s.speaker?(s.speaker.label||s.speaker.name)+(s.speaker.anonymous?' (Pyannote): ':s.speaker.diarized?' (CMS + Pyannote, приблизительно): ':s.speaker.inferred?' (CMS, по непрерывности): ':' (CMS, приблизительно): '):'')+s.text).join('\n\n')
}
