// SPDX-License-Identifier: Apache-2.0
export function safeTranscriptEdit(original,candidate){
 if(typeof candidate!=='string'||!candidate.trim()||candidate.length>original.length*2+32||/[\r\n]/.test(candidate))return original
 const tokens=s=>s.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+(?:[-.,][\p{N}]+|-[\p{L}]+)*/gu)||[]
 const a=tokens(original),b=tokens(candidate)
 return a.length===b.length&&a.every((v,i)=>v===b[i])?candidate.trim():original
}
