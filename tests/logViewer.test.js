import test from 'node:test'
import assert from 'node:assert/strict'
import {redactLog,readRecentLogs} from '../src/utils/logViewer.js'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
test('redacts configured secrets, credentials and guest links',()=>{
 const value=redactLog('password=abc123 mongodb://user:secret@mongo /guest/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi abc123',{SMTP_PASS:'abc123'})
 assert.doesNotMatch(value,/abc123|user:secret|ABCDEFGHIJKLMNOPQRSTUVWXYZ/)
})
test('bounded fixed log names, filters, ignores symlinks',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'logs-'))
 try{
  await fs.writeFile(path.join(root,'app.log'),'2026-01-01 00:00:00 [info]: Test\n2026-01-01 00:00:01 [error]: SMTP failed\n')
  await fs.writeFile(path.join(root,'other.log'),'2026-01-01 00:00:00 [error]: hidden\n')
  await fs.symlink(path.join(root,'other.log'),path.join(root,'app1.log'))
  const rows=await readRecentLogs({root,level:'error',query:'smtp'})
  assert.equal(rows.length,1);assert.equal(rows[0].message,'SMTP failed')
 }finally{await fs.rm(root,{recursive:true,force:true})}
})
