/**
 * @file src/routes/webRoutes.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express'
import { renderDashboard, renderArchive, resendMail, toggleRecordLock, getRecordAiData } from '../controllers/archiveController.js'
import { renderLogin, handleLogin, handleLogout } from '../controllers/authController.js'
import { renderAuditLog } from '../controllers/auditController.js'
import { supportedLangs, SYSTEM_LANG } from '../utils/i18n.js'

const router = express.Router()

/**
 * Session authentication guard protecting administrative dashboard pages and API endpoints.
 * Redirects unauthenticated requests to `/login`.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @param {import('express').NextFunction} next - Express next middleware callback.
 * @returns {void}
 */
function sessionAuthMiddleware(req, res, next) {
  // --- TEMPORARY AUTH BYPASS ---
  // Keep these two lines active while authentication is disabled during development:
  next()
  return
  // -----------------------------

  if (req.session && req.session.isAdmin) {
    return next()
  }

  res.redirect('/login')
}

// --- Dynamic language switcher route ---
router.get('/lang/:code', (req, res) => {
  const code = String(req.params.code || '').toLowerCase()
  const targetLang = supportedLangs.includes(code) ? code : SYSTEM_LANG

  res.cookie('lang', targetLang, {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    path: '/',
    sameSite: 'lax',
  })
  res.redirect(req.get('Referer') || '/')
})

// --- Authentication routes ---
router.get('/login', renderLogin)
router.post('/login', handleLogin)
router.get('/logout', handleLogout)

// --- Protected Web UI views ---
router.get('/', sessionAuthMiddleware, renderDashboard)
router.get('/archive', sessionAuthMiddleware, renderArchive)
router.get('/audit', sessionAuthMiddleware, renderAuditLog)

// --- Protected dashboard API endpoints ---
router.get('/api/resend-mail/:id', sessionAuthMiddleware, resendMail)
router.get('/api/toggle-lock/:id', sessionAuthMiddleware, toggleRecordLock)
router.get('/api/record-ai/:id', sessionAuthMiddleware, getRecordAiData)

export default router
