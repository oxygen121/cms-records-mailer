/**
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 */
import {getConferenceDetails,getUserDetails} from '../services/cmsApi.js'
import {mergeMetadata,spaceId} from './conferenceMetadata.js'
import {normalizeEmail} from './recordingAccess.js'
export function getAdminEmails(){return [...new Set((process.env.SMTP_ADMINS||'').split(',').map(normalizeEmail).filter(Boolean))]}
export async function captureConference(id,onSpace=async()=>{}){
 const data=await getConferenceDetails(id)
 const snapshot={spaceId:spaceId(id),name:data.name||null,ownerJid:data.owner||null,ownerEmail:null,ownerName:data.ownerName||null,available:data.available,capturedAt:new Date()}
 if(snapshot.available)await onSpace(snapshot)
 const user=snapshot.ownerJid?await getUserDetails(snapshot.ownerJid):null
 return {...snapshot,ownerEmail:user?.email||null,ownerName:user?.displayName||snapshot.ownerName}
}
export async function resolveRecordingRecipient(coSpaceId,{cdr={},snapshot=null}={}){
 let captured=snapshot?.spaceId===spaceId(coSpaceId)?snapshot:null
 if(captured?.available&&captured.ownerJid&&!captured.ownerEmail){
  const user=await getUserDetails(captured.ownerJid)
  if(user)captured={...captured,ownerEmail:user.email,ownerName:user.displayName||captured.ownerName}
 }
 if(!captured?.available){captured=await captureConference(coSpaceId)}
 const metadata=mergeMetadata(cdr,captured||{})
 const recipient=metadata.ownerEmail||getAdminEmails()
 return {confName:metadata.name,recipient,userName:metadata.ownerName||'Коллега',ownerMissing:!metadata.ownerEmail,metadata,snapshot:captured}
}
