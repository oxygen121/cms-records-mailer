// SPDX-License-Identifier: Apache-2.0
import {request} from 'undici'
export async function aiJson(service,url,{headers,body}){
 const configured=Number(process.env[service.toUpperCase()+'_TIMEOUT_MS']||900000)
 if(!Number.isSafeInteger(configured)||configured<1000||configured>3600000)throw Error(service+' timeout must be 1000–3600000 ms')
 try{
  const response=await request(url,{method:'POST',headers,body,headersTimeout:configured,bodyTimeout:configured,signal:AbortSignal.timeout(configured),maxRedirections:0})
  if(response.statusCode<200||response.statusCode>=300){
   await response.body.dump()
   throw Error('HTTP '+response.statusCode)
  }
  return await response.body.json()
 }catch(e){
  const code=e.cause?.code||e.code||e.name||'Error'
  const safe=/^[A-Za-z0-9_]+$/.test(code)?code:'Error'
  const detail=/^HTTP \d{3}$/.test(e.message)?e.message:safe
  throw Error(service+' request failed: '+detail+' (timeout '+configured+' ms)',{cause:e})
 }
}
