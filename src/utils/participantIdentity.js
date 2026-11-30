// SPDX-License-Identifier: Apache-2.0
export function participantAddress(value){
 if(typeof value!=='string')return ''
 const s=value.trim().replace(/^sips?:/i,'').replace(/^xmpp:/i,'').replace(/;[^@]*$/,'')
 return /^[^\s<>@/]+@[a-z0-9.-]+$/i.test(s)?s.toLowerCase():''
}
export function excludedParticipant(p,configured=process.env.CMS_EXCLUDED_PARTICIPANTS||''){
 const denied=new Set(configured.split(',').map(participantAddress).filter(Boolean))
 return [p?.uri,p?.name,typeof p?.participantId==='string'&&p.participantId.startsWith('uri:')?p.participantId.slice(4):''].some(v=>denied.has(participantAddress(v)))
}
export function identityKey(p){
 const address=participantAddress(p.uri)
 return address?'uri:'+address:p.participantId
}
