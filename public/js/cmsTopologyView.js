// SPDX-License-Identifier: Apache-2.0
import {escapeHtml as esc} from './escapeHtml.js'
const statuses={online:'Доступен',offline:'Недоступен',degraded:'Частично доступен',unknown:'Не подтверждён'}
function badge(s,label){const state=Object.hasOwn(statuses,s)?s:'unknown';return '<span class="cms-state" data-state="'+state+'"><i aria-hidden="true"></i>'+esc(label||statuses[state])+'</span>'}
function component(type,c){
 const name=type==='DB'?'Database · '+(c.role||'—'):type==='CB'?'Call Bridge · '+c.name:'Web Bridge'+(c.name&&c.name!=='Web Bridge'?' · '+c.name:'')
 const label=type==='CB'?(c.status==='online'?'API доступен':'Не подтверждён'):null
 return '<div class="cms-service"><div><strong>'+esc(name)+'</strong>'+(c.address?'<small>'+esc(c.address)+'</small>':'')+'</div>'+badge(c.status,label)+'</div>'
}
export function renderCmsTopology(rows,{mongo=false}={}){
 const items=Array.isArray(rows)?rows:[],nodes=items.filter(n=>!n.isMongoElement&&!n.unmatched),unmatched=items.filter(n=>n.unmatched)
 const total=nodes.length,online=nodes.filter(n=>n.status==='online').length
 let html='<div class="cms-overview"><span>Узлов CMS: <strong>'+total+'</strong></span><span>Полностью доступны: <strong>'+online+'</strong></span></div>'
 if(!total)html+='<p class="muted">Топология пока недоступна.</p>'
 html+='<div class="cms-node-grid">'+nodes.map(n=>'<article class="cms-node-card"><header><div><strong>'+esc(n.name)+'</strong><small>'+esc(n.host||'')+(n.version?' · CMS '+esc(n.version):'')+'</small></div>'+badge(n.status)+'</header>'+(n.stale?'<p class="muted">Последние данные; проверка не удалась.</p>':'')+(n.api?'<div class="cms-service"><div><strong>Web Admin API</strong></div>'+badge(n.api)+'</div>':'')+(n.databases||[]).map(c=>component('DB',c)).join('')+(n.callBridges||[]).map(c=>component('CB',c)).join('')+(n.webBridges||[]).map(c=>component('WB',c)).join('')+'</article>').join('')+'</div>'
 for(const n of unmatched)html+='<div class="cms-unmatched"><strong>Компоненты без подтверждённого узла</strong><p class="muted">Не учитываются как отдельные серверы.</p>'+(n.components||[]).map(c=>component(c.type,c)).join('')+'</div>'
 if(mongo){const m=items.find(n=>n.isMongoElement);html+='<div class="cms-local"><strong>MongoDB · база приложения</strong>'+badge(m?.status)+'</div>'}
 return html
}
