// Optional live CMS Events collector. No audio or credentials are logged.
import {WebSocket,getGlobalDispatcher} from 'undici'
import {mongoClient} from '../utils/db.js'
import logger from '../utils/logger.js'
import {summarizeLegs} from '../utils/cdrParticipants.js'
import {subscribeMessage,ackMessage,applyCallUpdates,applyRosterUpdates,rosterSnapshot,closedSample,chooseRosters,validId} from '../utils/cmsEventsProtocol.js'
const enabled=process.env.CMS_EVENTS_ENABLED==='true'
const nodes=[]
let selected=new Map(),activeIds=new Set(),serial=Promise.resolve(),started=false
const db=()=>mongoClient.db()
const calls=()=>db().collection('cms_call_map')
const samples=()=>db().collection('cms_roster_samples')
export function eventsStatus(){return {enabled,nodes:nodes.map(n=>({host:n.base.host,online:n.online,subscriptions:n.rosters.size,lastMessage:n.lastMessage,error:n.error,rosterMessages:n.rosterMessages,invalidRoster:n.invalidRoster,lastRosterShape:n.lastRosterShape||''}))}}
function enqueue(fn){serial=serial.then(fn).catch(e=>logger.error('CMS Events operation failed: '+(e.code||e.name||'Error')));return serial}
function send(n,obj){if(n.ws?.readyState!==WebSocket.OPEN)throw Error('Socket not open');n.ws.send(JSON.stringify(obj))}
function reset(n,reason){
 n.error=reason;n.online=false;n.calls.clear();n.rosters.clear();n.pending=null;n.dirty=false
 const ws=n.ws;n.ws=null
 if(ws)try{ws.close()}catch{}
}
function request(n,heartbeat=false){
 if(!n.online)return
 if(n.pending){n.dirty=true;return}
 const id=++n.messageId
 send(n,subscribeMessage(id,[...n.rosters.values()]))
 n.pending={id,at:Date.now(),heartbeat}
 n.dirty=false
}
async function checkpoint(n,r,at){
 if(!r.active)return
 const sample=closedSample(r.previous,at)
 if(sample)await samples().insertOne({...sample,callKey:r.key,callId:r.call,created:new Date()})
 r.previous={...rosterSnapshot(r.people,n.calls.get(r.call)?.count),at}
}
function reconcile(){
 const next=chooseRosters(nodes,selected,activeIds,Date.now())
 for(const n of nodes){
  if(!n.online)continue
  let changed=false
  for(const [index,r] of n.rosters){
   const c=next.get(r.key)
   if(c?.node!==n||c.call!==r.call){n.rosters.delete(index);changed=true}
  }
  for(const c of next.values()){
   if(c.node!==n||[...n.rosters.values()].some(r=>r.key===c.key&&r.call===c.call))continue
   const index=++n.index
   n.rosters.set(index,{index,call:c.call,key:c.key,people:new Map(),active:false,previous:null})
   changed=true
  }
  if(changed)request(n)
 }
 selected=next
}
async function message(n,ws,raw,at){
 if(n.ws!==ws||!n.online)return
 if(typeof raw!=='string'||raw.length>2_000_000)throw Error('Invalid message')
 const data=JSON.parse(raw);n.lastMessage=new Date(at)
 if(data.type==='messageAck'){
  const a=data.messageAck
  if(!n.pending||a?.messageId!==n.pending.id)return
  if(a.status!=='success')throw Error('Subscription rejected')
  const heartbeat=n.pending.heartbeat
  n.pending=null
  // Repeated identical subscriptions serve as application-level liveness checks.
  // Never send WebSocket ping: CMS explicitly does not support ping/pong.
  if(heartbeat&&!n.dirty)for(const r of n.rosters.values())await checkpoint(n,r,at)
  if(n.dirty)request(n)
  return
 }
 const m=data.message
 if(data.type!=='message'||!Number.isSafeInteger(m?.messageId))throw Error('Invalid envelope')
 if(m.type==='subscriptionUpdate'){
  if(!Array.isArray(m.subscriptions))throw Error('Invalid subscription status')
  for(const s of m.subscriptions){
   if(s.index===1){if(s.state==='deactivated')throw Error('Calls subscription lost');continue}
   const r=n.rosters.get(s.index)
   if(!r)continue
   if(s.state==='active'){if(!r.active){r.active=true;r.people.clear();r.previous=null}}
   else if(s.state==='deactivated'){n.blocked.set(r.call,Date.now()+15000);n.rosters.delete(s.index);n.dirty=true}
   else {r.active=false;r.previous=null;r.people.clear()}
  }
 }else if(m.subscriptionIndex===1&&m.type==='callListUpdate'){
  // Close the previous sample before applying a change in participant count.
  const changedCalls=new Set((m.updates||[]).map(u=>u.call))
  for(const r of n.rosters.values())if(changedCalls.has(r.call))await checkpoint(n,r,at)
  n.calls=applyCallUpdates(n.calls,m.updates)
  for(const c of n.calls.values()){
   if(c.correlator)await calls().updateOne({_id:c.call},{$set:{callKey:c.correlator,updated:new Date()}},{upsert:true})
  }
  for(const r of n.rosters.values())if(changedCalls.has(r.call))r.previous={...rosterSnapshot(r.people,n.calls.get(r.call)?.count),at}
 }else if(n.rosters.has(m.subscriptionIndex)){
  const r=n.rosters.get(m.subscriptionIndex)
  if(r.active){
   try{
    const next=applyRosterUpdates(r.people,m.updates)
    await checkpoint(n,r,at)
    r.people=next;r.previous={...rosterSnapshot(next,n.calls.get(r.call)?.count),at}
    n.rosterMessages++
   }catch(e){n.invalidRoster++;n.error='Unknown roster payload; check CMS version';r.previous=null;r.people.clear();n.blocked.set(r.call,Date.now()+15000);n.rosters.delete(r.index);n.dirty=true;n.lastRosterShape=JSON.stringify({type:typeof m.type==='string'?m.type.replace(/[^A-Za-z0-9_-]/g,'').slice(0,60):'',keys:Object.keys(m.updates?.[0]||{}).filter(k=>/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)).slice(0,20)})}
  }
 }
 // ACK only after persistence. A rejected/unknown roster is dropped and re-subscribed.
 send(n,ackMessage(m.messageId))
 reconcile()
 if(n.dirty&&!n.pending)request(n)
}
async function connect(n){
 if(n.connecting||n.ws)return
 n.connecting=true
 try{
  const origin=n.base.origin
  const auth='Basic '+Buffer.from(process.env.CMS_ADMIN+':'+process.env.CMS_ADMIN_PASS).toString('base64')
  const response=await fetch(new URL('/api/v1/authTokens',n.base),{method:'POST',headers:{Authorization:auth,Origin:origin},body:'',redirect:'error',signal:AbortSignal.timeout(8000)})
  const token=response.headers.get('x-cisco-cms-auth-token')
  await response.body?.cancel()
  if(!response.ok||!token)throw Error('Auth token rejected')
  const url=new URL('/events/v1',n.base);url.protocol='wss:';url.searchParams.set('authToken',token)
  const ws=new WebSocket(url,{dispatcher:getGlobalDispatcher(),headers:{Origin:origin}})
  n.ws=ws;n.openedAt=Date.now()
  ws.addEventListener('open',()=>void enqueue(async()=>{if(n.ws!==ws)return;n.online=true;n.error='';n.calls.clear();n.rosters.clear();n.pending=null;n.messageId=0;n.index=1;n.lastMessage=null;request(n)}))
  ws.addEventListener('message',e=>{const at=Date.now();void enqueue(async()=>{try{await message(n,ws,e.data,at)}catch{if(n.ws===ws){reset(n,'Protocol or storage error');reconcile()}}})})
  const lost=()=>void enqueue(async()=>{if(n.ws===ws){reset(n,'Connection lost');reconcile()}})
  ws.addEventListener('close',lost);ws.addEventListener('error',lost)
 }catch{n.error='Authentication or TLS connection failed'}finally{n.connecting=false}
}
export async function startCmsEvents(){
 if(!enabled||started)return
 const hosts=(process.env.CMS_EVENTS_NODES||'').split(',').map(s=>s.trim()).filter(Boolean)
 if(!hosts.length){logger.warn('CMS Events enabled without CMS_EVENTS_NODES');return}
 for(const h of new Set(hosts)){
  const base=new URL(h)
  if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('CMS_EVENTS_NODES requires HTTPS origins')
  if(!nodes.some(n=>n.base.origin===base.origin))nodes.push({base,online:false,calls:new Map(),rosters:new Map(),blocked:new Map(),rosterMessages:0,invalidRoster:0,error:'Not connected'})
 }
 await samples().createIndex({callKey:1,from:1,to:1})
 await samples().createIndex({created:1},{expireAfterSeconds:30*86400})
 await calls().createIndex({updated:1},{expireAfterSeconds:30*86400})
 await calls().createIndex({callKey:1})
 await db().collection('cms_cdr_legs').createIndex({callId:1,at:1})
 await db().collection('cms_cdr_legs').createIndex({legId:1,at:1})
 await db().collection('cms_cdr_legs').createIndex({created:1},{expireAfterSeconds:30*86400})
 started=true
 const tick=()=>void enqueue(async()=>{
  const now=Date.now()
  activeIds=new Set((await db().collection('recording_events').find({status:'active',ended:{$exists:false},callId:{$type:'string'}},{projection:{callId:1}}).toArray()).map(r=>r.callId))
  for(const n of nodes){
   for(const [call,until] of n.blocked)if(until<=now)n.blocked.delete(call)
   if(n.ws&&(!n.online&&now-n.openedAt>15000||n.pending&&now-n.pending.at>15000))reset(n,'Subscription timeout')
   if(!n.ws)void connect(n)
  }
  reconcile()
  for(const n of nodes)if(n.online&&!n.pending)request(n,true)
 })
 tick();setInterval(tick,10000)
}
export async function collectRecordingTimeline(job){
 if(!enabled||!validId(job.callId))return {intervals:[],participants:[],observedSeconds:0}
 const start=job.started?.getTime(),end=job.ended?.getTime()
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||job.recordingClock!=='cdr'||job.recordingEndClock!=='cdr')return {intervals:[],participants:[],observedSeconds:0}
 const mapping=await calls().findOne({_id:job.callId})
 const offset=Number(process.env.CMS_EVENTS_OFFSET_MS||0)
 if(!Number.isFinite(offset)||Math.abs(offset)>60000)throw Error('Invalid CMS_EVENTS_OFFSET_MS')
 const rows=await samples().find({callKey:{$in:[...new Set([job.callId,mapping?.callKey].filter(Boolean))]},from:{$lt:new Date(end-offset)},to:{$gt:new Date(start-offset)}}).sort({from:1}).limit(10001).toArray()
 if(rows.length>10000)throw Error('Recording timeline exceeds limit')
 const {normalizeSamples}=await import('../utils/speakerTimeline.js')
 return normalizeSamples(rows,start,end,offset)
}

export async function collectCdrParticipants(job){
 if(!enabled||!validId(job.callId)||job.recordingClock!=='cdr'||job.recordingEndClock!=='cdr')return []
 const start=job.started.getTime(),end=job.ended.getTime()
 const mapping=await calls().findOne({_id:job.callId})
 const aliases=mapping?.callKey?await calls().find({callKey:mapping.callKey},{projection:{_id:1}}).limit(1000).toArray():[]
 const ids=[...new Set([job.callId,...aliases.map(x=>x._id)])]
 const legs=db().collection('cms_cdr_legs')
 const linked=await legs.find({callId:{$in:ids},at:{$lte:job.ended}},{projection:{legId:1}}).limit(10001).toArray()
 if(linked.length>10000)return []
 const all=await legs.find({legId:{$in:[...new Set(linked.map(x=>x.legId))]}}).sort({at:1}).limit(20001).toArray()
 if(all.length>20000)return []
 return summarizeLegs(all,new Set(ids),start,end)
}
