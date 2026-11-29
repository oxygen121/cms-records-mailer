/**
 * @file src/utils/pathParser.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Extracts the clean `coSpaceId` (room UUID) and normalized `.mp4` filename
 * from a raw Call Detail Record (CDR) recording path.
 *
 * @param {string} rawPath - Raw URL-encoded recording path received from CMS CDR.
 * @returns {{coSpaceId: string, fileName: string}} Parsed coSpace ID and `.mp4` filename.
 */
export function parseCdrPath(rawPath) {
  if (!rawPath) return { coSpaceId: 'unknown', fileName: 'unknown.mp4' }

  // Decode URL-encoded special characters (including `+`)
  const decodedPath = decodeURIComponent(rawPath)
  const parts = decodedPath.split('_')

  // Extract coSpaceId (room UUID) from the second underscore-delimited segment
  let rawCoSpaceId = parts.length > 1 ? parts.at(1) : 'unknown'
  if (rawCoSpaceId && rawCoSpaceId.includes('/')) {
    rawCoSpaceId = rawCoSpaceId.split('/').pop()
  }

  // Extract the target filename from the final path segment
  let rawFileName = parts.at(-1) || 'unknown'
  if (rawFileName.includes('/')) {
    rawFileName = rawFileName.split('/').pop()
  }

  // Ensure the resulting filename always carries the `.mp4` extension
  let fileName = rawFileName.trim()
  if (!fileName.toLowerCase().endsWith('.mp4')) {
    fileName = `${fileName}.mp4`
  }

  const coSpaceId = String(rawCoSpaceId || 'unknown').trim()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(coSpaceId) || !fileName || /[\\/\x00-\x1f]/.test(fileName)) throw new Error('Invalid recording path')
  return { coSpaceId, fileName }
}
