// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto'
export const hash=value=>createHash('sha256').update(value).digest('hex')
export function checkpointId(recordingId,revision,kind,key){
 return hash(JSON.stringify([recordingId,revision,kind,key]))
}
export async function checkpointed(cache,kind,key,run){
 if(cache){
  const saved=await cache.read(kind,key)
  if(saved!==undefined)return saved
 }
 const value=await run()
 if(cache)await cache.write(kind,key,value)
 return value
}
