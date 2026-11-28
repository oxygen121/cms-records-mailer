/**
 * @file public/js/app.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import './uiBadges.js'
import './aiModal.js'
import './socketClient.js'

let clientDict = {}

/**
 * Loads the active JSON locale dictionary (`/locales/<lang>.json`) matching `<html lang="...">`.
 *
 * @returns {Promise<void>}
 */
/**
 * Loads the active JSON locale dictionary (`/locales/<lang>.json`) matching `<html lang="...">`.
 *
 * @returns {Promise<void>}
 */
async function loadClientLocale() {
  const lang = document.documentElement.lang || 'en'
  try {
    const res = await fetch(`/locales/${encodeURIComponent(lang)}.json`)
    if (res.ok) {
      clientDict = await res.json()
    }
  } catch {
    // Keep empty dictionary fallback if offline
  }
}

/**
 * Resolves a dot-separated translation key on the client side with `{placeholder}` support.
 *
 * @param {string} key - Dot-separated key path (e.g. `'history.emailOk'`).
 * @param {Record<string, string|number>} [vars] - Optional placeholder values.
 * @returns {string} Localized string.
 */
window.t = function translateClient(key, vars = {}) {
  const value = key.split('.').reduce((acc, part) => acc?.[part], clientDict)
  if (typeof value !== 'string') return key
  return value.replace(/\{(\w+)\}/g, (_, name) => (vars[name] !== undefined ? String(vars[name]) : `{${name}}`))
}

/**
 * Initializes global client-side UI interactions:
 * - Loads the active locale JSON dictionary
 * - Dark/light theme toggle persisted in `localStorage`
 * - Top navbar brand and language dropdown menus
 * - Delegated click dispatcher for `[data-action]` controls across the dashboard
 *
 * @returns {Promise<void>}
 */
async function initApp() {
  await loadClientLocale()

  // 1. Toggle light/dark theme class on root element
  document.getElementById('theme-toggle-btn')?.addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark')
    localStorage.theme = isDark ? 'dark' : 'light'
  })

  // 2. Toggle brand navigation dropdown menu
  const menuBtn = document.getElementById('brand-menu-btn')
  const dropdown = document.getElementById('brand-dropdown')

  // 3. Toggle language selector dropdown menu
  const langBtn = document.getElementById('lang-menu-btn')
  const langDropdown = document.getElementById('lang-dropdown')

  menuBtn?.addEventListener('click', (e) => {
    e.stopPropagation()
    langDropdown?.classList.add('hidden')
    dropdown?.classList.toggle('hidden')
  })

  langBtn?.addEventListener('click', (e) => {
    e.stopPropagation()
    dropdown?.classList.add('hidden')
    langDropdown?.classList.toggle('hidden')
  })

  // 4. Global delegated click handler for outside-click dismissal and `[data-action]` buttons
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#brand-menu-wrapper')) {
      dropdown?.classList.add('hidden')
    }
    if (!e.target.closest('#lang-menu-wrapper')) {
      langDropdown?.classList.add('hidden')
    }

    const actionBtn = e.target.closest('[data-action]')
    if (!actionBtn) return

    const { action, id, tab } = actionBtn.dataset

    switch (action) {
      case 'resend-mail':
        if (id) window.resendMail?.(id, actionBtn)
        break
      case 'open-ai':
        if (id) window.openAiModal?.(id)
        break
      case 'toggle-lock':
        if (id) window.toggleLock?.(id)
        break
      case 'close-ai':
        window.closeAiModal?.()
        break
      case 'switch-ai-tab':
        window.switchAiTab?.(tab)
        break
      case 'copy-ai':
        window.copyAiContent?.()
        break
    }
  })
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp)
} else {
  initApp()
}
