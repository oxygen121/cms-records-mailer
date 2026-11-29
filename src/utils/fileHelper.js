/**
 * @file src/utils/fileHelper.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { exec, spawn } from 'child_process'
import util from 'util'
import path from 'path'
import logger from './logger.js'
import fsp from 'fs/promises'

const execPromise = util.promisify(exec)

const AI_ENABLED = process.env.AI_ENABLED === 'true'
const AI_TMP_DIR = process.env.AI_TMP_DIR || '/mnt/records/ai_tmp'
const AI_CHUNK_DURATION_SEC = Number(process.env.AI_CHUNK_DURATION_SEC) || 900

/**
 * Polls a file on disk/NFS until its byte size stabilizes across consecutive checks,
 * ensuring the recording process has finished flushing data before post-processing.
 *
 * @param {string} filePath - Absolute path to the target recording file.
 * @param {number} [maxAttempts=15] - Maximum number of 2-second polling intervals.
 * @returns {Promise<number>} Stabilized file size in bytes, or 0 if unavailable.
 */
export async function waitForFileReady(filePath, maxAttempts = 15) {
  let previousSize = -1

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const stats = await fsp.stat(filePath)

      // File is considered ready once it is non-empty and its size remains unchanged
      if (stats.size > 0 && stats.size === previousSize) {
        return stats.size
      }
      previousSize = stats.size
    } catch {
      // File has not appeared on the filesystem yet; keep polling
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }

  return previousSize > 0 ? previousSize : 0
}

/**
 * Optimizes an MP4 file for progressive web streaming (`movflags +faststart`) by relocating
 * the `moov` atom to the beginning of the container. When AI processing is enabled,
 * simultaneously extracts and segments 16 kHz mono PCM WAV audio chunks in a single FFmpeg pass.
 *
 * @param {string} filePath - Absolute path to the source MP4 file.
 * @param {string|null} [recId=null] - Recording identifier used to name the temporary audio chunks directory.
 * @returns {Promise<{success: boolean, chunksDir: string|null}>} Processing result and path to extracted audio chunks.
 */
export async function optimizeVideoForStreaming(filePath, recId = null) {
  const tempPath = `${filePath}.tmp.mp4`
  const shouldExtractAudio = AI_ENABLED && Boolean(recId)
  const chunksDir = shouldExtractAudio ? path.join(AI_TMP_DIR, String(recId)) : null

  try {
    logger.info(`🎬 [FFmpeg] Starting FastStart${shouldExtractAudio ? ' and audio extraction' : ''}: ${filePath}`)
    const startTime = Date.now()

    // Build optional secondary output arguments for segmented 16kHz mono WAV extraction
    let audioOutputArgs = ''
    if (chunksDir) {
      await fsp.mkdir(chunksDir, { recursive: true })
      const chunkPattern = path.join(chunksDir, 'chunk_%03d.wav')
      audioOutputArgs = `-vn -acodec pcm_s16le -ar 16000 -ac 1 -f segment -segment_time ${AI_CHUNK_DURATION_SEC} "${chunkPattern}"`
    }

    // Stream-copy video/audio into faststart MP4 while optionally extracting WAV segments
    await execPromise(`ffmpeg -y -i "${filePath}" -c copy -movflags faststart "${tempPath}" ${audioOutputArgs}`)

    // Atomically replace the original recording with the faststart-optimized file
    await fsp.unlink(filePath)
    await fsp.rename(tempPath, filePath)

    const duration = ((Date.now() - startTime) / 1000).toFixed(1)
    logger.info(`✅ [FFmpeg OK] File prepared successfully in ${duration} sec.`)
    return { success: true, chunksDir }
  } catch (err) {
    logger.error(`❌ [FFmpeg Error] Processing failed: ${err.message}`)

    // Clean up partial temporary artifacts on failure
    try {
      await fsp.unlink(tempPath)
    } catch {}
    if (chunksDir) {
      try {
        await fsp.rm(chunksDir, { recursive: true, force: true })
      } catch {}
    }

    return { success: false, chunksDir: null }
  }
}

// Read-only audio extraction; no temporary files are created on the recording share.
export async function extractAudioChunks(filePath) {
  await fsp.mkdir(AI_TMP_DIR, { recursive: true })
  const chunksDir = await fsp.mkdtemp(path.join(AI_TMP_DIR, 'recording-'))
  try {
    await new Promise((resolve, reject) => {
      const child = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-i', filePath, '-map', '0:a:0', '-vn', '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1', '-f', 'segment', '-segment_time', String(AI_CHUNK_DURATION_SEC), path.join(chunksDir, 'chunk_%03d.wav')], { stdio: 'ignore' })
      child.once('error', reject)
      child.once('close', code => code === 0 ? resolve() : reject(new Error('FFmpeg audio extraction failed: ' + code)))
    })
    return chunksDir
  } catch (err) {
    await fsp.rm(chunksDir, { recursive: true, force: true })
    logger.error(err.message)
    return null
  }
}
