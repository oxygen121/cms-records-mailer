/**
 * @file src/utils/auditMiddleware.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { logFileAccess } from './auditRepository.js'
import logger from './logger.js'

/**
 * Express middleware that intercepts HTTP requests for `.mp4` recording files
 * and logs initial view or download events in the background without blocking media streaming.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @param {import('express').NextFunction} next - Express next middleware callback.
 * @returns {void}
 */
export function auditMiddleware(req, res, next) {
  if (req.path.endsWith('.mp4')) {
    const rangeHeader = req.headers.range || ''

    // Log once on initial stream start (`bytes=0-...`) or full file download (no `Range` header)
    const isFirstByteRequest = !rangeHeader || rangeHeader.startsWith('bytes=0')

    if (isFirstByteRequest) {
      // Run database lookup and audit persistence asynchronously so video playback starts immediately
      ;(async () => {
        try {
          const urlParts = req.path.split('/').filter(Boolean)
          if (urlParts.length >= 2) {
            const fileName = urlParts.pop()
            const coSpaceId = urlParts.pop()

            const isDownload = (req.url || '').includes('download=1')
            const action = isDownload ? 'download' : 'view'

            const rawIp = req.ip || '127.0.0.1'
            const clientIp = rawIp.replace('::ffff:', '')

            // Resolve conference display name from MongoDB archive
            let confName = `Room ${coSpaceId.substring(0, 8)}`
            if (global.dbCollection) {
              const record = await global.dbCollection.findOne({ path: { $regex: coSpaceId } })
              if (record) confName = record.name
            }

            const auditEntry = {
              coSpaceId,
              fileName,
              ip: clientIp,
              action,
              confName,
              timeText: new Date().toLocaleString('en-US'),
              timestamp: new Date(),
            }

            // 1. Persist audit event to MongoDB
            await logFileAccess(auditEntry)

            // 2. Broadcast real-time audit log entry to connected dashboard clients
            if (global.io) {
              global.io.emit('new_audit_log', auditEntry)
            }
          }
        } catch (err) {
          logger.error(`❌ [Audit Middleware Error] Logging failed: ${err.message}`)
        }
      })()
    }
  }

  // Pass control immediately to the static file handler
  next()
}
