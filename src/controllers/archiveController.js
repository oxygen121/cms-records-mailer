import {logChange} from '../utils/auditRepository.js'
/**
 * @file src/controllers/archiveController.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { getPaginatedHistory, getLatestHistory } from '../utils/db.js'
import { sendRecordingEmail } from '../services/mailer.js'
import { recordingsCache } from '../cdrProcessor.js'
import * as healthService from '../services/healthCheck.js'
import {renderCmsTopology} from '../../public/js/cmsTopologyView.js'
import logger from '../utils/logger.js'
import {recordingTranscript} from '../utils/recordingTranscript.js'
import {liveFilter} from '../utils/retentionPolicy.js'

/**
 * Renders the main real-time monitoring dashboard (`views/index.html`).
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {Promise<void>}
 */
export async function renderDashboard(req, res) {
  try {
    const currentServers = healthService.cmsServers || []
    const firstServerUrl = currentServers.at(0)?.url || 'localhost'
    const latestHistory = await getLatestHistory(10)

    res.render('index', {
      recordings: Array.from(recordingsCache.entries()),
      history: latestHistory,
      servers: currentServers,
      cmsHtml:renderCmsTopology(currentServers,{mongo:true}),
      config: { baseUrl: firstServerUrl },
    })
  } catch (err) {
    logger.error(`❌ [Route Error] Failed to render dashboard: ${err.message}`)
    res.status(500).send('Internal Server Error')
  }
}

/**
 * Renders the paginated full archive page (`views/archive.html`) with search filtering.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {Promise<void>}
 */
export async function renderArchive(req, res) {
  try {
    const search = req.query.search || ''
    const page = parseInt(req.query.page, 10) || 1
    const limit = 20

    const archiveData = await getPaginatedHistory({ search, page, limit })
    const currentServers = healthService.cmsServers || []

    res.render('archive', {
      history: archiveData.items,
      servers: currentServers,
      recordings: Array.from(recordingsCache.entries()),
      pagination: {
        total: archiveData.total,
        currentPage: archiveData.currentPage,
        totalPages: archiveData.totalPages,
        search,
      },
    })
  } catch (err) {
    logger.error(`❌ [Route Archive Error] Failed to render archive view: ${err.message}`)
    res.status(500).send('Internal Server Error')
  }
}

/**
 * Returns AI-generated summary and full transcript metadata for a specific recording ID (JSON).
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {Promise<void>}
 */
export async function getRecordAiData(req, res) {
  try {
    const dbCollection = global.dbCollection
    if (!dbCollection) return res.status(500).json({ error: 'Database not initialized' })

    const entry = await dbCollection.findOne({ id: req.params.id,...liveFilter }, { projection: { _id: 0, id: 1, name: 1, time: 1, duration: 1, aiStatus: 1, summary: 1, transcript: 1, transcriptSegments:1,participants:1,speakerIntervals:1,callId:1,aiError: 1 } })
    if (!entry) return res.status(404).json({ error: 'Recording not found' })

    entry.transcript=recordingTranscript(entry)
    delete entry.transcriptSegments;delete entry.participants;delete entry.speakerIntervals;delete entry.callId
    res.json(entry)
  } catch (err) {
    logger.error(`❌ [API Record AI Error]: ${err.message}`)
    res.status(500).json({ error: err.message })
  }
}

/**
 * Manually triggers re-delivery of a recording notification email and updates status via Socket.IO.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {Promise<void>}
 */
export async function resendMail(req, res) {
  const recId = req.params.id

  try {
    const dbCollection = global.dbCollection
    if (!dbCollection) return res.status(500).send('Database not initialized')

    const entry = await dbCollection.findOne({ id: recId,...liveFilter })
    if (!entry) return res.status(404).send('Recording not found in archive')

    const queued = await dbCollection.updateOne({id:recId,...liveFilter,videoDeletedAt:{$exists:false},mailStatus:{$ne:'processing'}},{$set:{mailStatus:'pending',mailAttempts:0,mailNext:new Date()}})
    if (!queued.matchedCount) return res.sendStatus(409)
    global.io?.emit('update_mail_status',{id:recId,mailStatus:'pending'})

    res.sendStatus(200)
  } catch (err) {
    logger.error(`❌ [API Resend Error] Request handling failed: ${err.message}`)
    res.status(500).send(err.message)
  }
}

/**
 * Toggles the retention lock (`isLocked`) flag for a recording to protect it from 30-day auto-cleanup.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {Promise<void>}
 */
export async function toggleRecordLock(req, res) {
  const recId = req.params.id

  try {
    const dbCollection = global.dbCollection
    if (!dbCollection) return res.status(500).send('Database not initialized')

    const entry = await dbCollection.findOne({ id: recId,...liveFilter })
    if (!entry) return res.status(404).send('Recording not found')

    const newLockStatus = !entry.isLocked

    const result=await dbCollection.updateOne({ id: recId,...liveFilter }, { $set: { isLocked: newLockStatus } })
    if(!result.matchedCount)return res.sendStatus(409)
    if(result.modifiedCount)await logChange(req,entry.name,[newLockStatus?'Защита включена':'Защита снята'])
    logger.info(`🔒 [MongoDB Lock Toggle] Recording ${recId} lock status updated to: ${newLockStatus}`)

    if (global.io) {
      global.io.emit('update_lock_status', { id: recId, isLocked: newLockStatus })
      global.io.emit('update_dashboard_history', await getLatestHistory(10))
    }

    res.sendStatus(200)
  } catch (err) {
    logger.error(`❌ [API Lock Error] Failed to toggle lock status: ${err.message}`)
    res.status(500).send(err.message)
  }
}

/**
 * Persists an updated `mailStatus` in MongoDB and broadcasts real-time updates to dashboard clients.
 *
 * @param {import('mongodb').Collection} dbCollection - MongoDB `history` collection.
 * @param {string} recId - Recording identifier.
 * @param {'pending'|'success'|'failed'} mailStatus - New delivery status.
 * @returns {Promise<void>}
 */
async function broadcastMailStatusUpdate(dbCollection, recId, mailStatus) {
  await dbCollection.updateOne({ id: recId }, { $set: { mailStatus } })

  if (global.io) {
    global.io.emit('update_mail_status', { id: recId, mailStatus })
    global.io.emit('update_dashboard_history', await getLatestHistory(10))
  }
}
