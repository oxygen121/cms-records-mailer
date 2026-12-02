/**
 * @file src/routes/webRoutes.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express'
import { renderDashboard, renderArchive, resendMail, toggleRecordLock, getRecordAiData } from '../controllers/archiveController.js'
import { renderLogin, renderAdminLogin, handleLogin, handleLogout } from '../controllers/authController.js'
import { renderAuditLog } from '../controllers/auditController.js'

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

  if (req.session && req.session.isAdmin) {
    return next()
  }

  if (req.session?.user) return req.path === '/' ? res.redirect('/my-recordings') : res.sendStatus(403)
  res.redirect('/login')
}

// --- Authentication routes ---
router.get('/login', renderLogin)
router.get('/admin', renderAdminLogin)
router.post('/admin', handleLogin)
router.get('/logout', handleLogout)

// --- Protected Web UI views ---
router.get('/', sessionAuthMiddleware, renderDashboard)
router.get('/archive', sessionAuthMiddleware, renderArchive)
router.get('/audit', sessionAuthMiddleware, renderAuditLog)

// --- Protected dashboard API endpoints ---
router.post('/api/resend-mail/:id', sessionAuthMiddleware, resendMail)
router.post('/api/toggle-lock/:id', sessionAuthMiddleware, toggleRecordLock)
router.get('/api/record-ai/:id', sessionAuthMiddleware, getRecordAiData)

export default router
