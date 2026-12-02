import {changedSettings,logChange} from '../utils/auditRepository.js'
import fs from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {requestedState} from '../utils/aiQueueControl.js'
import {getAiSettings,saveAiSettings} from '../services/aiSettingsStore.js'
import {validateAiSettings} from '../utils/aiSettings.js'
import { getHistoryCollection,mongoClient,isMongoAlive } from '../utils/db.js'
import { normalizeEmail } from '../utils/recordingAccess.js'
import { verifySmtp, sendTestMail } from '../services/mailer.js'
import { aiStatusState } from '../services/aiHealthCheck.js'
import { cmsServers } from '../services/healthCheck.js'
import {renderCmsTopology} from '../../public/js/cmsTopologyView.js'
import { eventsStatus,collectRecordingTimeline } from '../services/cmsEvents.js'
import {diarizationEnabled} from '../services/diarizationClient.js'
import {attributeTranscript} from '../utils/speakerAttribution.js'
import {excludedParticipant} from '../utils/participantIdentity.js'
import { oidcEnabled } from '../services/oidc.js'
import {cacheStatus,clearCache} from '../services/faststart.js'
import {liveFilter} from '../utils/retentionPolicy.js'
const admin=(req,res)=>{if(req.session?.isAdmin)return true;res.sendStatus(403);return false}
const jobs={mail:['mailStatus','mailAttempts','mailNext'],ai:['aiStatus','aiAttempts','aiNext'],aiMail:['aiMailStatus','aiMailAttempts','aiMailNext']}
export async function queuesPage(req,res){if(!admin(req,res))return;const db=getHistoryCollection();const status=['pending','processing','failed','paused','cancelled'];const rows=await db.find({...liveFilter,$or:Object.values(jobs).map(([field])=>({[field]:{$in:status}}))},{projection:{id:1,name:1,mailStatus:1,aiStatus:1,aiControl:1,aiPriority:1,aiProgress:1,aiMailStatus:1,mailStatusError:1,aiStatusError:1,aiMailStatusError:1,mailAttempts:1,aiAttempts:1,aiMailAttempts:1}}).sort({timestamp:-1}).limit(100).toArray();const cdr=await mongoClient.db().collection('recording_events').find({status:{$in:status}},{projection:{status:1,attempts:1,error:1}}).sort({created:-1}).limit(100).toArray();res.render('queues',{rows,cdr})}
export async function retryJob(req,res){if(!admin(req,res))return;const kind=req.body.kind,id=req.params.id;if(kind==='cdr'){await mongoClient.db().collection('recording_events').updateOne({_id:id,status:'failed'},{$set:{status:'pending',attempts:0,nextAttempt:new Date()}})}else if(Object.hasOwn(jobs,kind)){if(kind==='ai'&&process.env.AI_ENABLED!=='true')return res.status(409).send('AI disabled');if(kind==='aiMail'&&process.env.AI_EMAIL_ENABLED==='false')return res.status(409).send('AI mail disabled');const [field,attempts,next]=jobs[kind];const filter={id,...liveFilter,[field]:{$ne:'processing'}};if(kind==='mail'||kind==='ai')filter.videoDeletedAt={$exists:false};if(kind==='aiMail')filter.aiDeletedAt={$exists:false};if(kind==='ai'&&req.body.full!=='1')filter.aiDeletedAt={$exists:false};if(kind==='ai')filter.aiControl={$exists:false};if(kind==='ai')filter.aiMailStatus={$ne:'processing'};if(kind==='aiMail'){filter.aiStatus='done';filter.summary={$type:'string'};filter.speakerSummaryStale={$ne:true}};const set={[field]:'pending',[attempts]:0,[next]:new Date()};if(kind==='ai'){if(req.body.full==='1'){
  // Preserve the exact cluster timeline when a human has named a voice.
  const bindingField='diarization.confirmedSpeakers.0'
  const hasBindings=await getHistoryCollection().findOne({...filter,[bindingField]:{$exists:true}},{projection:{_id:1}})
  filter[bindingField]={$exists:Boolean(hasBindings)}
  if(!hasBindings){set.diarization=null;set.diarizationStatus=null}
  set.diarizationRequested=false
}if(req.body.regenerate==='1')set.diarizationRequested=false;set.aiProgress={stage:'queued',completed:0,total:0,percent:null,updated:new Date()};set.aiMailStatus='skipped';if(req.body.full==='1'){set.aiRevision=randomUUID();set.aiJobSettings=null;set.editedTranscript=null;set.transcript=null;set.transcriptSegments=[];set.rawTranscript=null;set.rawTranscriptSegments=[];set.transcriptFormatVersion=0;set.speakerAttribution=null;set.speakerSummaryStale=false;set.summary=null}else if(req.body.regenerate==='1'){set.aiRevision=randomUUID();set.aiJobSettings=null;set.editedTranscript=null;set.summary=null}};const r=await getHistoryCollection().updateOne(filter,{$set:set,$unset:{[field+'Error']:'',...(kind==='ai'&&req.body.full==='1'?{aiDeletedAt:''}:{})}});if(!r.matchedCount)return res.sendStatus(409)}else return res.sendStatus(400);res.redirect(303,'/operations/queues')}
export async function diagnosticsPage(req,res){if(!admin(req,res))return;let nfs=false;try{nfs=(await fs.stat(process.env.RECORDER_STORAGE_PATH||'/mnt/records/spaces/')).isDirectory()}catch{}
 res.render('diagnostics',{mongo:await isMongoAlive(),nfs,oidc:oidcEnabled,ai:aiStatusState,cmsHtml:renderCmsTopology(cmsServers),smtp:null,events:eventsStatus(),cache:await cacheStatus(),cleared:req.query.cache==='cleared'})}
export async function checkSmtp(req,res){if(!admin(req,res))return;try{await verifySmtp();res.json({ok:true,message:'SMTP: соединение, TLS и AUTH проверены'})}catch(e){res.status(502).json({ok:false,message:'SMTP: '+(e.code||'connection failed')})}}

export async function testMail(req,res){if(!admin(req,res))return;const email=normalizeEmail(req.body.email);if(!email)return res.sendStatus(400);try{await sendTestMail(email);res.send('SMTP принял тестовое письмо. Проверьте ящик получателя.')}catch(e){res.status(502).send('SMTP: '+(e.code||'delivery failed'))}}

export async function controlAiJob(req,res){
 if(!admin(req,res))return
 const id=req.params.id,action=req.body.action,db=getHistoryCollection(),state=requestedState(action)
 let result
 if(state){
  result=await db.updateOne({id,...liveFilter,aiStatus:'processing',aiControl:{$exists:false}},{$set:{aiControl:state}})
  if(!result.matchedCount)result=await db.updateOne({id,...liveFilter,aiStatus:{$in:state==='paused'?['pending']:['pending','paused','failed']}},{$set:{aiStatus:state},$unset:{aiNext:'',aiControl:''}})
 }else if(action==='resume'){
  if(process.env.AI_ENABLED!=='true')return res.sendStatus(409)
  result=await db.updateOne({id,...liveFilter,videoDeletedAt:{$exists:false},aiDeletedAt:{$exists:false},aiStatus:{$in:['paused','cancelled']},aiControl:{$exists:false}},{$set:{aiStatus:'pending',aiAttempts:0,aiNext:new Date()},$unset:{aiStatusError:''}})
 }else if(action==='priority'){
  result=await db.updateOne({id,...liveFilter,aiStatus:'pending'},{$set:{aiPriority:Date.now(),aiNext:new Date()}})
 }else return res.sendStatus(400)
 if(!result.matchedCount)return res.sendStatus(409)
 res.redirect(303,'/operations/queues')
}
export async function aiSettingsPage(req,res){
 if(!admin(req,res))return
 res.render('ai-settings',{settings:await getAiSettings(),model:process.env.WHISPER_MODEL_NAME||'whisper',saved:req.query.saved==='1'})
}
export async function updateAiSettings(req,res){
 if(!admin(req,res))return
 let settings
 try{settings=validateAiSettings(req.body)}catch(e){return res.status(400).send(e.message)}
 if(settings.vad&&!process.env.WHISPER_VAD_ARGS?.includes('--vad-model '))return res.status(400).send('Сначала настройте VAD-модель на сервере Whisper (WHISPER_VAD_ARGS).')
 const previous=await saveAiSettings(settings)
 await logChange(req,'Настройки AI',changedSettings(previous,settings))
 res.redirect(303,'/operations/ai-settings?saved=1')
}

export async function reattributeSpeakers(req,res){
 if(!admin(req,res))return
 const db=getHistoryCollection(),id=req.params.id
 const filter={id,...liveFilter,aiDeletedAt:{$exists:false},aiStatus:'done',aiControl:{$exists:false},aiMailStatus:{$nin:['pending','processing']}}
 const row=await db.findOne(filter)
 if(!row||!row.callId||!Array.isArray(row.rawTranscriptSegments)||!row.rawTranscriptSegments.length)return res.status(409).send('Для повторной атрибуции требуется завершённая запись CMS с исходными сегментами; отправка AI-письма не должна выполняться.')
 let intervals=(row.speakerIntervals||[]).filter(p=>!excludedParticipant(p))
 let participants=(row.participants||[]).filter(p=>!excludedParticipant(p))
 let observedSeconds=row.speakerObservedSeconds||0
 // Recover untrimmed intervals from retained observations when possible.
 const event=await mongoClient.db().collection('recording_events').findOne({_id:id,callId:row.callId})
 if(event){
  const fresh=await collectRecordingTimeline(event).catch(()=>null)
  if(fresh&&fresh.observedSeconds>0&&fresh.observedSeconds>=observedSeconds-0.01){intervals=fresh.intervals;participants=fresh.participants;observedSeconds=fresh.observedSeconds}
 }
 const originalDiarization=row.diarization
 if(req.body?.cluster){
  const cluster=req.body.cluster
  if(!originalDiarization?.turns?.some(t=>t.cluster===cluster))return res.status(409).send('Голос отсутствует в записи')
  const person=participants.find(p=>p.participantId===req.body.participantId)
  if(req.body.participantId && !person)return res.status(400).send('Участник отсутствует в записи')
  const confirmedSpeakers=(originalDiarization.confirmedSpeakers||[]).filter(p=>p.cluster!==cluster)
  if(person)confirmedSpeakers.push({cluster,participantId:person.participantId,name:person.name})
  row.diarization={...originalDiarization,confirmedSpeakers}
 }
 const result=attributeTranscript(row.rawTranscriptSegments,intervals,participants,row.diarization||null)
 const changed=result.transcript!==row.transcript
 const update=await db.updateOne({...filter,diarization:originalDiarization??null,_id:row._id,transcript:row.transcript,aiRevision:row.aiRevision??null},{$set:{...(req.body?.cluster?{diarization:row.diarization}:{}),speakerIntervals:intervals,participants,speakerObservedSeconds:observedSeconds,transcript:result.transcript,transcriptSegments:result.segments,speakerAttribution:result.speakerAttribution,transcriptFormatVersion:3,speakerSummaryStale:Boolean(row.speakerSummaryStale||changed&&row.summary),...(changed?{editedTranscript:null}:{})}})
 if(!update.matchedCount)return res.sendStatus(409)
 if(req.body?.cluster && JSON.stringify(originalDiarization?.confirmedSpeakers||[])!==JSON.stringify(row.diarization.confirmedSpeakers))await logChange(req,row.name,['Голос '+req.body.cluster+' → '+(row.diarization.confirmedSpeakers.find(p=>p.cluster===req.body.cluster)?.name||'Автоматически')])
 res.redirect(303,'/recordings/'+encodeURIComponent(id))
}

export async function clearMediaCache(req,res){if(!admin(req,res))return;try{await clearCache();res.redirect(303,'/operations/diagnostics?cache=cleared')}catch{return res.status(503).send('Кеш недоступен')}}

export function cmsDiagnostics(req,res){if(!admin(req,res))return;res.set('Cache-Control','private, no-store');res.json({servers:cmsServers,updated:new Date().toISOString()})}

export async function queueDiarization(req,res){
 if(!admin(req,res))return
 if(!diarizationEnabled||process.env.AI_ENABLED!=='true')return res.status(409).send('Pyannote отключён')
 const r=await getHistoryCollection().updateOne({id:req.params.id,...liveFilter,aiStatus:'done',aiControl:{$exists:false},aiDeletedAt:{$exists:false},videoDeletedAt:{$exists:false},aiMailStatus:{$nin:['pending','processing']},transcript:{$type:'string'},'rawTranscriptSegments.0':{$exists:true}},{$set:{diarizationRequested:true,diarizationStatus:'pending',aiStatus:'pending',aiAttempts:0,aiNext:new Date(),aiMailStatus:'skipped',aiProgress:{stage:'diarization',completed:0,total:1,percent:0,updated:new Date()}}})
 if(!r.matchedCount)return res.sendStatus(409)
 res.redirect(303,'/operations/queues')
}
