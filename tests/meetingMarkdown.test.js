import test from 'node:test'
import assert from 'node:assert/strict'
import {renderMeetingMarkdown} from '../public/js/meetingMarkdown.js'
test('minutes render headings, bold numbered headings, ordered and unordered lists',()=>{
 const html=renderMeetingMarkdown('## Протокол\n\n**1. Главная тема:**\n\nТекст **важный**.\n\n**2. Решения:**\n* Первое\n* Второе\n\n3. Сделать\n4. Проверить')
 assert.match(html,/<h3>Протокол<\/h3>/)
 assert.match(html,/<h4>1\. Главная тема:<\/h4>/)
 assert.match(html,/<strong>важный<\/strong>/)
 assert.match(html,/minutes-decision/)
 assert.match(html,/<ul>\n<li>Первое<\/li>\n<li>Второе<\/li>\n<\/ul>/)
 assert.match(html,/<ol start="3">\n<li>Сделать<\/li>\n<li>Проверить<\/li>\n<\/ol>/)
})
test('all model supplied markup is escaped; no active links/images',()=>{
 const h=renderMeetingMarkdown('## <script>alert(1)</script>\n**<img src=x onerror=alert(1)>**\n[click](javascript:alert(1))\n![img](https://evil.test/x)\n* <svg onload=alert(1)>')
 assert.doesNotMatch(h,/<(?:script|img|svg|a)\b/i)
 assert.match(h,/&lt;script&gt;/)
 assert.match(h,/&lt;img/)
})
test('plain legacy summaries are readable and never dropped',()=>{
 assert.equal(renderMeetingMarkdown('Первый абзац\nстрока.\n\nВторой.'),'<p>Первый абзац строка.</p>\n<p>Второй.</p>')
 assert.equal(renderMeetingMarkdown(null),'')
 assert.match(renderMeetingMarkdown('**3. Поручения:**\n- A\n- B'),/minutes-action/)
})
