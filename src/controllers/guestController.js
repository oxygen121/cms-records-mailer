import {randomBytes,createHash} from 'node:crypto'
import {getHistoryCollection} from '../utils/db.js'
import {resolveMedia} from '../cdrProcessor.js'
import {logFileAccess,logChange} from '../utils/auditRepository.js'
import {sendMedia} from '../utils/mediaTransfer.js'
import {trackRecording} from '../utils/recordingUse.js'
import {liveFilter} from '../utils/retentionPolicy.js'
const hash=s=>createHash('sha256').update(s).digest('hex')
const enabled=()=>process.env.GUEST_LINKS_ENABLED==='true'
export async function changeGuest(req,res){
 if(!req.session?.isAdmin||!enabled())return res.sendStatus(403)
 const db=getHistoryCollection(),id=req.params.id
 if(req.body.action==='revoke'){const result=await db.updateOne({id,...liveFilter,videoDeletedAt:{$exists:false}},{$unset:{guestHash:'',guestExpires:''}});if(result.modifiedCount)await logChange(req,id,['Гостевая ссылка отозвана']);return res.redirect(303,'/recordings/'+encodeURIComponent(id))}
 if(req.body.action!=='create')return res.sendStatus(400)
 const days=Number(req.body.days||0)
 if(!Number.isInteger(days)||days<0||days>365)return res.sendStatus(400)
 const token=randomBytes(32).toString('base64url'),expires=days?new Date(Date.now()+days*86400000):null
 const result=await db.updateOne({id,...liveFilter,videoDeletedAt:{$exists:false}},{$set:{guestHash:hash(token),guestExpires:expires}})
 if(!result.matchedCount)return res.sendStatus(404)
 await logChange(req,id,['Создана гостевая ссылка',expires?'До '+expires.toISOString():'Бессрочная'])
 res.set('Cache-Control','no-store');res.render('guest-created',{url:'https://'+process.env.RECORDER_STORAGE_SERVER.replace(/^https:\/\//,'').replace(/\/$/,'')+'/guest/'+token})
}
export async function guestMedia(req,res,next){
 const started=performance.now()
 if(!enabled()||!/^[A-Za-z0-9_-]{43}$/.test(req.params.token))return res.sendStatus(404)
 const filter={...liveFilter,videoDeletedAt:{$exists:false},guestHash:hash(req.params.token),$or:[{guestExpires:null},{guestExpires:{$gt:new Date()}}]}
 const entry=await getHistoryCollection().findOne(filter)
 if(!entry)return res.sendStatus(404)
 if(!trackRecording(entry.id,res)){if(!res.destroyed)res.sendStatus(409);return}
 if(!await getHistoryCollection().findOne({...filter,id:entry.id},{projection:{_id:1}}))return res.sendStatus(404)
 let file;try{file=await resolveMedia(entry.coSpaceId,entry.fileName)}catch{return res.sendStatus(404)}
 res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});res.type('video/mp4')
 if(req.query.download==='1')res.attachment(entry.fileName)
 if(!req.headers.range||req.headers.range.startsWith('bytes=0-'))await logFileAccess({coSpaceId:entry.coSpaceId,fileName:entry.fileName,confName:entry.name,ip:req.ip,action:req.query.download==='1'?'download':'view',actor:'guest',actorType:'guest'})
 sendMedia(req,res,next,file,{started})
}
