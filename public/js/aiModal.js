/**
 * @file public/js/aiModal.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {renderMeetingMarkdown} from './meetingMarkdown.js'
let currentAiTab = 'summary'
let rawSummary=''
let requestVersion=0
let returnFocus=null

/**
 * Opens the AI meeting minutes modal and fetches the generated summary and full transcript
 * for the specified recording ID from `/api/record-ai/:id`.
 *
 * @param {string} recId - Unique recording identifier.
 * @returns {Promise<void>}
 */
export async function openAiModal(recId) {
  const modal = document.getElementById('ai-modal')
  const titleEl = document.getElementById('ai-modal-title')
  const summaryEl = document.getElementById('ai-tab-summary')
  const transcriptEl = document.getElementById('ai-tab-transcript')

  const version=++requestVersion
  rawSummary=''
  const raw=document.getElementById('ai-summary-raw'),toggle=document.getElementById('ai-summary-mode')
  raw.textContent='';raw.hidden=true;toggle.hidden=true;toggle.setAttribute('aria-pressed','false');toggle.textContent='Исходный текст'
  titleEl.textContent = window.t('aiModal.loadingTitle')
  summaryEl.textContent = window.t('aiModal.loadingBody')
  transcriptEl.textContent = ''
  switchAiTab('summary')

  returnFocus=document.activeElement
  modal.classList.remove('hidden')
  modal.classList.add('flex')
  modal.querySelector('[data-action="close-ai"]')?.focus()

  try {
    const res = await fetch(`/api/record-ai/${recId}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    if(version!==requestVersion)return

    titleEl.textContent = `${data.name} (${data.time})`
    rawSummary=typeof data.summary==='string'?data.summary:''
    if(rawSummary){summaryEl.innerHTML=renderMeetingMarkdown(rawSummary);raw.textContent=rawSummary;toggle.hidden=false}else summaryEl.textContent=window.t('aiModal.noSummary')
    transcriptEl.textContent = data.transcript || window.t('aiModal.noTranscript')
    switchAiTab(currentAiTab)
  } catch (err) {
    if(version===requestVersion)summaryEl.textContent = window.t('aiModal.loadError', { err: err.message })
  }
}

/**
 * Hides the AI meeting minutes modal dialog.
 *
 * @returns {void}
 */
export function closeAiModal() {
  const modal = document.getElementById('ai-modal')
  if (!modal||modal.classList.contains('hidden')) return
  requestVersion++
  modal.classList.add('hidden')
  modal.classList.remove('flex')
  returnFocus?.focus()
  returnFocus=null
}

/**
 * Switches the active content pane inside the AI modal between `'summary'` and `'transcript'`.
 *
 * @param {'summary'|'transcript'} tab - Target tab identifier.
 * @returns {void}
 */
export function switchAiTab(tab) {
  currentAiTab = tab
  const summaryEl = document.getElementById('ai-tab-summary')
  const transcriptEl = document.getElementById('ai-tab-transcript')
  const raw=document.getElementById('ai-summary-raw'),toggle=document.getElementById('ai-summary-mode')
  const btnSummary = document.getElementById('tab-btn-summary')
  const btnTranscript = document.getElementById('tab-btn-transcript')

  const active = ['border-purple-600', 'text-purple-600', 'dark:text-purple-400', 'dark:border-purple-400']
  const inactive = ['border-transparent', 'text-slate-500', 'dark:text-slate-400']

  if (tab === 'summary') {
    const rawMode=toggle.getAttribute('aria-pressed')==='true'&&Boolean(rawSummary)
    summaryEl.classList.toggle('hidden',rawMode);raw.hidden=!rawMode;toggle.hidden=!rawSummary
    transcriptEl.classList.add('hidden')
    btnSummary.classList.add(...active)
    btnSummary.classList.remove(...inactive)
    btnTranscript.classList.remove(...active)
    btnTranscript.classList.add(...inactive)
  } else {
    summaryEl.classList.add('hidden');raw.hidden=true;toggle.hidden=true
    transcriptEl.classList.remove('hidden')
    btnTranscript.classList.add(...active)
    btnTranscript.classList.remove(...inactive)
    btnSummary.classList.remove(...active)
    btnSummary.classList.add(...inactive)
  }
}

/**
 * Copies the currently visible AI tab text (summary or full transcript) to the system clipboard.
 *
 * @returns {void}
 */
export function copyAiContent() {
  const text = currentAiTab==='summary'?(document.getElementById('ai-summary-mode').getAttribute('aria-pressed')==='true'?rawSummary:document.getElementById('ai-tab-summary').innerText):document.getElementById('ai-tab-transcript')?.textContent||''
  navigator.clipboard.writeText(text)
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAiModal()
  const modal=document.getElementById('ai-modal');if(e.key==='Tab'&&modal&&!modal.classList.contains('hidden')){const a=[...modal.querySelectorAll('button,a[href],input,[tabindex="0"]')].filter(x=>x.getClientRects().length&&!x.disabled);if(a.length&&((e.shiftKey&&document.activeElement===a[0])||(!e.shiftKey&&document.activeElement===a.at(-1)))){e.preventDefault();(e.shiftKey?a.at(-1):a[0]).focus()}}
})

document.addEventListener('click', (e) => {
  if (e.target.id === 'ai-modal') closeAiModal()
})

window.openAiModal = openAiModal
window.closeAiModal = closeAiModal
window.switchAiTab = switchAiTab
window.copyAiContent = copyAiContent

document.getElementById('ai-summary-mode')?.addEventListener('click',e=>{const b=e.currentTarget,active=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(active));b.textContent=active?'Документ':'Исходный текст';switchAiTab('summary')})
