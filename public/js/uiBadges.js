import {escapeHtml} from './escapeHtml.js'
/**
 * @file public/js/uiBadges.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Renders an HTML status badge indicating the email delivery state for a recording.
 *
 * @param {'success'|'failed'|'pending'|string} mailStatus - Current email delivery status.
 * @returns {string} HTML markup for the status pill.
 */
export function renderMailBadge(mailStatus) {
  if(mailStatus==='skipped')return '<span class="status" data-state="skipped">Без отправки</span>'
  if (mailStatus === 'success') {
    return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30">
      <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>${window.t('history.emailOk')}
    </span>`
  }
  if (mailStatus === 'failed') {
    return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30">
      <span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>${window.t('history.emailFailed')}
    </span>`
  }
  return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">
    <span class="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>${window.t('history.emailPending')}
  </span>`
}

/**
 * Renders an HTML status badge indicating the AI transcription and summarization state.
 *
 * @param {'done'|'processing'|'pending'|'failed'|'skipped'|string} aiStatus - Current AI pipeline status.
 * @param {string} [aiError] - Optional error message displayed as a tooltip when status is `failed`.
 * @returns {string} HTML markup for the AI status pill, or an empty string if skipped.
 */
export function renderAiBadge(aiStatus, aiError) {
  if(['paused','cancelled','skipped'].includes(aiStatus))return '<span class="status" data-state="'+aiStatus+'">'+({paused:'Пауза',cancelled:'Отменено',skipped:'Без AI'})[aiStatus]+'</span>'
  if (aiStatus === 'done') {
    return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-purple-50 text-purple-700 border border-purple-200/80 dark:bg-purple-500/10 dark:text-purple-300 dark:border-purple-500/30">
      <span class="w-1.5 h-1.5 rounded-full bg-purple-500"></span>${window.t('history.aiReady')}
    </span>`
  }
  if (aiStatus === 'processing' || aiStatus === 'pending') {
    return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">
      <span class="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>${window.t('history.aiProcessing')}
    </span>`
  }
  if (aiStatus === 'failed') {
    return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30" title="${escapeHtml(aiError || window.t('history.aiError'))}">
      <span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>${window.t('history.aiError')}
    </span>`
  }
  return ''
}

window.renderMailBadge = renderMailBadge
window.renderAiBadge = renderAiBadge
