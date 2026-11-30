// Single app instance: block new media/page work while deletion is being claimed.
const active=new Map(),blocked=new Set()
export function enterRecording(id){
 if(blocked.has(id))return null
 active.set(id,(active.get(id)||0)+1)
 let released=false
 return ()=>{if(released)return;released=true;const n=(active.get(id)||1)-1;if(n)active.set(id,n);else active.delete(id)}
}
export function blockRecording(id){
 if(blocked.has(id)||active.has(id))return false
 blocked.add(id);return true
}
export const unblockRecording=id=>blocked.delete(id)
export function trackRecording(id,res){
 const release=enterRecording(id);if(!release)return false
 res.once('finish',release);res.once('close',release);if(res.destroyed)release()
 return !res.destroyed
}
