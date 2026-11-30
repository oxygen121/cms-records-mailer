// SPDX-License-Identifier: Apache-2.0
// whisper.cpp verbose_json calls these "words", but they can be subword tokens.
// Keep the original text; trust only a complete reconstruction with valid times.
export function timedTextUnits(segment,source,offset){
 if(!Array.isArray(source)||!source.length||source.length>10000||!Number.isFinite(segment.end))return []
 const units=[]
 let current=null,last=-Infinity
 for(const w of source){
  if(typeof w.word!=='string'||!w.word||!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<0||w.end<w.start)return []
  const a=offset+w.start,b=offset+w.end
  if(a<segment.start-0.15||b>segment.end+0.15||a<last-0.15)return []
  last=a
  // Only split at a real whitespace boundary, never within a Cyrillic word.
  if(!current||/^\s/u.test(w.word)&&w.word.trim()){
   current={start:Math.max(segment.start,a),end:Math.min(segment.end,b),text:w.word}
   units.push(current)
  }else{
   current.text+=w.word
   current.end=Math.max(current.end,Math.min(segment.end,b))
  }
 }
 const compact=s=>s.replace(/\s+/gu,' ').trim()
 if(compact(units.map(u=>u.text).join(''))!==compact(segment.text))return []
 const result=units.filter(u=>u.text.trim()).map(u=>({...u,text:u.text.trim()}))
 if(result.some((u,i)=>u.end<=u.start||u.start<segment.start||u.end>segment.end||(i>0&&u.start<result[i-1].end-0.15)))return []
 return result
}
