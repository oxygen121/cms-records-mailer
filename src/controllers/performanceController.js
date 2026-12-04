import {speedGroups} from '../utils/processingSpeed.js'
import {fillDurations} from '../services/mediaDuration.js'
import {performanceSamples} from '../services/performance.js'
import {mediaStats} from '../utils/mediaTransfer.js'
import {getHistoryCollection} from '../utils/db.js'
import {liveFilter} from '../utils/retentionPolicy.js'

export async function performancePage(req,res) {
  if (!req.session?.isAdmin) return res.sendStatus(403)
  const rows = await getHistoryCollection().find({
    ...liveFilter, aiDeletedAt:{$exists:false}, 'aiTiming.finished':{$exists:true}
  },{projection:{aiTiming:1,name:1,duration:1,mediaDurationMs:1,fileName:1,coSpaceId:1,videoDeletedAt:1}}).sort({'aiTiming.finished':-1}).limit(20).toArray()
  // Keep the page responsive while older recordings are measured on network storage.
  const ready = await Promise.race([fillDurations(rows),new Promise(resolve=>setTimeout(()=>resolve(false),800))])
  res.render('performance',{
    samples:performanceSamples(),media:mediaStats(),
    groups:speedGroups(rows), ready
  })
}
