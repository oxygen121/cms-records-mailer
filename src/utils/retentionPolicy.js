// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto'
export const sourceKey=(room,file)=>typeof room==='string'&&typeof file==='string'?createHash('sha256').update(JSON.stringify([room,file])).digest('hex'):null
export const defaults=Object.freeze({automatic:false,lockNew:true,aiDays:365,archiveDays:365,checkpointDays:30,eventDays:30,auditDays:180})
export const day=86400000
export function validatePolicy(body){
 const p={automatic:body.automatic==='1',lockNew:body.lockNew==='1'}
 for(const k of ['aiDays','archiveDays','checkpointDays','eventDays','auditDays']){
  if(typeof body[k]!=='string'||!/^\d{1,5}$/.test(body[k]))throw Error('Срок хранения: целое число от 0 до 36500')
  const n=Number(body[k]);if(n>36500)throw Error('Срок хранения: максимум 36500 дней');p[k]=n
 }
 if(p.checkpointDays>24855||p.eventDays>24855)throw Error('Служебные TTL: максимум 24855 дней')
 if(!p.checkpointDays||!p.eventDays)throw Error('Для служебных событий и checkpoints требуется ненулевой срок')
 return p
}
export const idleFilter={aiStatus:{$nin:['pending','processing','paused']},mailStatus:{$nin:['pending','processing']},aiMailStatus:{$nin:['pending','processing']},aiControl:{$exists:false}}
export const visibleFilter={deletedAt:{$exists:false}}
export const liveFilter={...visibleFilter,retentionJob:{$exists:false}}
export function due(row,p,now=Date.now()){
 if(row.isLocked!==false||row.deletedAt||row.retentionJob)return []
 const age=now-new Date(row.timestamp).getTime()
 if(!Number.isFinite(age)||age<0)return []
 const expired=n=>n>0&&age>=n*day
 if(expired(p.archiveDays))return ['full']
 return !row.aiDeletedAt&&expired(p.aiDays)?['ai']:[]
}
export function retentionLabel(row,p){
 if(row.isLocked!==false)return 'Защищена'
 if(row.retentionJob)return 'Удаление'
 if(!p.automatic)return 'Автоочистка выключена'
 const n=p.archiveDays
 return n?Math.max(0,Math.ceil((new Date(row.timestamp).getTime()+n*day-Date.now())/day))+' дн. (архив)':'Бессрочно'
}
