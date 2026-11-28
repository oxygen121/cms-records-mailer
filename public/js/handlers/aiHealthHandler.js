/**
 * @file public/js/handlers/aiHealthHandler.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Updates the top navigation bar status indicators and active model labels
 * for local Whisper and Llama services upon receiving `update_ai_health`.
 *
 * @param {{
 *   whisper?: {online: boolean, model?: string},
 *   llama?: {online: boolean, model?: string}
 * }} state - Current AI service health payload.
 * @returns {void}
 */
export function handleAiHealthUpdate(state) {
  if (!state) return

  const whisperDot = document.getElementById('nav-whisper-dot')
  const whisperModel = document.getElementById('nav-whisper-model')
  const llamaDot = document.getElementById('nav-llama-dot')
  const llamaModel = document.getElementById('nav-llama-model')

  if (whisperDot && state.whisper) {
    whisperDot.className = `w-1.5 h-1.5 rounded-full ${state.whisper.online ? 'bg-emerald-500' : 'bg-rose-500'}`
  }
  if (whisperModel && state.whisper?.model) {
    whisperModel.textContent = state.whisper.model
  }

  if (llamaDot && state.llama) {
    llamaDot.className = `w-1.5 h-1.5 rounded-full ${state.llama.online ? 'bg-emerald-500' : 'bg-rose-500'}`
  }
  if (llamaModel && state.llama?.model) {
    llamaModel.textContent = state.llama.model
  }
}
