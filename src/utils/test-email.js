/**
 * @file test-email.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config'
import { sendRecordingEmail } from '../services/mailer.js'
import logger from './logger.js'

/**
 * Sends a sample recording notification email to verify SMTP transport
 * and Eta HTML template rendering.
 *
 * @returns {Promise<void>}
 */
async function runTest() {
  logger.info('🚀 Starting email delivery test...')

  // Target recipient address(es) for the test message
  const testEmail = process.env.SMTP_ADMINS || 'user@example.com, admin@example.com'

  const networkPath = 'mail.example.com'
  const confName = 'IT Weekly Sync (Test)'
  const ownerMissing = false
  const duration = '01:23:45'
  const userName = 'Alex Smith'
  const fileSizeText = '450 MB'

  await sendRecordingEmail(testEmail, networkPath, confName, ownerMissing, duration, userName, fileSizeText)

  // Allow 5 seconds for pooled SMTP transport logs to flush before exiting
  logger.info('⏳ Waiting for Nodemailer delivery logs...')
  setTimeout(() => {
    logger.info('🏁 Email test script finished.')
    process.exit(0)
  }, 5000)
}

runTest()
