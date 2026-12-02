import {performanceSamples} from '../services/performance.js'
import {mediaStats} from '../utils/mediaTransfer.js'
import {getHistoryCollection} from '../utils/db.js'
import {liveFilter} from '../utils/retentionPolicy.js'

export async function performancePage(req,res) {
  if (!req.session?.isAdmin) return res.sendStatus(403)
  const rows = await getHistoryCollection().find({
    ...liveFilter, aiDeletedAt:{$exists:false}, 'aiTiming.finished':{$exists:true}
  },{projection:{aiTiming:1}}).sort({'aiTiming.finished':-1}).limit(20).toArray()
  res.render('performance',{
    samples:performanceSamples(),media:mediaStats(),
    recentTimings:rows.map(r=>r.aiTiming).filter(t=>Number.isFinite(t.totalMs))
  })
}
