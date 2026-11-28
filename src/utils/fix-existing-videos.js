/**
 * @file fix-existing-videos.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config'
import fsp from 'fs/promises'
import path from 'path'
import { exec } from 'child_process'
import util from 'util'

const execPromise = util.promisify(exec)

const STORAGE_PATH = process.env.RECORDER_STORAGE_PATH || '/mnt/records/spaces/'

/**
 * Recursively traverses storage directories to collect all `.mp4` recording paths,
 * skipping temporary `.tmp.` artifacts.
 *
 * @param {string} dirPath - Root directory path to scan.
 * @returns {Promise<string[]>} List of absolute `.mp4` file paths.
 */
async function getAllVideoFiles(dirPath) {
  let results = []
  try {
    const list = await fsp.readdir(dirPath, { withFileTypes: true })

    for (const file of list) {
      const fullPath = path.resolve(dirPath, file.name)
      if (file.isDirectory()) {
        // Recurse into coSpace subdirectories
        results = results.concat(await getAllVideoFiles(fullPath))
      } else if (file.isFile() && file.name.toLowerCase().endsWith('.mp4') && !file.name.includes('.tmp.')) {
        results.push(fullPath)
      }
    }
  } catch (err) {
    console.error(`❌ Failed to read directory ${dirPath}: ${err.message}`)
  }
  return results
}

/**
 * Batch-migrates existing MP4 recordings to progressive web streaming (`movflags +faststart`)
 * by stream-copying containers without re-encoding and atomically replacing original files.
 *
 * @returns {Promise<void>}
 */
async function runMassOptimization() {
  console.log('🚀 [FastStart Migration] Starting NFS storage scan...')
  console.log(`📂 Target path: ${STORAGE_PATH}\n`)

  const videoFiles = await getAllVideoFiles(STORAGE_PATH)

  if (videoFiles.length === 0) {
    console.log('✨ No .mp4 files found in the specified directory.')
    process.exit(0)
  }

  console.log(`📦 Video files queued for optimization: ${videoFiles.length}\n----------------------------------`)

  let successCount = 0
  let errorCount = 0
  const globalStartTime = Date.now()

  for (let i = 0; i < videoFiles.length; i++) {
    const filePath = videoFiles.at(i)
    const tempPath = `${filePath}.tmp.mp4`
    const fileIndexText = `[${i + 1}/${videoFiles.length}]`

    try {
      const fileStats = await fsp.stat(filePath)
      const fileSizeMb = (fileStats.size / (1024 * 1024)).toFixed(1)

      console.log(`${fileIndexText} 🎬 Processing: ${path.basename(filePath)} (${fileSizeMb} MB)`)
      const fileStartTime = Date.now()

      // Relocate `moov` atom to the beginning of the MP4 container without re-encoding
      await execPromise(`ffmpeg -y -i "${filePath}" -c copy -movflags faststart "${tempPath}"`)

      // Verify the temporary output file exists and is non-empty before replacing the source
      const tempStats = await fsp.stat(tempPath)
      if (tempStats.size > 0) {
        await fsp.unlink(filePath)
        await fsp.rename(tempPath, filePath)

        const duration = ((Date.now() - fileStartTime) / 1000).toFixed(1)
        console.log(`   ✅ Optimized successfully in ${duration} sec.`)
        successCount++
      } else {
        throw new Error('Generated temporary file is empty')
      }
    } catch (err) {
      console.error(`   ❌ Failed to process file: ${err.message}`)
      errorCount++

      // Remove partial temporary output file on failure
      try {
        await fsp.unlink(tempPath)
      } catch {}
    }
  }

  const totalDuration = ((Date.now() - globalStartTime) / 1000 / 60).toFixed(1)
  console.log('----------------------------------')
  console.log('🏁 [Migration Complete!]')
  console.log(`📊 Total scanned: ${videoFiles.length}`)
  console.log(`🟢 Succeeded: ${successCount}`)
  console.log(`🔴 Failed: ${errorCount}`)
  console.log(`⏱ Total elapsed time: ${totalDuration} min.`)
}

runMassOptimization()
