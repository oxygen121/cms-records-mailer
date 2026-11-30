/**
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 */
import 'dotenv/config'
import {XMLParser} from 'fast-xml-parser'
import {lookup} from 'node:dns/promises'
import {isMongoAlive} from '../utils/db.js'
import {buildTopology,configuredOrigins,staleTopology} from '../utils/cmsTopology.js'
import logger from '../utils/logger.js'
const parser=new XMLParser({ignoreAttributes:false,attributeNamePrefix:'',parseTagValue:false})
const auth='Basic '+Buffer.from(process.env.CMS_ADMIN+':'+process.env.CMS_ADMIN_PASS).toString('base64')
const origins=configuredOrigins(process.env)
export let cmsServers=[]
const array=x=>[x].flat().filter(Boolean)
async function api(origin,endpoint){
 if(!origins.includes(origin))throw Error('Unapproved CMS API origin')
 const r=await fetch(origin+'/api/v1/'+endpoint,{headers:{Authorization:auth},redirect:'error',signal:AbortSignal.timeout(5000)})
 if(!r.ok){await r.body?.cancel();throw Error('HTTP '+r.status)}
 return parser.parse(await r.text())
}
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id)
async function resolve(host){
 let timer
 try{return await Promise.race([lookup(host,{all:true}).then(a=>a.map(x=>x.address)),new Promise(resolve=>{timer=setTimeout(()=>resolve([]),2000);timer.unref()})])}catch{return []}finally{clearTimeout(timer)}
}
async function probe(origin){
 try{const s=(await api(origin,'system/status')).status
  return s?.hostId&&s?.softwareVersion?{status:'online',version:String(s.softwareVersion)}:{status:'unknown'}
 }catch{return {status:'unknown'}}
}
let busy=false
export async function startHealthCheck(io){
 const update=async()=>{
  if(busy)return
  busy=true
  try{
   const probes=Object.fromEntries(await Promise.all(origins.map(async o=>[o,await probe(o)])))
   const ordered=[...origins].sort((a,b)=>Number(probes[b].status==='online')-Number(probes[a].status==='online'))
   let lists=null,seed
   for(const o of ordered){
    const result=await Promise.allSettled(['system/database','webBridges','callBridges'].map(p=>api(o,p)))
    if(result.every(r=>r.status==='fulfilled')){lists=result.map(r=>r.value);seed=o;break}
   }
   if(!lists){
    const old=cmsServers.filter(n=>!n.isMongoElement)
    cmsServers=old.length?staleTopology(old):await buildTopology({origins,probes,resolve})
    logger.warn('[CMS Health] Не удалось получить полную топологию CMS; статусы не подтверждены')
   }else{
    const [d,w,c]=lists
    const db=array(d.database?.cluster?.node)
    const wb=await Promise.all(array(w.webBridges?.webBridge).filter(x=>validId(x.id)).slice(0,128).map(async x=>{
     let status='unknown'
     try{const s=(await api(seed,'webBridges/'+encodeURIComponent(x.id)+'/status')).webBridge?.status
      status=s==='success'?'online':typeof s==='string'&&s?'offline':'unknown'
     }catch{}
     return {name:x.name||'Web Bridge',address:x.url||'',status}
    }))
    const cb=await Promise.all(array(c.callBridges?.callBridge).filter(x=>validId(x.id)).slice(0,128).map(async x=>{
     let address=x.address||'',name=x.name||'Call Bridge'
     try{const v=(await api(seed,'callBridges/'+encodeURIComponent(x.id))).callBridge;address=v?.address||address;name=v?.name||name}catch{}
     return {name,address,status:'unknown'}
    }))
    cmsServers=await buildTopology({origins,db,wb,cb,probes,resolve})
   }
  }catch(e){cmsServers=staleTopology(cmsServers);logger.warn('[CMS Health] '+e.name)}
  finally{
   const mongo=await isMongoAlive().catch(()=>false)
   cmsServers=[...cmsServers.filter(n=>!n.isMongoElement),{id:'infra-mongodb-local',name:'MongoDB',isMongoElement:true,status:mongo?'online':'offline'}]
   io?.emit('update_servers',cmsServers);busy=false
  }
 }
 void update()
 setInterval(()=>void update(),30000).unref()
}
