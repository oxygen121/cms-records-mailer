import {excludedParticipant,identityKey} from './participantIdentity.js'
// Cisco CMS Events Guide 3.12, sections 2–6.
export const validId=v=>typeof v==='string'&&/^[A-Za-z0-9-]{1,128}$/.test(v)
const clean=v=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,250):''
export function subscribeMessage(messageId,rosters){
 return {type:'message',message:{messageId,type:'subscribeRequest',subscriptions:[
 {index:1,type:'calls',elements:['callCorrelator','recording','participants']},
 ...rosters.map(r=>({index:r.index,type:'callRoster',call:r.call,elements:['name','uri','state','activeSpeaker','audioMuted']}))
 ]}}
}
export const ackMessage=messageId=>({type:'messageAck',messageAck:{messageId,status:'success'}})
export function applyCallUpdates(previous,updates){
 if(!Array.isArray(updates))throw Error('Invalid call updates')
 const next=new Map(previous)
 for(const u of updates){
  if(!validId(u.call)||!['add','update','remove'].includes(u.updateType))throw Error('Unrecognized call update')
  if(u.updateType==='remove'){next.delete(u.call);continue}
  if(u.updateType==='update'&&!next.has(u.call))throw Error('Missing call add')
  const old=next.get(u.call)||{}
  next.set(u.call,{...old,call:u.call,...(validId(u.callCorrelator)?{correlator:u.callCorrelator}:{}),...(typeof u.recording==='string'?{recording:u.recording}:{}),...(Number.isInteger(u.participants)&&u.participants>=0?{count:u.participants}:{})})
 }
 return next
}
export function applyRosterUpdates(previous,updates){
 if(!Array.isArray(updates))throw Error('Missing roster updates')
 const next=new Map(previous)
 for(const u of updates){
  // Cisco guide describes the resource fields, but not a full roster payload.
  // Accept explicit participant identifiers only; never infer identity from display name.
  const id=u.participant??u.participantId
  if(!validId(id)||!['add','update','remove'].includes(u.updateType))throw Error('Unrecognized roster update format')
  if(u.updateType==='remove'){next.delete(id);continue}
  if(u.updateType==='update'&&!next.has(id))throw Error('Missing participant add')
  const p={...(next.get(id)||{}),participantId:id}
  for(const field of ['name','uri','state'])if(Object.hasOwn(u,field))p[field]=clean(u[field])
  for(const field of ['activeSpeaker','audioMuted'])if(Object.hasOwn(u,field))p[field]=typeof u[field]==='boolean'?u[field]:null
  next.set(id,p)
 }
 return next
}
export function rosterSnapshot(roster,count){
 const list=[...roster.values()]
 // Incomplete initial snapshots and unknown activeSpeaker flags cannot establish a speaker.
 const complete=Number.isInteger(count)&&count===list.length&&list.every(p=>['connected','initial','ringing','onHold'].includes(p.state)&&(excludedParticipant(p)||p.state!=='connected'||typeof p.activeSpeaker==='boolean'))
 const participants=list.filter(p=>p.state==='connected').map(p=>({participantId:p.participantId,name:p.name||p.uri||'Неизвестный участник',...(p.uri?{uri:p.uri}:{})}))
 const active=list.filter(p=>p.activeSpeaker===true&&!excludedParticipant(p))
 const identities=new Set(active.map(identityKey))
 const p=complete&&identities.size===1&&active.every(x=>x.state==='connected')?active.find(x=>x.name||x.uri):null
 // activeSpeaker is the CMS observation. audioMuted describes a mute direction, not speech activity.
 const speaker=p?{participantId:p.participantId,name:p.name||p.uri,...(p.uri?{uri:p.uri}:{})}:null
 const speakerState=!complete?'unresolved':identities.size>1?'conflict':speaker?'single':active.length?'unresolved':'none'
 return {complete,participants,speaker,speakerState}
}
export function closedSample(previous,until,maxGap=20000){
 if(!previous||!Number.isFinite(until)||until<=previous.at||until-previous.at>maxGap)return null
 return {from:new Date(previous.at),to:new Date(until),participants:previous.complete?previous.participants:[],speaker:previous.complete?previous.speaker:null,complete:previous.complete,speakerState:previous.complete?previous.speakerState:'unresolved'}
}
export function chooseRosters(nodes,existing,activeIds,now){
 const candidates=new Map()
 for(const n of nodes){
  if(!n.online)continue
  for(const c of n.calls.values()){
   const key=c.correlator||c.call
   const list=candidates.get(key)||[]
   list.push({node:n,call:c.call,key,recording:c.recording,correlator:c.correlator})
   candidates.set(key,list)
  }
 }
 const result=new Map(),used=new Map()
 for(const [key,list] of candidates){
  if(!list.some(c=>c.recording==='active'||activeIds.has(c.call)))continue
  const ordered=list.filter(c=>(c.node.blocked.get(c.call)||0)<=now)
  const old=existing.get(key)
  ordered.sort((a,b)=>Number(b.node===old?.node&&b.call===old?.call)-Number(a.node===old?.node&&a.call===old?.call))
  const c=ordered.find(v=>(used.get(v.node)||0)<99)
  if(c){result.set(key,c);used.set(c.node,(used.get(c.node)||0)+1)}
 }
 return result
}
