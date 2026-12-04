import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {resolveMedia} from '../cdrProcessor.js'
import {getHistoryCollection} from '../utils/db.js'
import {validTime} from '../utils/processingSpeed.js'

const run = promisify(execFile)
const pending = new Map()
const retryAfter = new Map()

export async function measureDuration(row) {
  if (validTime(row.mediaDurationMs) || !row.fileName || !row.coSpaceId || row.videoDeletedAt) return
  const key = String(row._id)
  if (pending.has(key)) return pending.get(key)
  if (retryAfter.get(key) > Date.now()) return
  const work = async () => {
    try {
      const file = await resolveMedia(row.coSpaceId,row.fileName)
      const {stdout} = await run('ffprobe',['-v','error','-show_entries','format=duration',
        '-of','default=noprint_wrappers=1:nokey=1',file],{timeout:5000})
      const ms = Math.round(Number(stdout)*1000)
      if (!validTime(ms)) throw new Error('Missing duration')
      await getHistoryCollection().updateOne({_id:row._id,fileName:row.fileName,coSpaceId:row.coSpaceId},
        {$set:{mediaDurationMs:ms}})
      retryAfter.delete(key)
      return ms
    } catch {
      if (retryAfter.size >= 256) retryAfter.delete(retryAfter.keys().next().value)
      retryAfter.set(key,Date.now()+600000)
    } finally {
      pending.delete(key)
    }
  }
  const promise = work()
  pending.set(key,promise)
  return promise
}

export async function fillDurations(rows) {
  for (const row of rows) {
    const ms = await measureDuration(row)
    if (ms) row.mediaDurationMs = ms
  }
  return true
}
