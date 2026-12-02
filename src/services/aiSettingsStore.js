// SPDX-License-Identifier: Apache-2.0
import {mongoClient} from '../utils/db.js'
import {defaultAiSettings} from '../utils/aiSettings.js'
const collection=()=>mongoClient.db().collection('app_settings')
export async function getAiSettings(){
 const row=await collection().findOne({_id:'ai'})
 return {...defaultAiSettings(),...(row?.settings||{})}
}
export async function saveAiSettings(settings){
 const previous = await collection().findOneAndUpdate({_id:'ai'},{$set:{settings,updated:new Date()}},{upsert:true,returnDocument:'before'})
 return {...defaultAiSettings(),...previous?.settings}
}
