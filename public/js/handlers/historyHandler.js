import {escapeHtml} from '../escapeHtml.js'
/**
 * @file public/js/handlers/historyHandler.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Re-renders the latest 10 recordings table on the main dashboard
 * upon receiving an `update_dashboard_history` Socket.IO event.
 *
 * @param {Array<object>} history - List of recent recording archive documents.
 * @returns {void}
 */
export function handleDashboardHistoryUpdate(history) {
  const kpi=document.getElementById('kpi-history');if(kpi)kpi.textContent=String(Math.min(history?.length||0,10))
  const historyBody = document.getElementById('history-body')
  if (!historyBody) return

  if (!history || history.length === 0) {
    historyBody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-xs text-slate-400">${window.t('history.emptyHistory')}</td></tr>`
    return
  }

  historyBody.innerHTML = history
    .slice(0, 10)
    .map(
      (item) => `
    <tr id="history-row-${escapeHtml(item.id)}" class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
      <td class="px-4 py-3.5 whitespace-nowrap">
        <div class="font-semibold text-slate-900 dark:text-white text-xs">${escapeHtml(item.time)}</div>
        <div class="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">${escapeHtml(item.duration)} • ${escapeHtml(item.fileSize || '—')}</div>
      </td>
      <td class="px-4 py-3.5">
        <div class="font-semibold text-slate-900 dark:text-white">${escapeHtml(item.name || window.t('active.fetching'))}</div>
        <div class="text-xs text-blue-600 dark:text-blue-400 mt-0.5"><i class="fa-solid fa-envelope mr-1"></i>${escapeHtml(item.recipient)}</div>
      </td>
      <td class="px-4 py-3.5 whitespace-nowrap">
        <div class="flex flex-col gap-1 items-start">
          <span id="mail-status-${escapeHtml(item.id)}">${window.renderMailBadge(item.mailStatus)}</span>
          <span id="ai-status-${escapeHtml(item.id)}">${window.renderAiBadge(item.aiStatus, item.aiError)}</span>
        </div>
      </td>
      <td class="px-4 py-3.5 whitespace-nowrap text-right">
        <div class="inline-flex items-center gap-1.5">
          <button type="button" id="ai-btn-${escapeHtml(item.id)}" data-action="open-ai" data-id="${escapeHtml(item.id)}" class="${item.aiStatus === 'done' ? '' : 'hidden'} p-2 rounded-lg text-purple-600 dark:text-purple-400 bg-purple-50 hover:bg-purple-100 dark:bg-purple-500/10 dark:hover:bg-purple-500/20 border border-purple-200/80 dark:border-purple-500/30 transition-colors cursor-pointer" title="${window.t('history.btnAi')}">
            <i class="fa-solid fa-brain w-3.5 h-3.5"></i>
          </button>
          <a href="/recordings/${encodeURIComponent(item.id)}" target="_blank" class="p-2 rounded-lg text-emerald-600 dark:text-emerald-400 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 border border-emerald-200/80 dark:border-emerald-500/30 transition-colors" title="${window.t('history.btnWatch')}"><i class="fa-solid fa-eye w-3.5 h-3.5"></i></a>
          <a href="/recordings/${encodeURIComponent(item.id)}?download=1" class="p-2 rounded-lg text-blue-600 dark:text-blue-400 bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/10 dark:hover:bg-blue-500/20 border border-blue-200/80 dark:border-blue-500/30 transition-colors" title="${window.t('history.btnDownload')}"><i class="fa-solid fa-download w-3.5 h-3.5"></i></a>
          <button type="button" data-action="resend-mail" data-id="${escapeHtml(item.id)}" class="p-2 rounded-lg text-amber-600 dark:text-amber-400 bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/10 dark:hover:bg-amber-500/20 border border-amber-200/80 dark:border-amber-500/30 transition-colors cursor-pointer" title="${window.t('history.btnResend')}"><i class="fa-solid fa-envelope w-3.5 h-3.5"></i></button>
        </div>
      </td>
    </tr>
  `,
    )
    .join('')
}

/**
 * Updates the email delivery badge in-place for a specific recording row.
 *
 * @param {{id: string, mailStatus: string}} data - Mail status update payload.
 * @returns {void}
 */
export function handleMailStatusUpdate(data) {
  const el = document.getElementById(`mail-status-${data.id}`)
  if (el) el.innerHTML = window.renderMailBadge(data.mailStatus)
}

/**
 * Updates the AI processing badge and reveals the AI modal button once completed.
 *
 * @param {{id: string, aiStatus: string, aiError?: string}} data - AI status update payload.
 * @returns {void}
 */
export function handleAiStatusUpdate(data) {
  const container = document.getElementById(`ai-status-${data.id}`)
  const btn = document.getElementById(`ai-btn-${data.id}`)
  if (container) container.innerHTML = window.renderAiBadge(data.aiStatus, data.aiError)
  if (btn) btn.classList.toggle('hidden', data.aiStatus !== 'done')
}

/**
 * Updates the visual state and tooltip of the retention lock button in the archive table.
 *
 * @param {{id: string, isLocked: boolean}} data - Lock state update payload.
 * @returns {void}
 */
export function handleLockStatusUpdate(data) {
  const btn = document.getElementById(`lock-btn-${data.id}`)
  const icon = document.getElementById(`lock-icon-${data.id}`)
  if (!btn || !icon) return
  const label=document.getElementById('retention-label-'+data.id);if(label)label.textContent=data.isLocked?'Защищена':'Снята защита · обновите страницу'

  if (data.isLocked) {
    btn.className = 'p-2 rounded-lg border transition-colors cursor-pointer text-rose-600 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-500/10 dark:border-rose-500/30'
    icon.className = 'fa-solid fa-lock w-3.5 h-3.5'
    btn.title = window.t('history.btnLocked')
  } else {
    btn.className = 'p-2 rounded-lg border transition-colors cursor-pointer text-slate-500 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800 dark:border-slate-700'
    icon.className = 'fa-solid fa-lock-open w-3.5 h-3.5'
    btn.title = window.t('history.btnUnlocked')
  }
}

/**
 * Triggers manual email re-delivery for a recording via `/api/resend-mail/:id`.
 *
 * @param {string} recId - Unique recording identifier.
 * @param {HTMLButtonElement} [btnEl] - Optional trigger button element to disable during request.
 * @returns {Promise<void>}
 */
export async function resendMail(recId, btnEl) {
  const el = document.getElementById(`mail-status-${recId}`)
  if (el) el.innerHTML = window.renderMailBadge('pending')

  if (btnEl) {
    btnEl.disabled = true
    btnEl.classList.add('opacity-50')
  }

  try {
    const res = await fetch(`/api/resend-mail/${encodeURIComponent(recId)}`,{method:'POST'})
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
  } catch (err) {
    console.error('Failed to resend email:', err)
    if (el) el.innerHTML = window.renderMailBadge('failed')
  } finally {
    if (btnEl) {
      btnEl.disabled = false
      btnEl.classList.remove('opacity-50')
    }
  }
}

/**
 * Toggles the 30-day retention lock flag for a recording via `/api/toggle-lock/:id`.
 *
 * @param {string} recId - Unique recording identifier.
 * @returns {Promise<void>}
 */
export async function toggleLock(recId) {
  await fetch(`/api/toggle-lock/${encodeURIComponent(recId)}`,{method:'POST'})
}
