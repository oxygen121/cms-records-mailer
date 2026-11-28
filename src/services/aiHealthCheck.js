/**
 * @file src/services/aiHealthCheck.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { exec } from 'child_process'
import util from 'util'
import path from 'path'
import logger from '../utils/logger.js'

const execPromise = util.promisify(exec)

const AI_ENABLED = process.env.AI_ENABLED === 'true'
const WHISPER_BASE = (process.env.WHISPER_API_URL || 'http://127.0.0.1:8080').replace(/\/inference\/?$/, '').replace(/\/+$/, '')
const LLAMA_BASE = (process.env.LLAMA_API_URL || 'http://127.0.0.1:8081').replace(/\/v1\/chat\/completions\/?$/, '').replace(/\/+$/, '')

/**
 * Shared reactive state tracking availability and active model names
 * for local Whisper and Llama inference servers.
 */
export const aiStatusState = {
  enabled: AI_ENABLED,
  whisper: {
    online: false,
    model: process.env.WHISPER_MODEL_NAME || 'whisper',
  },
  llama: {
    online: false,
    model: process.env.LLAMA_MODEL_NAME || 'llama',
  },
}

/**
 * Inspects running OS processes (`ps -eo args`) to auto-detect loaded model filenames
 * for `whisper-server` and `llama-server` when explicit names are not set via environment variables.
 *
 * @returns {Promise<void>}
 */
async function detectModelNamesFromProcess() {
  try {
    const { stdout } = await execPromise('ps -eo args')
    const lines = stdout.split('\n')

    for (const line of lines) {
      if (line.includes('whisper-server') && !process.env.WHISPER_MODEL_NAME) {
        const match = line.match(/-m\s+([^\s]+)/)
        const modelPath = match?.at(1)
        if (modelPath) {
          aiStatusState.whisper.model = path.basename(modelPath, '.bin').replace(/^ggml-/, '')
        }
      }
      if (line.includes('llama-server') && !process.env.LLAMA_MODEL_NAME) {
        const match = line.match(/-m\s+([^\s]+)/)
        const modelPath = match?.at(1)
        if (modelPath) {
          aiStatusState.llama.model = path.basename(modelPath, '.gguf')
        }
      }
    }
  } catch {
    // Ignore errors if `ps` is unavailable or restricted in the runtime environment
  }
}

/**
 * Probes local Whisper and Llama HTTP endpoints, updates `aiStatusState`,
 * and broadcasts the status payload to connected Socket.IO dashboard clients.
 *
 * @param {import('socket.io').Server} [io] - Socket.IO server instance.
 * @returns {Promise<void>}
 */
async function checkAiServices(io) {
  if (!AI_ENABLED) return

  await detectModelNamesFromProcess()

  // 1. Check Whisper ASR endpoint availability
  try {
    const res = await fetch(`${WHISPER_BASE}/`, { signal: AbortSignal.timeout(3000) })
    aiStatusState.whisper.online = res.ok
  } catch {
    aiStatusState.whisper.online = false
  }

  // 2. Check Llama LLM endpoint health and resolve active model ID via `/v1/models`
  try {
    const healthRes = await fetch(`${LLAMA_BASE}/health`, { signal: AbortSignal.timeout(3000) })
    aiStatusState.llama.online = healthRes.ok

    if (healthRes.ok && !process.env.LLAMA_MODEL_NAME) {
      const modelsRes = await fetch(`${LLAMA_BASE}/v1/models`, { signal: AbortSignal.timeout(3000) })
      if (modelsRes.ok) {
        const data = await modelsRes.json()
        const modelId = data.data?.at(0)?.id
        if (modelId) {
          aiStatusState.llama.model = path.basename(modelId, '.gguf')
        }
      }
    }
  } catch {
    aiStatusState.llama.online = false
  }

  if (io) {
    io.emit('update_ai_health', aiStatusState)
  }
}

/**
 * Starts periodic health monitoring (every 15 seconds) for local AI services.
 *
 * @param {import('socket.io').Server} [io] - Socket.IO server instance.
 * @returns {void}
 */
export function startAiHealthCheck(io) {
  if (!AI_ENABLED) {
    logger.info('🧠 [AI Health] AI monitoring disabled (AI_ENABLED != true)')
    return
  }

  checkAiServices(io)
  setInterval(() => checkAiServices(io), 15000)
  logger.info('🧠 [AI Health] Monitoring for local Whisper and Llama services started')
}
