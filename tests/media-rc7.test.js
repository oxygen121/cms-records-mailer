import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {inspectMp4} from '../src/utils/mp4Layout.js'
import {clientDisconnected} from '../src/utils/mediaTransfer.js'
const box=(type,body=Buffer.alloc(0))=>{const h=Buffer.alloc(8);h.writeUInt32BE(body.length+8);h.write(type,4);return Buffer.concat([h,body])}
test('detects fragmented, late-moov and optimized MP4 without reading payload',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mp4-layout-'))
 const file=path.join(dir,'sample.mp4')
 try{
  for(const [kind,parts] of [['fragmented',[box('ftyp'),box('moov',box('mvex')),box('moof'),box('mdat')]],['late-moov',[box('ftyp'),box('mdat'),box('moov')]],['faststart',[box('ftyp'),box('moov'),box('mdat')]]]){
   await fs.writeFile(file,Buffer.concat(parts));assert.equal((await inspectMp4(file)).kind,kind)
  }
  await fs.writeFile(file,Buffer.from([0,0,0,30,109,111,111,118]));await assert.rejects(inspectMp4(file),/Invalid MP4/)
 }finally{await fs.rm(dir,{recursive:true,force:true})}
})
test('disconnect classification never suppresses NFS errors',()=>{
 assert.equal(clientDisconnected({code:'EPIPE'},{},{}),true)
 assert.equal(clientDisconnected({code:'ECONNABORTED',message:'Request aborted'},{},{}),true)
 assert.equal(clientDisconnected({code:'EIO'},{aborted:true},{destroyed:true}),false)
 assert.equal(clientDisconnected({code:'ENOENT'},{},{destroyed:true}),false)
})

test('filesystem EPIPE is not treated as a client disconnect',()=>assert.equal(clientDisconnected({code:'EPIPE',syscall:'read',path:'/mnt/file'},{},{destroyed:true}),false))
