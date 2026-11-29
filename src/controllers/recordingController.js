import path from 'node:path'
import fs from 'node:fs/promises'
import { getHistoryCollection } from '../utils/db.js'
import { logFileAccess } from '../utils/auditRepository.js'
import { oidcEnabled } from '../services/oidc.js'

const storage = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function authorized(entry, session) {
  if (session?.isAdmin) return true
  const email = session?.user?.email
  if (!email || entry.ownerMissing !== false) return false
  return (entry.accessEmails || []).includes(email)
}
export async function serveRecording(req,res,next) {
  if (!req.session?.user && !req.session?.isAdmin) {
    if (oidcEnabled) return res.redirect('/auth/oidc?returnTo='+encodeURIComponent(req.originalUrl))
    return res.redirect('/login')
  }
  const db = getHistoryCollection()
  if (!db) return res.sendStatus(503)
  const entry = await db.findOne({id:req.params.id})
  if (!entry || !authorized(entry,req.session)) return res.sendStatus(404)
  if (!uuid.test(entry.coSpaceId || '') || typeof entry.fileName !== 'string' || path.basename(entry.fileName)!==entry.fileName || !/\.mp4$/i.test(entry.fileName)) return res.sendStatus(404)
  const root = await fs.realpath(storage)
  let file
  try { file = await fs.realpath(path.join(root,entry.coSpaceId,entry.fileName)) } catch { return res.sendStatus(404) }
  if (!file.startsWith(root+path.sep)) return res.sendStatus(404)
  const download = req.query.download === '1'
  res.set('Cache-Control','private, no-store')
  res.set('Content-Type','video/mp4')
  if (download) res.attachment(entry.fileName)
  const range = req.headers.range || ''
  if (!range || range.startsWith('bytes=0-')) void logFileAccess({coSpaceId:entry.coSpaceId,fileName:entry.fileName,confName:entry.name,ip:req.ip,action:download?'download':'view',actor:req.session.user?.email || 'local-admin'})
  res.sendFile(file,err=>{if(err)next(err)})
}
export async function myRecordings(req,res) {
  if (!req.session?.user) return oidcEnabled ? res.redirect('/auth/oidc') : res.redirect('/login')
  const db = getHistoryCollection()
  if (!db) return res.sendStatus(503)
  const entries = await db.find({ownerMissing:false,accessEmails:req.session.user.email},{projection:{id:1,name:1,duration:1,time:1,aiStatus:1}}).sort({timestamp:-1}).limit(200).toArray()
  res.render('my-recordings',{entries})
}
