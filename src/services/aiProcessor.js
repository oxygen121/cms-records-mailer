/**
 * @file src/services/aiProcessor.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import fsp from 'fs/promises'
import path from 'path'
import logger from '../utils/logger.js'
import { getLatestHistory } from '../utils/db.js'
import { sendAiSummaryEmail } from './mailer.js'
import { transcribeAudioChunk } from './whisperClient.js'
import { generateMeetingSummary } from './llmSummarizer.js'

const AI_ENABLED = process.env.AI_ENABLED === 'true'
const CHUNK_DURATION_SEC = Number(process.env.AI_CHUNK_DURATION_SEC) || 900

/**
 * Sequential in-memory FIFO queue for AI transcription and summarization jobs.
 * Prevents concurrent CPU/GPU overload on local inference services.
 * @type {Array<object>}
 */
const taskQueue = []
let isProcessing = false

/**
 * Enqueues a recording's extracted audio chunks for asynchronous AI processing.
 *
 * @param {object} job - Processing job payload.
 * @param {string} job.recId - Unique recording identifier.
 * @param {string} job.chunksDir - Directory containing segmented `.wav` audio chunks.
 * @param {string} job.confName - Conference display name.
 * @param {string|string[]} job.recipient - Email recipient(s) for the summary report.
 * @param {string} job.durationText - Formatted recording duration string.
 * @param {import('socket.io').Server} [job.io] - Socket.IO server instance.
 * @returns {void}
 */
export function enqueueAiProcessing(job) {
  if (!AI_ENABLED || !job.chunksDir) return
  taskQueue.push(job)
  logger.info(`🧠 [AI Queue] Job ${job.recId} added to queue. Queue size: ${taskQueue.length}`)
  processNextJob()
}

/**
 * Processes the next pending AI job from the queue:
 * transcribes audio segments, generates a meeting summary, updates DB/UI status,
 * delivers the summary email, and removes temporary audio artifacts.
 *
 * @returns {Promise<void>}
 */
async function processNextJob() {
  if (isProcessing || taskQueue.length === 0) return

  isProcessing = true
  const job = taskQueue.shift()
  const { recId, chunksDir, confName, recipient, durationText, io } = job

  try {
    logger.info(`🧠 [AI Start] Starting AI processing for meeting ${recId} (${confName})`)
    await updateDbAndNotify(recId, { aiStatus: 'processing' }, io)

    const fullTranscript = await transcribeDirectoryChunks(recId, chunksDir)

    logger.info(`📝 [LLM] Generating summary for ${recId} (transcript length: ${fullTranscript.length} chars)...`)
    const summary = await generateMeetingSummary(confName, fullTranscript)

    await updateDbAndNotify(
      recId,
      {
        aiStatus: 'done',
        transcript: fullTranscript,
        summary,
      },
      io,
    )

    if (recipient) {
      try {
        await sendAiSummaryEmail(recipient, confName, durationText, summary, fullTranscript)
        await updateDbAndNotify(recId, {aiMailStatus: process.env.AI_EMAIL_ENABLED === 'false' ? 'skipped' : 'success'}, io)
      } catch (err) {
        await updateDbAndNotify(recId, {aiMailStatus:'failed',aiMailError:err.message}, io)
      }
    }

    logger.info(`✅ [AI Done] Transcription and summary completed for ${recId}`)
  } catch (err) {
    logger.error(`❌ [AI Error] Processing failed for ${recId}: ${err.message}`)
    await updateDbAndNotify(recId, { aiStatus: 'failed', aiError: err.message }, io)
  } finally {
    // Always clean up temporary WAV chunks directory after processing or error
    try {
      await fsp.rm(chunksDir, { recursive: true, force: true })
    } catch (cleanupErr) {
      logger.warn(`⚠️ Failed to remove temporary directory ${chunksDir}: ${cleanupErr.message}`)
    }

    isProcessing = false
    processNextJob()
  }
}

/**
 * Reads all `.wav` chunks in chronological order, transcribes them sequentially,
 * and joins non-empty segments with `HH:MM:SS` start timecodes.
 *
 * @param {string} recId - Recording identifier for logging.
 * @param {string} chunksDir - Directory containing segmented `.wav` files.
 * @returns {Promise<string>} Combined timestamped transcript.
 */
export async function transcribeDirectoryChunks(recId, chunksDir) {
  const files = (await fsp.readdir(chunksDir)).filter((f) => f.endsWith('.wav')).sort()

  if (files.length === 0) {
    throw new Error('No audio chunks found (recording may contain no audio track)')
  }

  const transcriptParts = []
  for (let i = 0; i < files.length; i++) {
    const chunkPath = path.join(chunksDir, files.at(i))
    const timeLabel = formatTimecode(i * CHUNK_DURATION_SEC)

    logger.info(`🎙️ [Whisper] Transcribing chunk ${i + 1}/${files.length} (${recId})...`)
    const chunkText = await transcribeAudioChunk(chunkPath)

    if (chunkText) {
      transcriptParts.push(`[${timeLabel}]\n${chunkText}`)
    }
  }

  const fullTranscript = transcriptParts.join('\n\n')
  if (!fullTranscript.trim()) {
    throw new Error('Transcribed text is empty (silent recording)')
  }

  return fullTranscript
}

/**
 * Formats an elapsed second count into an `HH:MM:SS` timestamp string.
 *
 * @param {number} totalSeconds - Total elapsed seconds.
 * @returns {string} Formatted `HH:MM:SS` timecode.
 */
function formatTimecode(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
}

/**
 * Persists AI status updates to MongoDB and broadcasts changes via Socket.IO.
 *
 * @param {string} recId - Recording identifier.
 * @param {object} fields - Document fields to update.
 * @param {import('socket.io').Server} [io] - Socket.IO server instance.
 * @returns {Promise<void>}
 */
async function updateDbAndNotify(recId, fields, io) {
  if (global.dbCollection) {
    await global.dbCollection.updateOne({ id: recId }, { $set: fields })
  }
  if (io) {
    io.emit('update_ai_status', { id: recId, ...fields })
    const latest = await getLatestHistory(10)
    io.emit('update_dashboard_history', latest)
  }
}
