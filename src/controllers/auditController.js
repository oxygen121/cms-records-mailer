/**
 * @file src/controllers/auditController.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { getAuditLog } from '../utils/auditRepository.js'
import * as healthService from '../services/healthCheck.js'
import logger from '../utils/logger.js'

/**
 * Renders the paginated media access audit log view (`views/audit.html`),
 * populated with recent `audit_log` records and live CMS infrastructure status.
 *
 * @param {import('express').Request} req - Express HTTP request object.
 * @param {import('express').Response} res - Express HTTP response object.
 * @returns {Promise<void>}
 */
export async function renderAuditLog(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || 1

    const auditData = await getAuditLog({ page, limit: 50 })
    const currentServers = healthService.cmsServers || []

    res.render('audit', {
      logs: auditData.items,
      servers: currentServers,
      pagination: {
        total: auditData.total,
        currentPage: auditData.currentPage,
        totalPages: auditData.totalPages,
      },
    })
  } catch (err) {
    logger.error(`❌ [Route Audit Error] Failed to render audit log view: ${err.message}`)
    res.status(500).send('Internal Server Error')
  }
}
