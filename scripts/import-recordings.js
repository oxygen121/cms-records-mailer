import 'dotenv/config'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { dbReady,mongoClient,getHistoryCollection,saveToArchive } from '../src/utils/db.js'
import {loadRetention} from '../src/services/retentionSettings.js'
import {sourceKey} from '../src/utils/retentionPolicy.js'
const apply=process.argv.includes('--apply')
const root=process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'
const host=(process.env.RECORDER_STORAGE_SERVER || 'localhost').replace(/^https:\/\//,'').replace(/\/$/,'')
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let count=0
try {
 await dbReady
 await loadRetention()
 for(const room of await fs.readdir(root,{withFileTypes:true})) {
  if(!room.isDirectory()||!uuid.test(room.name))continue
  for(const file of await fs.readdir(path.join(root,room.name),{withFileTypes:true})) {
   if(!file.isFile()||!/\.mp4$/i.test(file.name)||/\.tmp\.mp4$/i.test(file.name))continue
   const stat=await fs.stat(path.join(root,room.name,file.name))
   if(!stat.size||Date.now()-stat.mtimeMs<86400000)continue
   const id='import-'+createHash('sha256').update(room.name+'/'+file.name).digest('hex')
   if(await getHistoryCollection().findOne({$or:[{id},{coSpaceId:room.name,fileName:file.name},{sourceKey:sourceKey(room.name,file.name)}]}))continue
   count++
   if(apply)await saveToArchive({id,name:'Imported '+room.name,coSpaceId:room.name,fileName:file.name,path:'https://'+host+'/recordings/'+id,timestamp:stat.mtime,time:stat.mtime.toLocaleString('ru-RU'),duration:'—',fileSize:(stat.size/1048576).toFixed(1)+' MB',ownerMissing:true,accessEmails:[],recipient:'',mailStatus:'skipped',aiStatus:'skipped',reason:'Imported'})
  }
 }
 console.log((apply?'Imported: ':'Dry run candidates: ')+count)
} finally {await mongoClient.close()}
