#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
test "$PGDATABASE" = relaycoretest
unset RELAY_BILLING_KEY RELAY_BILLING_WEBHOOK RESEND_API_KEY RELAY_MEDIA_BUCKET RELAY_CAPTCHA_SECRET \
  INTUIT_CLIENT_ID INTUIT_CLIENT_SECRET INTUIT_ENV RESEND_DOMAINS_KEY UMAMI_URL UMAMI_API_KEY \
  RELAY_IP_HEADER RELAY_DOMAIN_TARGET RELAY_DOMAIN_IP
test -f .next/BUILD_ID
for port in 3187 3188 3192 3221 3222 3252;do
 if lsof -n -iTCP:"$port" -sTCP:LISTEN >/dev/null;then echo "Test port $port busy";exit 1;fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest;then createdb relaycoretest;fi
bash upgrade-test.sh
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
node names-test.mjs
RELAY_RUNTIME=1 node checks-test.mjs
node operations-rules-test.mjs
node delivery-rules-test.mjs
node crew-rules-test.mjs
node placing-test.mjs
node board-test.mjs
node life-rules-test.mjs
node orders-test.mjs
node square-rules-test.mjs
node card-page-test.mjs
node figures-test.mjs
node desk-rules-test.mjs
node office-rules-test.mjs
node account-rules-test.mjs
node books-test.mjs
node checkout-rules-test.mjs
node cart-rules-test.mjs
node steps-test.mjs
node due-test.mjs
node store-rules-test.mjs
node domains-rules-test.mjs
node text-rules-test.mjs
node words-test.mjs
node wording-test.mjs
python3 operations-test.py
python3 items-test.py
python3 life-test.py
python3 files-test.py
python3 home-test.py
python3 delivery-test.py
python3 money-test.py
python3 desk-test.py
python3 entry-test.py
python3 checkout-test.py
python3 address-test.py
python3 words-test.py
python3 together-test.py
python3 access.py
python3 billingfixture.py
python3 shared-test.py
python3 demo-test.py
RELAY_RUNTIME=1 node shared-test.mjs
RELAY_RUNTIME=1 node visitors-rules-test.mjs
RELAY_RUNTIME=1 node boundary.mjs
RELAY_RUNTIME=1 node lists-test.mjs
RELAY_RUNTIME=1 node large-test.mjs
node pricing-test.mjs
python3 contract-test.py
psql -f roundtrip.sql
