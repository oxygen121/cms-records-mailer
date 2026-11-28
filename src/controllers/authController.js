/**
 * @file src/controllers/authController.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import logger from '../utils/logger.js'

/**
 * Renders the administrator login page.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {void}
 */
export function renderLogin(req, res) {
  res.render('login', { error: null })
}

/**
 * Authenticates credentials submitted via the login form against environment variables
 * (`CMS_ADMIN` / `CMS_ADMIN_PASS`) and initializes an admin session.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {void}
 */
export function handleLogin(req, res) {
  const { username, password } = req.body

  const correctUser = process.env.CMS_ADMIN || 'admin'
  const correctPass = process.env.CMS_ADMIN_PASS

  if (!correctPass || username !== correctUser || password !== correctPass) {
    return res.render('login', { error: res.locals.t('login.invalidError') })
  }

  req.session.isAdmin = true
  logger.tInfo('logs.authSuccess', { user: username })

  res.redirect('/')
}

/**
 * Destroys the active user session and redirects back to the login page.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {void}
 */
export function handleLogout(req, res) {
  req.session.destroy((err) => {
    if (err) {
      logger.error(`❌ [Auth Logout Error] Failed to destroy session: ${err.message}`)
    }
    res.redirect('/login')
  })
}
