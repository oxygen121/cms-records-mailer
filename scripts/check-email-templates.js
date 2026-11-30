import assert from 'node:assert/strict'
import path from 'node:path'
import {Eta} from 'eta'
import {t,supportedLangs} from '../src/utils/i18n.js'
import {markdownToEmailHtml} from '../src/utils/emailMarkdown.js'
const eta=new Eta({views:path.resolve('views/emails')})
for(const lang of supportedLangs){
 const tr=(key,vars)=>t(lang,key,vars)
 const data={t:tr,lang,brandName:'CMS Records',heading:tr('emails.recordingReady'),eyebrow:tr('emails.recordingEyebrow'),preheader:'Test preview',footerText:tr('emails.recordingFooter'),userName:'<script>test</script>',confName:'Test & recording',duration:'1m 20s',fileSize:'4.2 MB',time:'30.11.2026',networkPath:'https://example.test/recordings/test',downloadUrl:'https://example.test/recordings/test?download=1',ownerMissing:true,aiFollowup:false}
 const html=await eta.renderAsync('recording.html',data)
 assert.match(html,/<html lang="/)
 assert.match(html,/role="presentation"/)
 assert.match(html,/Test &amp; recording/)
 assert.match(html,/&lt;script&gt;test&lt;\/script&gt;/)
 assert.match(html,/href="https:\/\/example.test\/recordings\/test\?download=1"/)
 assert.ok(!html.includes(tr('emails.aiFollowupNote')))
 assert.ok(html.includes(tr('emails.ownerMissingBody')))
 const followup=await eta.renderAsync('recording.html',{...data,aiFollowup:true})
 assert.ok(followup.includes(tr('emails.aiFollowupNote')))
 const summaryData={...data,heading:tr('emails.aiHeader'),summaryHtml:markdownToEmailHtml('## Test\n- **Action**\n- <script>bad</script>'),hasAttachment:false}
 const summary=await eta.renderAsync('ai_summary.html',summaryData)
 assert.match(summary,/<strong>Action<\/strong>/)
 assert.doesNotMatch(summary,/<script>bad/)
 assert.ok(!summary.includes(tr('emails.aiAttachmentPlain')))
 assert.ok((await eta.renderAsync('ai_summary.html',{...summaryData,hasAttachment:true})).includes(tr('emails.aiAttachmentPlain')))
}
console.log('Email templates rendered in all supported locales; conditional content and escaping OK')
