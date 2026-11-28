/**
 * @file src/utils/i18n.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const localesDir = path.resolve(__dirname, '../../public/locales')

/**
 * Automatically discovers and loads all JSON locale dictionaries from `public/locales/` at startup.
 *
 * @returns {Record<string, object>} Map of language codes (`en`, `ru`, ...) to translation trees.
 */
function loadDictionaries() {
  const dicts = {}
  const files = fs
    .readdirSync(localesDir)
    .filter((f) => f.endsWith('.json'))
    .sort()

  for (const file of files) {
    const langCode = path.basename(file, '.json').toLowerCase()
    const raw = fs.readFileSync(path.join(localesDir, file), 'utf-8')
    dicts[langCode] = JSON.parse(raw)
  }
  return dicts
}

const dictionaries = loadDictionaries()
export const supportedLangs = Object.keys(dictionaries)
export const availableLangs = supportedLangs.map((code) => ({
  code,
  name: dictionaries[code]?.langName || code.toUpperCase(),
}))
export const SYSTEM_LANG = (process.env.APP_LANG || 'en').toLowerCase()

/**
 * Extracts a specific cookie value from the raw `Cookie` HTTP header without extra dependencies.
 *
 * @param {string|undefined} cookieHeader - Raw `req.headers.cookie` string.
 * @param {string} name - Target cookie name.
 * @returns {string|null} Cookie value or null if absent.
 */
function getCookieValue(cookieHeader, name) {
  if (!cookieHeader) return null
  const match = cookieHeader
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
  return match ? decodeURIComponent(match.split('=').at(1) || '') : null
}

/**
 * Resolves a dot-separated key path (e.g. `'logs.smtpSuccess'`) for `lang`
 * with English fallback and `{placeholder}` interpolation.
 *
 * @param {string} lang - Language code (`'en'`, `'ru'`, etc.).
 * @param {string} key - Dot-separated key path.
 * @param {Record<string, string|number>} [vars] - Optional template placeholder values.
 * @returns {string} Localized and interpolated string.
 */
export function t(lang, key, vars = {}) {
  const parts = key.split('.')
  let value = parts.reduce((acc, part) => acc?.[part], dictionaries[lang])

  if (typeof value !== 'string') {
    value = parts.reduce((acc, part) => acc?.[part], dictionaries.en)
  }
  if (typeof value !== 'string') return key

  return value.replace(/\{(\w+)\}/g, (_, name) => (vars[name] !== undefined ? String(vars[name]) : `{${name}}`))
}

/**
 * Retrieves an array-based prompt template (e.g. `'prompts.single'`) for the active language,
 * falling back to English if not defined in the target locale.
 *
 * @param {string} lang - Language code (`'en'`, `'ru'`, etc.).
 * @param {string} key - Dot-separated key path (e.g. `'prompts.single'`).
 * @returns {string[]} Array of prompt lines.
 */
export function getPromptLines(lang, key) {
  const parts = key.split('.')
  let value = parts.reduce((acc, part) => acc?.[part], dictionaries[lang])

  if (!Array.isArray(value)) {
    value = parts.reduce((acc, part) => acc?.[part], dictionaries.en)
  }
  return Array.isArray(value) ? value : []
}

/**
 * Express middleware that resolves the active UI language in priority order:
 * 1. Explicit user preference saved in the `lang` cookie
 * 2. Primary browser language from `Accept-Language`
 * 3. Default system fallback (`APP_LANG` or `'en'`)
 *
 * Also exposes `availableLangs` so navigation menus render dynamically from `public/locales/`.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @param {import('express').NextFunction} next - Express next middleware callback.
 * @returns {void}
 */
export function i18nMiddleware(req, res, next) {
  const cookieLang = getCookieValue(req.headers.cookie, 'lang')
  const validCookieLang = cookieLang && supportedLangs.includes(cookieLang) ? cookieLang : null
  const browserLang = req.acceptsLanguages(supportedLangs)
  const fallbackLang = supportedLangs.includes(SYSTEM_LANG) ? SYSTEM_LANG : 'en'

  const lang = validCookieLang || browserLang || fallbackLang

  res.locals.lang = lang
  res.locals.availableLangs = availableLangs
  res.locals.t = (key, vars) => t(lang, key, vars)
  next()
}
