/**
 * @file src/utils/auditRepository.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { mongoClient } from './db.js'
import logger from './logger.js'

/**
 * Records a video view or download event into the `audit_log` MongoDB collection.
 *
 * @param {object} entry - Access event details.
 * @param {string} entry.coSpaceId - Cisco Meeting Server coSpace identifier.
 * @param {string} entry.fileName - Accessed MP4 filename.
 * @param {string} entry.ip - Client IP address.
 * @param {'view'|'download'} entry.action - Access action type.
 * @param {string} [entry.confName] - Conference display name.
 * @returns {Promise<void>}
 */
export async function logFileAccess({ coSpaceId, fileName, ip, action, confName, actor }) {
  const db = mongoClient.db()
  const auditCollection = db.collection('audit_log')

  try {
    await auditCollection.insertOne({
      timestamp: new Date(),
      timeText: new Date().toLocaleString('en-US'),
      coSpaceId,
      fileName,
      confName: confName || 'Deleted Room',
      ip: String(ip || '').replace('::ffff:', ''), // Strip IPv4-mapped IPv6 prefix
      action,
      actor: actor || 'local-admin',
    })
  } catch (err) {
    logger.error(`❌ [Audit Log Error] Failed to record access event: ${err.message}`)
  }
}

/**
 * Retrieves paginated entries from the `audit_log` collection sorted newest first.
 *
 * @param {object} [params] - Pagination options.
 * @param {number} [params.page=1] - 1-based page index.
 * @param {number} [params.limit=50] - Items per page.
 * @returns {Promise<{items: Array<object>, total: number, currentPage: number, totalPages: number}>}
 */
export async function getAuditLog({ page = 1, limit = 50 } = {}) {
  const db = mongoClient.db()
  const auditCollection = db.collection('audit_log')

  try {
    const currentPage = Math.max(1, parseInt(page, 10) || 1)
    const itemsLimit = Math.max(1, parseInt(limit, 10) || 50)
    const skip = (currentPage - 1) * itemsLimit

    const [items, total] = await Promise.all([auditCollection.find({}).sort({ timestamp: -1 }).skip(skip).limit(itemsLimit).toArray(), auditCollection.countDocuments({})])

    return {
      items,
      total,
      currentPage,
      totalPages: Math.ceil(total / itemsLimit),
    }
  } catch (err) {
    logger.error(`❌ [Audit Log Read Error]: ${err.message}`)
    return { items: [], total: 0, totalPages: 0, currentPage: page }
  }
}
