source envtest.sh
export RELAY_ORIGIN=http://127.0.0.1:3187 RELAY_PRICE_GROWTH=price_growth RELAY_BILLING_KEY=sk_test_billing_fixture RELAY_BILLING_WEBHOOK=whsec_test
export RELAY_RUNTIME=1
exec node_modules/.bin/next start -H 127.0.0.1 -p 3187
