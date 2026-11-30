// SPDX-License-Identifier: Apache-2.0
import {normalizeEmail} from './recordingAccess.js'
export const cleanMetadata=(v,max=250)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,max):''
export const validCallId=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,128}$/.test(v)
export const spaceId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)?v.toLowerCase():null
export function callMetadata(call){
 const out={}
 if(cleanMetadata(call?.name))out.callName=cleanMetadata(call.name)
 if(cleanMetadata(call?.ownerName))out.ownerName=cleanMetadata(call.ownerName)
 if(spaceId(call?.coSpace))out.coSpaceId=spaceId(call.coSpace)
 if(cleanMetadata(call?.callType,32))out.callType=cleanMetadata(call.callType,32)
 return out
}
export function mergeMetadata(cdr={},snapshot={},fallback='Конференция без названия'){
 const title=cleanMetadata(cdr.callName)||cleanMetadata(snapshot.name)||fallback
 const ownerEmail=normalizeEmail(snapshot.ownerEmail)
 return {name:title,ownerEmail,ownerName:cleanMetadata(cdr.ownerName)||cleanMetadata(snapshot.ownerName)||null,source:cleanMetadata(cdr.callName)?'cdr':cleanMetadata(snapshot.name)?'cms-api':'unknown',ownerSource:ownerEmail?'cms-api':'unknown'}
}
export function exactUserEmail(owner,user){
 const id=typeof owner==='string'?owner.trim().toLowerCase():''
 if(!id||!user)return null
 if(![user.userJid,user.email].some(v=>typeof v==='string'&&v.trim().toLowerCase()===id))return null
 return normalizeEmail(user.email)
}
