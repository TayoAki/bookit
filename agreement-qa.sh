#!/bin/bash
# Rental agreement tests against a real SignuDoc (https://github.com/nyllon-software/signudoc).
# Nothing leaves the machine: SignuDoc writes its email to .data/signudoc-test/outbox and
# keeps files on disk there.
#
# Needs: a Relay production build (npm run build), PostgreSQL 16 with relaycoretest,
# Python 3 with requests, Node with Playwright and Chromium, stripe-mock on PATH (accepted
# quotes create Stripe payment links), and a SignuDoc checkout with
# its dependencies installed and a production build (npm ci && npx next build), given as
# SIGNUDOC_DIR. SignuDoc wants Node 24: put its bin directory in SIGNUDOC_NODE_BIN if the
# default node is older.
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
test -d "${SIGNUDOC_DIR:?Set SIGNUDOC_DIR to a built SignuDoc checkout}/.next"
command -v stripe-mock >/dev/null || { echo "Install stripe-mock: go install github.com/stripe/stripe-mock@latest"; exit 1; }
for port in 3188 3190 3194 3196 3200; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs
# Stores left by earlier runs have agreements in a SignuDoc that is gone (below), and the
# worker would spend this run asking about them. Suspended stores are skipped.
psql -v ON_ERROR_STOP=1 -qc "update spaces set suspended=true where exists (select 1 from jsonb_array_elements(core_load(id,data)->'orders') o where o ? 'agreement')"

# A disposable SignuDoc database and data folder, made fresh each run.
dropdb --if-exists --force signudoc_relaytest
createdb signudoc_relaytest
data="$PWD/.data/signudoc-test"
rm -rf "$data" && mkdir -p "$data"
socket=$(python3 -I -c 'import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=""))' "$PGHOST")
signudoc_db="postgresql://${USER}@localhost/signudoc_relaytest?host=${socket}&port=${PGPORT}"
(cd "$SIGNUDOC_DIR" && PATH="${SIGNUDOC_NODE_BIN:-}${SIGNUDOC_NODE_BIN:+:}$PATH" DATABASE_URL="$signudoc_db" node db/migrate.mjs >/dev/null)

pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
# Stripe's stripe-mock behind stripe-proxy.py, where test.sh's fixture key points.
stripe-mock -http-addr 127.0.0.1:3194 -https-addr 127.0.0.1:3196 >/dev/null 2>&1 & pids+=($!)
python3 -I stripe-proxy.py 3190 3194 & pids+=($!)
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 -o /dev/null -H "Authorization: Bearer sk_test_123" http://127.0.0.1:3194/v1/accounts/acct_x
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 -o /dev/null -H "Authorization: Bearer sk_test_relay_fixture" http://127.0.0.1:3190/v1/accounts/acct_x
(cd "$SIGNUDOC_DIR" && PATH="${SIGNUDOC_NODE_BIN:-}${SIGNUDOC_NODE_BIN:+:}$PATH" NEXT_TELEMETRY_DISABLED=1 \
  APP_URL=http://127.0.0.1:3200 BETTER_AUTH_URL=http://127.0.0.1:3200 \
  BETTER_AUTH_SECRET=relay-agreement-test-only-secret-0123456789abcdef DATABASE_URL="$signudoc_db" \
  EMAIL_DRIVER=capture EMAIL_CAPTURE_DIR="$data/outbox" STORAGE_LOCAL_DIR="$data/storage" \
  PASSWORD_BREACH_CHECK=off WEBHOOK_ALLOW_PRIVATE_URLS=1 EMBED_ALLOW_HTTP_ORIGINS=1 \
  exec node_modules/.bin/next start -H 127.0.0.1 --port 3200 >"$data/server.log" 2>&1) & pids+=($!)
curl -fsS --retry 30 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:3200/setup
setup=$(python3 -I signudoc-setup.py http://127.0.0.1:3200 http://127.0.0.1:3188)
export SIGNUDOC_URL=http://127.0.0.1:3200 SIGNUDOC_OUTBOX="$data/outbox"
export SIGNUDOC_API_KEY=$(python3 -I -c 'import json,sys;print(json.loads(sys.argv[1])["apiKey"])' "$setup")
export SIGNUDOC_WEBHOOK_SECRET=$(python3 -I -c 'import json,sys;print(json.loads(sys.argv[1])["webhookSecret"])' "$setup")
export SIGNUDOC_WEBHOOK_ID=$(python3 -I -c 'import json,sys;print(json.loads(sys.argv[1])["webhookId"])' "$setup")

export RELAY_TEST_ADMIN="review-$(python3 -I -c 'import uuid;print(uuid.uuid4())')@example.com"
bash test.sh >"$data/relay.log" 2>&1 & pids+=($!)
curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:3188/
# Any arguments run instead of the tests, with everything up (e.g. "sleep 900" to explore).
if [ $# -gt 0 ]; then "$@"; exit; fi
status=0
python3 agreement-test.py || status=1
# Not about agreements: what pages do after a press. It needs the browser too.
python3 pages-test.py || status=1
exit $status
