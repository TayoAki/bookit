source local.sh
export PGDATABASE=relaycoretest RELAY_ORIGIN=http://127.0.0.1:3188
export STRIPE_SECRET_KEY=sk_test_relay_fixture STRIPE_WEBHOOK_SECRET=whsec_fixture
export RELAY_ADMIN="${RELAY_TEST_ADMIN:-admin-fixture@example.com}"
export RELAY_RUNTIME=1
exec node_modules/.bin/next start -H 127.0.0.1 -p 3188
