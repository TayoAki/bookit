#!/bin/bash
# Visitor stats: what Relay counts, the Visitors page and an Umami that is slow or gone.
# First against a stand-in (umami-stand-in.py), then against a real Umami when UMAMI_DIR
# names a built checkout of it: https://github.com/umami-software/umami, tag v3.5.1, built
# with "pnpm install" and "pnpm build". It gets a database of its own, umami_test.
#
#   UMAMI_DIR=~/umami bash visitors-qa.sh
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest and Python 3
# with requests. A visit is kept for a minute in places, so a pass takes about six minutes.
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
test "$PGDATABASE" = relaycoretest
unset RELAY_BILLING_KEY RELAY_BILLING_WEBHOOK RESEND_API_KEY RELAY_FROM RELAY_ALERT_EMAIL \
  RELAY_MEDIA_BUCKET RELAY_BACKUP_BUCKET RELAY_BACKUPS RELAY_CAPTCHA_SECRET \
  INTUIT_CLIENT_ID INTUIT_CLIENT_SECRET INTUIT_ENV RESEND_DOMAINS_KEY UMAMI_URL UMAMI_API_KEY \
  RELAY_IP_HEADER RELAY_DOMAIN_TARGET RELAY_DOMAIN_IP
test -f .next/BUILD_ID
for port in 3188 3252 3300; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
PGOPTIONS="-c client_min_messages=warning" psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs
RELAY_RUNTIME=1 NODE_NO_WARNINGS=1 node visitors-rules-test.mjs

data="$PWD/.data/visitors-test"
rm -rf "$data" && mkdir -p "$data"
export RELAY_LOG="$data/relay.log" UMAMI_LOG="$data/umami.log" UMAMI_PIDS="$data/umami.pid"
pids=()
stop() {
  # The test may have stopped Umami or started another one.
  [ -f "$UMAMI_PIDS" ] && { kill -CONT "$(cat "$UMAMI_PIDS")"; kill "$(cat "$UMAMI_PIDS")"; } 2>/dev/null
  kill "${pids[@]}" 2>/dev/null
  wait 2>/dev/null
  pids=()
}
trap 'stop || true' EXIT
answers() { curl --noproxy '*' -fsS --retry 40 --retry-connrefused --retry-delay 1 -o /dev/null "$1"; }
# pass <address of Umami> <key> <command that starts it again>
pass() {
  export RELAY_TEST_ADMIN="review-$(python3 -I -c 'import uuid;print(uuid.uuid4())')@example.com"
  export UMAMI_URL=$1 UMAMI_API_KEY=$2 UMAMI_AGAIN=$3 UMAMI_PID="$(cat "$UMAMI_PIDS")"
  bash test.sh >"$RELAY_LOG" 2>&1 & pids+=($!)
  answers http://127.0.0.1:3188/
  python3 visitors-test.py
}

echo "--- Umami's stand-in"
again="{ setsid python3 -I umami-stand-in.py 3252 >'$UMAMI_LOG' 2>&1 & echo \$! >'$UMAMI_PIDS'; } && sleep 1"
eval "$again"
pass http://127.0.0.1:3252 umami_test_key "$again"
stop || true

if [ -z "${UMAMI_DIR:-}" ]; then
  echo "--- SKIPPED the same against a real Umami: set UMAMI_DIR to a built one (see the top of this file)"
  exit
fi
echo "--- Umami $(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["version"])' "$UMAMI_DIR/package.json")"
psql -d postgres -qc 'drop database if exists umami_test' -c 'create database umami_test'
umami_env=(
  "DATABASE_URL=postgresql://$(id -un)@localhost:$PGPORT/umami_test?host=$(python3 -I -c 'import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=""))' "$PGHOST")"
  APP_SECRET=local-tests-only DISABLE_TELEMETRY=1 NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127.0.0.1 PORT=3300 NODE_ENV=production
)
(cd "$UMAMI_DIR" && env "${umami_env[@]}" PATH="$PWD/node_modules/.bin:$PATH" node scripts/check-db.js >"$UMAMI_LOG" 2>&1) || { tail -20 "$UMAMI_LOG"; exit 1; }
export UMAMI_DIR
again="{ (cd \"\$UMAMI_DIR\" && exec setsid env $(printf '%q ' "${umami_env[@]}") node .next/standalone/server.js) >>'$UMAMI_LOG' 2>&1 & echo \$! >'$UMAMI_PIDS'; } && curl --noproxy '*' -fsS --retry 40 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:3300/api/heartbeat"
eval "$again"
ask() { curl --noproxy '*' -fsS "http://127.0.0.1:3300/api/$1" -H 'Content-Type: application/json' "${@:2}"; }
of() { python3 -I -c 'import json,sys;print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }
token=$(ask auth/login -d '{"username":"admin","password":"umami"}' | of token)
key=$(ask me/api-keys -H "Authorization: Bearer $token" -d '{"name":"relay"}' | of key)
UMAMI_REAL=1 pass http://127.0.0.1:3300 "$key" "$again"
