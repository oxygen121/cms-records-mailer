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
mkdir -p "$tmp/spaces/11111111-1111-1111-1111-111111111111" certs
chmod 755 "$tmp/spaces/11111111-1111-1111-1111-111111111111"
chmod 755 "$tmp" "$tmp/spaces"
cp .env.example .env
sed -i -e 's|^FASTSTART_ENABLED=.*|FASTSTART_ENABLED=true|' -e 's|^FASTSTART_CACHE_MAX_GB=.*|FASTSTART_CACHE_MAX_GB=0.25|' -e 's|^FASTSTART_MIN_FREE_GB=.*|FASTSTART_MIN_FREE_GB=0.01|' .env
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
version_label=$(node -p "'class=\"version-label\">v' + require('./package.json').version + '<'")
base=https://127.0.0.1:8443
curl -ksSf "$base/healthz" >/dev/null
curl -ksSf "$base/login" > "$tmp/login.html"
test -s "$tmp/login.html"
grep -Fq "$version_label" "$tmp/login.html"
grep -Fq 'Единый вход пока не настроен' "$tmp/login.html"
if grep -Eq '/admin|type="password"|Панель управления инфраструктурой' "$tmp/login.html"; then exit 1; fi
test "$(curl -ksS -H "Origin: $base" -d 'username=admin&password=change-me' -o /dev/null -w '%{http_code}' "$base/login")" = 404
test "$(curl -ksS -d 'username=admin&password=change-me' -o /dev/null -w '%{http_code}' "$base/admin")" = 403
test "$(curl -ksS -H "Origin: $base" -d 'username=admin&password=invalid' -o "$tmp/denied.html" -w '%{http_code}' "$base/admin")" = 401
grep -Fq 'Неверный логин или пароль' "$tmp/denied.html"
curl -ksSf "$base/admin" | grep -F 'action="/admin"' >/dev/null
curl -ksSf -c "$tmp/cookies" -H "Origin: $base" \
  --data-urlencode 'username=admin' --data-urlencode 'password=change-me' \
  "$base/admin" >/dev/null
for page in / /archive /audit /my-recordings /operations/queues /operations/performance /operations/diagnostics /operations/ai-settings /operations/retention; do
  code="$(curl -ksS -b "$tmp/cookies" -o "$tmp/page.html" -w '%{http_code}' "$base$page")"
  test "$code" = 200
  test -s "$tmp/page.html"
  grep -q 'class="portal-header"' "$tmp/page.html"
  grep -Fq "$version_label" "$tmp/page.html"
  ! grep -q 'v3.0.0-beta' "$tmp/page.html"
done
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/diagnostics")" = 403
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/diagnostics/cms")" = 403
curl -ksSf -b "$tmp/cookies" "$base/operations/diagnostics/cms" > "$tmp/cms.json"
grep -Fq '"servers":' "$tmp/cms.json"
curl -ksSf -b "$tmp/cookies" "$base/operations/diagnostics" > "$tmp/cms-page.html"
grep -Fq 'id="cms-diagnostics-content"' "$tmp/cms-page.html"
grep -Fq 'Узлов CMS:' "$tmp/cms-page.html"
! grep -Fq 'LOCAL MONGO DATABASE' "$tmp/cms-page.html"
curl -ksSf -b "$tmp/cookies" "$base/" > "$tmp/cms-dashboard.html"
grep -Fq 'id="servers-container"' "$tmp/cms-dashboard.html"
grep -Fq 'MongoDB · база приложения' "$tmp/cms-dashboard.html"
# Verify real XML response shapes with a mocked transport; no credentials leave the container.
docker compose exec -T app node --input-type=module - <<'JS'
import assert from 'node:assert/strict'
process.env.CMS_SEED_URL='127.0.0.1'
process.env.CMS_API_PORT='444'
process.env.CMS_HEALTH_NODES='https://127.0.0.1:444,https://127.0.0.2:444'
const origins=['https://127.0.0.1:444','https://127.0.0.2:444']
global.fetch=async url=>{
 const u=new URL(url);assert.ok(origins.includes(u.origin))
 const p=u.pathname.replace('/api/v1/','')
 const responses={
  'system/status':'<status><hostId>ci</hostId><softwareVersion>3.10</softwareVersion></status>',
  'system/database':'<database><cluster><node><hostname>127.0.0.1</hostname><master>true</master><up>true</up></node><node><hostname>127.0.0.2</hostname><master>false</master><up>true</up></node></cluster></database>',
  'webBridges':'<webBridges><webBridge id="wb1"><url>c2w://127.0.0.1:9999</url></webBridge><webBridge id="wb2"><url>c2w://127.0.0.2:9999</url></webBridge></webBridges>',
  'webBridges/wb1/status':'<webBridge><status>success</status></webBridge>',
  'webBridges/wb2/status':'<webBridge><status>success</status></webBridge>',
  'callBridges':'<callBridges><callBridge id="cb1"><name>callbridge01</name></callBridge><callBridge id="cb2"><name>callbridge02</name></callBridge></callBridges>',
  'callBridges/cb1':'<callBridge><name>callbridge01</name><address>https://127.0.0.1:444</address></callBridge>',
  'callBridges/cb2':'<callBridge><name>callbridge02</name><address>https://127.0.0.2:444</address></callBridge>'
 }
 assert.ok(responses[p],p)
 return new Response(responses[p])
}
const {dbReady,mongoClient}=await import('./src/utils/db.js')
await dbReady
const {startHealthCheck}=await import('./src/services/healthCheck.js')
const result=await new Promise((resolve,reject)=>{
 const t=setTimeout(()=>reject(Error('CMS health timeout')),10000)
 void startHealthCheck({emit(name,value){if(name==='update_servers'){clearTimeout(t);resolve(value)}}})
})
const nodes=result.filter(n=>!n.isMongoElement&&!n.unmatched)
assert.equal(nodes.length,2);assert.equal(nodes[0].callBridges[0].name,'callbridge01');assert.equal(nodes[1].callBridges[0].name,'callbridge02');assert.equal(nodes[0].status,'online')
await mongoClient.close()
process.exit(0)
JS
echo 'CMS topology, authenticated diagnostics and XML transport mock OK'
# Exercise admin-only settings and queue control with disposable records.
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/ai-settings")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' --data-urlencode 'prompt=акт-допуск' -d 'vadThreshold=0.5' "$base/operations/ai-settings")" = 303
curl -ksSf -b "$tmp/cookies" "$base/audit" > "$tmp/audit.html"
grep -Fq 'Локальная учётная запись' "$tmp/audit.html"
grep -Fq 'Изменён словарь Whisper' "$tmp/audit.html"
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
# Verify identical attribution in standard exports even if old stored text differs.
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
db.history.updateOne({id:'ci-speakers'},{$set:{transcript:'stale string',rawTranscript:'[00:00:00] Говорящий не определён: Привет коллеги'}})
JS
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-speakers/export/transcript.txt" > "$tmp/speakers.txt"
grep -Fq 'Иван (подключение 1)' "$tmp/speakers.txt"
grep -Fq 'Иван (подключение 2)' "$tmp/speakers.txt"
! grep -Fq 'stale string' "$tmp/speakers.txt"
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-speakers/export/raw-transcript.txt" | grep -Fq 'Говорящий не определён'
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-speakers/export/transcript.docx" > "$tmp/speakers.docx"
grep -aFq 'Иван (подключение 1)' "$tmp/speakers.docx"
test "$(curl -ksS -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'action=rename&name=Unauthorized' "$base/recordings/ci-speakers/metadata")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' --data-urlencode 'action=rename' --data-urlencode 'name=CI renamed' "$base/recordings/ci-speakers/metadata")" = 303
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'action=owner&email=owner@example.test' "$base/recordings/ci-speakers/metadata")" = 400
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'action=owner&email=owner@example.test&confirm=1' "$base/recordings/ci-speakers/metadata")" = 303
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
const r=db.history.findOne({id:'ci-speakers'})
if(r.name!=='CI renamed'||r.recipient!=='owner@example.test'||!r.accessEmails.includes('owner@example.test')||r.aiMailStatus!=='skipped')quit(1)
JS
# Mock temporary coSpace capture followed by deletion; no network to real CMS.
docker compose exec -T app node --input-type=module - <<'JS'
import assert from 'node:assert/strict'
process.env.CMS_SEED_URL='127.0.0.1'
process.env.CMS_API_PORT='444'
process.env.CMS_HEALTH_NODES='https://127.0.0.1:444'
const id='11111111-1111-1111-1111-111111111111',uid='22222222-2222-2222-2222-222222222222'
let deleted=false,early=false
global.fetch=async url=>{
 const u=new URL(url)
 assert.equal(u.origin,'https://127.0.0.1:444')
 if(u.pathname.endsWith('/coSpaces/'+id))return deleted?new Response('<failureDetails><coSpaceDoesNotExist/></failureDetails>',{status:400}):new Response('<coSpace><name>Temporary room</name><ownerJid>owner@example.test</ownerJid></coSpace>')
 if(u.pathname.endsWith('/users')){assert.equal(early,true);return new Response('<users total="1"><user id="'+uid+'"/></users>')}
 if(u.pathname.endsWith('/users/'+uid))return new Response('<user><userJid>owner@example.test</userJid><email>verified@example.test</email><name>Owner</name></user>')
 throw Error('Unexpected request')
}
const {captureConference,resolveRecordingRecipient}=await import('./src/utils/recipientResolver.js')
const captured=await captureConference(id,async s=>{assert.equal(s.name,'Temporary room');early=true})
deleted=true
const final=await resolveRecordingRecipient(id,{snapshot:captured})
assert.equal(final.confName,'Temporary room');assert.equal(final.recipient,'verified@example.test')
const missing=await resolveRecordingRecipient(id,{cdr:{callName:'CDR title',ownerName:'unknown@example.test'}})
assert.equal(missing.confName,'CDR title');assert.equal(missing.ownerMissing,true)
process.exit(0)
JS
echo 'Attributed export, manual metadata and temporary coSpace fallback OK'
# Optional diarization remains off in the base Compose; endpoint is admin-only.
test "$(curl -ksS -H "Origin: $base" -o /dev/null -w '%{http_code}' -d '' "$base/operations/queues/ci-speakers/diarize")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d '' "$base/operations/queues/ci-speakers/diarize")" = 409
# Render existing Markdown without regenerating AI. Preserve raw exports.
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
db.history.insertOne({id:'ci-minutes',name:'CI minutes',timestamp:new Date(),time:'30.11.2026',duration:'00:05:00',aiTiming:{kind:'full',finished:new Date(),totalMs:200000,stages:{}},isLocked:true,aiStatus:'done',mailStatus:'skipped',aiMailStatus:'skipped',summary:'## Протокол\n\n**1. Решения:**\n* Важный **текст**\n* <img src=x onerror=alert(1)>\n\n**2. Поручения:**\n3. Проверить\n4. Согласовать',transcript:'Исходная расшифровка'})
JS
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-minutes" > "$tmp/minutes.html"
grep -Fq '<h3>Протокол</h3>' "$tmp/minutes.html"
grep -Fq '<h4>1. Решения:</h4>' "$tmp/minutes.html"
grep -Fq '<li>Важный <strong>текст</strong></li>' "$tmp/minutes.html"
grep -Fq '&lt;img src=x onerror=alert(1)&gt;' "$tmp/minutes.html"
! grep -Fq '<img src=x onerror=alert(1)>' "$tmp/minutes.html"
grep -Fq '<ol start="3">' "$tmp/minutes.html"
grep -Fq 'id="minutes-raw"' "$tmp/minutes.html"
grep -Fq 'data-minutes-mode="formatted"' "$tmp/minutes.html"
grep -Fq 'id="minutes-expand"' "$tmp/minutes.html"
if [[ "${CI_BROWSER_MINUTES:-0}" == 1 ]]; then
  python scripts/check-minutes-browser.py "$base" "$tmp/cookies"
fi
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-minutes/export/summary.txt" > "$tmp/minutes.txt"
grep -Fxq '**1. Решения:**' "$tmp/minutes.txt"
grep -Fxq '* <img src=x onerror=alert(1)>' "$tmp/minutes.txt"
curl -ksSf -b "$tmp/cookies" "$base/api/record-ai/ci-minutes" | grep -Fq '**1. Решения:**'
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-minutes/export/summary.docx" > "$tmp/minutes.docx"
test "$(head -c 2 "$tmp/minutes.docx")" = PK
echo 'Meeting document rendering, escaping, raw API and exports OK'
# Actual FFmpeg fixture on read-only recording bind; generate to host via stdout.
fixture="$tmp/spaces/11111111-1111-1111-1111-111111111111/sample.mp4"
docker compose exec -T app ffmpeg -nostdin -v error -f lavfi -i 'testsrc2=size=160x90:rate=15' -f lavfi -i 'sine=frequency=440:sample_rate=48000' -t 3 -c:v libx264 -pix_fmt yuv420p -g 15 -c:a aac -movflags +empty_moov+frag_keyframe -f mp4 pipe:1 > "$fixture"
chmod 644 "$fixture"
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
db.history.insertOne({id:'ci-media',name:'CI media',aiTiming:{kind:'full',finished:new Date(),totalMs:6000,stages:{}},coSpaceId:'11111111-1111-1111-1111-111111111111',fileName:'sample.mp4',timestamp:new Date(),aiStatus:'skipped',mailStatus:'skipped'})
JS
for attempt in {1..12}; do
  curl -ksSf -b "$tmp/cookies" "$base/operations/performance" > "$tmp/speed.html"
  if grep -Fq '00:00:03' "$tmp/speed.html"; then break; fi
  sleep 1
done
grep -Fq '00:00:03' "$tmp/speed.html"
grep -Fq '1,5×</b>' "$tmp/speed.html"
media="$base/recordings/ci-media/media"
curl -ksSf -b "$tmp/cookies" -H 'Range: bytes=0-31' -D "$tmp/range.h" "$media" > "$tmp/range.bin"
grep -qi '^HTTP/.* 206' "$tmp/range.h"
grep -qi '^Content-Range: bytes 0-31/' "$tmp/range.h"
test "$(wc -c < "$tmp/range.bin")" = 32
cmp "$tmp/range.bin" <(head -c 32 "$fixture")
test "$(curl -ksS -b "$tmp/cookies" -H 'Range: bytes=999999999-' -o /dev/null -w '%{http_code}' "$media")" = 416
# Sparse old managed entry must be evicted to make room; unrelated file must survive.
docker compose exec -T app sh -c 'truncate -s 240M /app/optimized/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4; touch /app/optimized/keep-test.txt'
for i in $(seq 1 30);do
 curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-media" > "$tmp/media.html"
 if grep -q '?variant=v2-' "$tmp/media.html";then break;fi
 sleep 1
done
variant="$(grep -oE 'variant=v2-[a-f0-9]{64}\.[a-f0-9]{24}' "$tmp/media.html" | head -1)"
test -n "$variant"
docker compose exec -T app sh -c 'test ! -e /app/optimized/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4 && test -f /app/optimized/keep-test.txt'
curl -ksSf -b "$tmp/cookies" -H 'Range: bytes=0-31' -D "$tmp/optimized.h" "$media?$variant" > "$tmp/optimized.bin"
grep -qi '^HTTP/.* 206' "$tmp/optimized.h"
test "$(wc -c < "$tmp/optimized.bin")" = 32
curl -ksSf -b "$tmp/cookies" -H 'Range: bytes=32-63' -D "$tmp/optimized2.h" "$media?$variant" > "$tmp/optimized2.bin"
grep -qi '^HTTP/.* 206' "$tmp/optimized2.h"
test "$(grep -i '^ETag:' "$tmp/optimized.h")" = "$(grep -i '^ETag:' "$tmp/optimized2.h")"
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-media?download=1" > "$tmp/download.mp4"
cmp "$tmp/download.mp4" "$fixture"
test "$(curl -ksS -H "Origin: $base" -o /dev/null -w '%{http_code}' -d '' "$base/operations/diagnostics/media-cache/clear")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d '' "$base/operations/diagnostics/media-cache/clear")" = 303
test "$(curl -ksS -b "$tmp/cookies" -H 'Range: bytes=0-31' -o /dev/null -w '%{http_code}' "$media?$variant")" = 206
echo 'Media Range, remux, cache eviction and original download OK'
# Retention: only disposable fixture and database.
ret="$base/operations/retention"
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$ret")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'aiDays=365&archiveDays=365&checkpointDays=30&eventDays=30&auditDays=180&lockNew=1&confirm=1' "$ret")" = 303
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
db.history.insertOne({id:'ci-delete-ai',name:'CI delete AI',timestamp:new Date(),isLocked:false,aiStatus:'done',mailStatus:'skipped',aiMailStatus:'skipped',transcript:'secret test',summary:'test summary',rawTranscriptSegments:[{text:'secret'}]})
db.history.insertOne({id:'ci-locked',name:'CI locked',timestamp:new Date(),isLocked:true,aiStatus:'done',mailStatus:'skipped',summary:'protected'})
db.ai_checkpoints.insertOne({_id:'ci-tagged-checkpoint',recordingId:'ci-delete-ai',created:new Date(),value:'test'})
JS
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'kind=ai&confirm=1' "$ret/ci-locked/delete")" = 409
test "$(curl -ksS -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'kind=ai&confirm=1' "$ret/ci-delete-ai/delete")" = 403
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'kind=ai&confirm=1' "$ret/ci-delete-ai/delete")" = 200
for i in $(seq 1 35);do
 if docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder --eval "quit(db.history.countDocuments({id:\"ci-delete-ai\",aiDeletedAt:{\\\$exists:true},transcript:{\\\$exists:false}})===1&&db.ai_checkpoints.countDocuments({_id:\"ci-tagged-checkpoint\"})===0?0:1)"';then break;fi
 sleep 1
done
curl -ksSf -b "$tmp/cookies" "$base/recordings/ci-delete-ai" > "$tmp/ai-deleted.html"
! grep -q 'secret test' "$tmp/ai-deleted.html"
# Delete only portal data. Original must remain byte-identical.
original="$tmp/spaces/11111111-1111-1111-1111-111111111111/keep-original.mp4"
cp "$fixture" "$original"
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
db.history.insertOne({id:'ci-delete-full',name:'CI private conference',coSpaceId:'11111111-1111-1111-1111-111111111111',fileName:'keep-original.mp4',timestamp:new Date(),isLocked:false,aiStatus:'done',mailStatus:'skipped',aiMailStatus:'skipped',summary:'private summary'})
JS
curl -ksSf -b "$tmp/cookies" "$ret/ci-delete-full/delete" > "$tmp/delete.html"
grep -q 'Конференция полностью (только в CMS Records)' "$tmp/delete.html"
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'kind=video&confirm=1' "$ret/ci-delete-full/delete")" = 400
test "$(curl -ksS -b "$tmp/cookies" -H "Origin: $base" -o /dev/null -w '%{http_code}' -d 'kind=full&confirm=1' "$ret/ci-delete-full/delete")" = 200
for i in $(seq 1 35);do
 if [ "$(curl -ksS -b "$tmp/cookies" -o /dev/null -w '%{http_code}' "$base/recordings/ci-delete-full")" = 404 ];then break;fi
 sleep 1
done
test "$(curl -ksS -b "$tmp/cookies" -o /dev/null -w '%{http_code}' "$base/recordings/ci-delete-full")" = 404
test "$(curl -ksS -b "$tmp/cookies" -o /dev/null -w '%{http_code}' "$base/spaces/11111111-1111-1111-1111-111111111111/keep-original.mp4")" = 404
cmp "$original" "$fixture"
docker compose exec -T mongodb sh -c 'exec mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin cms_recorder' <<'JS'
const r=db.history.findOne({id:'ci-delete-full'})
if(!r.deletedAt||!r.sourceKey||r.name||r.summary||r.fileName||r.coSpaceId)quit(1)
JS
# Russian UI ignores browser and old cookies; log viewer is admin only.
curl -ksSf -b "$tmp/cookies" -H 'Accept-Language: en-US' "$base/operations/diagnostics" > "$tmp/diag-ru.html"
grep -q 'Журнал приложения' "$tmp/diag-ru.html"
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/performance")" = 403
curl -ksSf -b "$tmp/cookies" "$base/operations/performance" > "$tmp/performance.html"
for label in 'Загрузка CPU' 'Занятая память' 'Успешные попытки задач' 'Попытки с ошибкой' 'Время обработки AI'; do grep -Fq "$label" "$tmp/performance.html"; done
if grep -Fq 'Время обработки AI' "$tmp/diag-ru.html"; then exit 1; fi
grep -Fq 'Провайдер входа (OIDC IdP)' "$tmp/diag-ru.html"
grep -q 'Компоненты' "$tmp/diag-ru.html"
! grep -q 'language-menu' "$tmp/diag-ru.html"
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/diagnostics/logs")" = 403
docker compose exec -T app sh -c 'printf "\n2026-01-01 00:00:00 [error]: RC9 smoke log password=%s\n" "$WEB_ADMIN_PASS" >> /app/logs/app.log'
curl -ksSf -b "$tmp/cookies" "$base/operations/diagnostics/logs?level=error&q=RC9%20smoke&limit=100" > "$tmp/logs.json"
grep -q 'RC9 smoke log' "$tmp/logs.json"
! grep -q 'change-me' "$tmp/logs.json"
docker compose logs --no-color app > "$tmp/startup.log"
grep -Fq 'Web UI: https://127.0.0.1:8443 (listener TCP 8443)' "$tmp/startup.log"
grep -Fq 'CDR: https://127.0.0.1:5000 (listener TCP 5000)' "$tmp/startup.log"
! grep -Eq '127\.0\.0\.1:8443:(8443|5000)' "$tmp/startup.log"
echo 'Portal-only deletion, original preservation, Russian UI, log authorization and listener URLs OK'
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
  const segments = body.includes('filename="chunk_000.wav"')
    ? Array.from({length:6},(_,i)=>({start:i,end:i+1,text:'Одна и та же фраза.'}))
    : [{start:0,end:1,text:'test'}]
  res.end(JSON.stringify({text:segments.map(s=>s.text).join(' '),segments}))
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
 const {execFileSync} = await import('node:child_process')
 const {transcribeDirectoryChunks} = await import('./src/services/aiProcessor.js')
 const dir = await fs.mkdtemp('/tmp/ci-loop-')
 try {
   execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','6',dir+'/chunk_000.wav'])
   await fs.writeFile(dir+'/segments.csv','chunk_000.wav,180,186\n')
   const result = await transcribeDirectoryChunks('ci-loop',dir,[],{settings:{prompt:'акт-допуск',vad:true,vadThreshold:0.5}})
   assert.deepEqual(result.rawSegments.map(s=>[s.start,s.text]),[[180,'test']])
   assert.deepEqual((await fs.readdir(dir)).sort(),['chunk_000.wav','segments.csv'])
 } finally { await fs.rm(dir,{recursive:true,force:true}) }
 await assert.rejects(aiJson('Whisper',url+'/error',{body:'x'}),/HTTP 503/)
 await assert.rejects(aiJson('Whisper',url+'/slow',{body:'x'}),/Whisper request failed/)
}finally{await fs.rm(file,{force:true});server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
JS
docker compose exec -T app node scripts/check-email-templates.js
echo "Docker startup, MongoDB health, login, operations pages, email templates and AI HTTP mock OK"

# Exercise the configured public SSO page without contacting an identity provider.
sed -i -e 's|^OIDC_ISSUER=.*|OIDC_ISSUER=https://sso.example.test/realms/ci|' \
  -e 's|^OIDC_CLIENT_ID=.*|OIDC_CLIENT_ID=ci|' -e 's|^OIDC_CLIENT_SECRET=.*|OIDC_CLIENT_SECRET=ci-disposable|' .env
docker compose up -d --wait --no-deps app
curl -ksSf -L "$base/" > "$tmp/sso.html"
grep -Fq 'href="/auth/oidc"' "$tmp/sso.html"
grep -Fq 'Единый вход (SSO)' "$tmp/sso.html"
if grep -Eq '/admin|<form|Панель управления инфраструктурой' "$tmp/sso.html"; then exit 1; fi
