// Cisco CDR 3.11+ sections 4.3–4.5.
import {createHash} from 'node:crypto'
import {excludedParticipant} from './participantIdentity.js'
import {validId} from './cmsEventsProtocol.js'
const clean=v=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,250):''
export function normalizeLeg(record){
 if(!['callLegStart','callLegUpdate','callLegEnd'].includes(record.type)||!validId(record.callLeg?.id))return null
 const leg=record.callLeg
 if(typeof record.time!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(record.time))return null
 const at=new Date(record.time);if(!Number.isFinite(at.getTime()))return null
 const result={legId:leg.id,at,type:record.type}
 if(validId(leg.call))result.callId=leg.call
 if(leg.state==='connected')result.connected=true
 if(leg.recording===true||leg.recording==='true'||leg.streaming===true||leg.streaming==='true')result.service=true
 if(clean(leg.displayName))result.name=clean(leg.displayName)
 if(clean(leg.remoteParty||leg.remoteAddress))result.uri=clean(leg.remoteParty||leg.remoteAddress)
 return {_id:createHash('sha256').update(JSON.stringify(result)).digest('hex'),...result}
}
export function summarizeLegs(events,callIds,start,end){
 const groups=new Map()
 for(const e of events){const list=groups.get(e.legId)||[];list.push(e);groups.set(e.legId,list)}
 const out=[]
 for(const [legId,list] of groups){
  list.sort((a,b)=>new Date(a.at)-new Date(b.at))
  if(list.some(x=>x.service))continue
  let callId=null,connected=null,from=null,name='',uri='',seconds=0,seen=false
  const flush=at=>{
   if(connected!==null&&from!==null&&callIds.has(callId)){
    const a=Math.max(start,from,connected),b=Math.min(end,at)
    if(b>a){seconds+=(b-a)/1000;seen=true}
   }
   from=null
  }
  for(const e of list){
   const at=new Date(e.at).getTime()
   if(e.name)name=e.name;if(e.uri)uri=e.uri
   if(e.callId&&e.callId!==callId){flush(at);callId=e.callId;from=at}
   if(e.connected&&connected===null)connected=at
   if(e.type==='callLegEnd'){flush(at);connected=null}
  }
  if(from!==null&&connected!==null&&callIds.has(callId)&&Math.max(start,from,connected)<end)seen=true
  if(seen&&!excludedParticipant({name,uri}))out.push({legId,name:name||uri||'Неизвестный участник',...(uri?{uri}:{}),confirmedSeconds:seconds,open:connected!==null})
 }
 return out
}
