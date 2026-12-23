#!/bin/bash
# What Relay does while Stripe, Google, the bucket for backups or PostgreSQL does not answer.
# Everything is a stand-in on this computer, and resend-preload.cjs refuses every other address.
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest, Python 3
# with requests. Takes about four minutes.
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
test "$PGDATABASE" = relaycoretest
unset RELAY_BILLING_KEY RELAY_BILLING_WEBHOOK RESEND_API_KEY RELAY_FROM RELAY_ALERT_EMAIL \
  RELAY_MEDIA_BUCKET RELAY_BACKUP_BUCKET RELAY_BACKUPS \
  INTUIT_CLIENT_ID INTUIT_CLIENT_SECRET INTUIT_ENV RESEND_DOMAINS_KEY UMAMI_URL UMAMI_API_KEY \
  RELAY_IP_HEADER RELAY_DOMAIN_TARGET RELAY_DOMAIN_IP \
  AWS_PROFILE AWS_SESSION_TOKEN AWS_WEB_IDENTITY_TOKEN_FILE AWS_ROLE_ARN
export RELAY_CAPTCHA_SECRET=test RELAY_CAPTCHA_SITE=test
test -f .next/BUILD_ID
for port in 3188 3190 3199 3205 3259; do
  if lsof -n -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
PGOPTIONS='-c client_min_messages=warning' psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs

pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
python3 -I outage-stand-in.py & pids+=($!)
python3 -I resend-recorder.py 3199 & pids+=($!)
python3 -I s3-standin.py 3205 & pids+=($!)
NODE_OPTIONS="--require=$PWD/resend-preload.cjs --require=$PWD/outage-preload.cjs" \
  bash test.sh >/dev/null 2>&1 & pids+=($!)
for url in http://127.0.0.1:3190/__state http://127.0.0.1:3199/__sent http://127.0.0.1:3205/__keys http://127.0.0.1:3188/; do
  curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null "$url"
done
python3 outage-test.py
