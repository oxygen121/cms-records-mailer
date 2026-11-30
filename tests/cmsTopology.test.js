import test from 'node:test'
import assert from 'node:assert/strict'
import {hostOf,buildTopology,configuredOrigins,staleTopology} from '../src/utils/cmsTopology.js'
import {renderCmsTopology} from '../public/js/cmsTopologyView.js'
test('two CMS nodes with distinct CB names and IP addresses',async()=>{
 const origins=['https://cms-01.example.org:444','https://cms-02.example.org:444']
 const rows=await buildTopology({origins,db:[{hostname:'cms-01.example.org',master:'true',up:'true'},{hostname:'cms-02.example.org',master:'false',up:'true'}],wb:[{address:'c2w://wb-01.example.org:9999',status:'online'},{address:'c2w://cms-02.example.org:9999',status:'online'}],cb:[{name:'callbridge01',address:'https://192.0.2.1:444'},{name:'callbridge02',address:'https://192.0.2.2:444'}],probes:{[origins[0]]:{status:'online'},[origins[1]]:{status:'unknown'}},resolve:async h=>[h.includes('01')?'192.0.2.1':'192.0.2.2']})
 assert.equal(rows.length,2);assert.equal(rows[0].callBridges[0].name,'callbridge01');assert.equal(rows[0].webBridges.length,1);assert.equal(rows[1].callBridges[0].status,'unknown');assert.equal(rows[1].status,'degraded')
 assert.equal(staleTopology(rows)[0].callBridges[0].status,'unknown')
})
test('ambiguous address does not invent a host or green status',async()=>{
 const rows=await buildTopology({origins:['https://a.example.org','https://b.example.org'],cb:[{name:'cb',address:'https://192.0.2.1'}],resolve:async()=>['192.0.2.1']})
 assert.equal(rows.filter(n=>!n.unmatched).length,2);assert.equal(rows.find(n=>n.unmatched).components[0].status,'unknown')
})
test('IPv4, IPv6 and trusted HTTPS origins',()=>{
 assert.equal(hostOf('192.0.2.1'),'192.0.2.1');assert.equal(hostOf('https://[2001:db8::1]:444'),'2001:db8::1')
 assert.deepEqual(configuredOrigins({CMS_SEED_URL:'cms.example.org',CMS_API_PORT:'444',CMS_EVENTS_ENABLED:'true',CMS_EVENTS_NODES:'https://other.example.org:444,http://bad.test,https://user:pass@evil.test'}),['https://cms.example.org:444','https://other.example.org:444'])
})
test('same renderer excludes Mongo from CMS count, escapes names',()=>{
 const html=renderCmsTopology([{name:'<img>',host:'test',status:'unknown',callBridges:[],webBridges:[],databases:[]},{isMongoElement:true,status:'online'}],{mongo:true})
 assert.match(html,/Узлов CMS: <strong>1/);assert.match(html,/&lt;img&gt;/);assert.doesNotMatch(html,/<img>/)
})
