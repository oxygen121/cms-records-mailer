import {randomBytes,createHash} from 'node:crypto'
import {getHistoryCollection} from '../utils/db.js'
import {resolveMedia} from '../cdrProcessor.js'
import {logFileAccess} from '../utils/auditRepository.js'
import {sendMedia} from '../utils/mediaTransfer.js'
const hash=s=>createHash('sha256').update(s).digest('hex')
const enabled=()=>process.env.GUEST_LINKS_ENABLED==='true'
export async function changeGuest(req,res){
 if(!req.session?.isAdmin||!enabled())return res.sendStatus(403)
 const db=getHistoryCollection(),id=req.params.id
 if(req.body.action==='revoke'){await db.updateOne({id},{$unset:{guestHash:'',guestExpires:''}});return res.redirect(303,'/recordings/'+encodeURIComponent(id))}
 if(req.body.action!=='create')return res.sendStatus(400)
 const days=Number(req.body.days||0)
 if(!Number.isInteger(days)||days<0||days>365)return res.sendStatus(400)
 const token=randomBytes(32).toString('base64url'),expires=days?new Date(Date.now()+days*86400000):null
 const result=await db.updateOne({id},{$set:{guestHash:hash(token),guestExpires:expires}})
 if(!result.matchedCount)return res.sendStatus(404)
 res.set('Cache-Control','no-store');res.render('guest-created',{url:'https://'+process.env.RECORDER_STORAGE_SERVER.replace(/^https:\/\//,'').replace(/\/$/,'')+'/guest/'+token})
}
export async function guestMedia(req,res,next){
 const started=performance.now()
 if(!enabled()||!/^[A-Za-z0-9_-]{43}$/.test(req.params.token))return res.sendStatus(404)
 const entry=await getHistoryCollection().findOne({guestHash:hash(req.params.token),$or:[{guestExpires:null},{guestExpires:{$gt:new Date()}}]})
 if(!entry)return res.sendStatus(404)
 let file;try{file=await resolveMedia(entry.coSpaceId,entry.fileName)}catch{return res.sendStatus(404)}
 res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});res.type('video/mp4')
 if(req.query.download==='1')res.attachment(entry.fileName)
 if(!req.headers.range||req.headers.range.startsWith('bytes=0-'))void logFileAccess({coSpaceId:entry.coSpaceId,fileName:entry.fileName,confName:entry.name,ip:req.ip,action:req.query.download==='1'?'download':'view',actor:'guest'})
 sendMedia(req,res,next,file,{started})
}
