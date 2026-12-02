import test from 'node:test'
import assert from 'node:assert/strict'

test('SSO checks email policy and still requires a subject, address and application role', async t => {
  const issuer = 'https://sso.example.test'
  Object.assign(process.env, {
    OIDC_ISSUER: issuer, OIDC_CLIENT_ID: 'records', OIDC_CLIENT_SECRET: 'test-secret',
    OIDC_ROLES_CLAIM: 'roles', OIDC_USER_ROLE: 'records-user', OIDC_ADMIN_ROLE: 'records-admin'
  })
  const {beginOidc, finishOidc} = await import('../src/services/oidc.js')
  let claims
  t.mock.method(globalThis, 'fetch', async url => {
    const data = url.endsWith('/openid-configuration')
      ? {issuer, authorization_endpoint: issuer+'/login', token_endpoint: issuer+'/token', userinfo_endpoint: issuer+'/userinfo'}
      : url.endsWith('/token') ? {access_token: 'test'} : claims
    return Response.json(data)
  })
  for (const [setting, overrides, expected] of [
    [undefined, {email_verified: true}, 302], [undefined, {}, 403],
    ['true', {email_verified: false}, 403], ['off', {}, 403],
    ['false', {email_verified: false}, 302], ['false', {}, 302],
    ['false', {email: ' '}, 403], ['false', {sub: ''}, 403], ['false', {roles: []}, 403]
  ]) {
    if (setting === undefined) delete process.env.OIDC_REQUIRE_VERIFIED_EMAIL
    else process.env.OIDC_REQUIRE_VERIFIED_EMAIL = setting
    claims = {sub: 'id', email: 'user@example.test', roles: ['records-user'], ...overrides}
    const req = {query: {}, session: {save: cb => cb(), regenerate: cb => cb()}}
    const res = {
      redirect() { this.code = 302 }, status(code) { this.code = code; return this }, send() {}
    }
    await beginOidc(req, res)
    req.query = {state: req.session.oidc.state, code: 'code'}
    delete res.code
    await finishOidc(req, res)
    assert.equal(res.code, expected)
  }
})
