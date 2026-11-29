/**
 * @file src/cdrProcessor.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import path from 'path'
import { getConferenceDetails, getUserDetails } from './services/cmsApi.js'
import { extractAudioChunks, waitForFileReady } from './utils/fileHelper.js'
import { resolveRecordingRecipient } from './utils/recipientResolver.js'
import { sendRecordingEmail } from './services/mailer.js'
import { enqueueAiProcessing } from './services/aiProcessor.js'
import { saveToArchive, getLatestHistory } from './utils/db.js'
import { parseCdrPath } from './utils/pathParser.js'
import { getStartTime, calculateDuration, formatDuration } from './utils/durationHelper.js'
import logger from './utils/logger.js'

const STORAGE_SERVER = (process.env.RECORDER_STORAGE_SERVER || 'localhost').replace(/^https:\/\//, '').replace(/\/$/, '')
const STORAGE_PATH = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'

const REASON_LABELS = {
  user: 'Manual',
  disconnect: 'Disconnected',
  error: 'Error',
  normal: 'OK',
}

/**
 * In-memory map of currently active recordings indexed by recording ID.
 * @type {Map<string, {path: string, name: string, owner: string, startTime: number}>}
 */
export const recordingsCache = new Map()

/**
 * Main entry point for incoming Call Detail Record (CDR) recording events.
 * Tracks active recordings on `recordingStart` and triggers background finalization on `recordingEnd`.
 *
 * @param {object} record - Parsed XML CDR record object.
 * @param {import('socket.io').Server} [io] - Socket.IO server instance for real-time UI updates.
 * @returns {Promise<void>}
 */
export async function handleCdrRecord(record, io) {
  const recId = record.recording?.id
  if (typeof recId !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(recId)) return

  try {
    if (record.type === 'recordingStart') {
      await handleRecordingStart(recId, record.recording.path, io)
    } else if (record.type === 'recordingEnd') {
      await handleRecordingEnd(recId, record.reason || 'normal', io)
    }
  } catch (err) {
    logger.error(`❌ [CDR Process Error]: ${err.message}`)
  }
}

/**
 * Registers a newly started recording in memory and asynchronously enriches its metadata.
 *
 * @param {string} recId - Unique recording identifier.
 * @param {string} filePath - Raw recording file path from CDR.
 * @param {import('socket.io').Server} [io] - Socket.IO server instance.
 * @returns {Promise<void>}
 */
async function handleRecordingStart(recId, filePath, io) {
  const { coSpaceId } = parseCdrPath(filePath)

  recordingsCache.set(recId, {
    path: filePath,
    name: 'Fetching data...',
    owner: 'Pending...',
    startTime: getStartTime(),
  })
  if (io) io.emit('update_active', Array.from(recordingsCache.entries()))

  // Enrich active cache entry asynchronously without delaying webhook handling
  getConferenceDetails(coSpaceId).then(async ({ name, owner: ownerUserId }) => {
    let displayOwner = ownerUserId || 'Unknown'

    if (ownerUserId) {
      const safeOwnerId = String(ownerUserId).toLowerCase().trim()
      const user = await getUserDetails(safeOwnerId)
      if (user) displayOwner = user.displayName || user.email || ownerUserId
    }

    if (recordingsCache.has(recId)) {
      const currentData = recordingsCache.get(recId)
      recordingsCache.set(recId, { ...currentData, name, owner: displayOwner })
      if (io) io.emit('update_active', Array.from(recordingsCache.entries()))
    }
  })

  logger.info(`▶️ [START] Recording started in ${coSpaceId}`)
}

/**
 * Removes a finished recording from the active cache and launches post-processing.
 *
 * @param {string} recId - Unique recording identifier.
 * @param {string} reason - Recording termination reason code.
 * @param {import('socket.io').Server} [io] - Socket.IO server instance.
 * @returns {Promise<void>}
 */
async function handleRecordingEnd(recId, reason, io) {
  const cachedData = recordingsCache.get(recId)
  if (!cachedData) return

  recordingsCache.delete(recId)
  if (io) io.emit('update_active', Array.from(recordingsCache.entries()))

  const durationSec = calculateDuration(cachedData.startTime)
  logger.info(`⏹ [END] Finalizing recording ${recId}. Estimated duration: ${durationSec} sec.`)

  processFinalization(recId, cachedData.path, durationSec, reason, io)
}

/**
 * Runs background post-processing for a completed recording:
 * waits for NFS write completion, optimizes MP4 with FastStart, resolves recipients,
 * saves archive entry, enqueues AI summarization, and dispatches email notification.
 *
 * @param {string} recId - Unique recording identifier.
 * @param {string} rawPath - Raw recording path from CDR.
 * @param {number} durationSec - Calculated recording duration in seconds.
 * @param {string} reason - Termination reason code.
 * @param {import('socket.io').Server} [io] - Socket.IO server instance.
 * @returns {Promise<void>}
 */
async function processFinalization(recId, rawPath, durationSec, reason, io) {
  try {
    const { coSpaceId, fileName } = parseCdrPath(rawPath)
    const viewUrl = `https://${STORAGE_SERVER}/recordings/${encodeURIComponent(recId)}`
    const downloadUrl = `${viewUrl}?download=1`
    const physicalFile = path.resolve(STORAGE_PATH, coSpaceId, fileName)

    const durationText = formatDuration(durationSec)
    const readableReason = Object.hasOwn(REASON_LABELS, reason) ? REASON_LABELS[reason] : reason

    logger.info(`⏹ [END] Finalizing recording ${recId}. Waiting for file write completion on disk...`)

    const finalSizeBytes = await waitForFileReady(physicalFile)
    let fileSizeText = 'unknown'
    let chunksDir = null

    if (finalSizeBytes > 0) {
      fileSizeText = `${(finalSizeBytes / (1024 * 1024)).toFixed(1)} MB`
      logger.info(`📁 File stabilized. Final size: ${fileSizeText}`)


    } else {
      throw new Error(`Timed out waiting for file write on NFS: ${physicalFile}`)
    }

    const { confName, recipient, userName, ownerMissing } = await resolveRecordingRecipient(coSpaceId)

    const historyEntry = {
      id: recId,
      name: confName,
      recipient: Array.isArray(recipient) ? recipient.join(', ') : recipient,
      path: viewUrl,
      coSpaceId,
      fileName,
      ownerMissing,
      accessEmails: ownerMissing ? [] : (Array.isArray(recipient) ? recipient : [recipient]).filter(v => typeof v === 'string' && v.includes('@')).map(v => v.trim().toLowerCase()),
      time: new Date().toLocaleString('en-US'),
      duration: durationText,
      reason: readableReason,
      fileSize: fileSizeText,
      mailStatus: 'pending',
      aiStatus: process.env.AI_ENABLED === 'true' ? 'pending' : 'skipped',
      summary: null,
      transcript: null,
    }

    await saveToArchive(historyEntry)

    if (io) {
      const latestHistory = await getLatestHistory(10)
      io.emit('update_history', latestHistory)
    }

    await dispatchNotificationEmail({
      recId,
      recipient,
      recipientDisplay: historyEntry.recipient,
      viewUrl,
      downloadUrl,
      confName,
      ownerMissing,
      durationText,
      userName,
      fileSizeText,
      io,
    })

    if (process.env.AI_ENABLED === 'true') {
      chunksDir = await extractAudioChunks(physicalFile)
      if (!chunksDir) await global.dbCollection?.updateOne({id:recId},{$set:{aiStatus:'failed',aiError:'Audio extraction failed'}})
    }
    if (chunksDir) {
      enqueueAiProcessing({
        recId,
        chunksDir,
        confName,
        recipient,
        durationText,
        io,
      })
    }

    if (io) {
      const latest = await getLatestHistory(10)
      io.emit('update_dashboard_history', latest)
    }
  } catch (error) {
    logger.error(`❌ [Critical Process Error] ${recId}: ${error.message}`)
  }
}

/**
 * Sends the recording notification email and persists delivery status to MongoDB and UI.
 *
 * @param {object} params - Email dispatch parameters.
 * @returns {Promise<void>}
 */
async function dispatchNotificationEmail({
  recId,
  recipient,
  recipientDisplay,
  viewUrl,
  downloadUrl,
  confName,
  ownerMissing,
  durationText,
  userName,
  fileSizeText,
  io,
}) {
  try {
    await sendRecordingEmail(recipient, viewUrl, confName, ownerMissing, durationText, userName, fileSizeText, downloadUrl)
    logger.info(`📧 [MAIL SUCCESS] Delivered to: ${recipientDisplay}`)
    await updateMailStatus(recId, 'success', io)
  } catch (err) {
    logger.error(`📧 [MAIL ERROR] Delivery failed: ${err.message}`)
    await updateMailStatus(recId, 'failed', io)
  }
}

/**
 * Updates the email delivery status in MongoDB and broadcasts changes via Socket.IO.
 *
 * @param {string} recId - Recording identifier.
 * @param {'success'|'failed'} mailStatus - Updated delivery status.
 * @param {import('socket.io').Server} [io] - Socket.IO server instance.
 * @returns {Promise<void>}
 */
async function updateMailStatus(recId, mailStatus, io) {
  if (global.dbCollection) {
    await global.dbCollection.updateOne({ id: recId }, { $set: { mailStatus } })
  }
  if (io) {
    const latest = await getLatestHistory(10)
    io.emit('update_mail_status', { id: recId, mailStatus })
    io.emit('update_dashboard_history', latest)
  }
}
