import test from 'node:test'
import assert from 'node:assert/strict'
import {authorized,normalizeEmail,escapeRegex} from '../src/utils/recordingAccess.js'
import {makeDocx} from '../src/utils/docxExport.js'
test('ACL',()=>{assert.equal(authorized({accessEmails:['a@b.ru']},{user:{email:'a@b.ru'}}),true);assert.equal(authorized({accessEmails:['a@b.ru']},{user:{email:'b@b.ru'}}),false);assert.equal(authorized({},{}),false);assert.equal(authorized({},{isAdmin:true}),true);assert.equal(normalizeEmail(' A@B.RU '),'a@b.ru');assert.equal(normalizeEmail('a@b.ru,c@d.ru'),null);assert.equal(escapeRegex('a.b'),'a\\.b')})
test('DOCX package',()=>{const b=makeDocx('A & B','<text>');assert.equal(b.readUInt32LE(),0x04034b50);assert.ok(b.includes(Buffer.from('word/document.xml')));assert.ok(b.includes(Buffer.from('&lt;text&gt;')));assert.equal(b.readUInt32LE(b.length-22),0x06054b50)})
