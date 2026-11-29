import fs from 'node:fs/promises'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
const root=process.env.FASTSTART_DIR||'/app/optimized'
const active=new Set()
export async function optimizedMedia(file){
 if(process.env.FASTSTART_ENABLED!=='true')return file
 const stat=await fs.stat(file),key=createHash('sha256').update(file+':'+stat.size+':'+stat.mtimeMs).digest('hex')
 const target=path.join(root,key+'.mp4')
 try{if((await fs.stat(target)).size>0)return target}catch{}
 if(!active.has(key)&&active.size===0){
 active.add(key)
 void (async()=>{const tmp=path.join(root,key+'.'+randomUUID()+'.tmp.mp4');try{await fs.mkdir(root,{recursive:true});await new Promise((ok,fail)=>{const c=spawn('ffmpeg',['-nostdin','-v','error','-i',file,'-map','0:v?','-map','0:a?','-c','copy','-movflags','+faststart',tmp],{stdio:'ignore'});c.once('error',fail);c.once('close',code=>code===0?ok():fail(new Error('FastStart failed')))});await fs.rename(tmp,target)}catch(e){console.error('FastStart:',e.message)}finally{await fs.rm(tmp,{force:true}).catch(()=>{});active.delete(key)}})()
 }
 return file
}
