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
curl -ksSf -c "$tmp/cookies" -H "Origin: $base" \
  --data-urlencode 'username=admin' --data-urlencode 'password=change-me' \
  "$base/login" >/dev/null
for page in / /my-recordings /operations/queues /operations/diagnostics; do
  code="$(curl -ksS -b "$tmp/cookies" -o "$tmp/page.html" -w '%{http_code}' "$base$page")"
  test "$code" = 200
  test -s "$tmp/page.html"
done
test "$(curl -ksS -o /dev/null -w '%{http_code}' "$base/operations/diagnostics")" = 403
echo "Docker startup, MongoDB health, login and operations pages OK"
