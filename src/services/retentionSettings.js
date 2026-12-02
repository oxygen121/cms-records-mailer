import {mongoClient} from '../utils/db.js'
import {defaults} from '../utils/retentionPolicy.js'
let current={...defaults}
export const retentionPolicy=()=>({...current})
export async function loadRetention(){
 const row=await mongoClient.db().collection('app_settings').findOne({_id:'retention'})
 const old=row?.settings||{}
 current=Object.fromEntries(Object.keys(defaults).map(k=>[k,old[k]??defaults[k]]))
 if(Object.hasOwn(old,'videoDays')){current.automatic=false;await saveRetention(current)}
 return retentionPolicy()
}
export async function saveRetention(settings){
 const previous = await mongoClient.db().collection('app_settings').findOneAndUpdate({_id:'retention'},{$set:{settings,updated:new Date()}},{upsert:true,returnDocument:'before'})
 current={...settings}
 return {...defaults,...previous?.settings}
}
export async function syncServiceTtl(p=retentionPolicy()){
 const db=mongoClient.db()
 for(const [name,field,days] of [['ai_checkpoints','created',p.checkpointDays],['cms_roster_samples','created',p.eventDays],['cms_call_map','updated',p.eventDays],['cms_cdr_legs','created',p.eventDays]]){
  const c=db.collection(name)
  await c.createIndex({[field]:1},{name:field+'_1'}).catch(e=>{if(![85,86].includes(e.code))throw e})
  await db.command({collMod:name,index:{keyPattern:{[field]:1},expireAfterSeconds:days*86400}})
 }
}
