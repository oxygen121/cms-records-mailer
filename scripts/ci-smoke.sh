#!/usr/bin/env bash
# Disposable runner only. Never run against production .env/volumes.
set -euo pipefail
export COMPOSE_PROJECT_NAME=cmsrecords_ci
tmp="$(mktemp -d)"
cleanup() {
  result=$?
  if [ "$result" -ne 0 ]; then docker compose logs --tail=100 || true; fi
  docker compose down -v --remove-orphans || true
  rm -rf "$tmp"
  exit "$result"
}
trap cleanup EXIT
mkdir -p "$tmp/spaces" certs
chmod 755 "$tmp" "$tmp/spaces"
cp .env.example .env
sed -i \
  -e "s|^NFS_SPACES_PATH=.*|NFS_SPACES_PATH=$tmp/spaces|" \
  -e 's|^CDR_BIND_IP=.*|CDR_BIND_IP=127.0.0.1|' \
  -e 's|^CDR_ALLOWED_IPS=.*|CDR_ALLOWED_IPS=127.0.0.1|' \
  -e 's|^RECORDER_STORAGE_SERVER=.*|RECORDER_STORAGE_SERVER=127.0.0.1:8443|' \
  -e 's|^CMS_SEED_URL=.*|CMS_SEED_URL=127.0.0.1|' \
  -e 's|^CMS_EVENTS_NODES=.*|CMS_EVENTS_NODES=https://127.0.0.1:445|' \
  -e 's|^CMS_EVENTS_ENABLED=.*|CMS_EVENTS_ENABLED=true|' \
  -e 's|^SESSION_SECRET=.*|SESSION_SECRET=ci-smoke-disposable-secret-32-characters|' .env
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -keyout certs/server.key -out certs/server.crt >/dev/null 2>&1
# Throwaway key on disposable CI runner only; container runs as UID 1000.
chmod 644 certs/server.key certs/server.crt
docker compose up -d --build --wait --wait-timeout 180
base=https://127.0.0.1:8443
curl -ksSf "$base/healthz" >/dev/null
curl -ksSf "$base/login" > "$tmp/login.html"
test -s "$tmp/login.html"
grep -q 'class="version-label">v1.1.0-rc.6' "$tmp/login.html"
curl -ksSf -c "$tmp/cookies" -H "Origin: $base" \
  --data-urlencode 'username=admin' --data-urlencode 'password=change-me' \
  "$base/login" >/dev/null
for page in / /archive /audit /my-recordings /operations/queues /operations/diagnostics /operations/ai-settings; do
  code="$(curl -ksS -b "$tmp/cookies" -o "$tmp/page.html" -w '%{http_code}' "$base$page")"
  test "$code" = 200
  test -s "$tmp/page.html"
  grep -q 'class="portal-header"' "$tmp/page.html"
  grep -q 'class="version-label">v1.1.0-rc.6' "$tmp/page.html"
  ! grep -q 'v3.0.0-beta' "$tmp/page.html"
done
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/diagnostics")" = 403
# Exercise admin-only settings and queue control with disposable records.
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/ai-settings")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' --data-urlencode 'prompt=акт-допуск' -d 'vadThreshold=0.5' "$base/operations/ai-settings")" = 303
curl -ksSf -b "$tmp/cookies" "$base/operations/ai-settings" | grep -q 'акт-допуск'
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
db.history.insertOne({id:'ci-control',name:'CI queue',aiStatus:'pending',aiAttempts:0,timestamp:new Date(),mailStatus:'skipped'})
JS
for action in priority pause cancel; do
  test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d "action=$action" "$base/operations/queues/ci-control/control")" = 303
done
curl -ksSf -b "$tmp/cookies" "$base/operations/queues" > "$tmp/queues.html"
grep -q 'data-state="cancelled"' "$tmp/queues.html"
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-control" > "$tmp/recording.html"
grep -q 'class="portal-header"' "$tmp/recording.html"
grep -q 'class="version-label"' "$tmp/recording.html"
# Reattribute a stored CMS recording without starting ASR/LLM or sending mail.
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
db.history.insertOne({id:'ci-speakers',name:'CI speakers',callId:'ci-call',aiStatus:'done',aiMailStatus:'skipped',mailStatus:'skipped',timestamp:new Date(),transcript:'Привет коллеги',summary:'Старый протокол',rawTranscriptSegments:[{start:0,end:2,text:'Привет коллеги',timingExact:true,timedUnits:[{start:0,end:1,text:'Привет'},{start:1,end:2,text:'коллеги'}]}],speakerIntervals:[{start:0,end:1,participantId:'a',name:'Иван'},{start:1,end:2,participantId:'b',name:'Иван'}],participants:[{participantId:'a',name:'Иван',presentSeconds:2,activeSeconds:1},{participantId:'b',name:'Иван',presentSeconds:2,activeSeconds:1}]})
JS
test "$(curl -ksS -H "Origin: $base" -o /dev/null -w '%{http_code}' -d '' "$base/operations/queues/ci-speakers/reattribute")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d '' "$base/operations/queues/ci-speakers/reattribute")" = 303
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-speakers" > "$tmp/speakers.html"
grep -q 'Иван (подключение 1)' "$tmp/speakers.html"
grep -q 'Иван (подключение 2)' "$tmp/speakers.html"
grep -q '100% фрагментов' "$tmp/speakers.html"
grep -q 'Атрибуция обновлена после генерации протокола' "$tmp/speakers.html"
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'kind=aiMail' "$base/operations/queues/ci-speakers/retry")" = 409
# Test real HTTP client against a local mock, not production AI or audio.
docker compose exec -T app node --input-type=module - <<'JS'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
const server=http.createServer(async(req,res)=>{
 const parts=[]
 for await(const b of req)parts.push(b)
 const body=Buffer.concat(parts).toString()
 if(req.url==='/inference'){
  assert.match(body,/name="split_on_word"\r\n\r\ntrue/)
  assert.match(body,/name="token_timestamps"\r\n\r\ntrue/)
  assert.match(body,/name="max_len"\r\n\r\n160/)
  assert.match(body,/name="response_format"\r\n\r\nverbose_json/)
  assert.match(body,/name="prompt"\r\n\r\nакт-допуск/)
  assert.match(body,/name="vad"\r\n\r\ntrue/)
  res.setHeader('Content-Type','application/json')
  res.end(JSON.stringify({text:'test',segments:[{start:0,end:1,text:'test'}]}))
 }else if(req.url==='/slow'){
  setTimeout(()=>res.end('{}'),1500)
 }else{res.statusCode=503;res.end('unavailable')}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port
process.env.WHISPER_API_URL=url
process.env.WHISPER_TIMEOUT_MS='1000'
const {transcribeAudioChunk}=await import('./src/services/whisperClient.js')
const {aiJson}=await import('./src/services/aiHttp.js')
const file='/tmp/ci-ai-mock.wav'
try{
 await fs.writeFile(file,'mock WAV')
 assert.equal((await transcribeAudioChunk(file,{prompt:'акт-допуск',vad:true,vadThreshold:0.5})).text,'test')
 await assert.rejects(aiJson('Whisper',url+'/error',{body:'x'}),/HTTP 503/)
 await assert.rejects(aiJson('Whisper',url+'/slow',{body:'x'}),/Whisper request failed/)
}finally{await fs.rm(file,{force:true});server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
JS
docker compose exec -T app node scripts/check-email-templates.js
echo "Docker startup, MongoDB health, login, operations pages, email templates and AI HTTP mock OK"
