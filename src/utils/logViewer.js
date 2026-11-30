// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises'
import {constants} from 'node:fs'
import path from 'node:path'
const MAX_BYTES=512*1024
const MAX_ROWS=500
export function redactLog(text,env=process.env){
 let s=String(text)
 for(const [k,v] of Object.entries(env)){
  if(!/(?:PASS|SECRET|TOKEN|API_KEY|PRIVATE_KEY|CREDENTIAL)/i.test(k)||typeof v!=='string'||v.length<3)continue
  for(const secret of new Set([v,encodeURIComponent(v)]))s=s.split(secret).join('[скрыто]')
 }
 return s.replace(/\b(https?:\/\/|mongodb(?:\+srv)?:\/\/)([^/\s@]+)@/gi,'$1[скрыто]@')
 .replace(/(authorization\s*[:=]\s*(?:Bearer|Basic)\s+)\S+/gi,'$1[скрыто]')
 .replace(/((?:password|passwd|client_secret|access_token|refresh_token|api[_-]?key|session_secret)\s*[:=]\s*)[^\s&,;]+/gi,'$1[скрыто]')
 .replace(/(\/guest\/)[A-Za-z0-9_-]{20,}/g,'$1[скрыто]')
 .replace(/\x1b\[[0-9;]*m/g,'').slice(0,4000)
}
export async function readRecentLogs({level='all',query='',limit=200,root=path.resolve('logs')}={}){
 const names=(await fs.readdir(root)).filter(n=>/^app(?:\d+)?\.log$/.test(n))
 const files=[]
 for(const name of names){try{const s=await fs.lstat(path.join(root,name));if(s.isFile())files.push({name,mtime:s.mtimeMs})}catch(e){if(e.code!=='ENOENT')throw e}}
 files.sort((a,b)=>b.mtime-a.mtime)
 const rows=[]
 let remaining=MAX_BYTES
 for(const {name} of files.slice(0,5)){
  if(!remaining)break
  let h
  try{
   h=await fs.open(path.join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW)
   const s=await h.stat();if(!s.isFile())continue
   const count=Math.min(s.size,remaining),offset=s.size-count,b=Buffer.alloc(count)
   const {bytesRead}=await h.read(b,0,count,offset);remaining-=bytesRead
   const lines=b.subarray(0,bytesRead).toString('utf8').split(/\r?\n/)
   if(offset)lines.shift()
   for(const line of lines.reverse()){
    const m=line.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \[(error|warn|info|http|verbose|debug|silly)\]: (.*)$/)
    if(!m||level!=='all'&&m[2]!==level)continue
    const message=redactLog(m[3])
    if(query&&!message.toLowerCase().includes(query.toLowerCase()))continue
    rows.push({time:m[1],level:m[2],message})
    if(rows.length>=Math.min(MAX_ROWS,limit))return rows
   }
  }catch(e){if(!['ENOENT','ELOOP'].includes(e.code))throw e}finally{await h?.close()}
 }
 return rows
}
