#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
test "$PGDATABASE" = relaycoretest
unset RELAY_BILLING_KEY RELAY_BILLING_WEBHOOK RESEND_API_KEY RELAY_MEDIA_BUCKET RELAY_CAPTCHA_SECRET
test -f .next/BUILD_ID
for port in 3187 3188 3192;do
 if lsof -n -iTCP:"$port" -sTCP:LISTEN >/dev/null;then echo "Test port $port busy";exit 1;fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest;then createdb relaycoretest;fi
psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs
export RELAY_TEST_ADMIN="review-$(uuidgen | tr A-Z a-z)@example.com"
bash test.sh &
api=$!
bash mock-billing.sh &
billing=$!
trap 'kill "$api" "$billing" 2>/dev/null || true' EXIT
for port in 3187 3188;do
 curl -fsS --retry 5 --retry-connrefused --retry-delay 1 "http://127.0.0.1:$port/" -o /dev/null
done
python3 safe.py
python3 security.py
python3 limits.py
python3 private.py
python3 publishing.py
node operations-rules-test.mjs
python3 operations-test.py
python3 items-test.py
python3 access.py
python3 billingfixture.py
RELAY_RUNTIME=1 node boundary.mjs
node pricing-test.mjs
python3 contract-test.py
psql -f roundtrip.sql
