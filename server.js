/**
 * @file server.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config'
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
import { initCronJobs } from './src/utils/cronScheduler.js'
import { i18nMiddleware } from './src/utils/i18n.js'
import logger from './src/utils/logger.js'
import { handleCdrRecord } from './src/cdrProcessor.js'
import webRoutes from './src/routes/webRoutes.js'

// Initialize separate Express instances for the Web UI and incoming CDR webhooks
const app = express()
const cdrApp = express()

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' })
const WEB_PORT = Number(process.env.WEB_PORT) || 5000
const CDR_PORT = Number(process.env.CDR_PORT) || 443
const STORAGE_PATH = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'
const PUBLIC_HOST = process.env.RECORDER_STORAGE_SERVER || 'localhost'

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

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'cms-recorder-secret-key-2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: false,
      maxAge: 8 * 60 * 60 * 1000, // 8 hours
    },
  }),
)

// Expose current AI service health status to all Eta templates
app.use((req, res, next) => {
  res.locals.aiHealth = aiStatusState
  next()
})

// Serve recorded MP4 files with audit logging and inline/attachment disposition toggle
app.use(
  '/spaces',
  auditMiddleware,
  express.static(STORAGE_PATH, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.mp4')) {
        if (res.req.url.includes('download=1')) {
          res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(path.basename(filePath))}"`)
        } else {
          res.setHeader('Content-Disposition', 'inline')
        }
        res.setHeader('Content-Type', 'video/mp4')
      }
    },
  }),
)

// Detect browser language or `lang` cookie and inject `res.locals.t` into Eta views
app.use(i18nMiddleware)

// Register main Web UI routes
app.use('/', webRoutes)

// Configure XML body parser and debug logging for incoming CDR events
cdrApp.use(express.text({ type: '*/xml' }))

cdrApp.use((req, res, next) => {
  if (req.method === 'POST') {
    logger.debug(`--- [RAW CDR INCOMING] ---\nSource: ${req.ip}\nPayload: ${req.body || '[EMPTY BODY]'}\n--------------------------`)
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
      handleCdrRecord(record, global.io)
    }
  } catch (e) {
    logger.error(`❌ XML parsing error in cdrApp: ${e.message}`)
  }
  res.sendStatus(200)
})

// Initialize HTTPS servers, Socket.IO real-time channel, background health checks, and cron jobs
const ssl = { cert: await fsp.readFile('./certs/server.crt'), key: await fsp.readFile('./certs/server.key') }
const webServer = https.createServer(ssl, app)

global.io = new Server(webServer)
app.set('io', global.io)
startHealthCheck(global.io)
startAiHealthCheck(global.io)

initCronJobs()

webServer.listen(WEB_PORT, () => logger.info(`🌐 Web UI: https://${PUBLIC_HOST}:${WEB_PORT}`))
https.createServer(ssl, cdrApp).listen(CDR_PORT, () => logger.info(`📡 CDR: https://${PUBLIC_HOST}:${CDR_PORT}`))
