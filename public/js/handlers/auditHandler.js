import {escapeHtml} from '../escapeHtml.js'
/**
 * @file public/js/handlers/auditHandler.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Prepends a newly received media access audit log entry to the top of the audit table,
 * highlights it briefly, and caps the rendered DOM rows at 50 items.
 *
 * @param {{
 *   timeText: string,
 *   ip: string,
 *   action: 'download'|'view'|string,
 *   confName: string,
 *   fileName: string
 * }} log - Real-time audit event payload from Socket.IO (`new_audit_log`).
 * @returns {void}
 */
export function handleNewAuditLog(log) {
  const auditBody = document.getElementById('audit-table-body')
  if (!auditBody) return
  if (auditBody.innerHTML.includes(window.t('audit.empty'))) auditBody.innerHTML = ''

  const badge =
    log.action === 'download'
      ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"><i class="fa-solid fa-cloud-arrow-down"></i>${window.t('audit.download')}</span>`
      : `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><i class="fa-solid fa-play"></i>${window.t('audit.view')}</span>`

  auditBody.insertAdjacentHTML(
    'afterbegin',
    `
    <tr class="bg-blue-50/40 dark:bg-blue-950/20 transition-colors">
      <td class="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">${escapeHtml(log.timeText)}</td>
      <td>${escapeHtml(log.actorName||log.actor||'Не указан')}</td>
      <td class="px-4 py-3 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-nowrap">${escapeHtml(log.ip)}</td>
      <td class="px-4 py-3 whitespace-nowrap">${badge}</td>
      <td class="px-4 py-3">
        <div class="font-semibold text-slate-900 dark:text-white text-xs">${escapeHtml(log.confName)}</div>
        <div class="text-[11px] font-mono text-slate-400 mt-0.5">${escapeHtml(log.fileName)}</div>
      </td>
    </tr>
  `,
  )

  setTimeout(() => auditBody.firstElementChild?.classList.remove('bg-blue-50/40', 'dark:bg-blue-950/20'), 2000)
  while (auditBody.children.length > 50) auditBody.lastElementChild.remove()
}
