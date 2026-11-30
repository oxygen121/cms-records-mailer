import test from 'node:test'
import assert from 'node:assert/strict'
import {escapeHtml} from '../public/js/escapeHtml.js'
test('live table values are escaped',()=>{assert.equal(escapeHtml('<img onerror="x"> & \''),'&lt;img onerror=&quot;x&quot;&gt; &amp; &#39;');assert.equal(escapeHtml(null),'')})
