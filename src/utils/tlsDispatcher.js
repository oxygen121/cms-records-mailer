/**
 * @file src/config/tlsDispatcher.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { Agent, setGlobalDispatcher } from 'undici'
import fs from 'fs'
import { getCACertificates } from 'node:tls'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const certsDir = path.join(__dirname, '../../certs')

const caFiles = [...getCACertificates('default'), ...['root-ca.pem', 'intermediate-1.pem', 'intermediate-2.pem'].map(name => path.join(certsDir, name)).filter(file => fs.existsSync(file)).map(file => fs.readFileSync(file))]

// Configure global Undici HTTP/HTTPS dispatcher with corporate CA chain and keep-alive pooling
setGlobalDispatcher(
  new Agent({
    connect: { ca: caFiles, rejectUnauthorized: true },
    keepAliveTimeout: 10000,
  }),
)
