import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { profileFromClaims } from '../utils/profile.js'

const issuer = (process.env.OIDC_ISSUER || '').replace(/\/$/, '')
const clientId = process.env.OIDC_CLIENT_ID
const clientSecret = process.env.OIDC_CLIENT_SECRET
const origin = 'https://' + (process.env.RECORDER_STORAGE_SERVER || 'localhost').replace(/^https:\/\//, '').replace(/\/$/, '')
const redirectUri = origin + '/auth/callback'
const random = () => randomBytes(32).toString('base64url')
export const oidcEnabled = Boolean(issuer && clientId && clientSecret)
if ([issuer, clientId, clientSecret].some(Boolean) && !oidcEnabled) throw new Error('Incomplete OIDC configuration')
if (oidcEnabled && !issuer.startsWith('https://')) throw new Error('OIDC issuer must use HTTPS')

export function safeReturn(value) {
  return typeof value === 'string' && /^\/recordings\/[A-Za-z0-9-]+(?:\/media|\/export\/(?:transcript\.txt|transcript\.docx|summary\.txt|summary\.docx))?(?:\?download=1)?$/.test(value) ? value : '/'
}

let metadata
async function discovery() {
  if (!metadata) {
    const response = await fetch(issuer + '/.well-known/openid-configuration', {signal: AbortSignal.timeout(10000), redirect: 'error'})
    if (!response.ok) throw new Error('OIDC discovery failed')
    const data = await response.json()
    if (data.issuer !== issuer) throw new Error('OIDC issuer mismatch')
    for (const key of ['authorization_endpoint','token_endpoint','userinfo_endpoint']) {
      if (new URL(data[key]).origin !== new URL(issuer).origin) throw new Error('Unexpected OIDC endpoint')
    }
    metadata = data
  }
  return metadata
}

const save = req => new Promise((resolve,reject) => req.session.save(err => err ? reject(err) : resolve()))
const regenerate = req => new Promise((resolve,reject) => req.session.regenerate(err => err ? reject(err) : resolve()))

export async function beginOidc(req,res) {
  if (!oidcEnabled) return res.sendStatus(404)
  const d = await discovery()
  const verifier = random()
  const state = random()
  req.session.oidc = { verifier, state, created: Date.now(), returnTo: safeReturn(req.query.returnTo) }
  await save(req)
  const u = new URL(d.authorization_endpoint)
  u.search = new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:'openid email profile',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString()
  res.redirect(u.toString())
}
export async function finishOidc(req,res) {
  if (!oidcEnabled) return res.sendStatus(404)
  const pending = req.session.oidc
  delete req.session.oidc
  await save(req)
  if (!pending || Date.now()-pending.created > 600000 || typeof req.query.state !== 'string' || typeof req.query.code !== 'string') return res.sendStatus(400)
  const a = Buffer.from(pending.state), b = Buffer.from(req.query.state)
  if (a.length !== b.length || !timingSafeEqual(a,b)) return res.sendStatus(400)
  const d = await discovery()
  const token = await fetch(d.token_endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:req.query.code,redirect_uri:redirectUri,client_id:clientId,client_secret:clientSecret,code_verifier:pending.verifier}),signal:AbortSignal.timeout(10000),redirect:'error'})
  if (!token.ok) return res.sendStatus(401)
  const result = await token.json()
  if (typeof result.access_token !== 'string') return res.sendStatus(401)
  const profile = await fetch(d.userinfo_endpoint,{headers:{Authorization:'Bearer '+result.access_token},signal:AbortSignal.timeout(10000),redirect:'error'})
  if (!profile.ok) return res.sendStatus(401)
  const user = await profile.json()
  if (typeof user.sub !== 'string' || !user.sub.trim() || typeof user.email !== 'string' || !user.email.trim()) {
    return res.status(403).send('Email and subject required')
  }
  if (process.env.OIDC_REQUIRE_VERIFIED_EMAIL !== 'false' && user.email_verified !== true) {
    return res.status(403).send('Verified email required')
  }
  const identity = profileFromClaims(user)
  if (!identity) return res.status(403).send('Application role required')
  await regenerate(req)
  req.session.user = identity.user
  req.session.isAdmin = identity.isAdmin
  await save(req)
  res.redirect(pending.returnTo === '/' ? (identity.isAdmin ? '/' : '/my-recordings') : pending.returnTo)
}
