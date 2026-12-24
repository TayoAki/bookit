#!/bin/bash
# Payment and email regression tests against Stripe's official stripe-mock and a local
# Resend stand-in. No real Stripe or Resend account is used and no email can leave:
# resend-preload.cjs blocks every non-loopback fetch from the app and the worker.
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest, Python 3
# with requests, and stripe-mock on PATH (go install github.com/stripe/stripe-mock@latest).
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
test "$PGDATABASE" = relaycoretest
# Never reach real providers, buckets or the desktop backup folder from a test run.
unset RELAY_BILLING_KEY RELAY_BILLING_WEBHOOK RESEND_API_KEY RELAY_FROM RELAY_ALERT_EMAIL \
  RELAY_MEDIA_BUCKET RELAY_BACKUP_BUCKET RELAY_BACKUPS RELAY_CAPTCHA_SECRET \
  INTUIT_CLIENT_ID INTUIT_CLIENT_SECRET INTUIT_ENV RESEND_DOMAINS_KEY UMAMI_URL UMAMI_API_KEY \
  RELAY_IP_HEADER RELAY_DOMAIN_TARGET RELAY_DOMAIN_IP
test -f .next/BUILD_ID
command -v stripe-mock >/dev/null || { echo "Install stripe-mock: go install github.com/stripe/stripe-mock@latest"; exit 1; }
for port in 3188 3190 3192 3194 3195 3196 3197 3199; do
  if lsof -n -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if lsof -n -iUDP:3254 >/dev/null; then echo "Test port 3254 busy"; exit 1; fi
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs

pids=()
# What DNS says about the domains stores send email from (news-test.py writes it).
export DNS_STAND_IN=127.0.0.1:3254 DNS_ZONES="$(mktemp)"
echo '{}' >"$DNS_ZONES"
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -f "$DNS_ZONES" "${app_log:-}"' EXIT
stripe-mock -http-addr 127.0.0.1:3194 -https-addr 127.0.0.1:3196 >/dev/null 2>&1 & pids+=($!)
stripe-mock -http-addr 127.0.0.1:3195 -https-addr 127.0.0.1:3197 >/dev/null 2>&1 & pids+=($!)
python3 -I stripe-proxy.py 3190 3194 & pids+=($!)
python3 -I stripe-proxy.py 3192 3195 & pids+=($!)
python3 -I resend-recorder.py 3199 & pids+=($!)
python3 -I dns-stand-in.py 3254 "$DNS_ZONES" & pids+=($!)
# stripe-mock itself first: a proxy that is up before it answers with an empty reply.
for url in http://127.0.0.1:3194/v1/accounts/acct_x http://127.0.0.1:3195/v1/accounts/acct_x; do
  curl -fsS --retry 20 --retry-connrefused --retry-delay 1 -o /dev/null -H "Authorization: Bearer sk_test_123" "$url"
done
for url in http://127.0.0.1:3190/v1/accounts/acct_x http://127.0.0.1:3192/v1/subscriptions/sub_sample http://127.0.0.1:3199/__sent; do
  curl -fsS --retry 10 --retry-connrefused --retry-delay 1 -o /dev/null -H "Authorization: Bearer sk_test_relay_fixture" "$url"
done
# The subscription stripe-mock returns uses its sample price; treat that as the Growth price.
growth=$(curl -fsS -H "Authorization: Bearer sk_test_relay_fixture" http://127.0.0.1:3192/v1/subscriptions/sub_sample \
  | python3 -I -c "import json,sys;print(json.load(sys.stdin)['items']['data'][0]['price']['id'])")

# What Resend would sign its delivery reports with (emails-test.py does here).
export RESEND_WEBHOOK_SECRET="whsec_$(python3 -I -c 'import base64,os;print(base64.b64encode(os.urandom(24)).decode())')"
export RELAY_TEST_ADMIN="review-$(python3 -I -c 'import uuid;print(uuid.uuid4())')@example.com"
app_log=$(mktemp)
RELAY_BILLING_KEY=sk_test_billing_fixture RELAY_BILLING_WEBHOOK=whsec_billing RESEND_DOMAINS_KEY=re_test_domains \
NODE_OPTIONS="--require=$PWD/resend-preload.cjs --require=$PWD/dns-preload.cjs" \
RELAY_PRICE_STARTER=price_starter RELAY_PRICE_GROWTH="$growth" RELAY_PRICE_PRO=price_pro \
  bash test.sh >"$app_log" 2>&1 & pids+=($!)
curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:3188/

status=0
python3 payments-test.py || status=1
RELAY_RUNTIME=1 python3 paid-mail-test.py || status=1
RELAY_RUNTIME=1 python3 email-test.py || status=1
RELAY_RUNTIME=1 python3 emails-test.py || status=1
RELAY_RUNTIME=1 APP_LOG="$app_log" python3 news-test.py || status=1
exit $status
