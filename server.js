/**
 * @file server.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config'
import {readFileSync} from 'node:fs'
const appVersion=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version
import './src/utils/tlsDispatcher.js'
import path from 'path'
import express from 'express'
import https from 'https'
import fsp from 'fs/promises'
import { Server } from 'socket.io'
import { XMLParser } from 'fast-xml-parser'
import { Eta } from 'eta'
import { startHealthCheck } from './src/services/healthCheck.js'
import { startAiHealthCheck, aiStatusState } from './src/services/aiHealthCheck.js'
import session from 'express-session'
import { auditMiddleware } from './src/utils/auditMiddleware.js'
import { i18nMiddleware } from './src/utils/i18n.js'
import logger from './src/utils/logger.js'
import {listenerUrls} from './src/utils/listenerUrls.js'
import { handleCdrRecord, startCdrWorker } from './src/cdrProcessor.js'
import { startCmsEvents } from './src/services/cmsEvents.js'
import { startDurableWorkers } from './src/services/durableWorkers.js'
import {performancePage} from './src/controllers/performanceController.js'
import {startPerformance} from './src/services/performance.js'
import {startMediaMaintenance} from './src/services/faststart.js'
import {loadRetention} from './src/services/retentionSettings.js'
import {startRetention} from './src/services/retention.js'
import {diagnosticLogs} from './src/controllers/logController.js'
import {retentionPage,updateRetention,deletionPage,deleteRecords,recoverJob,bulkProtection} from './src/controllers/retentionController.js'
import { dbReady, isMongoAlive,getHistoryCollection } from './src/utils/db.js'
import { queuesPage, retryJob, diagnosticsPage, checkSmtp, testMail, controlAiJob, aiSettingsPage, updateAiSettings, reattributeSpeakers, clearMediaCache, cmsDiagnostics, queueDiarization } from './src/controllers/operationsController.js'
import { changeGuest, guestMedia } from './src/controllers/guestController.js'
import webRoutes from './src/routes/webRoutes.js'
import { beginOidc, finishOidc, oidcEnabled } from './src/services/oidc.js'
import { serveRecording, myRecordings, recordingPage, exportRecording, updateAccess, updateMetadata } from './src/controllers/recordingController.js'

// Initialize separate Express instances for the Web UI and incoming CDR webhooks
const app = express()
const cdrApp = express()

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' })
const WEB_PORT = Number(process.env.WEB_PORT) || 5000
const CDR_PORT = Number(process.env.CDR_PORT) || 443
const STORAGE_PATH = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'
const PUBLIC_HOST = process.env.RECORDER_STORAGE_SERVER || 'localhost'
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters')
if (!process.env.WEB_ADMIN_PASS) throw new Error('WEB_ADMIN_PASS is required')
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1)

// Configure Eta template engine for HTML views
const viewsDir = path.resolve('./views')
const eta = new Eta({
  views: viewsDir,
  defaultExtension: '.html',
  cache: process.env.NODE_ENV === 'production',
})

app.engine('html', (filePath, options, callback) => {
  eta
    .renderAsync(path.relative(viewsDir, filePath), options)
    .then((rendered) => callback(null, rendered))
    .catch((err) => callback(err))
})
app.set('views', viewsDir)
app.set('view engine', 'html')

// Static assets, form parsing, and session management
app.use(express.static('public'))
app.use(express.urlencoded({ extended: true }))

const sessionMiddleware = session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: true,
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000, // 8 hours
    },
  })
app.use(sessionMiddleware)
app.use((req,res,next)=>{if(req.method==='POST' && req.get('Origin') !== 'https://'+PUBLIC_HOST.replace(/^https:\/\//,'').replace(/\/$/,''))return res.sendStatus(403);next()})
app.get('/healthz', async (req, res) => res.sendStatus(await isMongoAlive() ? 200 : 503))

// Expose current AI service health status to all Eta templates
app.use((req, res, next) => {
  res.locals.aiHealth = aiStatusState
  res.locals.oidcEnabled = oidcEnabled
  res.locals.profile = req.session.user || (req.session.isAdmin ? {name:process.env.WEB_ADMIN_USER || 'admin',role:'admin',picture:''} : null)
  res.locals.isAdmin = Boolean(req.session.isAdmin)
  res.locals.currentPath = req.path
  res.locals.brandName = process.env.PORTAL_NAME || 'CMS Records'
  res.locals.appVersion=appVersion
  res.locals.guestEnabled = process.env.GUEST_LINKS_ENABLED==='true'
  res.locals.aiEnabled = process.env.AI_ENABLED==='true'
  if(req.session.user || req.session.isAdmin) res.set('Cache-Control','private, no-store')
  next()
})

// Legacy direct file URLs must not bypass archive access/deletion checks.
app.get('/spaces/:room/:file',async(req,res)=>{
 if(!req.session?.isAdmin)return res.sendStatus(401)
 const row=await getHistoryCollection().findOne({coSpaceId:req.params.room,fileName:req.params.file,deletedAt:{$exists:false},retentionJob:{$exists:false},videoDeletedAt:{$exists:false}},{projection:{id:1}})
 if(!row)return res.sendStatus(404)
 res.redirect(302,'/recordings/'+encodeURIComponent(row.id)+(req.query.download==='1'?'?download=1':'/media'))
})

// Detect browser language or `lang` cookie and inject `res.locals.t` into Eta views
app.use(i18nMiddleware)

// Register main Web UI routes
app.get('/auth/oidc', beginOidc)
app.get('/auth/callback', finishOidc)
app.get('/recordings/:id', recordingPage)
app.get('/recordings/:id/media', serveRecording)
app.get('/recordings/:id/export/:kind', exportRecording)
app.post('/recordings/:id/access', updateAccess)
app.post('/recordings/:id/metadata', updateMetadata)
app.post('/recordings/:id/guest', changeGuest)
app.get('/guest/:token', guestMedia)
app.get('/operations/queues', queuesPage)
app.post('/operations/queues/:id/retry', retryJob)
app.post('/operations/queues/:id/control', controlAiJob)
app.post('/operations/queues/:id/reattribute', reattributeSpeakers)
app.post('/operations/queues/:id/diarize', queueDiarization)
app.get('/operations/ai-settings', aiSettingsPage)
app.post('/operations/ai-settings', updateAiSettings)
app.get('/operations/performance',performancePage)
app.get('/operations/diagnostics', diagnosticsPage)
app.get('/operations/diagnostics/cms', cmsDiagnostics)
app.get('/operations/diagnostics/logs', diagnosticLogs)
app.post('/operations/diagnostics/smtp', checkSmtp)
app.post('/operations/diagnostics/test-mail', testMail)
app.post('/operations/diagnostics/media-cache/clear',clearMediaCache)
app.get('/operations/retention',retentionPage)
app.post('/operations/retention',updateRetention)
app.get('/operations/retention/:id/delete',deletionPage)
app.post('/operations/retention/:id/delete',deleteRecords)
app.post('/operations/retention/:id/recover',recoverJob)
app.post('/operations/retention/bulk-delete',deleteRecords)
app.post('/operations/retention/bulk-protection',bulkProtection)
app.get('/my-recordings', myRecordings)
app.use('/', webRoutes)

// Configure XML body parser and debug logging for incoming CDR events
const cdrAllowed = new Set((process.env.CDR_ALLOWED_IPS || '').split(',').map(s => s.trim()).filter(Boolean))
if (!cdrAllowed.size) throw new Error('CDR_ALLOWED_IPS is required')
cdrApp.use((req, res, next) => cdrAllowed.has(req.socket.remoteAddress?.replace(/^::ffff:/, '')) ? next() : res.sendStatus(403))
cdrApp.use(express.text({ type: '*/xml', limit: '1mb' }))

cdrApp.use((req, res, next) => {
  if (req.method === 'POST') {
    logger.debug(`--- [RAW CDR INCOMING] ---\nSource: ${req.ip}\nPayload length: ${req.body?.length || 0}\n--------------------------`)
  }
  next()
})

// Parse incoming XML CDR payload and dispatch individual records for processing
cdrApp.post('/', async (req, res) => {
  try {
    if (!req.body) return res.sendStatus(400)
    const xml = parser.parse(req.body)
    const records = [xml.records?.record].flat().filter(Boolean)
    for (const record of records) {
      await handleCdrRecord(record, global.io)
    }
  } catch (e) {
    logger.error(`❌ CDR persistence error: ${e.message}`)
    return res.sendStatus(503)
  }
  res.sendStatus(200)
})

// Initialize HTTPS servers, Socket.IO real-time channel, background health checks, and cron jobs
const ssl = { cert: await fsp.readFile('./certs/server.crt'), key: await fsp.readFile('./certs/server.key') }
const webServer = https.createServer(ssl, app)

global.io = new Server(webServer)
global.io.engine.use(sessionMiddleware)
global.io.use((socket, next) => socket.request.session?.isAdmin ? next() : next(new Error('Unauthorized')))
app.set('io', global.io)
await dbReady
await loadRetention()
await startCmsEvents()
await startCdrWorker(global.io)
startPerformance()
await startDurableWorkers(global.io)
startMediaMaintenance()
await startRetention(global.io)
startHealthCheck(global.io)
startAiHealthCheck(global.io)

// Original recordings and archive are retained; cleanup must not run against shared storage.

const addresses=listenerUrls({publicHost:PUBLIC_HOST,webPort:WEB_PORT,cdrPort:CDR_PORT,cdrBindIp:process.env.CDR_BIND_IP})
webServer.listen(WEB_PORT, () => logger.info(`🌐 Web UI: ${addresses.web} (listener TCP ${WEB_PORT})`))
https.createServer(ssl, cdrApp).listen(CDR_PORT, () => logger.info(`📡 CDR: ${addresses.cdr} (listener TCP ${CDR_PORT})`))
