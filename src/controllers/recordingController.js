import { getHistoryCollection, mongoClient } from '../utils/db.js'
import { logFileAccess, auditIdentity, logChange } from '../utils/auditRepository.js'
import { oidcEnabled } from '../services/oidc.js'
import { resolveMedia } from '../cdrProcessor.js'
import { authorized,normalizeEmail,escapeRegex } from '../utils/recordingAccess.js'
import {playbackVariant,acquireVariant} from '../services/faststart.js'
import {sendMedia} from '../utils/mediaTransfer.js'
import {excludedParticipant} from '../utils/participantIdentity.js'
import {formatTimecode} from '../utils/speakerTimeline.js'
import {participantLabels} from '../utils/speakerAttribution.js'
import { makeDocx } from '../utils/docxExport.js'
import {trackRecording} from '../utils/recordingUse.js'
import {renderMeetingMarkdown} from '../../public/js/meetingMarkdown.js'
import {recordingTranscript} from '../utils/recordingTranscript.js'
import {resolveRecordingRecipient} from '../utils/recipientResolver.js'
import {cleanMetadata} from '../utils/conferenceMetadata.js'
import {liveFilter,visibleFilter} from '../utils/retentionPolicy.js'
export {authorized}
const signedIn=req=>Boolean(req.session?.user||req.session?.isAdmin)
function requireLogin(req,res){if(signedIn(req))return true;res.redirect(oidcEnabled?'/auth/oidc?returnTo='+encodeURIComponent(req.originalUrl):'/login');return false}
async function entryFor(req,res){
 if(!requireLogin(req,res))return null
 const db=getHistoryCollection()
 if(!db){res.sendStatus(503);return null}
 if(!trackRecording(req.params.id,res)){if(!res.destroyed)res.sendStatus(409);return null}
 const entry=await db.findOne({id:req.params.id,...liveFilter})
 if(!entry||!authorized(entry,req.session)){res.sendStatus(404);return null}
 return entry
}
export async function recordingPage(req,res,next){
 if(req.query.download==='1')return serveRecording(req,res,next)
 const entry=await entryFor(req,res);if(!entry)return
 entry.participants=(entry.participants||[]).filter(p=>!excludedParticipant(p))
 entry.cdrParticipants=(entry.cdrParticipants||[]).filter(p=>!excludedParticipant(p))
 entry.transcript=recordingTranscript(entry)
 let playback={state:'unavailable',key:null}
 if(!entry.videoDeletedAt)try{playback=await playbackVariant(await resolveMedia(entry.coSpaceId,entry.fileName))}catch{}
 res.render('recording',{entry,playback,diarizationEnabled:process.env.PYANNOTE_ENABLED==='true',summaryHtml:renderMeetingMarkdown(entry.summary),formatTimecode,participantLabels:participantLabels(entry.participants,entry.speakerIntervals||[])})
}
export async function serveRecording(req,res,next){
 const started=performance.now()
 const entry=await entryFor(req,res);if(!entry)return
 if(entry.videoDeletedAt)return res.sendStatus(410)
 let file;try{file=await resolveMedia(entry.coSpaceId,entry.fileName)}catch{return res.sendStatus(404)}
 const download=req.query.download==='1'
 let lease=null
 if(!download&&req.query.variant!==undefined){
  lease=await acquireVariant(file,req.query.variant).catch(()=>null)
  if(!lease){res.set('Cache-Control','private, no-store');return res.status(410).send('Версия видео недоступна. Обновите страницу записи.')}
  file=lease.file
 }
 res.set('Cache-Control','private, no-store');res.type('video/mp4')
 if(download)res.attachment(entry.fileName)
 const range=req.headers.range||''
 if(!range||range.startsWith('bytes=0-'))await logFileAccess({coSpaceId:entry.coSpaceId,fileName:entry.fileName,confName:entry.name,ip:req.ip,action:download?'download':'view',...auditIdentity(req)})
 sendMedia(req,res,next,file,{source:lease?'optimized':'original',release:lease?.release,started})
}
export async function myRecordings(req,res){
 if(!requireLogin(req,res))return
 const db=getHistoryCollection();if(!db)return res.sendStatus(503)
 const filter={...visibleFilter,...(req.session.isAdmin?{}:{accessEmails:req.session.user.email})}
 const q=typeof req.query.q==='string'?req.query.q.trim().slice(0,100):''
 if(q)filter.name={$regex:escapeRegex(q),$options:'i'}
 const page=Math.max(1,Math.min(10000,parseInt(req.query.page,10)||1))
 const [entries,total]=await Promise.all([db.find(filter,{projection:{id:1,name:1,duration:1,time:1,aiStatus:1,fileSize:1,videoDeletedAt:1,hasSummary:{$and:[{$eq:[{$type:'$summary'},'string']},{$ne:['$summary','']},{$eq:[{$ifNull:['$aiDeletedAt',null]},null]}]}}}).sort({timestamp:-1}).skip((page-1)*24).limit(24).toArray(),db.countDocuments(filter)])
 res.render('my-recordings',{entries,total,page,q,pages:Math.max(1,Math.ceil(total/24))})
}
export async function exportRecording(req,res){
 const entry=await entryFor(req,res);if(!entry)return
 const kind=req.params.kind
 if(!['transcript.txt','transcript.docx','raw-transcript.txt','edited-transcript.txt','summary.txt','summary.docx'].includes(kind))return res.sendStatus(404)
 const text=kind==='edited-transcript.txt'?entry.editedTranscript:kind==='raw-transcript.txt'?entry.rawTranscript:kind.startsWith('transcript.')?recordingTranscript(entry):entry.summary
 if(!text)return res.sendStatus(404)
 res.set('Cache-Control','private, no-store')
 if(kind.endsWith('.docx')){res.attachment(kind);res.type('application/vnd.openxmlformats-officedocument.wordprocessingml.document');return res.send(makeDocx(entry.name||'Протокол',text))}
 res.attachment(kind);res.type('text/plain; charset=utf-8');res.send(text)
}
export async function updateAccess(req,res){
 if(!req.session?.isAdmin)return res.sendStatus(403)
 const entry=await entryFor(req,res);if(!entry)return
 const email=normalizeEmail(req.body.email)
 if(!email||!['grant','revoke'].includes(req.body.action))return res.status(400).send('Invalid email or action')
 const op=req.body.action==='grant'?{$addToSet:{accessEmails:email}}:{$pull:{accessEmails:email}}
 const result=await getHistoryCollection().updateOne({id:entry.id,...liveFilter},op)
 if(!result.matchedCount)return res.sendStatus(409)
 if(result.modifiedCount)await logChange(req,entry.name,[req.body.action==='grant'?'Предоставлен доступ: '+email:'Отозван доступ: '+email])
 await mongoClient.db().collection('access_changes').insertOne({recordingId:entry.id,actor:req.session.user?.email||'local-admin',email,action:req.body.action,timestamp:new Date()})
 res.redirect(303,'/recordings/'+encodeURIComponent(entry.id))
}

export async function updateMetadata(req,res){
 if(!req.session?.isAdmin)return res.sendStatus(403)
 const entry=await entryFor(req,res);if(!entry)return
 const action=req.body.action
 const filter={id:entry.id,...liveFilter,aiStatus:{$nin:['pending','processing','paused']},mailStatus:{$nin:['pending','processing']},aiMailStatus:{$nin:['pending','processing']}}
 let set={},email=null
 if(action==='rename'){
  const name=cleanMetadata(req.body.name)
  if(!name)return res.sendStatus(400)
  set={name,'conferenceMetadata.name':name,'conferenceMetadata.source':'manual'}
 }else if(action==='owner'){
  email=normalizeEmail(req.body.email)
  if(!email||req.body.confirm!=='1')return res.sendStatus(400)
  set={recipient:email,ownerMissing:false,userName:email,'conferenceMetadata.ownerEmail':email,'conferenceMetadata.ownerName':email,'conferenceMetadata.ownerSource':'manual'}
 }else if(action==='refresh'){
  const cdr=entry.callId?await mongoClient.db().collection('cms_call_map').findOne({_id:entry.callId}):null
  const ev=await mongoClient.db().collection('recording_events').findOne({_id:entry.id},{projection:{metadataSnapshot:1}})
  const result=await resolveRecordingRecipient(entry.apiCoSpaceId===null?null:entry.apiCoSpaceId||entry.coSpaceId,{cdr:cdr||{},snapshot:ev?.metadataSnapshot})
  // Never overwrite a manual decision or silently replace an existing recipient.
  if(entry.conferenceMetadata?.source!=='manual'&&result.metadata.source!=='unknown'){set.name=result.confName;set['conferenceMetadata.name']=result.confName;set['conferenceMetadata.source']=result.metadata.source}
  if(entry.ownerMissing&&result.metadata.ownerEmail&&entry.conferenceMetadata?.ownerSource!=='manual'){
   email=result.metadata.ownerEmail;Object.assign(set,{recipient:email,ownerMissing:false,userName:result.userName,'conferenceMetadata.ownerEmail':email,'conferenceMetadata.ownerName':result.metadata.ownerName,'conferenceMetadata.ownerSource':'cms-api'})
  }
  if(!Object.keys(set).length)return res.redirect(303,'/recordings/'+encodeURIComponent(entry.id))
 }else return res.sendStatus(400)
 const update=await getHistoryCollection().updateOne({...filter,name:entry.name,recipient:entry.recipient??null},{$set:set,...(email?{$addToSet:{accessEmails:email}}:{})})
 if(!update.matchedCount)return res.status(409).send('Дождитесь завершения заданий или обновите страницу')
 if(update.modifiedCount)await logChange(req,entry.name,[...(set.name?['Название: '+set.name]:[]),...(email?['Владелец: '+email]:[])])
 await mongoClient.db().collection('access_changes').insertOne({recordingId:entry.id,actor:req.session.user?.email||'local-admin',action:'metadata-'+action,...(email?{email}:{}),timestamp:new Date()})
 res.redirect(303,'/recordings/'+encodeURIComponent(entry.id))
}
