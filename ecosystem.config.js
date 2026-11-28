/**
 * @file ecosystem.config.cjs
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PM2 process manager configuration for the CMS Records Mailer service.
 * Uses `.cjs` extension for CommonJS compatibility inside an ES module (`"type": "module"`) project.
 */
module.exports = {
  apps: [
    {
      name: 'cms-records-mailer',
      cwd: '/srv/express/cms-records-mailer',
      script: './server.js',
      watch: true,
      ignore_watch: ['node_modules', 'logs', 'certs', '*.txt'],
    },
  ],
}
