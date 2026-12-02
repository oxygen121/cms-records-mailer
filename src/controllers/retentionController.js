import {changedSettings,logChange} from '../utils/auditRepository.js'
import {getHistoryCollection,mongoClient,getLatestHistory} from '../utils/db.js'
import {validatePolicy,liveFilter} from '../utils/retentionPolicy.js'
import {saveRetention,syncServiceTtl} from '../services/retentionSettings.js'
import {retentionOverview,requestRemoval,recoverRemoval,retentionTick} from '../services/retention.js'
const admin=(req,res)=>{if(req.session?.isAdmin)return true;res.sendStatus(403);return false}
const actor=req=>req.session.user?.email||'local-admin'
export async function retentionPage(req,res){
 if(!admin(req,res))return
 res.render('retention',{...await retentionOverview(),saved:req.query.saved==='1'})
}
export async function updateRetention(req,res){
 if(!admin(req,res))return
 let p;try{p=validatePolicy(req.body)}catch(e){return res.status(400).send(e.message)}
 if(req.body.confirm!=='1')return res.status(400).send('Подтвердите изменение сроков')
 // Apply TTL first; archive automation is not enabled until all TTL updates succeed.
 await syncServiceTtl(p)
 const previous=await saveRetention(p)
 await logChange(req,'Хранение данных',changedSettings(previous,p))
 await mongoClient.db().collection('retention_audit').insertOne({action:'policy-updated',actor:actor(req),timestamp:new Date(),policy:p})
 res.redirect(303,'/operations/retention?saved=1')
}
export async function deletionPage(req,res){
 if(!admin(req,res))return
 const row=await getHistoryCollection().findOne({id:req.params.id,...liveFilter})
 if(!row)return res.sendStatus(404)
 res.render('retention-delete',{row})
}
export async function deleteRecords(req,res){
 if(!admin(req,res))return
 const ids=req.params.id?[req.params.id]:Array.isArray(req.body.ids)?req.body.ids:[req.body.ids]
 if(req.body.confirm!=='1'||!ids.length||ids.length>100||ids.some(i=>typeof i!=='string'||i.length>128)||!['ai','full'].includes(req.body.kind))return res.sendStatus(400)
 const results=[]
 for(const id of new Set(ids))results.push({id,result:await requestRemoval(id,req.body.kind,actor(req))})
 await retentionTick(global.io)
 res.status(results.some(r=>r.result!=='queued')?409:200).render('retention-result',{results})
}
export async function recoverJob(req,res){
 if(!admin(req,res))return
 if(req.body.confirm!=='1'||!await recoverRemoval(req.params.id,actor(req),req.body.action))return res.sendStatus(409)
 res.redirect(303,'/operations/retention')
}
export async function bulkProtection(req,res){
 if(!admin(req,res))return
 const ids=Array.isArray(req.body.ids)?req.body.ids:[req.body.ids]
 if(req.body.confirm!=='1'||!['lock','unlock'].includes(req.body.action)||!ids.length||ids.length>100||ids.some(i=>typeof i!=='string'||i.length>128))return res.sendStatus(400)
 const result=await getHistoryCollection().updateMany({id:{$in:ids},...liveFilter},{$set:{isLocked:req.body.action==='lock'}})
 if(result.modifiedCount)await logChange(req,'Защита записей',[req.body.action==='lock'?'Защита включена':'Защита снята','Изменено: '+result.modifiedCount,'Выбраны: '+ids.join(', ')])
 await mongoClient.db().collection('retention_audit').insertOne({action:req.body.action,recordingIds:ids,actor:actor(req),timestamp:new Date()})
 global.io?.emit('update_dashboard_history',await getLatestHistory(10))
 res.redirect(303,'/archive')
}
