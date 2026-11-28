/**
 * @file public/js/socketClient.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { handleActiveUpdate } from './handlers/activeHandler.js'
import { handleDashboardHistoryUpdate, handleMailStatusUpdate, handleAiStatusUpdate, handleLockStatusUpdate, resendMail, toggleLock } from './handlers/historyHandler.js'
import { handleServersUpdate } from './handlers/infraHandler.js'
import { handleNewAuditLog } from './handlers/auditHandler.js'
import { handleAiHealthUpdate } from './handlers/aiHealthHandler.js'

/**
 * Real-time Socket.IO client connection subscribing to live server broadcasts
 * for active recordings, archive updates, infrastructure health, and audit logs.
 */
const socket = io()

// Active recordings and archive table events
socket.on('update_active', handleActiveUpdate)
socket.on('update_dashboard_history', handleDashboardHistoryUpdate)
socket.on('update_mail_status', handleMailStatusUpdate)
socket.on('update_ai_status', handleAiStatusUpdate)
socket.on('update_lock_status', handleLockStatusUpdate)

// Infrastructure health and security audit events
socket.on('update_servers', handleServersUpdate)
socket.on('new_audit_log', handleNewAuditLog)
socket.on('update_ai_health', handleAiHealthUpdate)

// Expose row action triggers globally for inline handlers and delegated `[data-action]` clicks
window.resendMail = resendMail
window.toggleLock = toggleLock
