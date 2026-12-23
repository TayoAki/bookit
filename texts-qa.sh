#!/bin/bash
# Texts to customers, from connecting Twilio to STOP, against a stand-in for Twilio
# (twilio-stand-in.py). twilio-preload.cjs sends Relay's calls there and blocks every other
# address outside this computer, so a run can never text anybody.
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest and Python 3
# with requests.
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
for port in 3188 3251; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
PGOPTIONS="-c client_min_messages=warning" psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs

node text-rules-test.mjs
data="$PWD/.data/texts-test"
rm -rf "$data" && mkdir -p "$data"
export RELAY_LOG="$data/relay.log" TWILIO_STAND_IN=http://127.0.0.1:3251
export RELAY_TEST_ADMIN="review-$(python3 -I -c 'import uuid;print(uuid.uuid4())')@example.com"
pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
python3 -I twilio-stand-in.py 3251 & pids+=($!)
export NODE_OPTIONS="--require $PWD/twilio-preload.cjs"
bash test.sh >"$RELAY_LOG" 2>&1 & pids+=($!)
curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:3188/
if [ $# -gt 0 ]; then "$@"; exit; fi
python3 texts-test.py
