# Payments and email readiness: Stripe and Resend

Researched 2026-12-21 against primary sources only: docs.stripe.com, the stripe-node source, resend.com/docs, plus nextjs.org and Google for the two questions they own. "Unverified" means no primary page stated it.

**Versions in this repo.** `package-lock.json` resolves `stripe` to **23.4.0**. That SDK pins API version **`2026-12-16.endive`** (`node_modules/stripe/cjs/apiVersion.js`: `exports.ApiVersion = '2026-12-16.endive'`). The app never sets `apiVersion`, so every request uses the pinned version (`stripe.core.js`: `version: props.apiVersion || DEFAULT_API_VERSION`). A local capture confirmed the SDK sends `Stripe-Version: 2026-12-16.endive` and the `Stripe-Account` header. It also forwards any parameter it is given; nothing is filtered before the request.

**Code state.** HEAD `b451cc7` is what was reviewed. While this research ran, the working tree gained an uncommitted one-line edit to `server/cards.mjs:155` (see item 1 below).

## Summary: what is most likely to break a beta

1. **Every rental charge and hold fails at HEAD.** HEAD sends `payment_method_types: ["card"]`, and since `2026-09-30.endive` that "now returns a `400` error". The uncommitted edit switches it to `allowed_payment_method_types: ["card"]`. That edit must be committed and tested in a sandbox.
2. **Deposit holds expire after 7 days** (Visa merchant-initiated: 5 days). When they expire Stripe cancels the PaymentIntent and the funds are released. Extended holds (up to 30 days) need IC+ pricing and an eligible merchant category. For longer rentals Stripe points to saving the card and charging it later.
3. **Stripe advises against this Connect setup.** Stripe says direct charges "aren't recommended for legacy v1 Express" accounts, and the `type` parameter is deprecated. With Express accounts the platform carries fraud, dispute and negative-balance liability, and the app takes no application fee to cover it.
4. **Webhook endpoints must be set up exactly right.** `/hooks` needs a **Connected accounts** endpoint and `/plans-hook` a **Your account** endpoint. Both must use the **Snapshot** payload; the Dashboard now suggests "Thin", which `constructEvent` rejects. Each endpoint has its own `whsec_` secret, and test and live secrets differ.
5. **Refund failures are missed.** A refund that fails sends `refund.failed`, and the code only listens for `refund.updated`. A refund the app records as done can later reverse without the app knowing.
6. **No `account.updated` handler.** `prefs.ready` is only refreshed when the owner clicks Connect. Stripe recommends listening to `account.updated` through a Connect webhook.
7. **Webhook errors that will never succeed get retried for 3 days.** The handlers return 4xx for them, Stripe retries for up to 3 days in live mode, and each failure writes a `failed_hooks` row, which triggers the hourly alert email.
8. **Billing needs Dashboard setup in both sandbox and live.** The customer portal must be saved in each, with only the three `RELAY_PRICE_*` prices offered; any other price makes `need(plan)` return 403 and the event retries. Promotion codes also have to be created.
9. **Resend needs a verified sending domain.** `RELAY_FROM` must be on a verified domain; otherwise Resend returns 403. Add DMARC: Gmail requires it above 5,000 messages a day. Payment-link emails can arrive after the 31-minute Checkout link has expired if the first send attempts fail.
10. **Nothing in the repo has run against real Stripe or Resend.** `VERIFICATION.md` says "No … real Stripe … was involved", so run the end-to-end sandbox test in Q9 before turning payments on.

---

## Q1. Are the Stripe calls and parameters valid on `2026-12-16.endive`?

| Call / parameter | Verdict | Evidence |
|---|---|---|
| `checkout.sessions.create` with `payment_method_types` | **Removed: returns 400** | "Passing `payment_method_types` as a parameter when you create a Checkout Session now returns a `400` error. If your integration sets this parameter, you must remove it and migrate to dynamic payment methods or `allowed_payment_method_types`." https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions. The SDK changelog for 23.0.0 says the same: "⚠️ Remove support for `payment_method_types` on `Checkout.SessionCreateParams`" (`node_modules/stripe/CHANGELOG.md`, https://github.com/stripe/stripe-node/blob/master/CHANGELOG.md). Later monthly releases in the same major version carry no breaking changes, so this still applies on 12-16 (https://docs.stripe.com/webhooks/versioning). |
| `allowed_payment_method_types: ["card"]` (the uncommitted fix) | Valid | "Unlike `payment_method_types`, this acts as a filter on the dynamically computed set of eligible payment methods… Only payment methods that are both dynamically eligible and present in this list will be offered." https://docs.stripe.com/api/checkout/sessions/create. Card must therefore be enabled in the connected account's payment method configuration. With direct charges the platform sets the parent configuration (https://docs.stripe.com/connect/charges). |
| `expires_at` = now + 1860 s | Valid | "It can be anywhere from 30 minutes to 24 hours after Checkout Session creation. By default, this value is 24 hours from creation." https://docs.stripe.com/api/checkout/sessions/create. 31 minutes leaves 60 s of slack for clock skew. |
| `line_items[].price_data` on a direct charge | Valid | Stripe's direct-charge Checkout example sends `-H "Stripe-Account: …"` with `line_items[0][price_data]…`. https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted |
| `payment_intent_data.capture_method` `manual` / `automatic` | Valid | `automatic_async` is "(Default)… Recommended over `capture_method=automatic` due to improved latency"; `manual` places a hold "(Not all payment methods support this.)" https://docs.stripe.com/api/checkout/sessions/create?query=payment_intent_data |
| `paymentIntents.capture` with `amount_to_capture` | Valid | "The amount to capture… which must be less than or equal to the original amount." https://docs.stripe.com/api/payment_intents/capture. "A partial capture automatically releases the remaining amount." https://docs.stripe.com/payments/place-a-hold-on-a-payment-method |
| `paymentIntents.cancel` on a Checkout PaymentIntent | Valid only in `requires_capture` | "You can directly cancel the PaymentIntent for a Checkout Session only when the PaymentIntent has a status of `requires_capture`." https://docs.stripe.com/api/payment_intents/cancel |
| `refunds.create({payment_intent, amount, metadata})` with `Stripe-Account` | Valid | "Create a refund using your platform's secret key while authenticated as the connected account." https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted. Partial refunds take an `amount`. https://docs.stripe.com/refunds |
| `checkout.sessions.expire` | Valid only when `open` | Otherwise it "Returns an error if the Checkout Session has already expired". https://docs.stripe.com/api/checkout/sessions/expire |
| `accounts.create({type:"express", capabilities})` | **Deprecated but still accepted** | SDK 23.4.0 says "The `type` parameter is deprecated. Use `controller` instead" (`cjs/resources/Accounts.d.ts:1431`). Docs: "Deprecated feature… applies only to platforms that already use legacy connected account types." https://docs.stripe.com/connect/accounts |
| `accountLinks.create` `account_onboarding` | Valid | Takes `account`, `refresh_url`, `return_url`, `type=account_onboarding`. https://docs.stripe.com/connect/express-accounts |
| `customers.create`, `subscriptions.retrieve`, `invoices.retrieve` | Valid | Methods and the fields read (`items`, `trial_end`, `amount_paid`, `hosted_invoice_url`, `status`) exist in the SDK 23.4.0 types (`cjs/resources/Subscriptions.d.ts`, `Invoices.d.ts`). |
| Checkout `mode:"subscription"`, `allow_promotion_codes`, `subscription_data.trial_end`, `.metadata` | Valid | `trial_end`: "Has to be at least 48 hours in the future." https://docs.stripe.com/api/checkout/sessions/create?query=subscription_data |
| `billingPortal.sessions.create({customer, return_url})` | Valid | "If not specified, the session uses the default configuration." https://docs.stripe.com/api/customer_portal/sessions/create |

No other breaking SDK change from 23.0 through 23.4 touches these resources (checked the ⚠️ entries in `CHANGELOG.md`).

## Q2. How long does a card hold last, and what happens when it lapses?

- **Validity window.** Card-not-present, customer-initiated: Visa 7 days, Mastercard 7, Amex 7, Discover 7. Merchant-initiated: Visa "5 days*", where "the exact authorization window is 4 days and 18 hours". https://docs.stripe.com/payments/place-a-hold-on-a-payment-method
- Stripe sets the class from signals, not just API flags: "Stripe and the card network classify transactions as MIT or CIT based on signals of cardholder participation." (same page)
- Per payment, read `payment_method_details.card.capture_before` on the charge. (same page)
- **When it lapses:** "If the authorization expires before you capture the funds, the funds are released and the payment status changes to `canceled`." (same page)
- The capture endpoint adds: "Uncaptured PaymentIntents are cancelled a set number of days (7 by default) after their creation." https://docs.stripe.com/api/payment_intents/capture
- **Which event fires:** `payment_intent.canceled` is defined as "Occurs when a PaymentIntent is canceled." https://docs.stripe.com/api/events/types. No page explicitly says this event fires for an automatic expiry; that is inferred from the status change, so **unverified**.
- **Extended authorization**, up to 30 days (Visa "29 days and 18 hours"):
  - Only offered "to users on IC+ pricing".
  - Visa, Mastercard, Amex and Discover only. "not available for Link payments" when Link is the payment method.
  - Merchant categories: Visa covers "hotel, lodging, vehicle rental, and cruise line" (other categories pay an extra 0.08% fee, customer-initiated only). Mastercard covers all categories. Amex covers "Lodging and vehicle rental". Discover covers car rental and lodging, among others.
  - Discover dropped "boat rental, motor home and RV rental, truck rental… equipment/furniture/appliance rental" in Sept 2023.
  - Request it in Checkout with `payment_method_options[card][request_extended_authorization]=if_available` alongside `capture_method=manual`. Confirm per charge with `extended_authorization.status` / `capture_before`.
  - Source: https://docs.stripe.com/payments/extended-authorization?platform=web&ui=stripe-hosted
  - **Unverified:** whether it is available to legacy Express connected accounts on direct charges, and whose IC+ plan or merchant category applies.
- **Save the card and charge later:**
  - Checkout can save a card with `payment_intent_data.setup_future_usage`. Stripe says this is "useful if you need to capture a payment method on-file to use for future fees, such as cancellation or no-show fees".
  - To save without a payment, "use Checkout in setup mode". https://docs.stripe.com/payments/accept-a-payment?payment-ui=checkout&ui=stripe-hosted
  - On partial captures: "consider saving the customer's payment method details for later and creating future payments as needed." https://docs.stripe.com/payments/place-a-hold-on-a-payment-method
- **Automatic delayed capture.** `capture_method=automatic_delayed` captures "about 6 hours before the expiration time". It is a **private preview** and does not lengthen the window. (same page)

## Q3. With manual capture, what do `payment_status` and `amount_total` show on `checkout.session.completed`?

- `payment_status` is one of `paid` ("The payment funds are available in your account"), `unpaid` ("The payment funds are not yet available"), or `no_payment_required`. https://docs.stripe.com/api/checkout/sessions/object
- **No page states which value an authorized-but-uncaptured card session shows. Unverified.**
- The authoritative signal is the PaymentIntent. "After the payment method is authorized, the PaymentIntent status transitions to `requires_capture`." Completing it "triggers the `payment_intent.amount_capturable_updated` event". https://docs.stripe.com/payments/place-a-hold-on-a-payment-method
- Stripe's Connect table describes `checkout.session.completed` as "The customer has successfully authorized the payment by submitting the Checkout form." https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted
- `amount_total` is "Total of all items after discounts and taxes are applied." https://docs.stripe.com/api/checkout/sessions/object. With one `price_data` line, no discounts and no tax, it equals `unit_amount × quantity`.
- **Unverified:** whether Adaptive Pricing, if enabled on the connected account, changes `amount_total` or `currency`.
- The code does not check `payment_status` for holds, which holds up whichever value is right. It does require `"paid"` for automatic capture, which matches "funds available" for card payments.

## Q4. Connect: liability, platform requirements, `account.updated`, and webhook endpoints

**Liability with direct charges on Express accounts:**
- Refunds: "Stripe debits the refund amount from the connected account's balance directly… If the connected account's balance is insufficient, we set card refunds to `pending`… still insufficient 45 days after… the refund fails with… `insufficient_funds`." https://docs.stripe.com/connect/charges
- Disputes: "Stripe debits the disputed amount from the connected account's balance, not your platform's balance." Also: "If you're using Express or Custom legacy account types, your platform is responsible for disputes and fraud." (same page)
- The account-types table lists "Fraud and dispute liability: … Express: Platform". https://docs.stripe.com/connect/accounts
- Negative balances: "Because your platform is responsible for losses incurred by Express connected accounts, you must closely examine all accounts that sign up through your platform for potential fraud." https://docs.stripe.com/connect/express-accounts
- When the connected balance can't cover a dispute, "ultimate responsibility depends on whether Stripe or the platform is responsible for negative balances". https://docs.stripe.com/connect/direct-charges-fee-payer-behavior
- Fees on `application_express` accounts: the connected account pays "Stripe payment processing fees" and "Dispute fees". The platform pays IC+ fees, Radar ("Varies") and others. (same page)
- Stripe recommends against this pairing: "We don't recommend using direct charges with this legacy setting. Use destination charges instead." (same page) Also: "Direct charges aren't recommended for legacy v1 Express and Custom accounts—switch to v2 accounts, or use destination charges." https://docs.stripe.com/connect/charges
- "There's an additional cost for using Express or Custom connected accounts." https://docs.stripe.com/connect/accounts. Exact pricing is unverified; https://stripe.com/connect/pricing was not fetched.

**Before creating Express accounts the platform must** (https://docs.stripe.com/connect/express-accounts):
- be a "Platform in a supported country" (US, UK, most of the EU, CA, AU, JP, SG and others are listed);
- "complete your platform's profile";
- set the brand name, colour and icon in Connect settings: "Connect Onboarding requires this information";
- enable onboarding per country in Connect Settings if onboarding outside its own country;
- use HTTPS for `return_url`/`refresh_url` in live mode ("live mode only accepts HTTPS").

Other branding points:
- For direct charges, "Checkout uses the brand settings of the connected account." https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted
- Account Link URLs "can only be used once", and `refresh_url` is hit when "The link is expired (a few minutes passed…)". https://docs.stripe.com/connect/express-accounts

**`account.updated` is recommended:**
- After `return_url`, check `details_submitted` by either "Listen to `account.updated` events with a Connect webhook" or retrieving the account. https://docs.stripe.com/connect/express-accounts
- "For every charge type, also subscribe to the account events… such as `account.updated` and `account.application.deauthorized`… These events use the **Connected accounts** scope." https://docs.stripe.com/connect/webhooks?accounts-namespace=v1

**A separate endpoint with its own secret:**
- Set the scope with "**Events from** to **Your account** or **Connected accounts**" in Workbench, or `connect=true` in the API.
- Direct-charge payments, refunds and disputes "exist on the connected account, so their events use the Connected accounts scope".
- "Each event for a connected account contains a top-level `account` property."
- All three from https://docs.stripe.com/connect/webhooks?accounts-namespace=v1
- "Stripe generates a unique secret key for each endpoint. If you use the same endpoint for both test and live API keys, the secret is different for each one." https://docs.stripe.com/webhooks
- Caution: "production webhook URLs receive both live and test webhooks… check the `livemode` value", and "You must define separate webhook endpoints for your sandbox accounts." https://docs.stripe.com/connect/webhooks?accounts-namespace=v1

## Q5. Is `refund.updated` a real event, and which events fire for pending refunds?

- `refund.updated` exists: "Occurs whenever a refund is updated." https://docs.stripe.com/api/events/types
- `charge.refund.updated` is now **deprecated**: "Sent when the refund is updated, only for refunds with a corresponding charge. Listen to `refund.updated` for updates on all refunds instead." https://docs.stripe.com/refunds
- **Pending → succeeded:** test card `4000000000007726` "begins as `pending`. Some time later, its status transitions to `succeeded` and sends a `refund.updated` event." https://docs.stripe.com/testing
- **Failure:** "In the rare instance that a refund fails, Stripe notifies you using the `refund.failed` event." https://docs.stripe.com/refunds
- Test card `4000000000005126` "begins as `succeeded`. After a few minutes, its status transitions to `failed` and sends a `refund.failed` event." https://docs.stripe.com/testing
- A failed refund can surface "up to 30 days" later. https://docs.stripe.com/refunds
- Whether `refund.updated` *also* fires on failure is **unverified**. Subscribe to `refund.failed`.

## Q6. Billing: Dashboard setup and recommended events

**Customer portal:**
- "Before you integrate the customer portal, use the Dashboard to choose which actions customers can take. Configure the portal separately for sandboxes and live mode."
- To go live: "Configure the portal in live mode" and "Add your webhooks in live mode".
- "If customers can upgrade, downgrade… you must configure a product catalog." Restrict it to the three `RELAY_PRICE_*` prices.
- With Connect: "configure it for your platform, not a connected account."
- Sessions give a "short-lived URL". Browser binding is recommended but off by default.
- Source: https://docs.stripe.com/customer-management/integrate-customer-portal
- At minimum, "make sure to configure the portal so that customers can update their payment methods." https://docs.stripe.com/payments/checkout/build-subscriptions?payment-ui=stripe-hosted&platform=web&ui=stripe-hosted
- The exact error returned when no default configuration is saved is **unverified**.

**Promotion codes:**
- `allow_promotion_codes` "enables a field in Checkout to allow customers to input promotion codes".
- Codes must exist first: create a coupon, then promotion codes "in the coupons section of the Dashboard or with the API".
- "Checkout Sessions currently support up to one coupon or promotion code."
- Source: https://docs.stripe.com/payments/checkout/discounts?ui=full-page

**Events to provision access:**
- Minimum set: `checkout.session.completed`, `invoice.paid` ("Sent each billing period when a payment succeeds"), `invoice.payment_failed`. https://docs.stripe.com/payments/checkout/build-subscriptions?payment-ui=stripe-hosted&platform=web&ui=stripe-hosted
- "After receiving `invoice.paid`, retrieve the associated subscription and confirm that its status is `active` before extending… access." https://docs.stripe.com/billing/subscriptions/webhooks
- "When a subscription changes to `canceled` or `unpaid`, revoke access." `customer.subscription.trial_will_end` is "Sent 3 days before the trial period ends." (same page)
- From the portal guide: `customer.subscription.updated` for upgrades and downgrades (`items.data[0].price`), and `customer.subscription.deleted` to revoke. https://docs.stripe.com/customer-management/integrate-customer-portal
- The code's design (subscription events, then `subscriptions.retrieve`, then store status) matches this guidance.
- Caution: if an endpoint subscribes to `invoice.created` and fails, "finalizing all invoices with automatic collection is delayed for up to 72 hours". Don't subscribe `/plans-hook` to it. https://docs.stripe.com/billing/subscriptions/webhooks

## Q7. Webhook verification, tolerance and retries

**Raw body:**
- "Stripe requires the raw body of the request to perform signature verification… Any manipulation to the raw body… causes the verification to fail." https://docs.stripe.com/webhooks
- For Next.js App Router, Stripe links its stripe-node example (https://docs.stripe.com/events/manage-webhook-endpoints). That example calls `stripe.webhooks.constructEvent(await req.text(), …)`. https://github.com/stripe/stripe-node/blob/master/examples/webhook-signing/nextjs/app/api/webhooks/route.ts
- Next.js's own webhook example reads `await request.text()` and notes that, unlike Pages Router API routes, "you do not need to use `bodyParser`". https://nextjs.org/docs/app/api-reference/file-conventions/route
- **So `req.text()` is correct.** The routes don't set `runtime`, so they use the default `nodejs`, where synchronous `constructEvent` works.

**Tolerance:**
- SDK default: `DEFAULT_TOLERANCE: 300` (seconds) in `node_modules/stripe/cjs/Webhooks.js`.
- Docs: "Our libraries have a default tolerance of 5 minutes… Don't use a tolerance value of `0`." https://docs.stripe.com/webhooks
- Since 23.0.0, passing `0` disables the check (SDK `CHANGELOG.md` #2876).

**Snapshot vs thin:**
- The Dashboard offers "**Thin** (recommended) or **Snapshot**". https://docs.stripe.com/webhooks
- `constructEvent` throws on thin payloads: "You passed a thin event notification to a function that expects a webhook" (`cjs/Webhooks.js`). **Choose Snapshot.**
- Pick API version `2026-12-16.endive` for the endpoint, because "Each webhook endpoint has a specific API version. Stripe uses that version to structure the event payloads." https://docs.stripe.com/webhooks/versioning

**Retries:**
- Non-2xx and 3xx count as failures ("We consider redirect responses to webhook requests as failures").
- "Stripe attempts to deliver events… for up to three days with an exponential back off in live mode… We retry event deliveries created in a sandbox three times over the course of a few hours."
- Manual resend: Dashboard up to 15 days, CLI up to 30 days.
- Stripe "doesn't guarantee the delivery of events in the order" generated. Dedupe by event ID; the code does this with its `events` table.
- Stripe asks endpoints to "quickly return a successful status code (`2xx`) before any complex logic".
- Source for all of the above: https://docs.stripe.com/webhooks
- For Billing, a failing endpoint also means "We'll also send you an email to notify you that the webhook is failing." https://docs.stripe.com/billing/subscriptions/webhooks
- Checkout "waits up to 10 seconds for your server to respond to the webhook event delivery before redirecting". https://docs.stripe.com/checkout/fulfillment?ui=full-page

## Q8. Resend: sender, DNS, limits, idempotency, errors, text-only

**Sender and domain:**
- "you must add and verify at least one domain to send emails with Resend." https://resend.com/docs/dashboard/domains/introduction
- Until you do, sending returns **403** "You can only send testing emails to your own email address", or "The `domain.com` domain is not verified." https://resend.com/docs/api-reference/errors
- `from` may be `Name <email@example.com>`. https://resend.com/docs/api-reference/emails/send-email

**DNS:**
- Add the DKIM and SPF records ("`TXT` and `MX` or `CNAME`"), which "must match exactly what Resend generated".
- Verification often completes "within 15 minutes", but propagation can take "up to 72 hours".
- Resend recommends that you "send emails from a subdomain".
- Source: https://resend.com/docs/add-a-domain
- "SPF and DKIM are automatically set up when you verify your domain with Resend." https://resend.com/docs/knowledge-base/how-do-i-avoid-gmails-spam-folder
- Exact record names and values per account are **unverified** here; copy them from the Records tab.

**DMARC:**
- Resend lists DMARC as a post-verification step and suggests `v=DMARC1; p=none; rua=mailto:…` at `_dmarc`, then tightening the policy. https://resend.com/docs/dashboard/domains/dmarc
- Google requires "SPF or DKIM" from all senders. Senders of more than 5,000 messages a day need SPF **and** DKIM **and** DMARC ("can be set to none"), with an aligned From domain.
- Google also requires spam rates "below 0.3%". https://support.google.com/a/answer/81126
- Yahoo's rules were not checked against a Yahoo page: **unverified**.

**Rate limit:**
- "The default maximum rate limit is 10 requests per second per team." Exceeding it returns 429 with `retry-after`.
- Monthly quota on all plans; daily quota on the Free plan only.
- Source: https://resend.com/docs/api-reference/rate-limit

**Idempotency-Key:**
- Supported on `POST /emails`. Keys are "up to 256 characters" and are "stored for 24 hours".
- Reusing a key with a different body returns 409 `invalid_idempotent_request`. A request still in progress returns 409 `concurrent_idempotent_requests` ("safe to retry later").
- An invalid length returns 400 `invalid_idempotency_key`.
- Source: https://resend.com/docs/dashboard/emails/idempotency-keys
- The app's keys are 64-hex tokens, or short alert IDs, so they're well within the limit.

**When to retry and when to give up** (https://resend.com/docs/api-reference/errors):
- **Retry:** 409 `concurrent_idempotent_requests`, 409 `resource_locked`, 429 `rate_limit_exceeded` (slow down), 429 `daily_quota_exceeded` (after the midnight-UTC reset), 500 `application_error`, 503 `service_unavailable` / `dns_lookup_failed`.
- **Fix, don't retry:** 400 `validation_error`, 401 `missing_api_key` / invalid key, 403 (unverified domain, testing restriction, suspended key), 404, 405, 409 `invalid_idempotent_request`, 422.
- 429 `monthly_quota_exceeded`: upgrade or turn on pay-as-you-go.

**Text-only emails:**
- Only `from`, `to` and `subject` are marked required. `text` is "The plain text version of the message"; `html` is optional. `to` takes an array, "Max 50". https://resend.com/docs/api-reference/emails/send-email
- No page explicitly says "text-only is allowed", but the schema permits it. Resend's deliverability guidance favours "Plain text over complex HTML". https://resend.com/docs/knowledge-base/how-do-i-avoid-gmails-spam-folder
- Response: `{ "id": "…" }`, which matches the code's check.

## Q9. Testing: sandboxes, Connect onboarding, test cards and the CLI

**Sandboxes:**
- "For new integrations, use general sandboxes instead of your test mode sandbox."
- Limits: "You can't test IC+ pricing in a sandbox" and "You can't create connections between a Connect platform's sandbox and connected account sandboxes". Express accounts created by API inside the same sandbox are fine.
- Source: https://docs.stripe.com/sandboxes
- "Create the platform charges, transfers, and reversals in the same sandbox as your test connected accounts."
- Caution: "Sandboxes might not enforce some capabilities", so a charge can pass in a sandbox before `card_payments` is active.
- Source: https://docs.stripe.com/connect/testing?accounts-namespace=v1

**Express onboarding test data** (https://docs.stripe.com/connect/testing?accounts-namespace=v1):
- SMS code `000-000`
- ID number `000000000` (last 4: `0000`)
- DOB `1901-01-01`
- Address line1 `address_full_match` (charges and payouts enabled)
- US bank routing `110000000`, account `000123456789` ("Payout succeeds")
- "You can use HTTP for your `return_url` and `refresh_url` while you're in a sandbox." https://docs.stripe.com/connect/express-accounts

**Test cards:**
- `4242424242424242` succeeds.
- `4000002500003155` requires 3DS.
- `4000000000009995` declines for insufficient funds; `4000000000000002` is a generic decline.
- `4000000000000259` creates a fraudulent dispute.
- `4000000000007726` refund goes pending, then succeeds (`refund.updated`).
- `4000000000005126` refund succeeds, then fails (`refund.failed`).
- Source: https://docs.stripe.com/testing
- For extended authorization, "If extended authorizations are available… while testing, they're also available for live payments". https://docs.stripe.com/payments/extended-authorization?platform=web&ui=stripe-hosted

**Billing test cards:**
- `4242…`, `4000 0025 0000 3155`, `4000 0000 0000 9995` (see the testing table). https://docs.stripe.com/payments/checkout/build-subscriptions?payment-ui=stripe-hosted&platform=web&ui=stripe-hosted

**CLI forwarding:**
- Connected-account events: `stripe listen --all-snapshot --forward-connect-to localhost:{{PORT}}/…`
- Platform events: `stripe listen --all-snapshot --forward-to …`
- Trigger on a connected account: `stripe trigger --stripe-account {{CONNECTED_ACCOUNT_ID}} {{EVENT_NAME}}`
- Source: https://docs.stripe.com/connect/webhooks?accounts-namespace=v1
- `--all-snapshot` "Requires Stripe CLI v1.51.0 or later." https://docs.stripe.com/webhooks
- The CLI secret differs from the Dashboard endpoint's secret: "don't mix them up." https://docs.stripe.com/events/manage-webhook-endpoints
- For this app, the dev server binds `127.0.0.1:3177` (`package.json`), so use `--forward-connect-to 127.0.0.1:3177/hooks` and `--forward-to 127.0.0.1:3177/plans-hook`. Set each env secret to the value its `stripe listen` prints.

**`stripe trigger` limits:**
- The docs list `checkout.session.completed`, `payment_intent.canceled`, `payment_intent.payment_failed`, `account.updated`, `customer.subscription.*` and `invoice.paid` / `invoice.payment_failed`. It accepts `--add` / `--override`. https://docs.stripe.com/cli/trigger
- `checkout.session.expired`, `refund.updated` and `refund.failed` aren't on that page ("For the full list, run `stripe trigger --help`"), so whether they can be triggered is **unverified**.
- Triggered fixtures lack the app's `metadata.business`/`order`, so `/hooks` returns 200 and does nothing. Use them only to check plumbing and signatures. Drive the real flows through the app with the cards above.

---

## Mismatches with this codebase

Line numbers are for HEAD `b451cc7` unless noted otherwise.

1. **`server/cards.mjs:155` (HEAD):** `payment_method_types: ["card"],` returns 400 on `2026-12-16.endive` (Q1). The working tree (uncommitted) has `allowed_payment_method_types: ["card"],`, which is the documented replacement. Commit it and test it in a sandbox.
2. **`server/cards.mjs:89` and `:152-181`:** `type: "express",` plus direct charges (`stripeAccount: w.prefs.account`). Stripe says "We don't recommend using direct charges with this legacy setting. Use destination charges instead" (Q4). It works, but it is the configuration Stripe advises against, and the platform carries liability for losses on Express accounts.
3. **`server/cards.mjs:159`:** `capture_method: hold ? "manual" : "automatic",` does not request extended authorization and does not save the card. Holds on rentals longer than about 7 days (Visa merchant-initiated: 4 days 18 hours) lapse (Q2). The `payment_intent.canceled` handler clears `o.authorization`, but nothing tells the owner the deposit is gone.
4. **`server/cards.mjs:259-266`:** the event allow-list `"refund.updated",` omits `refund.failed`. Stripe reports refund failures with `refund.failed` (Q5). A refund recorded as `succeeded` (`:216`) is never reversed if it later fails, and a pending refund that fails may never be reconciled.
5. **`server/cards.mjs:99-100`:** `w.prefs.ready = account.charges_enabled && account.payouts_enabled;` is only refreshed when the owner clicks Connect. There is no `account.updated` handler, though Stripe recommends one (Q4).
6. **`app/hooks/route.js:5-8` and `app/plans-hook/route.js:5-8`:** `if (!r.ok) await pool.query("insert into failed_hooks …")`, combined with `need(...)` returning 403 for permanent conditions (`need(o)`, `need(plan)`). Stripe will retry those for up to 3 days in live mode (Q7), and the worker emails an alert every hour (`worker.mjs:29-33`). Acknowledge (2xx) events that can never succeed. Note that 400 on a bad signature is correct.
7. **`server/cards.mjs:285`:** `need(e.account && w?.prefs.account === e.account);` is right for direct charges, but there's no `livemode` check, which Stripe recommends for Connect endpoints (Q4).
8. **`app/plans-hook/route.js:43-48`:** `need(plan)` fails if the portal lets a customer switch to any price other than `RELAY_PRICE_STARTER|GROWTH|PRO`. Limit the portal product catalog to those three (Q6).
9. **`server/commercial.mjs:105`:** `w.trial - Date.now() > 172800000` is evaluated before the request is sent. Stripe requires `trial_end` "at least 48 hours in the future", so a trial ending just over 48 hours away can be rejected with a 400. Use a small buffer, for example 48 h + 10 min.
10. **`server/worker.mjs:68` and `app/api/delivery.js:50`:** `due=now()+interval '1 minute'*power(2,tries)` retries every non-2xx response. That includes 4xx errors Resend says to fix rather than retry (Q8). It is harmless but noisy, and 409 `invalid_idempotent_request` can never succeed.
    - Payment-link emails (`cards.mjs:185-191`) whose first attempts fail are retried at +1/+2/+4/+8/+16 minutes. The link expires after 31 minutes (`expires_at … + 1860`), so late retries can deliver an expired link.
11. **Things the code gets right** per the docs:
    - `await req.text()` for the raw body (Q7)
    - dedupe by event ID (Q7)
    - metadata on both the Checkout Session and the PaymentIntent, and on refunds
    - cancelling only holds in `requires_capture`
    - `amount_to_capture ≤ deposit`
    - `expires_at` within the 30-minute to 24-hour range
    - the Idempotency-Key length
    - `to` sent as an array
    - checking `id` in the Resend response
    - the billing approach of subscription events plus a retrieve

## Setup checklist for a paid beta (from the sources above)

**Stripe platform:**
- Live account in a supported country.
- Connect platform profile completed.
- Connect onboarding brand name, colour and icon set.
- Card enabled in the connected accounts' payment method configuration.

**Webhook endpoints (live and each sandbox):**
- `/hooks`: **Connected accounts** scope, **Snapshot**, API version `2026-12-16.endive`. Events: `checkout.session.completed`, `checkout.session.expired`, `payment_intent.canceled`, `payment_intent.payment_failed`, `refund.updated`, plus recommended `refund.failed` and `account.updated`. Its secret goes in `STRIPE_WEBHOOK_SECRET`.
- `/plans-hook`: **Your account** scope, **Snapshot**. Events: `customer.subscription.created/updated/deleted`, `invoice.paid`, `invoice.payment_failed`. Its secret goes in `RELAY_BILLING_WEBHOOK`.

**Billing:**
- Three recurring prices; set the `RELAY_PRICE_*` env vars.
- Customer portal saved in live mode with only those prices.
- Coupons and promotion codes created if `allow_promotion_codes` is meant to do anything.

**Resend:**
- Verified sending subdomain with SPF and DKIM.
- DMARC at `p=none` or stricter.
- `RELAY_FROM` on that domain.
- `RELAY_ORIGIN` set to an `https://` URL; `delivery()` won't send otherwise.
