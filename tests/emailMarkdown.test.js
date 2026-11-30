import test from 'node:test'
import assert from 'node:assert/strict'
import {markdownToEmailHtml} from '../src/utils/emailMarkdown.js'
test('email Markdown uses valid lists and escapes HTML',()=>{
 const html=markdownToEmailHtml('## Решения\n- **Задача**\n- <img src=x onerror=alert(1)>\n\n1. Срок\n\nТекст')
 assert.match(html,/<h3[^>]*>Решения<\/h3>/)
 assert.match(html,/<ul[^>]*>\n<li[^>]*><strong>Задача<\/strong><\/li>/)
 assert.match(html,/<\/ul>\n<ol/)
 assert.match(html,/&lt;img/)
 assert.doesNotMatch(html,/<img/)
 assert.match(html,/<\/ol>\n<p/)
})
