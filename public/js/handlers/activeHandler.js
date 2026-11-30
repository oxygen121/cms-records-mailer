import {escapeHtml} from '../escapeHtml.js'
/**
 * @file public/js/handlers/activeHandler.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Re-renders the live active recordings table and updates the active counter badge
 * upon receiving an `update_active` Socket.IO broadcast.
 *
 * @param {Array<[string, {name?: string, path?: string, owner?: string}]>} recordings - Active recording `[id, data]` tuples.
 * @returns {void}
 */
export function handleActiveUpdate(recordings) {
  const kpi=document.getElementById('kpi-active');if(kpi)kpi.textContent=String(recordings.length)
  const tableBody = document.getElementById('active-recordings-body')
  const activeCountBadge = document.getElementById('active-count')

  if (activeCountBadge) activeCountBadge.textContent = recordings.length
  if (!tableBody) return

  if (recordings.length === 0) {
    tableBody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-xs text-slate-400">${window.t('active.empty')}</td></tr>`
    return
  }

  tableBody.innerHTML = recordings
    .map(
      ([id, data]) => `
    <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
      <td class="px-4 py-3 font-mono text-xs text-slate-500">${escapeHtml(id)}</td>
      <td class="px-4 py-3">
        <div class="font-semibold text-slate-900 dark:text-white">${escapeHtml(data.name || window.t('active.fetching'))}</div>
        <div class="text-[11px] font-mono text-slate-400">${escapeHtml(data.path || '')}</div>
      </td>
      <td class="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">${escapeHtml(data.owner || window.t('active.pending'))}</td>
      <td class="px-4 py-3 text-right">
        <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/30">
          <span class="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse"></span>REC
        </span>
      </td>
    </tr>
  `
    )
    .join('')
}
