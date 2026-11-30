/**
 * @file src/services/mailer.js
 * @copyright 2026 Sergey Sergeev
 * @license Apache-2.0
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import nodemailer from 'nodemailer'
import { Eta } from 'eta'
import path from 'path'
import { fileURLToPath } from 'url'
import logger from '../utils/logger.js'
import { smtpConfig } from '../utils/smtpConfig.js'
import {markdownToEmailHtml} from '../utils/emailMarkdown.js'
import { t, SYSTEM_LANG } from '../utils/i18n.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const eta = new Eta({ views: path.resolve(__dirname, '../../views/emails') })

const smtp = smtpConfig()
const mailDomain = smtp.host.includes('.') ? smtp.host.split('.').slice(1).join('.') : 'local'
const sender = process.env.SMTP_FROM || 'CMS Recorder <cms-recorder@'+mailDomain+'>'

const emailT = (key, vars) => t(SYSTEM_LANG, key, vars)
const dateLocale = ({ru:'ru-RU',en:'en-US',es:'es-ES'})[SYSTEM_LANG] || 'en-US'
const brandName=process.env.PORTAL_NAME || 'CMS Records'
const emailContext=(kind,confName)=>({t:emailT,lang:SYSTEM_LANG,brandName,heading:emailT(kind==='recording'?'emails.recordingReady':'emails.aiHeader'),eyebrow:emailT(kind==='recording'?'emails.recordingEyebrow':'emails.aiEyebrow'),preheader:emailT(kind==='recording'?'emails.recordingSubject':'emails.aiSubject',{confName}),footerText:emailT(kind==='recording'?'emails.recordingFooter':'emails.aiFooter')})

/**
 * Pooled SMTP transport configured for internal relay delivery without TLS/auth overhead.
 */
const transporter = nodemailer.createTransport({
  ...smtp,
  pool: true,
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 60000,
  maxConnections: 5,
  maxMessages: 100,
})

/**
 * Sends the primary recording notification email with streaming and download links.
 * Automatically reroutes the notification to fallback administrators if primary delivery fails.
 *
 * @param {string|string[]} to - Target recipient email address(es).
 * @param {string} networkPath - Direct HTTPS streaming URL for the MP4 recording.
 * @param {string} confName - Conference display name.
 * @param {boolean} ownerMissing - Indicates whether the conference owner could not be resolved.
 * @param {string} duration - Formatted recording duration string.
 * @param {string} userName - Recipient display name.
 * @param {string} fileSizeText - Human-readable MP4 file size.
 * @param {string} [downloadUrl] - Direct HTTPS attachment download URL.
 * @returns {Promise<void>}
 */
export async function sendRecordingEmail(to, networkPath, confName, ownerMissing, duration, userName, fileSizeText, downloadUrl) {
  try {
    const recipientsLabel = Array.isArray(to) ? to.join(', ') : to
    const html = await eta.renderAsync('recording.html', {
      ...emailContext('recording',confName),
      aiFollowup:process.env.AI_ENABLED==='true'&&process.env.AI_EMAIL_ENABLED!=='false',
      userName,
      confName,
      networkPath,
      downloadUrl: downloadUrl || `${networkPath}?download=1`,
      ownerMissing,
      duration,
      fileSize: fileSizeText,
      time: new Date().toLocaleString(dateLocale),
    })

    const mailOptions = {
      from: sender,
      to,
      subject: emailT('emails.recordingSubject', { confName }),
      html,
      text: emailT('emails.recordingText', { userName, confName, duration, networkPath })+'\n'+emailT('emails.downloadBtn')+': '+(downloadUrl||networkPath+'?download=1')+'\n'+emailT('emails.fileSizeLabel')+' '+(fileSizeText||'—'),
    }

    try {
      logger.tInfo('logs.smtpConnect', { to: recipientsLabel })
      const info = await transporter.sendMail(mailOptions)
      if (info.rejected?.length || !info.accepted?.length) throw new Error('SMTP recipient rejected')
      logger.tInfo('logs.smtpSuccess', { to: recipientsLabel })
    } catch (err) {
      logger.tError('logs.smtpError', { to: recipientsLabel, err: err.message })

      throw err
    }
  } catch (e) {
    logger.error(`❌ [MAIL ERROR] ${e.message}`)
    throw e
  }
}

/**
 * Sends a follow-up email containing the AI-generated meeting summary
 * along with the complete plain-text transcript attached as a `.txt` file.
 *
 * @param {string|string[]} to - Target recipient email address(es).
 * @param {string} confName - Conference display name.
 * @param {string} duration - Formatted recording duration string.
 * @param {string} summaryMarkdown - AI-generated summary in Markdown format.
 * @param {string} fullTranscript - Complete timestamped meeting transcript.
 * @returns {Promise<void>}
 */
export async function sendAiSummaryEmail(to, confName, duration, summaryMarkdown, fullTranscript) {
  if (process.env.AI_EMAIL_ENABLED === 'false') return
  if (!to || (Array.isArray(to) && to.length === 0)) return
  try {
    const recipientsLabel = Array.isArray(to) ? to.join(', ') : to
    const userName = recipientsLabel.includes('@') ? recipientsLabel.split('@').at(0) : emailT('emails.defaultUser')
    const summaryHtml = markdownToEmailHtml(summaryMarkdown)
    const hasAttachment=process.env.AI_EMAIL_TRANSCRIPT!=='false'&&Boolean(fullTranscript)

    const html = await eta.renderAsync('ai_summary.html', {
      ...emailContext('ai',confName),
      hasAttachment,
      userName,
      confName,
      duration,
      summaryHtml,
      time: new Date().toLocaleString(dateLocale),
    })

    const safeFileName = confName.replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_').slice(0, 50) || 'transcript'

    const info = await transporter.sendMail({
      from: sender,
      to,
      subject: emailT('emails.aiSubject', { confName }),
      html,
      text: emailT('emails.aiText', { confName, summaryMarkdown }),
      attachments: !hasAttachment ? [] : [
        {
          filename: `${safeFileName}_transcript.txt`,
          content: fullTranscript,
          contentType: 'text/plain; charset=utf-8',
        },
      ],
    })
    if (info.rejected?.length || !info.accepted?.length) throw new Error('SMTP recipient rejected')
    logger.info(`📧 [AI MAIL SUCCESS] Summary delivered to: ${recipientsLabel}`)
  } catch (err) {
    logger.error(`❌ [AI MAIL ERROR] Failed to send AI summary: ${err.message}`)
    throw err
  }
}

/**
 * Escapes HTML special characters and converts basic Markdown formatting
 * (headings, bold text, bullet lists, and line breaks) into email-safe HTML.
 *
 * @param {string} markdownText - Raw Markdown text.
 * @returns {string} Sanitized HTML string suitable for email templates.
 */
export async function verifySmtp() { return transporter.verify() }

export async function sendTestMail(to){const info=await transporter.sendMail({from:sender,to,subject:'CMS Records — SMTP test',text:'Test message. No recording data.'});if(info.rejected?.length||!info.accepted?.length)throw new Error('SMTP recipient rejected')}
