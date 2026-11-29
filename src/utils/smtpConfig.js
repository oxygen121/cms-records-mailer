// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs'
import { getCACertificates } from 'node:tls'

export function smtpConfig(env=process.env) {
  const legacy=(env.MAIL||'localhost:25').split(':')
  const host=env.SMTP_HOST||legacy[0]
  const mode=env.SMTP_TLS_MODE||'none'
  if(!['none','starttls','tls'].includes(mode)) throw new Error('Invalid SMTP_TLS_MODE')
  const port=Number(env.SMTP_PORT||(env.SMTP_HOST?({none:25,starttls:587,tls:465}[mode]):legacy[1])||25)
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid SMTP_PORT')
  const user=env.SMTP_USER||'',pass=env.SMTP_PASS||''
  if(Boolean(user)!==Boolean(pass))throw new Error('SMTP_USER and SMTP_PASS must be set together')
  if(user&&mode==='none')throw new Error('SMTP AUTH requires starttls or tls')
  const tls={rejectUnauthorized:true,minVersion:'TLSv1.2'}
  if(env.SMTP_TLS_SERVERNAME)tls.servername=env.SMTP_TLS_SERVERNAME
  if(env.SMTP_CA_FILE)tls.ca=[...getCACertificates('default'),fs.readFileSync(env.SMTP_CA_FILE)]
  return {host,port,secure:mode==='tls',requireTLS:mode==='starttls',ignoreTLS:mode==='none',...(user?{auth:{user,pass}}:{}),tls}
}
