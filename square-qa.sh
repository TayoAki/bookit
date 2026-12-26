#!/bin/bash
# Cards at Square against a stand-in on this computer (square-stand-in.py), written after Square's
# own description of its API. No real account is used: the keys are made up, and with them Relay
# asks 127.0.0.1. Stripe is a stand-in too, for a store that changes over, and
# resend-preload.cjs refuses every other address.
#   square-card-test.py    the card "Card payments" on Connections: one pasted key
#   square-money-test.py   payments, holds and refunds, mostly without Square's news
#   square-test.py         each rule about money, one by one, and both companies in one store
#   square-pages.mjs       the same in a browser, from pasting the key to a refund
#   PARTS="square-test.py" bash square-qa.sh    only some of them
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest, Python 3 with
# requests, and for the last part Playwright with Chromium.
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
for port in 3188 3190 3199 3203 3259; do
  if lsof -n -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
PGOPTIONS='-c client_min_messages=warning' psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs

pids=()
mkdir -p .data
# What the app and the worker write to their logs. No key and no card may ever be in it.
export SQUARE_LOG="$PWD/.data/square-qa.log" NODE_OPTIONS="--require=$PWD/resend-preload.cjs"
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -f "$SQUARE_LOG"' EXIT
up() { curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null "$1"; }
python3 -I resend-recorder.py 3199 & pids+=($!)
bash test.sh >"$SQUARE_LOG" 2>&1 & pids+=($!)
up http://127.0.0.1:3199/__sent
up http://127.0.0.1:3188/
for part in ${PARTS:-square-card-test.py square-money-test.py square-test.py square-pages.mjs}; do
  echo "== $part"
  # Every part begins with a Square where nothing has happened yet, and the first one answers for
  # Stripe itself.
  python3 -I square-stand-in.py & square=$!; pids+=($square)
  stripe=
  if [ "$part" != square-card-test.py ]; then python3 -I outage-stand-in.py & stripe=$!; pids+=($stripe); up http://127.0.0.1:3190/__state; fi
  up http://127.0.0.1:3203/__state
  case $part in *.py) python3 "$part" ;; *) NODE_OPTIONS= node "$part" ;; esac
  kill $square $stripe
  wait $square $stripe 2>/dev/null || true
done
