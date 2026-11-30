import {readRecentLogs} from '../utils/logViewer.js'
export async function diagnosticLogs(req,res){
 if(!req.session?.isAdmin)return res.sendStatus(403)
 res.set('Cache-Control','private, no-store')
 const level=req.query.level||'all',q=req.query.q||'',limit=Number(req.query.limit||200)
 if(!['all','error','warn','info','debug','http','verbose','silly'].includes(level)||typeof q!=='string'||q.length>120||![100,200,500].includes(limit))return res.sendStatus(400)
 try{res.json({rows:await readRecentLogs({level,query:q,limit}),updated:new Date().toISOString()})}
 catch{res.status(503).json({error:'Журнал приложения недоступен'})}
}
