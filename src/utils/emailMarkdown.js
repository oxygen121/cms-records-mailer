// SPDX-License-Identifier: Apache-2.0
const escape=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
const inline=s=>escape(s).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')
// Intentionally small Markdown subset. No raw HTML, external images or generated links.
export function markdownToEmailHtml(value){
 const out=[]
 let list=null
 const close=()=>{if(list){out.push('</'+list+'>');list=null}}
 for(const line of String(value??'').split(/\r?\n/)){
  const s=line.trim()
  if(!s){close();continue}
  const heading=s.match(/^#{1,6}\s+(.+)$/)
  const bullet=s.match(/^[-*+]\s+(.+)$/)
  const number=s.match(/^\d+[.)]\s+(.+)$/)
  if(heading){close();out.push('<h3 style="margin:22px 0 8px;font-size:17px;line-height:24px;color:inherit;">'+inline(heading[1])+'</h3>');continue}
  if(bullet||number){
   const kind=bullet?'ul':'ol'
   if(list!==kind){close();out.push('<'+kind+' style="margin:0 0 14px;padding-left:24px;">');list=kind}
   out.push('<li style="margin:0 0 6px;">'+inline((bullet||number)[1])+'</li>');continue
  }
  close()
  out.push('<p style="margin:0 0 12px;line-height:24px;">'+inline(s)+'</p>')
 }
 close();return out.join('\n')
}
