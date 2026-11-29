/**
 * @file src/services/whisperClient.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import fsp from 'fs/promises'
import path from 'path'

const WHISPER_BASE = (process.env.WHISPER_API_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '')
const WHISPER_URL = WHISPER_BASE.endsWith('/inference') ? WHISPER_BASE : `${WHISPER_BASE}/inference`

/**
 * Transcribes a single WAV audio chunk via the Whisper HTTP inference API.
 *
 * @param {string} wavPath - Absolute or relative path to the `.wav` audio file.
 * @returns {Promise<string>} Trimmed transcription text.
 * @throws {Error} When the Whisper server responds with a non-OK HTTP status.
 */
export async function transcribeAudioChunk(wavPath) {
  const fileBuffer = await fsp.readFile(wavPath)
  const blob = new Blob([fileBuffer], { type: 'audio/wav' })

  const formData = new FormData()
  formData.append('file', blob, path.basename(wavPath))
  formData.append('response_format', 'json')
  formData.append('temperature', '0.0')

  const response = await fetch(WHISPER_URL, {
    signal: AbortSignal.timeout(3600000),
    method: 'POST',
    body: formData,
  })

  if (!response.ok) {
    throw new Error(`Whisper HTTP ${response.status}: ${await response.text()}`)
  }

  const data = await response.json()
  return (data.text || '').trim()
}
