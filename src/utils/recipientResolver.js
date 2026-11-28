/**
 * @file src/utils/recipientResolver.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { getConferenceDetails, getUserDetails } from '../services/cmsApi.js'
import logger from './logger.js'

/**
 * Parses fallback administrator email addresses from environment variables.
 *
 * @returns {string[]} List of trimmed administrator email addresses.
 */
export function getAdminEmails() {
  if (!process.env.SMTP_ADMINS) return []
  return process.env.SMTP_ADMINS.split(',').map((email) => email.trim())
}

/**
 * Resolves the conference display name and target notification recipient(s) for a coSpace.
 * Falls back to configured administrator emails when the owner cannot be determined.
 *
 * @param {string} coSpaceId - Cisco Meeting Server coSpace identifier.
 * @returns {Promise<{
 *   confName: string,
 *   recipient: string|string[],
 *   userName: string,
 *   ownerMissing: boolean
 * }>} Resolved conference title and recipient metadata.
 */
export async function resolveRecordingRecipient(coSpaceId) {
  const { name: confName, owner: ownerUserId } = await getConferenceDetails(coSpaceId)

  let recipient = null
  let userName = 'Colleague'
  let ownerMissing = true

  if (ownerUserId) {
    const safeOwnerId = String(ownerUserId).toLowerCase().trim()
    const userDetails = await getUserDetails(safeOwnerId)

    if (userDetails) {
      recipient = userDetails.email || userDetails.userJid
      userName = userDetails.displayName || userDetails.userJid
      ownerMissing = false
      logger.info(`👤 Owner resolved: ${recipient} (${userName})`)
    } else {
      recipient = safeOwnerId
      ownerMissing = false
      logger.warn(`⚠️ User profile ${safeOwnerId} not found in CMS API.`)
    }
  }

  // Fallback to administrator distribution list if no owner is assigned
  if (!recipient) {
    recipient = getAdminEmails()
    ownerMissing = true
    logger.warn(`📢 Owner undefined. Routing notification to administrators.`)
  }

  return { confName, recipient, userName, ownerMissing }
}
