/**
 * @file src/utils/db.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { MongoClient } from 'mongodb'
import logger from './logger.js'
import {retentionPolicy} from '../services/retentionSettings.js'
import {visibleFilter,retentionLabel} from './retentionPolicy.js'

const user = process.env.MONGO_USER
const pass = process.env.MONGO_PASS
const host = process.env.MONGO_HOST || '127.0.0.1'
const port = process.env.MONGO_PORT || '27017'
const dbName = process.env.MONGO_DB_NAME || 'cms_recorder'

const RETENTION_DAYS = 0 // legacy numeric field; UI uses retentionLabel
const MS_PER_DAY = 24 * 60 * 60 * 1000

// Build MongoDB connection URI with optional authentication source
let MONGO_URI = `mongodb://${host}:${port}/${dbName}`

if (user && pass) {
  const authSource = process.env.MONGO_AUTH_SOURCE || dbName
  MONGO_URI = `mongodb://${user}:${encodeURIComponent(pass)}@${host}:${port}/${dbName}?authSource=${authSource}`
}

export const mongoClient = new MongoClient(MONGO_URI, {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000,
})

let dbCollection = null

/**
 * Initializes the MongoDB connection and binds the `history` collection.
 *
 * @returns {Promise<void>}
 */
async function initMongo() {
  try {
    await mongoClient.connect()
    const db = mongoClient.db(dbName)
    dbCollection = db.collection('history')
    await dbCollection.createIndex({ id: 1 }, { unique: true })
    global.dbCollection = dbCollection
    logger.info('📦 [MongoDB] Successfully connected and authenticated to database')
  } catch (err) {
    logger.error(`❌ [MongoDB Error] Connection/authentication failed: ${err.message}`)
    throw err
  }
}

export const dbReady = initMongo()

/**
 * Returns the active `history` MongoDB collection instance.
 *
 * @returns {import('mongodb').Collection|null} Collection instance or null if uninitialized.
 */
export function getHistoryCollection() {
  return dbCollection
}

/**
 * Checks whether MongoDB is currently reachable and responsive via a `ping` command.
 *
 * @returns {Promise<boolean>} True if MongoDB responds, false otherwise.
 */
export async function isMongoAlive() {
  if (!mongoClient || !dbCollection) return false
  try {
    const adminDb = mongoClient.db(dbName)
    await adminDb.command({ ping: 1 })
    return true
  } catch (err) {
    logger.error(`❌ [MongoDB Health Check Error] Database unreachable: ${err.message}`)
    return false
  }
}

/**
 * Calculates how many days remain before a recording expires under the 30-day retention policy.
 *
 * @param {Date|string|number} [timestamp] - Recording creation timestamp.
 * @returns {number} Remaining days (minimum 0).
 */
export function calculateDaysLeft(timestamp) {
  if (!timestamp) return RETENTION_DAYS

  const createdMs = timestamp instanceof Date ? timestamp.getTime() : new Date(timestamp).getTime()
  const expirationMs = createdMs + RETENTION_DAYS * MS_PER_DAY
  const msLeft = expirationMs - Date.now()
  const daysLeft = Math.floor(msLeft / MS_PER_DAY)

  return daysLeft > 0 ? daysLeft : 0
}

/**
 * Inserts a new recording entry into the `history` archive collection.
 *
 * @param {object} historyEntry - Recording metadata document.
 * @returns {Promise<import('mongodb').InsertOneResult|null>} Insert result or null if DB is uninitialized.
 */
export async function saveToArchive(historyEntry) {
  if (!dbCollection) {
    logger.warn('⚠️ [MongoDB] Attempted write to uninitialized database')
    throw new Error('Database not initialized')
  }
  try {
    const result = await dbCollection.updateOne({id:historyEntry.id}, {$setOnInsert:{...historyEntry,timestamp:historyEntry.timestamp || new Date(),isLocked:retentionPolicy().lockNew}}, {upsert:true})
    logger.info('📦 [MongoDB] Recording entry saved to archive')
    return result
  } catch (err) {
    logger.error(`❌ [MongoDB Write Error] Failed to save entry: ${err.message}`)
    throw err
  }
}

/**
 * Retrieves the most recent recording entries for the real-time dashboard,
 * enriched with remaining retention days (`daysLeft`).
 *
 * @param {number} [limit=10] - Maximum number of entries to return.
 * @returns {Promise<Array<object>>} Sorted list of recent archive items.
 */
export async function getLatestHistory(limit = 10) {
  if (!dbCollection) return []
  try {
    const items = await dbCollection.find(visibleFilter).sort({ timestamp: -1 }).limit(limit).toArray()
    return items.map((item) => ({
      ...item,
      daysLeft: calculateDaysLeft(item.timestamp),
      retentionLabel: retentionLabel(item,retentionPolicy()),
    }))
  } catch (err) {
    logger.error(`❌ [MongoDB Read Error] Failed to read archive: ${err.message}`)
    return []
  }
}

/**
 * Retrieves paginated recording entries with optional case-insensitive search
 * across conference name and recipient fields.
 *
 * @param {object} [params] - Pagination and search options.
 * @param {string} [params.search=''] - Search filter string.
 * @param {number} [params.page=1] - 1-based page index.
 * @param {number} [params.limit=20] - Items per page.
 * @returns {Promise<{items: Array<object>, total: number, currentPage: number, totalPages: number}>}
 */
export async function getPaginatedHistory({ search = '', page = 1, limit = 20 } = {}) {
  if (!dbCollection) return { items: [], total: 0, totalPages: 0, currentPage: page }

  try {
    const query = {...visibleFilter}
    if (search.trim()) {
      const searchRegex = new RegExp(search.trim().slice(0,100).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), 'i')
      query.$or = [{ name: searchRegex }, { recipient: searchRegex }]
    }

    const currentPage = Math.max(1, parseInt(page, 10) || 1)
    const itemsLimit = Math.max(1, parseInt(limit, 10) || 20)
    const skip = (currentPage - 1) * itemsLimit

    const [items, total] = await Promise.all([dbCollection.find(query).sort({ timestamp: -1 }).skip(skip).limit(itemsLimit).toArray(), dbCollection.countDocuments(query)])

    const enrichedItems = items.map((item) => ({
      ...item,
      daysLeft: calculateDaysLeft(item.timestamp),
      retentionLabel: retentionLabel(item,retentionPolicy()),
    }))

    return {
      items: enrichedItems,
      total,
      currentPage,
      totalPages: Math.ceil(total / itemsLimit),
    }
  } catch (err) {
    logger.error(`❌ [MongoDB Paginated Read Error]: ${err.message}`)
    return { items: [], total: 0, totalPages: 0, currentPage: page }
  }
}
