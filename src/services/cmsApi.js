/**
 * @file src/services/cmsApi.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { XMLParser } from 'fast-xml-parser'
import path from 'path'
import { fileURLToPath } from 'url'
import logger from '../utils/logger.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' })

const AUTH_HEADER = `Basic ${Buffer.from(`${process.env.CMS_ADMIN}:${process.env.CMS_ADMIN_PASS}`).toString('base64')}`
const API_PORT = Number(process.env.CMS_API_PORT) || 445

// Target Cisco Meeting Server (CMS) REST API base URL
const BASE_URL = `https://${process.env.CMS_SEED_URL.replace(/^https:\/\//, '').replace(/\/$/, '')}:${API_PORT}/api/v1`

/**
 * Executes an authenticated GET request against the Cisco Meeting Server REST API
 * and parses the XML response payload into a JavaScript object.
 *
 * @param {string} endpoint - Relative API path (e.g., `coSpaces/<id>`).
 * @returns {Promise<object>} Parsed XML response structure.
 * @throws {Error} When the HTTP request fails or exceeds the 5-second timeout.
 */
async function apiRequest(endpoint) {
  const response = await fetch(`${BASE_URL}/${endpoint}`, {
    headers: { Authorization: AUTH_HEADER },
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new Error(`Status ${response.status}`)
  const xmlText = await response.text()
  return parser.parse(xmlText)
}

/**
 * Retrieves the display name and owner JID of a Cisco Meeting Server coSpace.
 *
 * @param {string} coSpaceId - Unique coSpace identifier.
 * @returns {Promise<{name: string, owner: string|null}>} Conference title and owner JID.
 */
export async function getConferenceDetails(coSpaceId) {
  try {
    const data = await apiRequest(`coSpaces/${coSpaceId}`)
    return {
      name: data.coSpace?.name || 'Unknown Conference',
      owner: data.coSpace?.ownerJid || null,
    }
  } catch (e) {
    logger.error(`[API Space Error] Failed to fetch coSpace ${coSpaceId}: ${e.message}`)
    return { name: 'Unknown Conference', owner: null }
  }
}

/**
 * Resolves full user profile metadata via a two-step lookup in the CMS API:
 * 1. Searches users by JID/email filter to obtain the internal CMS user GUID.
 * 2. Fetches the detailed user object by GUID to retrieve exact email and display name.
 *
 * @param {string} userId - User JID or email address to search for.
 * @returns {Promise<{email: string, userJid: string|null, displayName: string|null}|null>} User profile or null if not found.
 */
export async function getUserDetails(userId) {
  try {
    if (!userId) return null

    const searchString = String(userId).toLowerCase().trim()

    // Step 1: Query users by filter to locate the matching user GUID
    const searchResult = await apiRequest(`users?filter=${encodeURIComponent(searchString)}`)

    if (!searchResult.users || searchResult.users.total === '0' || !searchResult.users.user) {
      logger.warn(`⚠️ [CMS API] User ${searchString} not found in CMS.`)
      return null
    }

    // fast-xml-parser returns a single object for one match or an array for multiple matches
    const foundUser = Array.isArray(searchResult.users.user) ? searchResult.users.user.at(0) : searchResult.users.user

    // Extract the `id` attribute (GUID) from `<user id="...">`
    const cmsGuid = foundUser.id

    if (!cmsGuid) {
      logger.warn(`⚠️ [CMS API] Failed to extract GUID for user ${searchString}`)
      return null
    }

    // Step 2: Fetch full user profile details using the resolved GUID
    const detailedData = await apiRequest(`users/${cmsGuid}`)

    if (!detailedData || !detailedData.user) {
      logger.warn(`⚠️ [CMS API] Failed to fetch detailed profile for GUID ${cmsGuid}`)
      return null
    }

    const user = detailedData.user

    return {
      email: user.email || user.userJid || searchString,
      userJid: user.userJid || null,
      displayName: user.name || null,
    }
  } catch (e) {
    logger.error(`[API User Error] Two-step lookup failed for user ${userId}: ${e.message}`)
    return null
  }
}
