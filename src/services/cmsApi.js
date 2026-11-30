/**
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 */
import {XMLParser} from 'fast-xml-parser'
import {configuredOrigins} from '../utils/cmsTopology.js'
import {cleanMetadata,spaceId,exactUserEmail} from '../utils/conferenceMetadata.js'
import logger from '../utils/logger.js'
const parser=new XMLParser({ignoreAttributes:false,attributeNamePrefix:'',parseTagValue:false})
const auth='Basic '+Buffer.from(process.env.CMS_ADMIN+':'+process.env.CMS_ADMIN_PASS).toString('base64')
const origins=configuredOrigins(process.env)
async function request(origin,endpoint){
 const r=await fetch(origin+'/api/v1/'+endpoint,{headers:{Authorization:auth},redirect:'error',signal:AbortSignal.timeout(5000)})
 const text=await r.text()
 if(!r.ok){const e=new Error('HTTP '+r.status);e.missing=r.status===400&&/<coSpaceDoesNotExist(?:\s|\/|>)/i.test(text);throw e}
 return parser.parse(text)
}
export async function getConferenceDetails(id){
 if(!spaceId(id))return {name:null,owner:null,available:false}
 let missing=0
 for(const origin of origins){
  try{
   const {coSpace}=await request(origin,'coSpaces/'+encodeURIComponent(id))
   if(coSpace)return {name:cleanMetadata(coSpace.name)||null,owner:cleanMetadata(coSpace.ownerJid)||null,ownerName:cleanMetadata(coSpace.meetingScheduler)||null,available:true}
  }catch(e){if(e.missing)missing++}
 }
 if(missing&&missing===origins.length)logger.info('CMS coSpace отсутствует; используются сохранённые метаданные')
 else logger.warn('CMS coSpace API недоступен; используются сохранённые метаданные')
 return {name:null,owner:null,available:false}
}
export async function getUserDetails(owner){
 if(!owner)return null
 for(const origin of origins){
  try{
   const {users}=await request(origin,'users?filter='+encodeURIComponent(owner))
   const list=[users?.user].flat().filter(Boolean)
   // Do not select the first partial match: this controls recording ACL and mail.
   if(Number(users?.total)>list.length||list.length>20)continue
   const matches=[]
   for(const candidate of list){
    if(!spaceId(candidate.id))continue
    const {user}=await request(origin,'users/'+encodeURIComponent(candidate.id))
    const email=exactUserEmail(owner,user)
    if(email)matches.push({email,userJid:user.userJid||null,displayName:cleanMetadata(user.name)||null})
   }
   if(matches.length===1)return matches[0]
   if(matches.length>1)return null
  }catch{}
 }
 return null
}
