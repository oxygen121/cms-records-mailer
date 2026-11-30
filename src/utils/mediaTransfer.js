const logger=Object.fromEntries(['info','warn','error'].map(level=>[level,message=>{void import('./logger.js').then(m=>m.default[level](message)).catch(()=>console[level](message))}]))
// SPDX-License-Identifier: Apache-2.0
const disconnectCodes=new Set(['EPIPE','ECONNRESET','ECONNABORTED','ERR_STREAM_PREMATURE_CLOSE'])
export function clientDisconnected(err,req,res){
 if(err?.path||['read','open','stat','fstat'].includes(err?.syscall))return false
 return Boolean(err&&(disconnectCodes.has(err.code)||err.message==='Request aborted')&&(req.aborted||res.destroyed||res.socket?.destroyed||disconnectCodes.has(err.code)))
}
const metrics={requests:0,ranges:0,partial:0,completed:0,aborted:0,failed:0,active:0,headerCount:0,headerTotalMs:0,headerMaxMs:0,original:0,optimized:0}
export function mediaStats(){return {...metrics,averageHeaderMs:metrics.headerCount?Math.round(metrics.headerTotalMs/metrics.headerCount):null}}
export function sendMedia(req,res,next,file,{source='original',release=()=>{},started=performance.now()}={}){
 if(req.aborted||res.destroyed){release();return}
 metrics.requests++;metrics.active++;metrics[source]++
 if(req.headers.range)metrics.ranges++
 let settled=false,outcome=null,headerMs=null
 const writeHead=res.writeHead
 res.writeHead=function(...args){
  if(headerMs===null){headerMs=performance.now()-started;metrics.headerCount++;metrics.headerTotalMs+=headerMs;metrics.headerMaxMs=Math.max(metrics.headerMaxMs,Math.round(headerMs));if(Number(args[0])===206)metrics.partial++}
  return writeHead.apply(this,args)
 }
 const settle=kind=>{
  if(settled)return
  settled=true;outcome=kind;metrics.active--;metrics[kind]++;release()
  if(process.env.MEDIA_DEBUG==='true')logger.info('Media '+kind+' source='+source+' status='+res.statusCode+' range='+Boolean(req.headers.range)+' headersMs='+(headerMs===null?'n/a':Math.round(headerMs))+' durationMs='+Math.round(performance.now()-started))
 }
 res.once('finish',()=>settle(res.statusCode>=400?'failed':'completed'))
 res.once('close',()=>settle(res.writableFinished?(res.statusCode>=400?'failed':'completed'):'aborted'))
 const done=err=>{
  if(!err)return
  if(clientDisconnected(err,req,res)){settle('aborted');return}
  if(settled&&outcome==='aborted'){metrics.aborted--;metrics.failed++;outcome='failed'}else settle('failed')
  if(res.destroyed||req.aborted||res.socket?.destroyed){logger.error('Media transfer failed: '+(err.code||err.status||err.name||'Error'));return}
  if(res.headersSent){logger.error('Media transfer failed after headers: '+(err.code||err.name||'Error'));res.destroy();return}
  next(err)
 }
 try{res.sendFile(file,{acceptRanges:true,cacheControl:false},done)}catch(e){done(e)}
}
