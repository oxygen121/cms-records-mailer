import test from 'node:test'
import assert from 'node:assert/strict'
import {smtpConfig} from '../src/utils/smtpConfig.js'
import {profileFromClaims} from '../src/utils/profile.js'
test('SMTP secure modes and required auth',()=>{assert.equal(smtpConfig({SMTP_HOST:'mail',SMTP_TLS_MODE:'starttls'}).requireTLS,true);assert.equal(smtpConfig({SMTP_HOST:'mail',SMTP_TLS_MODE:'tls'}).port,465);assert.throws(()=>smtpConfig({SMTP_USER:'a',SMTP_PASS:'b'}));assert.throws(()=>smtpConfig({SMTP_USER:'a',SMTP_TLS_MODE:'tls'}));assert.equal(smtpConfig({SMTP_TLS_MODE:'starttls',SMTP_USER:'a',SMTP_PASS:'b'}).auth.user,'a')})
test('Keycloak roles fail closed and photo is HTTPS',()=>{const u={sub:'a',email:'A@EXAMPLE.ORG',name:'Name',picture:'javascript:alert(1)'};assert.equal(profileFromClaims(u,{}),null);assert.equal(profileFromClaims({...u,roles:['records-user']},{}).isAdmin,false);assert.equal(profileFromClaims({...u,roles:['records-admin']},{}).isAdmin,true);assert.equal(profileFromClaims({...u,roles:['records-user']},{}).user.picture,'')})
