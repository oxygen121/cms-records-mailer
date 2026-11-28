/**
 * @file src/utils/cronScheduler.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import cron from 'node-cron'
import logger from './logger.js'
import { runAutoCleanup } from './cleanupWorker.js'

/**
 * Initializes scheduled background tasks using `node-cron`.
 * Runs the 30-day archive and storage auto-cleanup worker daily at 03:00 (`Europe/Moscow`).
 *
 * @returns {void}
 */
export function initCronJobs() {
  // Schedule daily auto-cleanup at 03:00 (minute 0, hour 3)
  cron.schedule(
    '0 3 * * *',
    async () => {
      logger.info('⏰ [Cron Job] Scheduled time reached (03:00). Starting auto-cleanup...')
      await runAutoCleanup()
    },
    {
      scheduled: true,
      timezone: 'Europe/Moscow',
    }
  )

  logger.info('⏰ [Cron Scheduler] Background cleanup worker scheduled daily at 03:00 (Europe/Moscow).')
}
