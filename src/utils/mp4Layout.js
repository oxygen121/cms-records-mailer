// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises'
// Read ISO BMFF box headers only, never scan media payloads.
export async function inspectMp4(file){
 const h=await fs.open(file,'r')
 try{
  const {size}=await h.stat()
  async function box(pos,limit){
   const b=Buffer.alloc(16)
   if(limit-pos<8||(await h.read(b,0,8,pos)).bytesRead!==8)throw Error('Truncated MP4 header')
   let n=b.readUInt32BE(0),header=8
   const type=b.toString('ascii',4,8)
   if(n===1){if(limit-pos<16||(await h.read(b,8,8,pos+8)).bytesRead!==8)throw Error('Truncated MP4 size');n=Number(b.readBigUInt64BE(8));header=16}
   else if(n===0)n=limit-pos
   if(!Number.isSafeInteger(n)||n<header||n>limit-pos)throw Error('Invalid MP4 box')
   return {type,next:pos+n,header}
  }
  let moov=false,media=false
  for(let pos=0,count=0;pos<size&&count<4096;count++){
   const b=await box(pos,size)
   if(b.type==='moof')return {kind:'fragmented'}
   if(b.type==='moov'){
    moov=true
    for(let sub=pos+b.header,n=0;sub<b.next; n++){
     if(n>=4096)throw Error('Too many MP4 metadata boxes')
     const c=await box(sub,b.next)
     if(c.type==='mvex')return {kind:'fragmented'}
     sub=c.next
    }
    if(media)return {kind:'late-moov'}
   }
   if(b.type==='mdat'){media=true;if(moov)return {kind:'faststart'}}
   pos=b.next
  }
  return {kind:'unknown'}
 }finally{await h.close()}
}
