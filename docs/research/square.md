# Square, as its documentation stands on 25 December 2026

What was read before Relay took cards with Square, and where it stands. Relay talks to Square's API without a library (`server/square.mjs`), and the tests run against a stand-in written after the same pages (`square-stand-in.py`).

Relay uses the access token of an application in the owner's own Square account, which the owner pastes once. So there is no sign-in at Square, no application of Relay's own and no signature key for all stores. Section 1 says what that key is.

**How to read the addresses**

| Short        | Means                                                                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `D/...`      | https://developer.squareup.com/docs/...                                                                                                   |
| `R/...`      | https://developer.squareup.com/reference/square/...                                                                                       |
| `SPEC X`     | operation or schema `X` in https://raw.githubusercontent.com/square/connect-api-specification/master/api.json (header value `2026-12-16`) |
| `F/123`      | https://developer.squareup.com/forums/t/123 . **Staff** = marked "Square Employee" or "Leader". Weaker than documentation                 |
| **SILENT**   | documentation says nothing                                                                                                                |
| **CONFLICT** | documentation contradicts itself, or staff contradict it                                                                                  |
| **OURS**     | a conclusion, not a sentence of Square's                                                                                                  |

**API version.** Everything is Connect API `v2`. `D/changelog/connect` calls `2026-11-18` "Latest"; the public spec already carries `2026-12-16`, whose changelog page is a 404. Send `Square-Version: 2026-11-18` on every call. Without the header Square uses the version set for the application in the Developer Console (`D/build-basics/versioning-overview`). Facts below belong to 2026-11-18 / 2026-12-16 unless a version is named.

---

## 0. The findings that decide the design

1. **A hosted payment page cannot hold a card.** `CreatePaymentLink` has no autocomplete or delay field (`SPEC CreatePaymentLinkRequest, CheckoutOptions`); staff: delaying capture "isn't currently possible with the payment links" (F/11076, 2023). A security deposit needs the card form on our own page plus `CreatePayment` with `autocomplete:false`. So the card form has to be built whatever is decided about the hosted page.
2. **A hosted link cannot be closed reliably.** No expiry option exists. `DELETE` can answer 200 and leave the link payable: reported after a _declined_ attempt, with a customer paying hours later (F/21874: about 90 of 1,900 deletions came back without `cancelled_order_id`; same in F/10608). Square never answered whether deletion stops a payment already under way (F/28231, October 2026). Relay today relies on a Stripe session that ends after 31 minutes and on `sessions.expire` (`server/cards.mjs`). With our own form nobody can pay unless our server calls `CreatePayment`, so our server decides (**OURS**).
3. **Idempotency keys are at most 45 characters** for payments, refunds, updates and cards (192 for payment links). Relay's `token()` is 64 hex characters (`server/db.mjs`) and is what is sent to Stripe (`server/cards.mjs`). It must not be reused for Square; use a UUID (36).
4. **No metadata on payments or refunds.** Only `reference_id` (40 characters) and `note` (500) on a payment, and only `reason` (192) on a refund. Relay finds its Stripe objects by `metadata.business/order/ask`. For Square: find the store by `merchant_id`, the order by `payment.reference_id` or a stored payment id.
5. **Capture takes no amount.** Partial capture = `UpdatePayment` down, then `CompletePayment`. The update can be refused and does not exist in Japan. One capture per hold.
6. **Holds end after 7 days**, cannot be extended, and end in CANCELED by themselves. Same as `HOLD_DAYS = 7` (`app/lib.js`).
7. **A refund usually starts as PENDING** (hours, at most 14 days) and can end REJECTED or FAILED. The final word comes by webhook or `GET /v2/refunds/{id}`.
8. **A pasted token has no end.** It stops when the owner presses "Replace" beside it at Square. Tokens from a sign-in at Square (OAuth) live 30 days and must be renewed by a job.
9. **An application has webhook subscriptions of its own, each with its signature key.** With one pasted key for each store, every store has its own subscription and key. Signature: base64 of HMAC-SHA256 over `notification URL + raw body`. Formula recomputed here, see 6.
10. **No approval is needed to go live** (staff, F/28388, October 2026; F/8413). App Marketplace is optional.
11. **The sandbox is only a good copy for basic card payments** (staff, F/28388). In the sandbox a payment link does not return the parameters it returns in production.

---

## 1. The key an owner pastes

Sources: `D/build-basics/access-tokens`, `D/oauth-api/square-permissions`, `/best-practices`; `SPEC RetrieveTokenStatus`.

|            | API                                   | Application id       |
| ---------- | ------------------------------------- | -------------------- |
| Production | `https://connect.squareup.com`        | `sq0idp-...`         |
| Sandbox    | `https://connect.squareupsandbox.com` | `sandbox-sq0idb-...` |

- Every application in the Developer Console has a page "Credentials" with a "Production Access token" and a "Sandbox Access token". Each opens the whole account it belongs to, with every permission, and only on its own side: on the other one it is a 401 `UNAUTHORIZED`.
- A token can have up to **1024 characters**. Do not check its form.
- `POST /oauth2/token/status` with the token as Bearer gives `{"scopes":[...],"expires_at":"...","client_id":"...","merchant_id":"..."}`, and 401 when it is dead. For a token from the Credentials page there should be no `expires_at`; this and that `client_id` is there is documented and was not tried with a real account. `client_id` is the application id that the card field in the browser needs.
- Needed of it: `MERCHANT_PROFILE_READ` (locations, currency, capabilities), `PAYMENTS_READ` (payments and refunds, and their webhooks) and `PAYMENTS_WRITE` (take, hold, change, capture, cancel, refund).
- "Replace" ends the old token at once. The application and the business stay the same, so payments, holds and refunds go on with the new one.
- Square asks for tokens to be encrypted, for a way to see the state of the connection, and never for a password (`best-practices`; Developer Terms 1.d, https://squareup.com/us/en/legal/general/developers , last updated 27 October 2026).

If Relay ever gets an application of its own, owners could allow it in with a press in place of a key: `D/oauth-api/overview`. That needs approval by nobody (F/28388), and brings a renewal at least every 7 days, one signature key for all stores and the event `oauth.authorization.revoked`.

---

## 2a. Taking money on Square's page

Sources: `D/checkout-api` and below it `/quick-pay-checkout`, `/square-order-checkout`, `/optional-checkout-configurations`, `/manage-checkout`, `/guidelines-and-limitations`, `/common-pitfalls`, `/checkout-settings`; `SPEC CreatePaymentLink, PaymentLink, CheckoutOptions`.

### `POST /v2/online-checkout/payment-links`

```json
{
  "idempotency_key": "<up to 192>",
  "quick_pay": {
    "name": "Booking deposit #1042",
    "price_money": { "amount": 10000, "currency": "USD" },
    "location_id": "A9Y43N9ABXZBP"
  },
  "checkout_options": {
    "allow_tipping": false,
    "enable_coupon": false,
    "enable_loyalty": false,
    "accepted_payment_methods": {
      "apple_pay": true,
      "google_pay": true,
      "cash_app_pay": false,
      "afterpay_clearpay": false,
      "bank_account": false
    },
    "phone_collection": "OPTIONAL",
    "redirect_url": "https://..."
  },
  "pre_populated_data": {
    "buyer_email": "...",
    "buyer_phone_number": "+14155550123"
  },
  "payment_note": "..."
}
```

```json
{
  "payment_link": {
    "id": "PKVT6XGJZXYUP3NZ",
    "version": 1,
    "order_id": "o4b7saqp4HzhNttf5AJxC0Srjd4F",
    "url": "https://square.link/u/EXAMPLE",
    "long_url": "https://checkout.square.site/...",
    "created_at": "2022-04-25T23:58:01Z"
  },
  "related_resources": {
    "orders": [
      {
        "id": "o4b7...",
        "state": "DRAFT",
        "version": 1,
        "fulfillments": [{ "type": "DIGITAL", "state": "PROPOSED" }],
        "total_money": { "amount": 10000, "currency": "USD" }
      }
    ]
  }
}
```

- Give **either** `quick_pay` **or** `order`. With `order` one can set `reference_id` (40) and `metadata`; an order that exists already cannot be used. Square makes the order.
- Limits: name 255, `redirect_url` 2048, `payment_note` 500 (shows on the payment and in the buyer's mail), email 256, phone 17.
- Without `idempotency_key` every request is its own link.

### What can change the amount

| Setting                       | Default                                                                                                                                          | For an exact amount                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Tip                           | Seller's setting when switched on; "defaults to a 15% auto-tip in the United States and Canada"                                                  | `allow_tipping:false`                                           |
| Coupons (Square Marketing)    | section shown; staff once said it could not be hidden (F/9603, 2023), `enable_coupon` came later                                                 | `enable_coupon:false`                                           |
| Loyalty rewards               | per seller                                                                                                                                       | `enable_loyalty:false`                                          |
| Shipping                      | `ask_for_shipping_address:true` without `shipping_fee` lets the seller's own rates add to the total (staff F/28520, November 2026)               | do not ask for the address                                      |
| Taxes of the seller's catalog | only with `order.pricing_options.auto_apply_taxes:true` (`D/orders-api/apply-taxes-and-discounts/auto-apply-taxes`). For `quick_pay`: **SILENT** | leave out `pricing_options`, compare the returned `total_money` |
| Card surcharge                | in person and Square Invoices only                                                                                                               | nothing to do                                                   |

**Always compare** `related_resources.orders[0].total_money` with the amount wanted before showing the link, and `payment.amount_money` afterwards.

### Ways to pay on it

- **Bank transfer (ACH)**: since **2026-11-18 on by default** for eligible US sellers. Money arrives after 2 to 3 business days, payment `PENDING` until then; it can fail, and can be taken back for 60 days without the seller being able to contest it (`D/payments-api/take-payments/ach-payments`). Send `bank_account:false`. `true` for a seller who is not eligible is an error.
- Afterpay/Clearpay: AU, CA, GB, US; 1.00 to 2,000. Cash App Pay: US. Apple Pay and Google Pay show when the device can.
- **Square gift cards**: staff in 2022 and 2023: not on API links (F/7254, F/9603). Documentation: **SILENT**.
- Several payments for one link: not possible (F/7254). A part payment = a link for the part.

### After paying

- The buyer goes to `redirect_url`. **What is added to it is not in the current documentation.** Staff: production appends `?transactionId=...&orderId=...`, both the Square order id (F/7717, 2022), "the orderId will be appended" (F/20871, 2025); developers saw the same two (F/18635, 2024) or `checkoutId, transactionId` with the older API (F/7717). The sandbox adds nothing (staff, F/18635 and F/20871). The buyer goes back **only after a successful payment**; not after cancelling, and not from a deleted link (F/19087).
- "A confirmation page or redirect doesn't confirm payment completion." Put our own identifier in `redirect_url`, then ask Square.
- **CONFLICT about the order state.** Documentation: DRAFT, then OPEN after payment. Staff, August 2026: it becomes OPEN "as soon as the buyer opens the checkout page", also when nobody pays (F/27154). Staff, November 2026: it "stays DRAFT while the buyer is on the checkout page" (F/28520). All agree on this: it never becomes COMPLETED by itself. **Never read "paid" from the order state.** Paid = a payment with `status:"COMPLETED"` and our `order_id`.
- The order's `tenders[]` also lists failed and voided attempts (F/21874, F/28231). A tender does not mean money: read the payment.
- Square mails its own receipt to the buyer and a notice to the seller. The link is not visible in the seller's Dashboard.

### Ending or changing a link

- Expiry: **no option in the schema; documentation SILENT**. Staff: there is none, build a timer and delete (F/13183, F/19087). An error code `CHECKOUT_EXPIRED` exists without explanation. Square "reserves the right to delete DRAFT orders that haven't been updated in 30 days" (`D/orders-api/create-orders`), so an old link may die by itself.
- `DELETE /v2/online-checkout/payment-links/{id}` gives `{"id":"...","cancelled_order_id":"..."}` when unpaid; only `{"id":"..."}` after payment. **Also only `{"id"}` after a declined attempt, with the link still payable** (users, F/10608 and F/21874; Square had no fix by May 2025). No `cancelled_order_id` means: not closed.
- Paid twice? One API link takes one payment ("single use"). Two _different_ links for one booking are two orders, and nothing at Square stops both from being paid (asked by a developer in F/14847, Square did not contradict).
- `PUT /v2/online-checkout/payment-links/{id}` changes options, never the amount. Fields left out of `checkout_options` are removed. **CONFLICT**: `/manage-checkout` shows `fields_to_clear`, `SPEC UpdatePaymentLinkRequest` has only `payment_link`.
- **CONFLICT**: one example on `/optional-checkout-configurations` posts to `/v2/online-checkout/one-time-links` (version 2022-03-16). The spec has no such path.
- Language and logo cannot be set (F/8851).

### Where, and what the sandbox does

- In every country where Square takes payments. Square's page handles card data and buyer verification.
- Sandbox: only cards. No wallets, ACH, Afterpay, `app_fee_money`. The link opens a "Checkout API Sandbox Testing Panel". No redirect parameters; webhooks without `reference_id` and `processing_fee` (F/19182).
- "This account's email is linked to a current Weebly Account" (`INVALID_EMAIL_ADDRESS`) blocks link creation for some sellers until they link both accounts (`/guidelines-and-limitations`).

---

## 2b. Taking money on our own page

Sources: `D/web-payments/overview`, `/quickstart/add-sdk-to-web-client`, `/take-card-payment`, `/content-security-policy`, `/apple-pay`, `/google-pay`, `/charge-and-store-cards`, `D/sca-overview`, `D/payments-api/take-payments`.

### In the browser

```html
<script src="https://web.squarecdn.com/v1/square.js"></script>
```

Sandbox: `https://sandbox.web.squarecdn.com/v1/square.js`. Load it from there, never bundle a copy.

```js
const payments = Square.payments(APPLICATION_ID, LOCATION_ID); // Relay's application, the seller's location
const card = await payments.card();
await card.attach("#card");
const r = await card.tokenize({
  amount: "100.00",
  currencyCode: "USD",
  intent: "CHARGE", // STORE | CHARGE_AND_STORE
  customerInitiated: true,
  sellerKeyedIn: false,
  billingContact: {
    givenName,
    familyName,
    email,
    phone,
    addressLines,
    city,
    state,
    countryCode,
    postalCode,
  },
});
// r.status === "OK" -> send r.token to our server; else r.errors
```

- `amount` is a **decimal string**; the server uses whole cents. Yen has no decimals.
- The location must be the one given to `CreatePayment`.
- One token, one payment (`CARD_TOKEN_USED`). A declined card needs a new token. The form's session ends after 24 hours. Life of a token: **SILENT** (`CARD_TOKEN_EXPIRED` exists).
- HTTPS (localhost excepted by browsers) and a Content Security Policy are **required since 1 October 2025**.
- Domains for card fields: none have to be registered (nothing in the documentation asks for it, **SILENT**). That suits stores with their own domain.

### Content Security Policy (production, the fuller of two lists on the page)

```
script-src  https://web.squarecdn.com
style-src   https://web.squarecdn.com   (plus 'unsafe-inline' in the first list)
frame-src   https://web.squarecdn.com
connect-src https://pci-connect.squareup.com https://o160250.ingest.sentry.io   (first list: web.squarecdn.com)
font-src    https://square-fonts-production-f.squarecdn.com https://d1g145x70srn7h.cloudfront.net
```

Sandbox: `sandbox.web.squarecdn.com` and `pci-connect.squareupsandbox.com`. **CONFLICT**: the two lists on the same page differ; allow the union. Relay's policy today names none of these directives, so nothing is blocked, and nothing is guarded either (`next.config.mjs:21-23`).

### Buyer verification (3-D Secure)

- Pass the details to `tokenize()` as above. Square decides whether to challenge and shows the challenge itself. The old `payments.verifyBuyer()` and `verification_token` are on the way out ("will be deprecating").
- Required: EEA (in full 2021), UK (14 March 2022), Japan (1 April 2025). Elsewhere it can happen by the seller's own risk rules. Without it: `CARD_DECLINED_VERIFICATION_REQUIRED`.
- **CONFLICT**: the Apple Pay and Google Pay pages still tell to call `verifyBuyer()`; `D/sca-overview` says tokenizing a wallet verifies by itself.
- Sandbox: challenge cards take the code `123456`.

### Apple Pay and Google Pay (can come later)

- Apple Pay: each domain registered. Serve Square's file at `/.well-known/apple-developer-merchantid-domain-association` (no extension, HTTPS, no redirect), then `POST /v2/apple-pay/domains {"domain_name":"..."}` with Relay's own token gives `{"status":"PENDING"|"VERIFIED"}`. Every store domain needs it. Does not run on localhost. Call `tokenize()` directly inside the click.
- Google Pay: no registration mentioned. `Cross-Origin-Opener-Policy: same-origin` breaks it.
- Apple's and Google's own terms have to be accepted (Developer Terms 1.m, 1.n).

### PCI

Card data stays in Square's frame; our server sees only the token. "Square takes care of maintaining PCI compliance" (`D/payments-api/take-payments/card-payments`), but the Developer Terms 1.g oblige Relay to be PCI DSS compliant itself and to prove it on request. Which self-assessment applies: **SILENT**.

### `POST /v2/payments` (CreatePayment, scope `PAYMENTS_WRITE`)

```json
{
  "idempotency_key": "<1-45>",
  "source_id": "cnon:...",
  "location_id": "L88917AVBK2S5",
  "amount_money": { "amount": 10000, "currency": "USD" },
  "autocomplete": true,
  "reference_id": "<up to 40>",
  "note": "Relay booking #1042",
  "buyer_email_address": "...",
  "statement_description_identifier": "<up to 20>"
}
```

```json
{
  "payment": {
    "id": "R2B3Z8WMVt3EAmzYWLZvz7Y69EbZY",
    "status": "COMPLETED",
    "created_at": "2021-10-13T21:14:29.577Z",
    "updated_at": "2021-10-13T21:14:30.504Z",
    "amount_money": { "amount": 1000, "currency": "USD" },
    "total_money": { "amount": 1000, "currency": "USD" },
    "approved_money": { "amount": 1000, "currency": "USD" },
    "source_type": "CARD",
    "location_id": "L88917AVBK2S5",
    "order_id": "pRsjRTgFWATl7so6DxdKBJa7ssbZY",
    "reference_id": "123456",
    "note": "Brief Description",
    "delay_action": "CANCEL",
    "delay_duration": "PT168H",
    "delayed_until": "2021-10-20T21:14:29.577Z",
    "card_details": {
      "status": "CAPTURED",
      "entry_method": "KEYED",
      "cvv_status": "CVV_ACCEPTED",
      "avs_status": "AVS_ACCEPTED",
      "statement_description": "SQ *EXAMPLE",
      "card": {
        "card_brand": "VISA",
        "last_4": "1111",
        "exp_month": 11,
        "exp_year": 2027,
        "card_type": "DEBIT",
        "prepaid_type": "NOT_PREPAID",
        "bin": "411111",
        "fingerprint": "sq-1-..."
      },
      "card_payment_timeline": { "authorized_at": "...", "captured_at": "..." }
    },
    "application_details": {
      "square_product": "ECOMMERCE_API",
      "application_id": "sq0idp-..."
    },
    "receipt_number": "R2B3",
    "receipt_url": "https://squareup.com/receipt/preview/...",
    "version_token": "TPtNEOBO..."
  }
}
```

- `status`: `APPROVED` (held) `| PENDING` (bank transfer) `| COMPLETED | CANCELED | FAILED`.
- Without `location_id` the money goes to the seller's main location. **Always send it.**
- An `order_id` is optional. Without one Square makes an order by itself. With one the amount must equal the order's `total_money`, and a hold can no longer be captured automatically. An order made by another application is refused (`FORBIDDEN`, F/28677). Leaving orders out saves two scopes and one race (**OURS**).
- `reference_id` comes back in webhooks, lists and `GetPayment`.
- A decline answers with `errors`; "the `payment` field might not be present, or it might be present with a status of `FAILED`" (`SPEC CreatePaymentResponse`). Do not count on it.
- `processing_fee[]` arrives later, in another `payment.updated`.
- `accept_partial_authorization` must stay off: only for gift cards, and it would take less than asked. A Square gift card has its own field in the SDK; the plain card form does not take it.
- The marketplace list asks for "the partner name and a unique human-readable transaction ID" in `note` (`D/changelog/requirements/change-log/2024-09-19`). Good for the seller too: it is what they see in Square.
- Statement: `SQ *<business name>*<identifier>`, about 20 characters after `SQ *`, may be cut (`.../card-payments/statement-descriptions`).
- Whether Square mails a receipt for API payments when `buyer_email_address` is sent: **SILENT**. Relay's own mail must stand alone; link `receipt_url` if wished.

---

## 3. Holding a card for the security deposit

Sources: `D/payments-api/take-payments/card-payments/delayed-capture`, `D/payments-api/update-payments`; F/27747 (staff, September 2026).

|                  |                                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Take the hold    | `CreatePayment` with `"autocomplete":false`. Status `APPROVED`, `card_details.status` `AUTHORIZED`                                                                                                            |
| Length           | default and most: **7 days** card not present, 36 hours card present. `delay_duration` (`"PT36H"`, `"P7D"`) only shortens, at least 1 minute. Cannot be extended ("there's no extend-auth endpoint", F/27747) |
| Until when       | `delayed_until`. Show the owner **this** field, do not count days                                                                                                                                             |
| At the end       | `delay_action:"CANCEL"` (default): `CANCELED`, webhook `payment.updated`. `"COMPLETE"`: Square charges it all, refused with `order_id`. Use CANCEL: nobody should be charged because a store forgot           |
| Capture all      | `POST /v2/payments/{id}/complete`, body `{}` or `{"version_token":"..."}`: `COMPLETED`                                                                                                                        |
| Capture part     | 1. `PUT /v2/payments/{id}` `{"idempotency_key":"<45>","payment":{"amount_money":{"amount":7500,"currency":"USD"},"version_token":"..."}}` 2. `complete`                                                       |
| Release          | `POST /v2/payments/{id}/cancel`, no body: `CANCELED`, card `VOIDED`                                                                                                                                           |
| Several captures | no; one hold, one capture                                                                                                                                                                                     |

Conditions of the partial way: only while `APPROVED`, before `delayed_until`, and only if `payment.capabilities` has `EDIT_AMOUNT_DOWN`. Not in Japan. The issuer can refuse; F/27747: "issuer approval isn't guaranteed". The two steps are not one: after step 1 succeeds and step 2 fails the hold is **smaller** for good, unless raised again (`EDIT_AMOUNT_UP`, may be refused). So the server stores "step 1 done" before step 2, and capture goes on from there (**OURS**). Second way when step 1 is refused: capture all and refund the rest at once. The buyer sees the full charge for days, and for a moment more than agreed is taken; the owner should confirm that (**OURS**).

- An APPROVED payment cannot be refunded (`REFUND_ERROR_PAYMENT_NEEDS_COMPLETION`), a COMPLETED one cannot be cancelled.
- Too late: `DELAYED_TRANSACTION_EXPIRED`, `..._CANCELED`, `..._CAPTURED`, `..._FAILED`. Treat each as "read the payment again".
- A released hold frees the customer's money when their bank says so; time **SILENT**.

**Longer than 7 days: a card on file.** Square's own advice (`delayed-capture`): "consider storing the card on file with a Customer object. You can then charge the card on file". Staff advise it for no-show fees too.

1. `POST /v2/customers` (needs one of name, company, email, phone) gives `customer.id`.
2. `POST /v2/cards` `{"idempotency_key":"<45>","source_id":"<token with intent STORE, or a payment id up to 24 hours old>","card":{"customer_id":"..."}}` gives `card.id` = `ccof:...`. Square checks the card with a charge of 0.
3. `CreatePayment` with `source_id:"ccof:..."` and `customer_id`. Without `customer_details` production treats it as started by the seller.
4. `POST /v2/cards/{id}/disable` when the booking is over.

Not from Apple Pay, Google Pay, Cash App or gift cards. **Ask first**: "Linking cards on file without obtaining customer permission can result in your application being disabled without notice" (`D/cards-api/overview`). Retry a declined stored card at most 2 to 3 times, 24 hours apart (`D/cards-api/manage-card-on-file-declines`). A stored card is no guarantee of money, unlike a hold.

---

## 4. Refunds

Sources: `D/payments-api/refund-payments`, `D/refunds-api/webhooks`; `SPEC RefundPayment, PaymentRefund`.

`POST /v2/refunds`

```json
{
  "idempotency_key": "<1-45>",
  "payment_id": "R2B3Z8...",
  "amount_money": { "amount": 2500, "currency": "USD" },
  "reason": "<up to 192>"
}
```

```json
{
  "refund": {
    "id": "R2B3Z8..._KlWP8IC1557...",
    "status": "PENDING",
    "payment_id": "R2B3Z8...",
    "order_id": "1JLEUZ...",
    "amount_money": { "amount": 2500, "currency": "USD" },
    "location_id": "...",
    "reason": "...",
    "created_at": "...",
    "updated_at": "..."
  }
}
```

- Partial: yes. Several: yes, **at most 20 per payment**. Not after **1 year**. Together not more than was paid.
- Refund id can be 255 characters long.
- States:

| State       | Meaning                                                                                        | Relay                                                               |
| ----------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `PENDING`   | "Most refunds are completed within a few hours"; at most 14 days, then the seller calls Square | show as under way                                                   |
| `COMPLETED` | done; the buyer sees it in 7 to 10 business days                                               | done                                                                |
| `REJECTED`  | not enough money at Square and the linked bank account gave none                               | put the money back on the order, tell the owner: refund another way |
| `FAILED`    | lack of funds, card invalid, wrong values                                                      | same                                                                |

- It can jump straight to COMPLETED or REJECTED; Japan always does. Whether COMPLETED can later turn FAILED: **SILENT**. Handle it, as is done for Stripe (`server/cards.mjs`, refund.failed).
- **Too little balance**: Square takes it from the seller's linked bank account; if that fails, `REJECTED`. There is no error for it at the moment of asking.
- Payment afterwards: `status` stays `COMPLETED`; `refunded_money` and `refund_ids` appear. `refunded_money` is missing when nothing was refunded. **CONFLICT**: the text says a partial refund "reduces the payment.amount_money.amount", its own example leaves it at 200 with `refunded_money` 150. Trust the example, but look for a payment in both ways: `total` in a list then asks for the smaller amount.
- Does a pending refund count into `refunded_money`? **SILENT**. `REFUND_ALREADY_PENDING` exists as a code but not in the list of `RefundPayment`. Ask for one refund per payment at a time.
- Does a REJECTED refund free the amount? By the wording yes: "minus the total amount of all previously **completed** refunds".
- Payments taken in Square itself can be refunded by API with their payment id. Refunds made in the Dashboard send `refund.created` and `refund.updated` to us like any other: an unknown refund id on a known payment id is news, not an error.
- Interac (Canada, in person) needs the card there: `refund_requires_card_presence`.
- Refund errors: `REFUND_AMOUNT_INVALID`, `PAYMENT_NOT_REFUNDABLE`, `PAYMENT_NOT_REFUNDABLE_DUE_TO_DISPUTE` (404), `REFUND_DECLINED`, `INSUFFICIENT_PERMISSIONS_FOR_REFUND`, `CARD_PRESENCE_REQUIRED`, `REFUND_ERROR_PAYMENT_NEEDS_COMPLETION`, `VERSION_MISMATCH`.
- Processing fees on refunded money: what the seller gets back is not in the developer pages (**SILENT**).

---

## 5. Finding out what happened

| Call                             | Scope         | Note                                                                                                                                                                                                                                               |
| -------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v2/payments/{id}`          | PAYMENTS_READ | by id; the reference                                                                                                                                                                                                                               |
| `GET /v2/refunds/{id}`           | PAYMENTS_READ |                                                                                                                                                                                                                                                    |
| `GET /v2/orders/{id}`            | ORDERS_READ   | `tenders[].payment_id`; includes failed tries                                                                                                                                                                                                      |
| `GET /v2/payments`               | PAYMENTS_READ | filters: `begin_time end_time updated_at_begin_time updated_at_end_time sort_field sort_order location_id total last_4 card_brand limit(100) cursor`. **No filter for `reference_id` or `order_id`.** Without `location_id` only the main location |
| `GET /v2/refunds`                | PAYMENTS_READ | same style plus `status`, `source_type`; default all locations. No filter for the payment                                                                                                                                                          |
| `POST /v2/orders/search`         | ORDERS_READ   | needs `location_ids` (10 at most); filters: state, time, fulfillment, source name, customer. **There is no search by `reference_id`** (`SPEC SearchOrdersFilter`)                                                                                  |
| `POST /v2/orders/batch-retrieve` | ORDERS_READ   | unknown ids are left out without an error                                                                                                                                                                                                          |

Lists are "eventually consistent, and new payments or changes to payments might take several seconds to appear". For single reads nothing is said (**SILENT**). An empty list just after asking proves nothing.

### The rule when no answer came

1. **Before** the call store key, amount, location, currency, source and `reference_id`.
2. **Send the very same body with the same key again.** Done before: Square answers with the first successful answer and takes nothing twice. Not done: it is done now. A changed body gives 400 `IDEMPOTENCY_KEY_REUSED`, "The idempotency key can only be retried with the same request data."
3. For a payment that shall not happen any more: `POST /v2/payments/cancel {"idempotency_key":"..."}`. Answers `{}` also when no such payment exists, so it does not tell which was the case. What it does to a payment already COMPLETED: **SILENT**. Afterwards look through `GET /v2/payments` for our `reference_id`.
4. The webhook `payment.created` or `refund.created` brings it as well.

- **How long a key counts: not published.** Staff: "We do not publish a retention period"; a retry within 72 hours is "in the safe zone"; "There's no read-only lookup by idempotency key" (F/28309, 23 October 2026). For payment links the same question has had no answer (F/28231). So: repeat within minutes, for hours at most; after a day do not repeat, look (**OURS**).
- After a **clear decline** use a **new** key and a new token (staff, same thread). What the old key answers after a decline: **SILENT**.
- A refund without an answer: same key again; the refund id then is ours. Do not search by amount: two refunds of the same amount look alike.
- `complete` and `cancel` have no key. After no answer: `GET` the payment and look at `status`.

### Two at once

`version_token` of the payment in `PUT`, `complete` and (`payment_version_token`) refund: if somebody changed the payment since, `VERSION_MISMATCH`. Without it the last one wins. `VERSION_MISMATCH` is named in the field texts and in the error lists of `complete` and refund, but is **missing from `SPEC ErrorCode`**; its HTTP status and category are **SILENT**. `cancel` takes no token and its error list is empty, so what it answers for a payment already COMPLETED is **SILENT** too: read the payment.

---

## 6. Webhooks

Sources: `D/webhooks/overview`, `/step2subscribe`, `/step3validate`, `/step4manage`, `/troubleshooting`, `/webhook-subscriptions-api`, `/v2webhook-events-tech-ref`; `D/payments-api/webhooks`.

### Subscribe to

| Event                                     | Scope                                                                                                          | For                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `payment.created` `payment.updated`       | PAYMENTS_READ                                                                                                  | paid, held, captured, released, hold ended, fee added |
| `refund.created` `refund.updated`         | PAYMENTS_READ                                                                                                  | refunds, also those made in Square                    |
| `location.updated`                        | MERCHANT_PROFILE_READ                                                                                          | later: location closed or changed                     |
| `dispute.created` `dispute.state.updated` | PAYMENTS_READ (`v2webhook-events-tech-ref`; `D/disputes-api/overview` asks `DISPUTES_READ` for the API itself) | tell the owner; costs no extra scope                  |

There is no `payment.completed` (F/28360). `order.updated` is useless as a sign of payment.

### Subscriptions

They belong to an application. Relay makes one with `POST /v2/webhooks/subscriptions` and the pasted token, which may do that; a token from OAuth may not. An application can have only a few. Production and sandbox have their own. Every subscription has its own `api_version`: set it to the pinned one.

### Body

```json
{ "merchant_id":"6SSW7HV8K2ST5", "location_id":"...", "type":"payment.updated",
  "event_id":"6a8f5f28-54a1-4eb0-a98a-3111513fd4fc", "created_at":"2020-02-06T21:27:34.308Z",
  "data":{ "type":"payment", "id":"hYy9pRFV...", "object":{ "payment":{ ...the whole Payment... } } } }
```

Refund: `data.type:"refund"`, `data.object.refund`. `location_id` is not always there.

### Signature (checked by recomputing)

Header `x-square-hmacsha256-signature` = `base64( HMAC-SHA256( key = signature key as a string, message = notificationUrl + rawBody ) )`.

```js
const good = createHmac("sha256", KEY)
  .update(URL + raw)
  .digest("base64");
const a = Buffer.from(good),
  b = Buffer.from(header || "");
if (a.length !== b.length || !timingSafeEqual(a, b)) return 403;
```

Test vector, from Square's SDK tests, recomputed with Node: key `asdf1234`, URL `https://example.com/webhook`, body `{"hello":"world"}` gives `2kRE5qRU2tR+tBGlDwMEw2avJ7QM4ikPYD/PJ3bd9Og=`. Body before URL, or body alone, gives something else.

- `notificationUrl` is what was typed at Square, character for character, **not** what the server sees behind its proxy. Keep it in a setting.
- Raw bytes, before parsing.
- The signature key is not decoded, used as it is. It can be rotated (`POST /v2/webhooks/subscriptions/{id}/signature-key`): be able to accept two for a while (**OURS**).
- No timestamp is signed: an old message can be sent again. `event_id` stops that.
- Other headers: `square-environment` (`Production|Sandbox`; refuse the wrong one), `square-initial-delivery-timestamp`, `square-retry-number`, `square-retry-reason` (`http_timeout|http_error|ssl_error|other_error`).

### Delivery

- Answer 2xx **within 10 seconds**. Usually sent within 60 seconds of the event.
- 11 more tries in 24 hours (after 1, 2, 4, 8, 16, 32, 60 minutes, then 2, 4, 8, 8 hours), then thrown away.
- "There's no guarantee of the delivery order". Duplicates happen: same `event_id`.
- No 2xx for three weeks: warning mails each week, then the subscription is switched off. One bad endpoint would stop **all** stores, so answer 200 also for a merchant we do not know.
- Order rule (**OURS**): do not apply the payload as it comes. Take `data.id`, `GET` the object with the seller's token, apply that under the store's lock. Or compare `updated_at` and never go backwards.
- Missed ones: `POST /v2/events` (SearchEvents), 28 days back, personal token, must be switched on first with `PUT /v2/events/enable` (`D/events-api/overview`, `SPEC`). A look at every unfinished payment and refund by the worker does the same without it.
- Test events: Console button or `POST /v2/webhooks/subscriptions/{id}/test {"event_type":"payment.updated"}`. They carry sample ids that do not exist.
- Sender addresses: production `54.245.1.154`, `34.202.99.168`; sandbox `54.212.177.79`, `107.20.218.8`.

---

## 7. Locations and whether a seller can take cards

Sources: `D/locations-api`; `SPEC ListLocations, Location, Merchant`.

`GET /v2/locations` (all, inactive too), `GET /v2/locations/main`, `GET /v2/locations/{id}`:

```json
{
  "locations": [
    {
      "id": "18YC4JDH91E1H",
      "name": "Grant Park",
      "business_name": "Jet Fuel Coffee",
      "status": "ACTIVE",
      "type": "PHYSICAL",
      "country": "US",
      "currency": "USD",
      "timezone": "America/Los_Angeles",
      "capabilities": ["CREDIT_CARD_PROCESSING", "AUTOMATIC_TRANSFERS"],
      "merchant_id": "3MYCJG5GVYQ8Q"
    }
  ]
}
```

- A new account has one location, the **main** one. Up to 300. If the main one is closed Square picks another. So store the chosen id, never "main".
- Square's advice: let the seller choose from a field. With one usable location choose it for them (**OURS**).
- **Usable** = `status` ACTIVE **and** `capabilities` contains `CREDIT_CARD_PROCESSING` **and** `currency` equals the store's currency. Staff confirm the capability as the check (F/12385). It is the counterpart of Stripe's `charges_enabled`.
- `AUTOMATIC_TRANSFERS` = payouts to the bank run by themselves. Its absence does not stop card payments. A hint at most.
- The capability can disappear later (F/13520). The payment then fails: `CARD_PROCESSING_NOT_ENABLED`, or in one report `BAD_REQUEST` "This account has not been enabled to take payments" (F/12385). Look again daily and after such an error, tell the owner, do not blame the customer's card.
- The currency of a payment must be the location's currency.

---

## 8. Countries, money, errors, rules

### Where

AU, CA, FR, IE, JP, ES, GB, US (`D/international-development`, `D/payment-card-support-by-country`). Everybody else cannot use Square: hide it for other store currencies than AUD CAD EUR JPY GBP USD. All take Visa, Mastercard, American Express.

|                |                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| UK, FR, IE, ES | buyer verification required                                                                                        |
| JP             | buyer verification required; no `UpdatePayment`, so no partial capture; refunds final at once; yen has no decimals |
| CA, in person  | Interac refunds with the card                                                                                      |

### Amounts

Whole numbers in the smallest unit (`{"amount":100,"currency":"USD"}` = 1.00). Card minimum: **0.01** in AU CA FR IE GB US, 1 yen in Japan; Spain is missing from the table (`D/payment-minimums`, `D/payments-api/take-payments`). Relay's own minimum of 50 (`server/cards.mjs`) stays above it. `AMOUNT_TOO_LOW` came with 2026-08-19.

### Fees

The seller pays. No monthly fee. **The platform pays nothing**, unless it takes an application fee (`app_fee_money`), which Relay does not. Online (`D/payments-pricing`): US 2.9% + 30 cents, CA 2.8% + 30, AU 2.2%, JP 3.6%, UK 1.4% + 25p (cards from outside 2.5% + 25p), FR IE ES 1.4% + 0.25 (outside 2.9% + 0.25). Cards from another country cost 1.5% more in the US, CA, JP, UK and IE, among others. These change: link to Square's page, do not print them. The real fee is in `payment.processing_fee[]`. An _order_ costs 1% when paid with a processor other than Square: another reason to make no Square orders for Stripe or cash bookings.

### Errors

`{"errors":[{"category":"...","code":"...","detail":"...","field":"..."}]}`. Status 400 to 599; several errors: the status belongs to the first. `detail` is "not intended to be customer facing" (`D/build-basics/general-considerations/handling-errors`).

| Category                | Do                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PAYMENT_METHOD_ERROR`  | customer's card. Tell them, new token, **new key**                                                                                                                       |
| `INVALID_REQUEST_ERROR` | our mistake, or the object changed. Do not repeat; read again. Can come with 400, 403, 404, 409                                                                          |
| `AUTHENTICATION_ERROR`  | 401 `ACCESS_TOKEN_EXPIRED`: renew, repeat once with the same key. `ACCESS_TOKEN_REVOKED`, `UNAUTHORIZED`: connection is dead. 403 `INSUFFICIENT_SCOPES`: authorize again |
| `RATE_LIMIT_ERROR`      | 429 `RATE_LIMITED`: wait longer each time, with chance in it, **same key**                                                                                               |
| `API_ERROR`             | 5xx: unknown result. **Same key, same body**                                                                                                                             |
| `REFUND_ERROR`          | see 4                                                                                                                                                                    |

**Safe to repeat with the same key and body**: no answer, 429, 500 `INTERNAL_SERVER_ERROR`, 502, 503, 504, and `TEMPORARY_ERROR` ("You can safely retry your call using the same idempotency key"). Nothing else. Documentation gives **no list** of its own; only the sentences on 429 and `TEMPORARY_ERROR` are Square's, the rest is how the keys work (**OURS**).

What `CreatePayment` can say about a card (`SPEC`, x-endpoint-errors), by what the customer should read:

- **try again, check the entry**: `CVV_FAILURE`, `ADDRESS_VERIFICATION_FAILURE`, `INVALID_POSTAL_CODE`, `INVALID_EXPIRATION`, `BAD_EXPIRATION`, `EXPIRATION_FAILURE`, `PAN_FAILURE`, `INVALID_CARD`, `INVALID_CARD_DATA`, `INVALID_ACCOUNT`
- **another card or call the bank**: `GENERIC_DECLINE`, `INSUFFICIENT_FUNDS`, `CARD_EXPIRED`, `CARD_NOT_SUPPORTED`, `TRANSACTION_LIMIT`, `VOICE_FAILURE`, `CARDHOLDER_INSUFFICIENT_PERMISSIONS`, `ALLOWABLE_PIN_TRIES_EXCEEDED`, `INVALID_PIN`, `CARD_DECLINED_VERIFICATION_REQUIRED`
- **enter the card again** (token): `CARD_TOKEN_EXPIRED`, `CARD_TOKEN_USED`
- **the store's side, tell the owner**: `CARD_PROCESSING_NOT_ENABLED`, `INSUFFICIENT_PERMISSIONS`, `INVALID_LOCATION`, `PAYMENT_LIMIT_EXCEEDED`, `PAYMENT_SOURCE_NOT_ENABLED_FOR_TARGET`, `MANUALLY_ENTERED_PAYMENT_NOT_SUPPORTED`

New codes may appear within a version: unknown ones must fall into a general sentence. The HTTP status of a declined card is **SILENT** in the documentation (I remember 402 from practice, not verified): decide by `category` and `code`.

### Rate limits

Not published. Staff: they "vary by endpoint and can apply per application, merchant or location. Read endpoints on Orders and Payments have high limits" (F/28388). Staff mention headers `X-RateLimit-Limit/Remaining/Reset` (F/449, 2025); not in the documentation. All stores of Relay together count against the one application, so the worker should ask one after the other.

### Developer Terms that touch the product (27 October 2026)

- "If Your Service is provided at a fee ... the fees you charge will be identified separately from the fees Square charges" (1.l).
- No service that "allows Square Sellers to migrate from Square to a third party service" without Square's leave (2.c), and termination "at any time for any reason" (8). Do not offer "move from Square to Stripe". Two ways to pay side by side is not that (**OURS**).
- No storing of seller content without the seller's express consent (3). No use of it for training AI (2.d).
- Do not present Relay as an agent of Square (3.c).
- Seller's customer addresses gained through Square: no marketing mail to them (11). Addresses customers gave to Relay itself are something else.

### Surcharges

Square supports card surcharges only in person (Point of Sale apps, Terminal API, Mobile Payments SDK) and on Square Invoices, US only, at most 3% and not above cost, not in CT, MA, ME, PR (https://squareup.com/help/us/en/article/8596-set-up-and-manage-card-surcharges). "The Web Payments SDK does not support surcharging, and there is no online API alternative" (staff, F/27976). **Do not add one.** A payment can still carry `card_details.applied_card_surcharge_details` when taken in person; `amount_money` includes it.

### Square's name and logo

- Name: allowed to say that Square processes the payments. The Trademark Terms (https://squareup.com/us/en/legal/general/square-developers-trademark-terms , 16 March 2026) give use "in the United States", only "on that portion of your website or application that directly relates to payment processing services", without implying more than that.
- Logo: download from `D/brand-guidelines`; no change of form or colour, at least 40 pixels free around it. For stores outside the US there is no stated right: use the word, not the logo (**OURS**).
- A duty to show Square's name on a page with our own card form: **SILENT**.

### Disputes

Square takes the disputed money from the seller until the bank decides and shows it in the seller's Dashboard (`D/disputes-api/overview`). A disputed payment cannot be refunded. Nothing has to be built first; say "see Square" when `PAYMENT_NOT_REFUNDABLE_DUE_TO_DISPUTE` comes.

---

## 9. In person, later

1. Smallest step for a crew at the door: a button in the crew page that opens the free **Square Point of Sale** app with the amount (`D/pos-api/build-mobile-web`).
2. iPhone: `square-commerce-v1://payment/create?data=<JSON>` with `amount_money, callback_url, client_id, version:"1.3", notes, options`. Android: an `intent:` link with `com.squareup.pos.action.CHARGE`, API `v2.1`.
3. Needs: the app signed in to the store's Square account, a reader or Tap to Pay on the phone. No OAuth of the crew at Relay.
4. The callback address is registered in the Console. The seller can leave the app without coming back.
5. It returns a transaction id (`SERVER_TRANSACTION_ID`), missing when offline or cash; from there order, tender, payment id.
6. No sandbox. Not itemized. `notes` can carry the booking number and shows on the receipt.
7. **Terminal API**: `POST /v2/terminals/checkouts` sends amount and `reference_id` to a paired Square Terminal; events `terminal.checkout.updated`. Cleaner, but each crew needs the device (`D/terminal-api/overview`).
8. **Mobile Payments SDK**: only inside a native app; US, CA, GB, AU; scope `PAYMENTS_WRITE_IN_PERSON`. Not for a web app.
9. Holds with the card present last 36 hours, not 7 days.
10. The money arrives as `payment.created` like any other; without our `reference_id` it must be matched by hand.

---

## 10. For the client: the calls

Headers on every call: `Authorization: Bearer <seller token>`, `Square-Version: 2026-11-18`, `Content-Type: application/json`, `Accept: application/json`. TLS 1.2 or newer. Set a time limit; a time-out is "unknown", not "failed".

| Relay needs                | Stripe today                        | Square, own form                                  | Square, hosted page                     |
| -------------------------- | ----------------------------------- | ------------------------------------------------- | --------------------------------------- |
| Can the store take cards?  | `accounts.retrieve` charges_enabled | `GET /v2/locations`                               | same                                    |
| Take money                 | `checkout.sessions.create`          | `POST /v2/payments`                               | `POST .../payment-links`                |
| Close it                   | `sessions.expire`                   | nothing is open                                   | `DELETE`, not reliable                  |
| Look                       | `sessions.retrieve`                 | `GET /v2/payments/{id}`                           | `GET /v2/orders/{id}`, then the payment |
| Hold                       | `capture_method: manual`            | `autocomplete:false`                              | **impossible**                          |
| Capture part               | `capture {amount_to_capture}`       | `PUT`, then `complete`                            | -                                       |
| Release                    | `paymentIntents.cancel`             | `cancel`                                          | -                                       |
| Refund                     | `refunds.create`                    | `POST /v2/refunds`                                | same                                    |
| What became of the refund? | `refunds.list` + metadata           | same key again, `GET /v2/refunds/{id}`            | same                                    |
| Whose event?               | `metadata.business`                 | `merchant_id`, `payment.reference_id`, stored ids | `merchant_id`, `payment.order_id`       |

Things to keep on the order: payment id, location id, key and body of anything not answered, `delayed_until`, refund ids. On the store: `merchant_id`, application id, location id, currency, the encrypted token.

One Square merchant can be connected to two Relay stores: `merchant_id` alone does not name the store. Look up by payment id or `reference_id` within the stores of that merchant (**OURS**).

`reference_id` has room for 40 characters: a UUID fits; "store id/order id" may not.

## 11. What the sandbox does not do as production does

No receipts, no mail, refunds not possible in its Dashboard, wallets and ACH partly, links incomplete. Staff suggest a separate free production account with CASH or EXTERNAL payments for the rest (F/28388). Before the first real store: one real small payment, one hold of which a part is kept and one refund, with a real card.

The card tokens of `D/devtools/sandbox/payments` answer as named there. The page gives only words such as "Bad CVV"; which code that is, `CVV_FAILURE` for this one, is **OURS**.

## 12. Contradictions and silences in one place

**Contradictions**: `verifyBuyer` for wallets; the two CSP lists; `fields_to_clear`; the path `one-time-links`; order state while the page is open; order state after `DELETE` (`/manage-checkout`: always CANCELED; `/common-pitfalls`: OPEN when paid; users: unchanged after a declined try); `amount_money` after a partial refund; latest version 2026-11-18 or 2026-12-16.

**Silences**: parameters on `redirect_url`; expiry of links; whether deletion stops a payment under way; how long idempotency keys count; what a key answers after a decline; what cancel-by-key does to a completed payment; HTTP status of a decline; list of errors safe to repeat; rate limits; life of a card token; domain rules for the card form; which PCI form applies; whether Square mails receipts for API payments; catalog taxes on `quick_pay`; gift cards on links; COMPLETED refunds that fail later; duty to name Square.

**To ask Square in writing** (developer support, before the first real store): how long a key counts; whether a new token of another application of the same business can finish the holds of the first; whether a partial capture by `UpdatePayment` works for US cards as a rule; the PCI form.
