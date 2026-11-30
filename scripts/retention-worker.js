import 'dotenv/config'
import fs from 'node:fs/promises'
import {dbReady,getHistoryCollection,mongoClient} from '../src/utils/db.js'
import {checkedMedia} from '../src/utils/retentionMediaPath.js'
if(process.env.RETENTION_PHYSICAL_DELETE!=='true')throw Error('Physical deletion not enabled')
const root='/mnt/retention/spaces'
await dbReady
const db=getHistoryCollection()
let busy=false
async function tick(){
 if(busy)return
 busy=true
 try{
  const row=await db.findOneAndUpdate({'retentionJob.state':'physical-pending',isLocked:false},{$set:{'retentionJob.state':'physical-running'}},{returnDocument:'after'})
  if(!row)return
  const j=row.retentionJob,filter={_id:row._id,'retentionJob.id':j.id,'retentionJob.state':'physical-running'}
  try{
   const f=await checkedMedia(root,row.coSpaceId,row.fileName)
   if(f.size!==j.size||Math.abs(f.mtimeMs-j.mtimeMs)>1||Date.now()-f.mtimeMs<60000)throw Error('Source changed')
   if(await db.countDocuments({id:{$ne:row.id},coSpaceId:row.coSpaceId,fileName:row.fileName,deletedAt:{$exists:false},videoDeletedAt:{$exists:false}}))throw Error('Shared source')
   await fs.unlink(f.file)
   await db.updateOne(filter,{$set:{'retentionJob.state':'finalize',videoDeletedAt:new Date()}})
  }catch(e){
   await db.updateOne(filter,{$set:{'retentionJob.state':'failed','retentionJob.error':String(e.code||e.message).slice(0,120)}})
  }
 }catch(e){console.error('Retention worker:',e.code||e.name)}finally{busy=false}
}
await db.updateMany({'retentionJob.state':'physical-running'},{$set:{'retentionJob.state':'failed','retentionJob.error':'Interrupted physical deletion; verify NAS'}})
setInterval(()=>void tick(),5000);void tick()
