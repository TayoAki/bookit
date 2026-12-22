#!/bin/bash
# Photos and files kept in S3, against a stand-in on this computer (s3-standin.py). No real
# bucket is used: the endpoint is 127.0.0.1 and the keys are made up.
#
# Needs: a production build (npm run build), PostgreSQL 16 with relaycoretest, Python 3
# with requests.
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
test "$PGDATABASE" = relaycoretest
unset RELAY_BILLING_KEY RELAY_BILLING_WEBHOOK RESEND_API_KEY RELAY_FROM RELAY_ALERT_EMAIL \
  RELAY_BACKUP_BUCKET RELAY_BACKUPS RELAY_CAPTCHA_SECRET \
  INTUIT_CLIENT_ID INTUIT_CLIENT_SECRET INTUIT_ENV RESEND_DOMAINS_KEY UMAMI_URL UMAMI_API_KEY \
  RELAY_IP_HEADER RELAY_DOMAIN_TARGET RELAY_DOMAIN_IP \
  AWS_PROFILE AWS_SESSION_TOKEN AWS_WEB_IDENTITY_TOKEN_FILE AWS_ROLE_ARN
export RELAY_MEDIA_BUCKET=relay-test RELAY_S3_ENDPOINT=http://127.0.0.1:3205 \
  AWS_REGION=us-east-1 AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test
test -f .next/BUILD_ID
for port in 3188 3205; do
  if lsof -n -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "Test port $port busy"; exit 1; fi
done
if ! psql -d postgres -Atc 'select datname from pg_database' | grep -qx relaycoretest; then createdb relaycoretest; fi
psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql >/dev/null
node server/migrate-secrets.mjs

pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
python3 -I s3-standin.py 3205 & pids+=($!)
bash test.sh >/dev/null 2>&1 & pids+=($!)
for url in http://127.0.0.1:3205/__keys http://127.0.0.1:3188/; do
  curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null "$url"
done
python3 files-s3-test.py
