/**
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 */
import {getConferenceDetails,getUserDetails} from '../services/cmsApi.js'
import {mergeMetadata} from './conferenceMetadata.js'
import {normalizeEmail} from './recordingAccess.js'
export function getAdminEmails(){return [...new Set((process.env.SMTP_ADMINS||'').split(',').map(normalizeEmail).filter(Boolean))]}
export async function captureConference(id){
 const data=await getConferenceDetails(id)
 const user=data.owner?await getUserDetails(data.owner):null
 return {name:data.name||null,ownerEmail:user?.email||null,ownerName:user?.displayName||data.ownerName||null,available:data.available,capturedAt:new Date()}
}
export async function resolveRecordingRecipient(coSpaceId,{cdr={},snapshot=null}={}){
 let captured=snapshot
 if(!captured?.available||!captured.ownerEmail){
  const fresh=await captureConference(coSpaceId)
  if(fresh.available)captured={...fresh,name:fresh.name||captured?.name,ownerEmail:fresh.ownerEmail||captured?.ownerEmail,ownerName:fresh.ownerName||captured?.ownerName}
  else captured=captured||fresh
 }
 const metadata=mergeMetadata(cdr,captured||{})
 const recipient=metadata.ownerEmail||getAdminEmails()
 return {confName:metadata.name,recipient,userName:metadata.ownerName||'Коллега',ownerMissing:!metadata.ownerEmail,metadata,snapshot:captured}
}
