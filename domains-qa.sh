#!/bin/bash
# A store's own address from the DNS record to the booking: the Caddyfile of this repository
# in a real Caddy, which makes its own certificates here, a DNS server made of a file
# (dns-stand-in.py) and Stripe's stripe-mock. Nothing leaves the machine.
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest, Python 3
# with requests, caddy (https://caddyserver.com/docs/install) and stripe-mock
# (go install github.com/stripe/stripe-mock@latest) on PATH.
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
for tool in caddy stripe-mock; do
  command -v $tool >/dev/null || { echo "Install $tool, see the top of this file"; exit 1; }
done
for port in 3188 3190 3194 3196 3199 3256 3257; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
PGOPTIONS="-c client_min_messages=warning" psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs

data="$PWD/.data/domains-test"
rm -rf "$data" && mkdir -p "$data"
export DOMAIN_ZONES="$data/zones.json" DOMAIN_VISITS="$data/visits" DOMAIN_STATE="$data/state.json"
echo '{}' >"$DOMAIN_ZONES"; : >"$DOMAIN_VISITS"
pids=(); app=
trap 'kill $app "${pids[@]}" 2>/dev/null || true' EXIT
python3 -I dns-stand-in.py 3253 "$DOMAIN_ZONES" & pids+=($!)
stripe-mock -http-addr 127.0.0.1:3194 -https-addr 127.0.0.1:3196 >/dev/null 2>&1 & pids+=($!)
python3 -I stripe-proxy.py 3190 3194 & pids+=($!)
python3 -I resend-recorder.py 3199 & pids+=($!)
# The Caddyfile itself, with the test's ports and Caddy's own certificate authority.
sed -e 's/127\.0\.0\.1:3177/127.0.0.1:3188/' \
  -e '0,/^{$/s//{\n\thttps_port 3256\n\thttp_port 3257\n\tlocal_certs\n\tskip_install_trust\n\tadmin off/' \
  Caddyfile >"$data/Caddyfile"
RELAY_HOST=app.example.net XDG_DATA_HOME="$data" XDG_CONFIG_HOME="$data" \
  caddy run --config "$data/Caddyfile" --adapter caddyfile >"$data/caddy.log" 2>&1 & pids+=($!)
export NODE_EXTRA_CA_CERTS="$data/caddy/pki/authorities/local/root.crt"
for _ in $(seq 40); do test -s "$NODE_EXTRA_CA_CERTS" && break; sleep .25; done
test -s "$NODE_EXTRA_CA_CERTS"
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 -o /dev/null -H "Authorization: Bearer sk_test_123" http://127.0.0.1:3194/v1/accounts/acct_x
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 -o /dev/null -H "Authorization: Bearer sk_test_relay_fixture" http://127.0.0.1:3190/v1/accounts/acct_x

export RELAY_DOMAIN_TARGET=stores.example.net RELAY_DOMAIN_IP=203.0.113.10
export RELAY_TEST_ADMIN="review-$(python3 -I -c 'import uuid;print(uuid.uuid4())')@example.com"
export NODE_OPTIONS="--require $PWD/domains-preload.cjs"
start() {
  "$@" >>"$data/relay.log" 2>&1 & app=$!
  curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:3188/
}
status=0
# Once as every other test runs Relay, on this computer's address, where Stripe is a
# stand-in, and once as it runs on a server, where Caddy also serves Relay's own address.
start bash test.sh
if [ $# -gt 0 ]; then "$@"; exit; fi
python3 domains-test.py || status=1
kill $app; wait $app 2>/dev/null || true
unset RELAY_LOCAL
export NODE_OPTIONS="$NODE_OPTIONS --require $PWD/resend-preload.cjs"
export RELAY_ORIGIN=https://app.example.net RELAY_RUNTIME=1 RESEND_API_KEY=re_test RELAY_FROM="Relay <hello@example.net>" \
  RELAY_MFA_KEY=$(python3 -I -c 'import os;print(os.urandom(32).hex())')
start node_modules/.bin/next start -H 127.0.0.1 -p 3188
python3 domains-test.py hosted || status=1
exit $status
