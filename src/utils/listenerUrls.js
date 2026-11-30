// SPDX-License-Identifier: Apache-2.0
function origin(value){
 const s=String(value||'localhost').trim()
 const u=new URL(/^https:\/\//i.test(s)?s:'https://'+s)
 if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Expected HTTPS host with optional port')
 return u
}
export function listenerUrls({publicHost,webPort,cdrPort,cdrBindIp}){
 const publicUrl=origin(publicHost)
 // Public web origin can be a reverse proxy on 443 or an explicitly configured port.
 const cdr=new URL(publicUrl.origin)
 const ip=String(cdrBindIp||'').trim()
 if(ip&&!['0.0.0.0','::','[::]'].includes(ip))cdr.hostname=ip.includes(':')&&!ip.startsWith('[')?'['+ip+']':ip
 cdr.port=String(cdrPort)
 return {web:publicUrl.origin,cdr:cdr.origin,webPort,cdrPort}
}
