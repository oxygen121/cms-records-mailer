/**
 * @file src/utils/durationHelper.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Captures the current timestamp in milliseconds to mark the start of a recording.
 *
 * @returns {number} Current Unix timestamp in milliseconds.
 */
export function getStartTime() {
  return Date.now()
}

/**
 * Calculates the elapsed recording duration in whole seconds since `startTime`.
 *
 * @param {number} startTime - Recording start timestamp in milliseconds.
 * @returns {number} Elapsed duration in seconds (minimum 1s for valid start times).
 */
export function calculateDuration(startTime) {
  if (!startTime) return 0

  let durationSec = Math.floor((Date.now() - startTime) / 1000)

  // Guard against clock skew or sub-second recordings
  if (durationSec <= 0) durationSec = 1

  return durationSec
}

/**
 * Formats a duration in seconds into a human-readable string (e.g., `1h 12m 5s`).
 *
 * @param {number} s - Total duration in seconds.
 * @returns {string} Formatted duration label.
 */
export function formatDuration(s) {
  if (s <= 0) return '0s'

  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rs = s % 60

  if (h > 0) return `${h}h ${m}m ${rs}s`
  return m > 0 ? `${m}m ${rs}s` : `${rs}s`
}
