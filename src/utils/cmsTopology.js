// SPDX-License-Identifier: Apache-2.0
import {isIP} from 'node:net'
export function hostOf(value){
 if(typeof value!=='string'||!value.trim())return ''
 try{
  const s=value.trim(),u=new URL(s.includes('://')?s:'https://'+(isIP(s)===6?'['+s+']':s))
  if(u.username||u.password||!['https:','http:','c2w:'].includes(u.protocol))return ''
  return u.hostname.toLowerCase().replace(/^\[|\]$/g,'').replace(/\.$/,'')
 }catch{return ''}
}
export function httpsOrigin(value,port){
 try{
  const s=String(value||'').trim();if(!s)return null
  const u=new URL(s.includes('://')?s:'https://'+(isIP(s)===6?'['+s+']':s))
  if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return null
  if(port&&!u.port&&!/\]:\d+$|:\d+$/.test(s.replace(/\/$/,'')))u.port=String(port)
  return u.origin
 }catch{return null}
}
export function configuredOrigins(env){
 const seed=httpsOrigin(env.CMS_SEED_URL,Number(env.CMS_API_PORT)||445)
 const extra=env.CMS_HEALTH_NODES||(env.CMS_EVENTS_ENABLED==='true'?env.CMS_EVENTS_NODES:'')||''
 return [...new Set([seed,...extra.split(',').map(s=>httpsOrigin(s))].filter(Boolean))].slice(0,32)
}
export const tri=v=>v===true||v==='true'?'online':v===false||v==='false'?'offline':'unknown'
export function statusOf(states){
 if(states.length&&states.every(s=>s==='online'))return 'online'
 if(states.length&&states.every(s=>s==='offline'))return 'offline'
 if(states.some(s=>s==='offline'||s==='online'))return 'degraded'
 return 'unknown'
}
export async function buildTopology({origins=[],db=[],wb=[],cb=[],probes={},resolve=async()=>[]}) {
 const hosts=[...new Set([...origins.map(hostOf),...db.map(x=>hostOf(x.hostname)),...wb.map(x=>hostOf(x.address)),...cb.map(x=>hostOf(x.address))].filter(Boolean))]
 const ips=new Map(await Promise.all(hosts.slice(0,128).map(async h=>[h,new Set(isIP(h)?[h]:await Promise.resolve().then(()=>resolve(h)).catch(()=>[]))])))
 const nodes=[],unmatched=[]
 const matches=(h,n)=>[...n.hosts].some(v=>[...(ips.get(h)||[])].some(ip=>ips.get(v)?.has(ip)))
 const find=h=>{
  if(!h)return null
  const exact=nodes.filter(n=>n.hosts.has(h));if(exact.length===1)return exact[0];if(exact.length>1)return null
  const candidates=nodes.filter(n=>matches(h,n));return candidates.length===1?candidates[0]:null
 }
 const ambiguous=h=>!nodes.some(n=>n.hosts.has(h))&&nodes.filter(n=>matches(h,n)).length>1
 const make=h=>{const n={host:h,hosts:new Set([h]),origins:[],databases:[],callBridges:[],webBridges:[]};nodes.push(n);return n}
 // Explicit origins are independent anchors. Never collapse two configured hosts just because they share an IP.
 for(const origin of origins){const h=hostOf(origin);if(!h)continue;const n=nodes.find(n=>n.host===h)||make(h);n.origins.push(origin)}
 for(const d of db){
  const h=hostOf(d.hostname);if(!h||ambiguous(h)){unmatched.push({type:'DB',name:String(d.hostname||'База CMS'),status:tri(d.up)});continue}
  const n=find(h)||make(h);n.hosts.add(h);n.databases.push({name:'Database',address:h,status:tri(d.up),role:d.master===true||d.master==='true'?'Primary':d.master===false||d.master==='false'?'Replica':'—'})
 }
 for(const w of wb){
  const h=hostOf(w.address);if(!h||ambiguous(h)){unmatched.push({...w,type:'WB'});continue}
  const n=find(h)||make(h);n.hosts.add(h);n.webBridges.push(w)
 }
 for(const c of cb){
  const h=hostOf(c.address),n=find(h)
  if(!n){unmatched.push({...c,type:'CB',status:'unknown'});continue}
  n.hosts.add(h)
  // A configured address in the cluster is not a liveness check.
  // Probe only explicitly trusted origins, and only the same host and API port.
  const endpoint=httpsOrigin(c.address)
  const port=u=>new URL(u).port||'443'
  const candidates=endpoint?n.origins.filter(o=>port(o)===port(endpoint)):[]
  const exact=candidates.find(o=>o===endpoint)
  const probe=exact?probes[exact]:candidates.length===1?probes[candidates[0]]:null
  n.callBridges.push({...c,status:probe?.status||'unknown',source:probe?'API':'not-probed'})
 }
 const rows=nodes.map(n=>{
  const checks=n.origins.map(o=>probes[o]||{status:'unknown'})
  const api=statusOf(checks.map(c=>c.status))
  const states=[...n.databases,...n.webBridges,...n.callBridges].map(s=>s.status)
  if(checks.length)states.push(api)
  const short=isIP(n.host)?n.host:n.host.split('.')[0]
  return {id:'cms-'+n.host,name:short,host:n.host,url:n.host,status:statusOf(states),api,version:checks.find(c=>c.version)?.version||'',databases:n.databases,callBridges:n.callBridges,webBridges:n.webBridges}
 })
 const names=rows.map(n=>n.name)
 for(const n of rows)if(names.filter(x=>x===n.name).length>1)n.name=n.host
 rows.sort((a,b)=>Number(b.databases.some(d=>d.role==='Primary'))-Number(a.databases.some(d=>d.role==='Primary'))||a.name.localeCompare(b.name,undefined,{numeric:true}))
 if(unmatched.length)rows.push({id:'cms-unmatched',name:'Несопоставленные компоненты',unmatched:true,status:'unknown',components:unmatched})
 return rows
}
export function staleTopology(rows){
 return rows.filter(n=>!n.isMongoElement).map(n=>({...n,status:'unknown',api:'unknown',stale:true,databases:n.databases?.map(d=>({...d,status:'unknown'})),callBridges:n.callBridges?.map(d=>({...d,status:'unknown'})),webBridges:n.webBridges?.map(d=>({...d,status:'unknown'})),components:n.components?.map(d=>({...d,status:'unknown'}))}))
}
