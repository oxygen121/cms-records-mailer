document.getElementById('smtp-check')?.addEventListener('click',async e=>{const btn=e.currentTarget,out=document.getElementById('smtp-result');btn.disabled=true;out.textContent='Проверка…';try{const r=await fetch('/operations/diagnostics/smtp',{method:'POST'});const d=await r.json();out.textContent=d.message}catch{out.textContent='Ошибка запроса'}finally{btn.disabled=false}})
{
 const form=document.getElementById('logs-filter'),body=document.getElementById('logs-rows'),state=document.getElementById('logs-state')
 const auto=document.getElementById('logs-auto')
 let loading=false
 async function refresh(){
  if(!form||loading)return
  loading=true;state.textContent='Загрузка…'
  try{
   const params=new URLSearchParams({level:document.getElementById('logs-level').value,q:document.getElementById('logs-query').value,limit:document.getElementById('logs-limit').value})
   const r=await fetch('/operations/diagnostics/logs?'+params,{cache:'no-store'})
   if(!r.ok)throw Error('HTTP '+r.status)
   const data=await r.json(),frag=document.createDocumentFragment()
   for(const row of data.rows){
    const tr=document.createElement('tr')
    for(const [i,v] of [row.time,({error:'Ошибка',warn:'Внимание',info:'Инфо',debug:'Отладка'})[row.level]||row.level,row.message].entries()){
     const td=document.createElement('td');td.textContent=v;if(i===1)td.dataset.level=row.level;tr.append(td)
    }
    frag.append(tr)
   }
   if(!data.rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=3;td.textContent='Нет подходящих сообщений';tr.append(td);frag.append(tr)}
   body.replaceChildren(frag);state.textContent='Строк: '+data.rows.length+' · '+new Date(data.updated).toLocaleTimeString('ru-RU')
  }catch{state.textContent='Не удалось загрузить журнал'}finally{loading=false}
 }
 if(form){form.addEventListener('submit',e=>{e.preventDefault();void refresh()});document.getElementById('logs-level').addEventListener('change',refresh);document.getElementById('logs-limit').addEventListener('change',refresh);void refresh();setInterval(()=>{if(auto.checked&&!document.hidden)void refresh()},10000)}
}
