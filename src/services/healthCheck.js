/**
 * @file src/services/healthCheck.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config'
import { XMLParser } from 'fast-xml-parser'
import { isMongoAlive } from '../utils/db.js'
import logger from '../utils/logger.js'

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' })
const auth = `Basic ${Buffer.from(`${process.env.CMS_ADMIN}:${process.env.CMS_ADMIN_PASS}`).toString('base64')}`
const apiPort = Number(process.env.CMS_API_PORT) || 445

/**
 * Dynamically discovered infrastructure nodes (CMS Web Bridges, Call Bridges, DB cluster nodes, and MongoDB).
 * @type {Array<object>}
 */
export let cmsServers = []

/**
 * Extracts the short hostname prefix from a URL or FQDN by stripping protocol, port, and domain suffix.
 *
 * @param {string} str - Raw URL, URI, or FQDN string.
 * @returns {string} Short hostname without domain suffix.
 */
function getShortName(str) {
  if (!str) return ''
  const noProtocol = String(str).replace('c2w://', '').replace('https://', '')
  const hostWithoutPort = noProtocol.split(':').at(0) || ''
  const shortName = hostWithoutPort.split('.').at(0) || ''
  return shortName.trim()
}

/**
 * Normalizes a server hostname into a lowercase key for Map lookups.
 *
 * @param {string} str - Raw URL or FQDN string.
 * @returns {string} Lowercase short hostname key.
 */
function getShortNameKey(str) {
  return getShortName(str).toLowerCase()
}

/**
 * Executes an authenticated GET request against the Cisco Meeting Server API
 * and parses the XML response payload.
 *
 * @param {string} url - Full CMS API endpoint URL.
 * @returns {Promise<object>} Parsed XML object.
 * @throws {Error} When the HTTP request fails or exceeds the 5-second timeout.
 */
async function apiRequest(url) {
  const response = await fetch(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error(`Status ${response.status}`)
  const xmlText = await response.text()
  return parser.parse(xmlText)
}

/**
 * Starts periodic infrastructure health polling (every 30 seconds) for CMS cluster nodes
 * (Web Bridges, Call Bridges, database replication) and local MongoDB, broadcasting updates via Socket.IO.
 *
 * @param {import('socket.io').Server} io - Socket.IO server instance.
 * @returns {Promise<void>}
 */
export async function startHealthCheck(io) {
  const update = async () => {
    const seedUrl = `https://${process.env.CMS_SEED_URL.replace(/^https:\/\//, '').replace(/\/$/, '')}:${apiPort}/api/v1`

    // Map used to deduplicate and aggregate services running on the same physical/virtual host
    const allDiscoveredServers = new Map()

    let wbStatuses = []
    let cbStatuses = []
    let dbNodes = []

    try {
      // --- STEP 1: Query and poll Web Bridges ---
      const wbListXml = await apiRequest(`${seedUrl}/webBridges`)
      const webBridges = [wbListXml.webBridges?.webBridge].flat().filter(Boolean)

      wbStatuses = await Promise.all(
        webBridges.map(async (wb) => {
          const shortName = getShortName(wb.url)
          const shortKey = getShortNameKey(wb.url)

          if (shortKey) {
            allDiscoveredServers.set(shortKey, { shortName })
          }

          try {
            const statusXml = await apiRequest(`${seedUrl}/webBridges/${wb.id}/status`)
            return { shortKey, status: statusXml.webBridge?.status === 'success' ? 'online' : 'offline' }
          } catch {
            return { shortKey, status: 'offline' }
          }
        }),
      )

      // --- STEP 2: Query and poll Call Bridges ---
      const cbListXml = await apiRequest(`${seedUrl}/callBridges`)
      const callBridges = [cbListXml.callBridges?.callBridge].flat().filter(Boolean)

      cbStatuses = await Promise.all(
        callBridges.map(async (cb) => {
          const shortName = getShortName(cb.name)
          const shortKey = getShortNameKey(cb.name)

          if (shortKey) {
            allDiscoveredServers.set(shortKey, { shortName })
          }

          try {
            const detailsXml = await apiRequest(`${seedUrl}/callBridges/${cb.id}`)
            const isAlive = !!detailsXml.callBridge?.address
            return { shortKey, status: isAlive ? 'online' : 'offline' }
          } catch {
            return { shortKey, status: 'offline' }
          }
        }),
      )

      // --- STEP 3: Query database cluster status ---
      try {
        const dbXml = await apiRequest(`${seedUrl}/system/database`)
        dbNodes = [dbXml.database?.cluster?.node].flat().filter(Boolean)
      } catch {
        // Database replication query errors should not prevent rendering media bridges
      }

      // --- STEP 4: Aggregate service statuses per discovered server node ---
      cmsServers = Array.from(allDiscoveredServers.values()).map((server) => {
        const shortKey = server.shortName.toLowerCase()

        // Match host against database cluster nodes
        const dbInfo = dbNodes.find((n) => getShortNameKey(n.hostname) === shortKey)
        const hasDatabase = !!dbInfo
        const isDatabasePrimary = hasDatabase && String(dbInfo.master) === 'true'
        const isDatabaseOnline = hasDatabase && String(dbInfo.up) === 'true'

        // Bind Web Bridges belonging to this host
        const matchedWBs = wbStatuses
          .filter((wb) => wb.shortKey === shortKey)
          .map((wb, index) => ({
            name: `WB${index + 1}`,
            status: wb.status,
          }))

        // Bind Call Bridges belonging to this host
        const matchedCBs = cbStatuses
          .filter((cb) => cb.shortKey === shortKey)
          .map((cb, index) => ({
            name: `CB${index + 1}`,
            status: cb.status,
          }))

        // Node is considered online if any of its bound services or database is active
        const isAnyOnline = isDatabaseOnline || matchedWBs.some((w) => w.status === 'online') || matchedCBs.some((c) => c.status === 'online')

        return {
          id: `cms-${shortKey}`,
          name: server.shortName,
          url: server.shortName,
          status: isAnyOnline ? 'online' : 'offline',
          hasDatabase,
          isDatabasePrimary,
          isDatabaseOnline,
          callBridges: matchedCBs,
          webBridges: matchedWBs,
        }
      })

      // --- STEP 5: Three-tier sorting (Primary DB -> Replica DB -> Media-only nodes, then natural name) ---
      cmsServers.sort((a, b) => {
        if (a.isDatabasePrimary && !b.isDatabasePrimary) return -1
        if (!a.isDatabasePrimary && b.isDatabasePrimary) return 1
        if (a.hasDatabase && !b.hasDatabase) return -1
        if (!a.hasDatabase && b.hasDatabase) return 1
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      })
    } catch (err) {
      logger.error(`[HealthCheck] Critical error polling CMS infrastructure via Seed: ${err.message}`)
      cmsServers.forEach((s) => {
        s.status = 'offline'
        s.isDatabasePrimary = false
        s.isDatabaseOnline = false
        s.webBridges = []
        s.callBridges = []
      })
    }

    // Always probe local MongoDB independently, even if the CMS cluster is unreachable
    try {
      const mongoAlive = await isMongoAlive()

      cmsServers.push({
        id: 'infra-mongodb-local',
        name: 'LOCAL MONGO DATABASE',
        url: process.env.MONGO_HOST || '127.0.0.1',
        status: mongoAlive ? 'online' : 'offline',
        hasDatabase: true,
        isDatabasePrimary: false,
        isDatabaseOnline: mongoAlive,
        isMongoElement: true,
        callBridges: [],
        webBridges: [],
      })
    } catch (mErr) {
      logger.error(`[HealthCheck] Failed to retrieve MongoDB status: ${mErr.message}`)
    }

    // Broadcast updated server list to all connected dashboard clients
    io.emit('update_servers', cmsServers)
  }

  setInterval(update, 30000)
  await update()
}
