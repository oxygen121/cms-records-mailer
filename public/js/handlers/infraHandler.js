import {escapeHtml} from '../escapeHtml.js'
/**
 * @file public/js/handlers/infraHandler.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Updates live status indicators for CMS cluster nodes (database replication role/health,
 * Call Bridges, and Web Bridges) as well as the local MongoDB card upon receiving `update_servers`.
 *
 * @param {Array<{
 *   id: string,
 *   isMongoElement?: boolean,
 *   hasDatabase?: boolean,
 *   isDatabaseOnline?: boolean,
 *   isDatabasePrimary?: boolean,
 *   callBridges?: Array<{name: string, status: 'online'|'offline'}>,
 *   webBridges?: Array<{name: string, status: 'online'|'offline'}>
 * }>} servers - Infrastructure node status list from Socket.IO.
 * @returns {void}
 */
export function handleServersUpdate(servers) {
  servers.forEach((srv) => {
    const dbDot = document.getElementById(`db-dot-${srv.id}`)
    const dbText = document.getElementById(`db-text-${srv.id}`)

    // 1. Update database status dot and replication role label
    if (dbDot && dbText) {
      if (srv.isMongoElement) {
        dbDot.className = `w-1.5 h-1.5 rounded-full ${srv.isDatabaseOnline ? 'bg-emerald-500' : 'bg-rose-500'}`
        dbText.textContent = 'DATABASE (LOCAL)'
      } else if (!srv.hasDatabase) {
        dbDot.className = 'w-1.5 h-1.5 rounded-full bg-slate-400'
        dbText.textContent = 'NO DB'
      } else {
        dbDot.className = `w-1.5 h-1.5 rounded-full ${srv.isDatabaseOnline ? 'bg-emerald-500' : 'bg-rose-500'}`
        dbText.textContent = srv.isDatabasePrimary ? 'DB (PRIMARY)' : 'DB (BACKUP)'
      }
    }

    // 2. Re-render Call Bridges and Web Bridges badges for CMS nodes
    if (!srv.isMongoElement) {
      const cbList = document.getElementById(`cb-list-${srv.id}`)
      if (cbList && srv.callBridges) {
        cbList.innerHTML = srv.callBridges
          .map(
            (cb) => `
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
            <span class="w-1.5 h-1.5 rounded-full ${cb.status === 'online' ? 'bg-emerald-500' : 'bg-rose-500'}"></span>${escapeHtml(cb.name)}
          </span>
        `,
          )
          .join('')
      }

      const wbList = document.getElementById(`wb-list-${srv.id}`)
      if (wbList && srv.webBridges) {
        wbList.innerHTML = srv.webBridges
          .map(
            (wb) => `
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
            <span class="w-1.5 h-1.5 rounded-full ${wb.status === 'online' ? 'bg-emerald-500' : 'bg-rose-500'}"></span>${escapeHtml(wb.name)}
          </span>
        `,
          )
          .join('')
      }
    }
  })
}
