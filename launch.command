#!/bin/bash
set -e
cd "$(dirname "$0")"
source local.sh
if ! test -d "$PGHOST";then mkdir -p "$(dirname "$PGHOST")"; initdb -D "$PGHOST" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C;fi
pg_ctl -D "$PGHOST" status >/dev/null || pg_ctl -D "$PGHOST" -o "-h '' -k '$PGHOST' -p $PGPORT" -l "$PGHOST/log" start
psql -d postgres -Atc "select datname from pg_database where datname='relaybeta'"|grep -qx relaybeta || createdb relaybeta
psql -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql
test -d node_modules || npm ci
node server/migrate-secrets.mjs
test -f .next/BUILD_ID || npm run build
export RELAY_RUNTIME=1
node server/worker.mjs &
worker=$!
trap 'kill "$worker" 2>/dev/null || true' EXIT
npm start
