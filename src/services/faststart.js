import logger from '../utils/logger.js'
// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {inspectMp4} from '../utils/mp4Layout.js'
const GiB=1024**3,MiB=1024**2
const root=process.env.FASTSTART_DIR||'/app/optimized'
const enabled=()=>process.env.FASTSTART_ENABLED==='true'
const positive=(v,fallback,max)=>{const n=Number(v);return Number.isFinite(n)&&n>0&&n<=max?n:fallback}
const maxBytes=positive(process.env.FASTSTART_CACHE_MAX_GB,30,10000)*GiB
const minFree=positive(process.env.FASTSTART_MIN_FREE_GB,20,10000)*GiB
const managed=/^(?:v2-)?[a-f0-9]{64}\.mp4$/
const temporary=/^v2-[a-f0-9]{64}\.[a-f0-9-]{36}\.tmp\.mp4$/
const pending=new Map(),leases=new Map(),recent=new Map(),decisions=new Map()
const grace=5*60_000
let active=null,serial=Promise.resolve(),initialized=false
const counters={prepared:0,failed:0,skipped:0,evicted:0,hits:0,misses:0}
const safeCode=e=>String(e?.code||e?.name||'Error').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40)
const lock=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p}
const keyFor=(file,stat)=>'v2-'+createHash('sha256').update(JSON.stringify([file,stat.size,stat.mtimeMs])).digest('hex')
const targetFor=key=>path.join(root,key+'.mp4')
const variantFor=(key,s)=>key+'.'+createHash('sha256').update(JSON.stringify([s.size,s.mtimeMs,s.ino,s.ctimeMs])).digest('hex').slice(0,24)
async function init(){
 if(initialized)return
 await fs.mkdir(root,{recursive:true})
 // Only remove abandoned files created by this implementation.
 for(const n of await fs.readdir(root))if(temporary.test(n)){const p=path.join(root,n);if((await fs.lstat(p)).isFile())await fs.unlink(p)}
 initialized=true
}
async function scan(){
 const rows=[]
 for(const n of await fs.readdir(root)){
  if(!managed.test(n))continue
  const p=path.join(root,n)
  try{const s=await fs.lstat(p);if(s.isFile())rows.push({p,size:s.size,at:Math.max(s.mtimeMs,s.atimeMs,recent.get(p)||0)})}catch(e){if(e.code!=='ENOENT')throw e}
 }
 return rows.sort((a,b)=>a.at-b.at)
}
async function freeBytes(){const s=await fs.statfs(root);return s.bavail*s.bsize}
function touch(p){recent.delete(p);recent.set(p,Date.now());for(const [k,t] of recent){if(Date.now()-t<grace||leases.has(k))continue;recent.delete(k)}}
function pinned(p){return (leases.get(p)||0)>0||Date.now()-(recent.get(p)||0)<grace}
async function remove(row){await fs.unlink(row.p);recent.delete(row.p);counters.evicted++}
async function makeRoom(reserve){
 const rows=await scan();let used=rows.reduce((n,r)=>n+r.size,0),free=await freeBytes()
 for(const row of rows){
  if(used+reserve<=maxBytes&&free>=minFree+reserve)break
  if(pinned(row.p))continue
  await remove(row);used-=row.size;free=await freeBytes()
 }
 return used+reserve<=maxBytes&&free>=minFree+reserve
}
async function cached(key){
 const p=targetFor(key)
 try{const s=await fs.lstat(p);return s.isFile()&&s.size>0?p:null}catch(e){if(e.code==='ENOENT')return null;throw e}
}
function remember(key,state,ttl){decisions.delete(key);decisions.set(key,{state,until:Date.now()+ttl});while(decisions.size>4096)decisions.delete(decisions.keys().next().value)}
function decision(key){const v=decisions.get(key);if(!v)return null;if(v.until<Date.now()){decisions.delete(key);return null}return v.state}
async function enqueue(file,stat,key){
 if(await cached(key)||active===key||pending.has(key)||decision(key)||pending.size>=128)return
 pending.set(key,{file,stat,key})
}
// Single worker to limit NFS and local disk pressure. FFmpeg never writes to the original.
async function remux(job,tmp,reserve){
 await new Promise((ok,fail)=>{
  const child=spawn('ffmpeg',['-nostdin','-v','error','-i',job.file,'-map','0:v?','-map','0:a?','-c','copy','-movflags','+faststart',tmp],{stdio:'ignore'})
  let reason=null,checking=false
  const stop=why=>{reason=why;child.kill('SIGKILL')}
  const timeout=setTimeout(()=>stop('timeout'),30*60_000)
  const monitor=setInterval(async()=>{
   if(checking)return;checking=true
   try{const s=await fs.stat(tmp).catch(e=>{if(e.code==='ENOENT')return {size:0};throw e});if(s.size>reserve||await freeBytes()<minFree)stop('disk limit')}
   catch{stop('disk check failed')}finally{checking=false}
  },250)
  const done=err=>{clearTimeout(timeout);clearInterval(monitor);err?fail(err):ok()}
  child.once('error',done)
  child.once('close',code=>done(code===0&&!reason?null:Error('Remux '+(reason||'failed'))))
 })
}
async function run(job){
 let tmp
 try{
  const current=await fs.stat(job.file)
  if(keyFor(job.file,current)!==job.key)throw Error('Source changed')
  const layout=await inspectMp4(job.file)
  if(layout.kind==='faststart'){remember(job.key,'original-ready',24*3600_000);counters.skipped++;return}
  if(!['fragmented','late-moov'].includes(layout.kind)){remember(job.key,'unsupported',3600_000);counters.skipped++;return}
  const reserve=Math.ceil(current.size*1.25+64*MiB)
  if(reserve>maxBytes||!await lock(()=>makeRoom(reserve))){remember(job.key,'capacity',60_000);counters.skipped++;return}
  tmp=path.join(root,job.key+'.'+randomUUID()+'.tmp.mp4')
  await remux(job,tmp,reserve)
  const output=await fs.stat(tmp)
  if(!output.size||output.size>reserve||(await inspectMp4(tmp)).kind!=='faststart')throw Error('Invalid remux output')
  if(keyFor(job.file,await fs.stat(job.file))!==job.key)throw Error('Source changed')
  await lock(async()=>{
   // Temporary output already consumes disk; account for it only in the cache cap.
   const rows=await scan();const used=rows.reduce((n,r)=>n+r.size,0)
   if(used+output.size>maxBytes||await freeBytes()<minFree)throw Error('Cache limit')
   const dest=targetFor(job.key);await fs.rename(tmp,dest);counters.prepared++
  })
 }catch(e){counters.failed++;remember(job.key,'failed',60_000);logger.warn('Media optimization failed: '+safeCode(e))}
 finally{if(tmp)await fs.rm(tmp,{force:true}).catch(()=>{})}
}
function kick(){
 if(!enabled()||active||!pending.size)return
 const [key,job]=pending.entries().next().value
 pending.delete(key);active=key
 void run(job).finally(()=>{active=null;kick()})
}
// Source is a validated absolute recording path from resolveMedia.
export async function queueOptimization(file){
 if(!enabled())return
 try{
  const s=await fs.stat(file),key=keyFor(file,s)
  await lock(async()=>{await init();await enqueue(file,s,key)})
  kick()
 }catch(e){logger.warn('Media queue unavailable: '+safeCode(e))}
}
export async function playbackVariant(file){
 if(!enabled())return {state:'disabled',key:null}
 try{
  const s=await fs.stat(file),key=keyFor(file,s)
  const result=await lock(async()=>{
   await init()
   const p=await cached(key)
   if(p){touch(p);return {state:'ready',key:variantFor(key,await fs.stat(p))}}
   await enqueue(file,s,key)
   return {state:active===key?'processing':pending.has(key)?'queued':decision(key)||'original',key:null}
  })
  kick();return result
 }catch{return {state:'unavailable',key:null}}
}
// Explicit variant keeps all HTTP ranges on the same representation. Never
// silently return original bytes for an optimized URL after cache eviction.
export async function acquireVariant(file,variant){
 if(!enabled()||typeof variant!=='string'||!/^v2-[a-f0-9]{64}\.[a-f0-9]{24}$/.test(variant))return null
 const key=variant.split('.')[0],s=await fs.stat(file)
 if(key!==keyFor(file,s))return null
 return lock(async()=>{
  await init()
  const p=await cached(key)
  if(!p){counters.misses++;await enqueue(file,s,key);kick();return null}
  if(variant!==variantFor(key,await fs.stat(p)))return null
  counters.hits++;touch(p);leases.set(p,(leases.get(p)||0)+1)
  let released=false
  return {file:p,release(){if(released)return;released=true;const n=(leases.get(p)||1)-1;if(n)leases.set(p,n);else leases.delete(p);touch(p)}}
 })
}
export async function cacheStatus(){
 return lock(async()=>{
  try{
   await init();const rows=await scan()
   return {enabled:enabled(),maxBytes,minFree,usedBytes:rows.reduce((n,r)=>n+r.size,0),freeBytes:await freeBytes(),files:rows.length,pinned:rows.filter(r=>pinned(r.p)).length,queued:pending.size,active:active?1:0,...counters}
  }catch{return {enabled:enabled(),maxBytes,minFree,error:true,...counters}}
 })
}
export async function clearCache(){
 return lock(async()=>{
  await init();let removed=0,skipped=0
  for(const row of await scan()){if(pinned(row.p)){skipped++;continue}await remove(row);removed++}
  return {removed,skipped}
 })
}

export function startMediaMaintenance(){
 if(!enabled())return
 const tick=()=>{if(active)return;void lock(async()=>{if(active)return;await init();await makeRoom(0)}).catch(e=>logger.warn('Media cache maintenance: '+safeCode(e)))}
 tick();setInterval(tick,60000).unref()
}

export async function purgeRecordingCache(file,stat){
 const key=keyFor(file,stat),legacy=createHash('sha256').update(file+':'+stat.size+':'+stat.mtimeMs).digest('hex')
 return lock(async()=>{
  if(active===key||leases.has(targetFor(key)))return false
  pending.delete(key)
  await init()
  for(const k of [key,legacy]){
   const p=targetFor(k)
   try{const s=await fs.lstat(p);if(s.isFile())await remove({p,size:s.size})}catch(e){if(e.code!=='ENOENT')throw e}
  }
  decisions.delete(key);return true
 })
}
