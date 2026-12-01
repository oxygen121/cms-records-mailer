// SPDX-License-Identifier: Apache-2.0
{
 const grid=document.getElementById('meeting-grid'),panel=document.getElementById('meeting-minutes'),reader=document.getElementById('minutes-reader'),formatted=document.getElementById('minutes-formatted'),raw=document.getElementById('minutes-raw'),expand=document.getElementById('minutes-expand'),wrap=document.getElementById('minutes-expand-wrap')
 if(grid&&panel&&reader&&formatted&&raw&&expand&&wrap){
  const tools=document.getElementById('minutes-tools'),buttons=[...tools.querySelectorAll('[data-minutes-mode]')]
  let expanded=false,mode='formatted'
  const close=document.getElementById('minutes-close')
  const heading=document.getElementById('minutes-heading')
  const update=()=>{
   const content=mode==='raw'?raw:formatted
   // Hide only a genuinely long preview; full content remains available without JS.
   const long=expanded||content.scrollHeight>440
   close.hidden=!expanded
   wrap.hidden=!long
   reader.classList.toggle('minutes-preview',long&&!expanded)
   grid.classList.toggle('minutes-expanded',expanded)
   expand.setAttribute('aria-expanded',String(expanded))
   expand.textContent=expanded?'Свернуть протокол':'Развернуть протокол'
  }
  tools.hidden=false
  buttons.forEach(b=>b.addEventListener('click',()=>{
   mode=b.dataset.minutesMode
   formatted.hidden=mode!=='formatted';raw.hidden=mode!=='raw'
   buttons.forEach(other=>other.setAttribute('aria-pressed',String(other===b)))
   update()
  }))
  function setExpanded(value){
   expanded=value
   update()
   heading.focus({preventScroll:true})
   panel.scrollIntoView({block:'start'})
  }
  expand.addEventListener('click',()=>setExpanded(!expanded))
  close.addEventListener('click',()=>setExpanded(false))
  panel.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&expanded){event.preventDefault();setExpanded(false)}
  })
  document.getElementById('minutes-copy').addEventListener('click',async()=>{
   const state=document.getElementById('minutes-copy-state')
   try{await navigator.clipboard.writeText(mode==='raw'?raw.textContent:formatted.innerText);state.textContent='Скопировано'}
   catch{state.textContent='Не удалось скопировать. Выделите текст вручную.'}
  })
  if(document.fonts?.ready)document.fonts.ready.then(update)
  window.addEventListener('resize',update)
  if(location.hash==='#meeting-minutes')setExpanded(true)
  else update()
 }
}
