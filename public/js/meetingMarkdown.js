// SPDX-License-Identifier: Apache-2.0
// Deliberately limited, deterministic Markdown. All user/model content is escaped.
// No raw HTML, generated links, images, scripts or external resources.
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function inline(s){
 const parts=String(s).split(/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g)
 return parts.map((part,i)=>{
  if(i%2===0)return escape(part)
  if(part.startsWith('\x60'))return '<code>'+escape(part.slice(1,-1))+'</code>'
  if(part.startsWith('**')||part.startsWith('__'))return '<strong>'+escape(part.slice(2,-2))+'</strong>'
  return '<em>'+escape(part.slice(1,-1))+'</em>'
 }).join('')
}
function tone(s){
 if(/(?:непринят|не принят|не согласован)/i.test(s))return 'plain'
 if(/решени|договорённост|договоренност/i.test(s))return 'decision'
 if(/поручени|следующ.+шаг|действи|задач/i.test(s))return 'action'
 if(/риск|проблем|открыт.+вопрос/i.test(s))return 'risk'
 return 'plain'
}
export function renderMeetingMarkdown(value){
 const out=[]
 let list=null,expected=null,paragraph=[],section=false,headingCount=0
 const flush=()=>{if(paragraph.length){out.push('<p>'+inline(paragraph.join(' '))+'</p>');paragraph=[]}}
 const closeList=()=>{if(list){out.push('</'+list+'>');list=null;expected=null}}
 const closeSection=()=>{flush();closeList();if(section){out.push('</section>');section=false}}
 for(const raw of String(value??'').split(/\r?\n/)){
  const s=raw.trim()
  if(!s){flush();closeList();continue}
  const heading=s.match(/^#{1,6}\s+(.+?)(?:\s+#+)?$/)
  const boldHeading=s.match(/^\*\*(.+?)\*\*:?$/)
  const strongTitle=boldHeading&&(/^\d+[.)]\s+/.test(boldHeading[1])||/[:：]$/.test(boldHeading[1])||/^\*\*.+\*\*:$/.test(s))
  if(heading||strongTitle){
   closeSection()
   const title=(heading||boldHeading)[1]+(!heading&&s.endsWith('**:')?':':'')
   const tag=headingCount++===0?'h3':'h4'
   out.push('<section class="minutes-section minutes-'+tone(title)+'"><'+tag+'>'+inline(title)+'</'+tag+'>');section=true;continue
  }
  if(/^([-*_])(?:\s*\1){2,}$/.test(s)){flush();closeList();out.push('<hr>');continue}
  const bullet=s.match(/^[-*+]\s+(.+)$/)
  const number=s.match(/^(\d{1,9})[.)]\s+(.+)$/)
  if(bullet||number){
   flush()
   const kind=bullet?'ul':'ol',n=number?Number(number[1]):null
   if(list!==kind||kind==='ol'&&expected!==n){closeList();out.push(kind==='ol'?'<ol start="'+n+'">':'<ul>');list=kind}
   out.push('<li>'+inline(bullet?bullet[1]:number[2])+'</li>');if(number)expected=n+1
   continue
  }
  closeList();paragraph.push(s)
 }
 closeSection()
 return out.join('\n')
}
