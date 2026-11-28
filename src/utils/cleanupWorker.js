/**
 * @file src/utils/cleanupWorker.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import path from 'path'
import fsp from 'fs/promises'
import { mongoClient, getHistoryCollection, getLatestHistory } from './db.js'
import logger from './logger.js'

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const STORAGE_PATH = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'

/**
 * Executes scheduled 30-day retention cleanup:
 * 1. Deletes expired unlocked MP4 files from NFS storage and removes their `history` records.
 * 2. Purges `audit_log` entries older than 30 days.
 * 3. Broadcasts refreshed history state via Socket.IO if any records were removed.
 *
 * @returns {Promise<void>}
 */
export async function runAutoCleanup() {
  const dbCollection = getHistoryCollection()
  if (!dbCollection) return

  const thirtyDaysAgo = new Date(Date.now() - RETENTION_MS)

  try {
    // 1. Archive protection: select only expired records that are not explicitly locked
    const query = {
      timestamp: { $lt: thirtyDaysAgo },
      isLocked: { $ne: true },
    }

    const expiredRecords = await dbCollection.find(query).toArray()

    if (expiredRecords.length === 0) {
      logger.info('🧹 [Cleanup Worker] No expired unlocked records found in archive.')
    } else {
      logger.info(`🧹 [Cleanup Worker] Found expired media files for deletion: ${expiredRecords.length}`)

      // Remove physical MP4 files from NFS storage
      for (const record of expiredRecords) {
        try {
          const urlParts = record.path.split('/')
          const fileName = urlParts.pop()
          const coSpaceId = urlParts.pop()
          const physicalFile = path.resolve(STORAGE_PATH, coSpaceId, fileName)

          await fsp.unlink(physicalFile)
          logger.info(`📁 [Cleanup Disk] File deleted from disk: ${physicalFile}`)
        } catch {
          logger.warn(`⚠️ [Cleanup Disk Warning] File not found on disk or already deleted: ${record.id}`)
        }
      }

      // Remove corresponding metadata documents from `history`
      const deleteIds = expiredRecords.map((r) => r.id)
      const dbResult = await dbCollection.deleteMany({ id: { $in: deleteIds } })
      logger.info(`📦 [Cleanup DB OK] Deleted call archive documents (history): ${dbResult.deletedCount}`)
    }

    // 2. Purge audit log entries older than 30 days
    try {
      const db = mongoClient.db()
      const auditCollection = db.collection('audit_log')
      const auditResult = await auditCollection.deleteMany({ timestamp: { $lt: thirtyDaysAgo } })

      if (auditResult.deletedCount > 0) {
        logger.info(`📦 [Cleanup Audit OK] Deleted expired entries from audit log: ${auditResult.deletedCount}`)
      }
    } catch (auditCleanupErr) {
      logger.error(`❌ [Cleanup Audit Error] Failed to purge audit log: ${auditCleanupErr.message}`)
    }

    // 3. Push updated archive list to connected dashboard clients if changes occurred
    if (global.io && expiredRecords.length > 0) {
      const latest = await getLatestHistory(10)
      global.io.emit('update_dashboard_history', latest)
    }
  } catch (err) {
    logger.error(`❌ [Cleanup Critical Error] Auto-cleanup process failed: ${err.message}`)
  }
}
