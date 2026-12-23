# Relay

Relay is booking and storefront software for equipment rental businesses: inventory, orders, customers, a rental calendar and reports, a public storefront with cart and booking requests, Stripe payments and deposits, Starter/Growth/Pro subscription plans, staff roles, two-factor sign-in and account recovery.

This repository holds the core rental app only. The marketing modules from the original Relay bundle (Social Studio, Forme Studio, Funnels, Growth outreach and Social Listening) were removed, along with their database migrations, tests and documentation. The core app does not depend on them.

## Open the app

Start at http://127.0.0.1:3177 and select Business. The desktop workspace uses owner@relay.local with your existing local staff password. If you haven't changed it, the original staff key file is at ~/Library/Application Support/Relay/owner. The imported Studio workspace has internal Pro access. No paid subscription was opened. Do billing experiments in a separate disposable workspace. Local simulated plan changes persist and can lock writes until you choose another test plan.

New business signups get a 30-day Growth trial. In local mode, source local.sh and run npm run inbox in the source directory to see private verification links. Use a separate browser profile for each test business. The local operator can see all pending messages. Do not enable live delivery on a test database.

## Owner workflows

- Setup remembers the last step on the current device. Saved business details and progress are stored per workspace. Currency is USD, CAD, EUR, AUD or GBP and locks after creating inventory or orders. There is no conversion. Some older input labels and exports still assume dollars. Timed rentals use a daily opening and closing window plus operating days. Dates use local wall time. Reminder dates use the workspace time zone.
- Add visible products or use CSV import in Inventory. Set days, fees, deposits, questions and terms in Settings. Use Workspace for payment connection and staff invitations.
- The test booking runs the public calculation on the first visible product without committing a booking. It does not charge, simulate a time slot or send mail.
- Storefront saves drafts separately from published content. Preview is read only. Publish enables bookings on the current host. Unpublish takes the store offline. The public catalog and branding are not a full drag-and-drop site builder. The public store uses /?store=SLUG and its metadata wrapper uses /store?shop=SLUG. The widget is an iframe. Third-party cookie policies can limit embedded sessions. Use the direct link for sign-in.
- Subscription has local simulations of plan changes, invoices, failed payment, seven-day grace and cancellation. With Stripe configured, the hosted billing portal controls updates and cancellation. Starter supports 100 products and two staff, Growth 1,000 and five, Pro unlimited products and 15 staff. Starter blocks automation editing and new custom domains. Existing configurations and out-of-band Stripe changes need separate entitlement review. MRR uses list prices, before discounts and taxes.
- Security supports password changes, authenticator enrollment and disabling MFA. Enrollment revokes other sessions. On enrollment Relay shows eight single-use codes once. Store them in your password manager. In Security you can replace all codes, see the number remaining and revoke other sessions. A recovery code substitutes for an authenticator code. A password reset still needs a second factor when MFA is active. A lost authenticator and lost recovery codes require the verified support procedure in SUPPORT-RECOVERY.md. Do not bypass verification. Business deletion is permanent and guarded by password, confirmation text, authenticator if enabled and checks on outstanding bookings and billing.
- The local platform operator is owner@relay.local. After enrolling an authenticator in Security the Platform tab becomes available. On other deployments set RELAY_ADMIN to the verified operator email. The tab shows usage, estimated revenue, failed payments and webhook failures, staff counts, support, feature flags and audited inspection. The preview flag enables an extra setup inventory summary. Inspection is read-only and limited to metadata. Support replies enter the mail queue.

## Deployment checklist

This is a local release. No external accounts, domains, DNS records, subscriptions or payment credentials are provisioned. Run the web service and worker separately on a secured host with Node 24+, PostgreSQL 16 and PostgreSQL client tools. Never source local.sh on a hosted system. Use npm ci, apply server/schema.sql then server/commerce.sql with psql -v ON_ERROR_STOP=1 and run npm run build. Use node_modules/.bin/next start behind HTTPS and npm run worker. Keep database and merchant secrets in the host's secret store.

- Supply DATABASE_URL, RELAY_ORIGIN and RELAY_ADMIN. Use a distinct migration role with role-creation permissions. Use the runtime role as described below. The rental route selects the authenticated business or public store, then sets a transaction-local role and scope. Privileged services including staff authentication, account management, billing, operator and background tasks retain direct access. Role isolation applies to the rental route. Administrative and worker access is broader and requires separate deployment review.
- For SaaS billing use RELAY_BILLING_KEY, RELAY_BILLING_WEBHOOK and RELAY_PRICE_STARTER, RELAY_PRICE_GROWTH and RELAY_PRICE_PRO. Configure three monthly USD prices, allowed transitions, discounts, invoice history, payment retries and cancellation in Stripe. Allow promotion codes. Send customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed to /plans-hook. Rental payments use separate credentials and /hooks as described in Turning on card payments and email. Reconcile duplicate checkout attempts, pending refunds and failed webhook delivery with Stripe before production. Test with a real sandbox first.
- Optional private S3 or compatible storage uses RELAY_S3_ENDPOINT, AWS_REGION, the standard AWS credential chain, RELAY_MEDIA_BUCKET and RELAY_BACKUP_BUCKET. Branding PNG/JPEG uploads use these settings with PostgreSQL fallback. Existing product photos remain inline. Enable private encrypted buckets, versioning, retention and restore testing. RELAY_BACKUPS is required for daily backup generation. Secure the backup volume and monitor disk growth. The worker can send volume dumps to object storage. Include the global PostgreSQL role relay_scoped in the recovery plan.
- For a hosted custom domain, verify the TXT record, configure DNS and generate a candidate reverse proxy configuration with node server/domains.mjs. Review, deploy and reload it with Caddy on a host with network access and TLS issuance. No live DNS or certificates were changed. Off-site alert delivery needs RELAY_ALERT_EMAIL, RESEND_API_KEY and RELAY_FROM. Configure an independent uptime monitor against /health. Never run the fixture servers in production.
- Policy fields are blank store-specific editors with a local cookie preference. They do not create approved legal terms, a platform privacy program, a data processing agreement or consent integration for third-party trackers. Arrange appropriate legal review, incident response, external security assessment, data retention, account recovery and cloud recovery drills before opening paid signups.

## Turning on card payments and email

Do every step in a Stripe sandbox first, then repeat it in live mode: keys and webhook signing secrets differ between the two. The cited background is in docs/research/payments-email.md.

Rental card payments use Stripe Connect. Each business connects its own Stripe Express account and customers pay it directly. Relay takes no application fee. With Express accounts the platform carries dispute, fraud and negative-balance liability, and Stripe now recommends destination charges over direct charges for this setup, so review that before taking live payments.

- Enable Connect, complete the platform profile and set the onboarding brand name, colour and icon.
- Set STRIPE_SECRET_KEY to the platform secret key.
- In Developers → Webhooks add a destination for events from Connected accounts, with the Snapshot payload style (not Thin), API version 2026-12-16 to match the Stripe library, and the URL RELAY_ORIGIN/hooks. Select checkout.session.completed, checkout.session.expired, payment_intent.canceled, payment_intent.payment_failed, refund.updated and refund.failed. Put its signing secret in STRIPE_WEBHOOK_SECRET.
- Owners connect under Workspace → Stripe payments. Relay does not listen for account.updated, so after onboarding or any change Stripe makes to an account, the owner presses Refresh Stripe status.

Subscription billing uses Stripe Billing. Besides the settings in the checklist above, add a second webhook destination for events from Your account, Snapshot payload, the same API version and the URL RELAY_ORIGIN/plans-hook, and put its secret in RELAY_BILLING_WEBHOOK. Save the customer portal configuration in each mode and offer only the three RELAY_PRICE_* prices there: a subscription on any other price is refused by /plans-hook. Create promotion codes in Stripe if you want the checkout's code field to do anything.

Email uses Resend. Verify a sending domain in Resend with its SPF and DKIM records, and add a DMARC record. Set RESEND_API_KEY, RELAY_FROM on that domain, and an https RELAY_ORIGIN: Relay sends nothing over plain http. Optionally set RELAY_ALERT_EMAIL, and RELAY_FROM_OFFERS to send offers from another verified address, so that spam reports about them count less against booking emails.

To learn whether email arrived, add a webhook in Resend for the URL RELAY_ORIGIN/mail-hook with the events email.delivered, email.bounced, email.complained, email.failed and email.suppressed, and put its signing secret in RESEND_WEBHOOK_SECRET. Without it, "Sent" is the last step a store sees and addresses that bounce are not noticed.

What owners and operators see:

- If a payment confirmation never arrives, the order keeps its payment link and offers Check payment status, which asks Stripe and records the result, including a deposit hold that has lapsed since. Expire link checks first too, and a customer whose link expired is given a new one.
- Card holds last about 7 days. Before authorizing a deposit for a rental that ends later, the order warns about it. If Stripe lets a hold lapse, the order says so and the owners are emailed; Capture and Release on a lapsed hold report that instead of failing.
- Capturing a deposit records it as a payment and as a Security deposit kept amount added to the order total after discounts and tax, so the balance due does not change and the amount can be refunded. The customer is emailed that the deposit was kept.
- A refund that Stripe later reports as failed is reversed on the order, can be refunded again, and the owners are emailed.
- /health returns 503 when email is broken. Its "email" field is "rejected" while Resend refuses the API key or sender, "failing" when an email was given up on and none was accepted in the last day (for example a malformed RELAY_FROM), and "not configured" on an https site without email settings. A worker restart clears an old rejection; the next send records a fresh one. Point the uptime monitor at /health.

## Setup time, delivery and deposits

Settings holds three sections that decide when equipment is free, what delivery costs and what a customer pays to hold a date.

- **Setup, travel and cleaning time.** The store picks each length in minutes, hours or days, and an item can have its own setup and cleaning time. Relay keeps the item unavailable for that time around every rental. Travel counts on delivered orders only. Rentals booked by whole days count whole days of these lengths. Staff can allow less time on one order.
- **Delivery.** A store can deliver every order, set areas by postal code with a fee and an order minimum each, and refuse addresses outside them. A postal code entry can be a prefix, so `337` covers 33701 to 33799. Schedule, Delivery run lists the day's deliveries and collections with the time to arrive, the time to leave, the balance due, and links to call, text and open the route in Google Maps. Relay does not measure driving time: it uses the travel time from Settings for every drive.
- **Booking deposit.** The customer pays the full amount, a percentage, a fixed amount or nothing when booking. The rest is due before the rental. A paid booking can reserve itself, and Relay can email a reminder with a payment link a set number of days before the rental. The security deposit is separate and refundable.
- **Cancellations.** When staff cancel a paid order they can refund it, keep the money, or save it as a rain check that the same customer can use on another booking until it expires.

Owners get an email for each new booking request and each card payment. A payment link sent by email also offers the rental agreement when it is not signed yet.

## Emails to customers

Emails to a store's customers leave under the store's name, and replies go to the store's own email. Owners and managers see them on the Emails page; owners change them.

- **Automatic emails.** Each has a switch, its own wording with booking details to insert, a preview with a real booking, and Send me a test. Those that go out ahead of a date have a number of days or hours to choose. They cover the booking (request received, finish your booking, confirmed, payment received, balance due), the event (get ready, delivery or pickup tomorrow, handed over, collection or return tomorrow, overdue, returned), changes and refunds, and offers (quote follow-up, rain check ending, review request, welcome). "Get ready" lists what each item needs, from "What the customer should have ready" on the item.
- **Hours.** Reminders and offers go out within the hours the store picks, 9 AM to 6 PM at first, in its time zone. Confirmations and receipts go at once. Booking emails always leave before offers, and one store sends at most ten offers in each round of the worker, so it cannot hold up the others.
- **History.** Each order and customer lists the emails about it, with whether each one arrived. Relay keeps them for two years without the links in them, which open a customer's payment page. An address that bounces gets no more email until someone corrects it or tries it again, and the owners are told once.
- **Offers and consent.** An offer is an email that asks for business. Offers need the Growth or Pro plan and the store's postal address and country, start switched off, carry an unsubscribe link and the one-click header, and nobody gets more than one a week from a store. The country decides who may get them: in the United States anyone who has not unsubscribed; in Canada people who signed up, rented in the last two years or asked for a quote in the last six months; elsewhere only people who signed up. Relay keeps when, where and with what wording someone agreed. Staff cannot bring back someone who unsubscribed. After three spam reports that make up more than 0.1% of the last 30 days' offers, Relay pauses the store's offers until the operator allows them again under Platform. This is not legal advice.
- **Sign-up form.** A store can show a card to visitors after a few seconds, a form at the foot of the page, or both, and thank people with a coupon that the Welcome email delivers. The card never covers the cart or checkout, and someone who closes it does not see it for 30 days. Checkout and the customer's account then have a box for offers, unticked until the customer ticks it. The list can be searched and exported as CSV.

An existing database needs `server/commerce.sql` and `server/core.sql` applied again before the new version starts.

## Items, bundles, returns and crews

- **Amounts and units.** Staff and customers can type an amount as well as step through it. An item can be priced per foot, person or anything else (Priced per, on the item): the store then shows "$25 / foot", and orders, emails and invoices read "12 feet × Balloon garland".
- **Product type.** A rental comes back and is counted against its dates. A service has no stock. An item the customer keeps, such as balloons or favors, is never collected: it leaves the stock when it is handed over, or has no stock at all if it is made for each order. An order with nothing to bring back is done once it is handed over, takes no security deposit and gets no collection stop.
- **Bundles.** A bundle holds a count of each item, such as one table and eight chairs, and staff can add several at once. Bundles saved before counts existed hold one of each.
- **Counting back in.** Returning an order asks how many pieces came back in good shape. Missing and broken ones leave the stock and are charged at the price for one lost piece (set on the item, and changeable for each order), outside discounts and tax. The customer gets an email with the charge and, with card payments on, a link to pay. A security deposit that is kept goes toward that charge first. The count can be changed later, which puts found pieces back. Relay lists the upcoming orders that no longer have enough stock.
- **Crew role.** Invite drivers and helpers as Crew. They see only their jobs: customer name and phone, address, items, notes and what is still owed at the door. The server never sends them prices, revenue, stock or other customers. They can mark jobs delivered, count them back in and record a payment. A crew's count charges nobody: the owner gets an email and sets the charge.

An existing database needs `server/schema.sql` applied again for the Crew role.

## Rental agreements

Relay can send each booking's rental agreement for e-signature through SignuDoc (https://github.com/nyllon-software/signudoc), an open-source, MIT-licensed e-signature app run as a separate service. Relay builds the agreement PDF from the order (items, dates, totals, deposit, the contract fields and the store's contracts or terms) and calls SignuDoc's API; SignuDoc collects the signature, seals the PDF and keeps its audit certificate. Relay does not include SignuDoc's code.

To turn it on:

- Run one SignuDoc install for the platform, following its self-hosting guide, at its own https address. Name its organization Relay. Set its document retention so signed agreements are kept as long as you need them: Relay downloads them from SignuDoc on request.
- In SignuDoc's settings, as its administrator: create an API key with write scope; list RELAY_ORIGIN under Embedded signing; add a webhook to RELAY_ORIGIN/sign-hook for signer.viewed, signer.signed, envelope.completed, envelope.declined, envelope.voided and envelope.expired.
- Set SIGNUDOC_URL, SIGNUDOC_API_KEY and SIGNUDOC_WEBHOOK_SECRET (the webhook's signing secret) for both the Relay web service and the worker, and restart them.

What owners and customers see:

- The owner turns on Ask customers to sign the rental agreement after they book under Workspace → Rental agreements. A guest who books then gets Sign the rental agreement, which opens SignuDoc's signing page full screen over the store. A store shown inside another site (a custom domain or an embedded widget) emails it instead, because SignuDoc only lets the store's own page frame it. A guest can start the first agreement or come back to their open one, nothing more.
- Owners and managers can send an order's agreement by email from its Rental agreement panel, check its status, cancel it, send a new one when the last was declined, canceled or expired, switch an unfinished in-store agreement to email, and download the signed PDF and its audit certificate. Editing a booking after its agreement was sent marks the agreement out of date and allows an updated one.
- Status comes from SignuDoc's webhooks. Check status asks SignuDoc directly, and the worker asks about any open agreement not heard of for an hour, so a missed webhook never leaves one stuck. The worker also voids the agreement of a booking that is canceled. An expired agreement still records a signature if its deadline is extended in SignuDoc. Owners are emailed when an agreement is signed, declined or expires, and the store's contact address gets the sealed copy.

Signed quotes:

- On a draft booking the panel is Quote and offers Send quote for signature. Relay makes a Quote PDF from the draft and SignuDoc emails it; the customer has 14 days. A draft whose prices, tax or discounts are out of date has to be saved again first, so the quote always shows what reserving will charge.
- When the customer signs, Relay reserves the booking with the same checks and automations as the Reserved button, tells the customer and the owners, and, if the store takes card payments, emails a Stripe payment link for the balance.
- A customer is only ever booked on the terms they signed. If the draft was edited, prices changed, a coupon no longer applies, an item was booked by someone else or the booking was canceled, the booking is not reserved: the acceptance stays on record, the customer is told the store will contact them, and the owners are told the reason. Send an updated quote from the same panel.
- A declined or expired quote leaves the draft as it was. A signed document that a newer one replaces stays downloadable from the order.
- The worker makes the payment link, within about 30 seconds, so give it the web service's STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and RELAY_ORIGIN. It tries five times over about four hours, then tells the owners to make the link by hand. The link works for 23 hours. While it is open the order cannot be edited; Expire link under Stripe payments lifts that.

Limits: one SignuDoc install serves every store, so invitations come from the platform's SignuDoc account, the API key's rate limits are shared, and downloads need SignuDoc to be up. The agreement PDF uses the bundled Urbanist font; letters it lacks (for example Cyrillic or Chinese) print as "?" in the PDF, while SignuDoc's own pages and certificate show them. These are simple electronic signatures with an audit trail and a sealed PDF. Have the agreement terms reviewed for your states before relying on them, especially waivers.

## Contracts

The owner can write the contracts that rental agreements and quotes print, under Settings → Contracts (below Rental terms). The editor is Tiptap's free, MIT-licensed core; Relay's own code prints the PDF (server/contract-pdf.mjs), so there is no paid Tiptap feature or outside service involved.

- Start from a ready-made rental contract or damage waiver, from the store's rental terms, or from a blank page. Headings, bold, italic, underline, strikethrough, bullet and numbered lists, alignment, tables, lines and page breaks all print. Text can be pasted from a word processor; links, pictures and other formatting are dropped.
- Insert booking detail adds a blank that Relay fills in for each booking: store name and email, booking number, the customer's name, email, phone and address, delivery address, pickup, return, items, total, tax and security deposit. A detail the booking does not have prints as a line to fill in by hand.
- Preview shows the PDF with a real booking or a sample one, before anything is saved. It lists what is still in [square brackets], details the booking lacks and characters the font cannot print.
- A contract prints only where Print in is ticked. Contracts in use print after the booking details and before the signature, in place of the plain rental terms, in the order of the list. With none in use, the rental terms print as before. Customers still accept the rental terms at checkout.
- A document that was already sent or signed keeps its text when the contract is edited or deleted. To use a new version on a booking whose agreement is out, cancel it and send it again.
- The owner writes contracts. Managers can preview and print them. With a contract in use, an order's Contract PDF and Quote PDF buttons open the same document for signing on paper, whether or not SignuDoc is set up; a printed quote names the day its 14 days start. Contracts and quotes made under Documents or by an automation are then records of the booking: they carry no terms or signature line and point to the store's own.

Limits: 20 contracts for each store, 100,000 characters and 60 printed pages. The ready-made contracts are examples, not legal advice; have a lawyer check yours for the states you rent in. Upgrading an existing install needs server/commerce.sql applied again, which adds the spaces.contracts column.

## Local regression checks

With Node 24+, installed dependencies, a production build, local PostgreSQL 16, Python 3 with requests, pdftotext (poppler-utils, or `brew install poppler`), and ports 3187, 3188 and 3192 free, run `bash verify.sh`. It uses relaycoretest only. No external provider keys are required. See VERIFICATION.md for test coverage. For the payment and email paths, also run `bash payments-qa.sh` with stripe-mock on PATH (`go install github.com/stripe/stripe-mock@latest`) and ports 3188, 3190, 3192, 3194–3197 and 3199 free. It runs payments-test.py against Stripe's official stripe-mock, which rejects any request that does not match Stripe's API, and email-test.py and emails-test.py against a local Resend stand-in. No real Stripe or Resend account is used and no email can leave the machine. For rental agreements and quotes, run `bash agreement-qa.sh` with SIGNUDOC_DIR set to a built SignuDoc checkout (and SIGNUDOC_NODE_BIN to a Node 24 bin directory if needed) stripe-mock on PATH, and ports 3188, 3190, 3194, 3196 and 3200 free. It sets up a fresh local SignuDoc, writes a contract in the real editor and signs agreements in its real signing page with a browser, and keeps SignuDoc's email in .data/signudoc-test.

## Storage and migration

Run launch.command on the existing Mac with the older service stopped. Use the same local account. Do not run an older release against the migrated database. To roll back, restore the pre-upgrade PostgreSQL dump to a separate database first. Back up the MFA key separately from the database.

Apply server/schema.sql, server/commerce.sql, server/core.sql and server/recover.sql in order with error stopping enabled. Run node server/migrate-secrets.mjs before starting the web process or worker. Locally Relay generates a private key in ~/Library/Application Support/Relay/mfa.key on first use. For hosted use supply RELAY_MFA_KEY as a stable random 32-byte key encoded as 64 hexadecimal characters via a secret manager. Never commit it.

Rental records, booking lines, payments, stock movements, customer logins, sessions and verification messages live in separate PostgreSQL tables. Core attributes have typed columns. Options and variable fields still use JSONB. The compatibility layer constructs a workspace object for existing rental logic and synchronizes changed rows inside the transaction. Writes still serialize per workspace. Benchmark large catalogs before commercial deployment.

The desktop service starts with RELAY_RUNTIME=1. For hosted use give the dedicated service login membership in relay_runtime with SET permission and no inherited privileges. Use RELAY_RUNTIME=1 for both web and worker. Keep the migration role separate. The rental API switches to relay_scoped for individual tenant operations. Administrative routes enforce access in application code. The desktop launcher applies server/desktop-role.sql for the local Unix socket only. The web server and worker use relay_desktop with the relay_runtime role. The database migration and backup commands use the local operator login. Do not install the desktop login on a hosted database.

New businesses start private. Choose offline payments in Setup to record manual collection or use the connected payment flow. Offline selection records a preference. It cannot process cards. The local verification inbox and simulated billing are development tools only.

## Launch review

Create business and follow the verification link to Setup. Complete the business profile, operating days, inventory, payment choice, draft and test rental. Launch → Check launch readiness lists missing items without opening bookings. Changes to the business profile and rental settings clear the test result. Run the rehearsal again after changes. Publishing remains a separate explicit action. The readiness check does not verify live payment processing, DNS, email delivery or policy compliance.

## Security operations

Keep hosted signing, database and MFA secrets outside source control. The desktop database and local test inbox are intended for a trusted, private Mac. The test inbox contains verification links and customer outbox details. Hosted verification requires configured delivery. Existing pending hosted customer links from a previous raw-token build should be reissued when migrating. The hosted recovery digests and delivered message details use a different format from the desktop outbox.

## Recovery and publication

See SUPPORT-RECOVERY.md for the claimant, operator, denial and escalation procedures. The reviewer needs an enrolled authenticator and access to the Platform tab. The /recover page stays available without a session. All recovery actions use an isolated verification flow.

In Business → Setup → Launch, run Check launch readiness. When all checks pass, verify the destination and type the store address exactly. Publish saved design opens bookings on the configured server. Publish saved changes promotes a later draft. Take offline closes the public storefront and leaves bookings and draft data in place. Unsaved edits are not included. If the saved design or workspace revision changes during confirmation, refresh and repeat the check. Publication on 127.0.0.1 does not provide Internet hosting.

The verification script runs publishing tests only against disposable loopback businesses in relaycoretest. It requires Python requests, PostgreSQL 16, a built Next.js app and free ports 3187, 3188 and 3192. Never target a live database.

## Styling and fonts

app/style.css holds the whole look: colours, spacing, controls, the workspace frame, dialogs, the public store and paper. app/contracts.css adds the contract editor and app/console/console.css the Business page. Change a colour in the list at the top of style.css and it changes everywhere; the public store replaces the blue with the store's own accent, darkened when needed until white text on it is readable (`readable` in app/lib.js).

What the design follows, and why:

- Solid backgrounds. Text on see-through or gradient layers cannot be checked for contrast, and 83.9% of the million most visited home pages have low-contrast text ([WebAIM 2026](https://webaim.org/projects/million/)). Every colour of text here reaches 4.5:1 and the edges of fields reach 3:1.
- Navigation in view: a sidebar from 961px, a bar along the bottom below that. Hiding a menu behind an icon cut discoverability by more than 20% ([NN/g](https://www.nngroup.com/articles/hamburger-menus/)).
- The price, what is due now and what is due later sit together and stay in view at checkout. Extra costs, distrust with card details and no total up front are among the main reasons people leave a checkout ([Baymard 2026](https://baymard.com/lists/cart-abandonment-rate)).
- Text of 14px or more in the content, 16px in fields on phones (Safari zooms in on anything smaller), and touch targets of 44px, except the bars on the schedule.
- On phones each row of a list becomes a card. `table()` in app/page.jsx copies the column names onto the cells for this.

Text is set in Schibsted Grotesk (OFL, public/schibsted-grotesk-license.txt). It was chosen over Urbanist for the screen because its digits can be the same width and 1, l and I look different. The files are the Latin and extended Latin ones from Fontsource; in the first, the equal-width feature was limited to digits, because it also widened full stops and colons inside amounts and times. Contracts are still written and printed in Urbanist, included under its OFL in public/urbanist-license.txt, so the editor matches the PDF. The bold and italic files that contracts print with are in server/fonts, with the same license beside them.

## Running the core checks on Linux

local.sh and launch.command assume a Mac with Homebrew PostgreSQL 16. On Linux, `bash verify.sh` also passes once these are in place: PostgreSQL 16 binaries on PATH, a server listening on the socket directory local.sh sets as PGHOST (port 55439), a superuser role for the current login, `USER` set in the environment (the Node PostgreSQL driver takes its login name from it), and `uuidgen` on PATH.
