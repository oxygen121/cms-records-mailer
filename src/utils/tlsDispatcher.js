/**
 * @file src/config/tlsDispatcher.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { Agent, setGlobalDispatcher } from 'undici'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const certsDir = path.join(__dirname, '../../certs')

const caFiles = [fs.readFileSync(path.join(certsDir, 'root-ca.pem')), fs.readFileSync(path.join(certsDir, 'intermediate-1.pem')), fs.readFileSync(path.join(certsDir, 'intermediate-2.pem'))]

// Configure global Undici HTTP/HTTPS dispatcher with corporate CA chain and keep-alive pooling
setGlobalDispatcher(
  new Agent({
    connect: { ca: caFiles, rejectUnauthorized: true },
    keepAliveTimeout: 10000,
  }),
)
