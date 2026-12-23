#!/bin/bash
# QuickBooks against a stand-in on this computer (quickbooks-fixture.mjs), written after
# Intuit's documentation. No real account is used: the keys are made up, and with them Relay
# asks 127.0.0.1.
#   LIVES=2000 bash quickbooks-qa.sh    more random bookings
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest, Python 3
# with requests.
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
test "$PGDATABASE" = relaycoretest
unset RELAY_BILLING_KEY RELAY_BILLING_WEBHOOK RESEND_API_KEY RELAY_FROM RELAY_ALERT_EMAIL \
  RELAY_MEDIA_BUCKET RELAY_BACKUP_BUCKET RELAY_BACKUPS RELAY_CAPTCHA_SECRET \
  INTUIT_ENV RESEND_DOMAINS_KEY UMAMI_URL UMAMI_API_KEY \
  RELAY_IP_HEADER RELAY_DOMAIN_TARGET RELAY_DOMAIN_IP
export INTUIT_CLIENT_ID=relay_intuit_fixture INTUIT_CLIENT_SECRET=relay_intuit_secret
test -f .next/BUILD_ID
for port in 3188 3201; do
  if lsof -n -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs

pids=()
mkdir -p .data
export QUICKBOOKS_LOG="$PWD/.data/quickbooks-qa.log"
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -f "$QUICKBOOKS_LOG"' EXIT
node quickbooks-fixture.mjs 3201 & pids+=($!)
bash test.sh >"$QUICKBOOKS_LOG" 2>&1 & pids+=($!)
for url in http://127.0.0.1:3201/__log http://127.0.0.1:3188/; do
  curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null "$url"
done
python3 quickbooks-test.py
RELAY_RUNTIME=1 node --no-warnings quickbooks-lives.mjs
