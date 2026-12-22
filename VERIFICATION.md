# Relay Access verification

## Local installation

The service is bound to 127.0.0.1 on port 3177. The database and worker health checks passed. PostgreSQL showed the application connected as relay_desktop. The migration ran twice on a restored copy before installation. The original workspace data, configuration and preferences matched after the local upgrade. The pre-upgrade backup is stored separately under ~/Library/Application Support/Relay/backups-pg.

## Previous onboarding checks in the built-in browser

All account interactions ran on isolated loopback fixtures. No real emails were sent. Only temporary stores on the test server were published.

| Workflow | Observed result |
| --- | --- |
| Signup and owner verification | The disposable inbox link opened password creation. The new owner landed directly in Setup on a Growth trial. |
| Profile, checkout and inventory | Progress advanced after saving the business, operating days, pickup settings and three lighting kits at $45 per day. |
| Payments | Offline selection, undo and reselection updated progress. A local Connect fixture returned charges and payouts enabled. Two workspaces showed separate connected and disconnected states. |
| Draft and preview | Custom heading appeared in owner preview. The public store displayed Store offline. |
| Rental test | The one-day rehearsal returned $45 and confirmed no inventory was reserved. |
| Launch review | Empty setup listed six missing items. Completed setup passed while remaining private at six of seven steps. A confirmed settings save invalidated the rehearsal. Repeating the test restored readiness. |
| Additional business | A duplicate URL was rejected. A unique URL opened a separate trial with zero products, orders and completed steps. Switching back preserved the original business. |
| Staff access | A canceled invitation was rejected. A replacement created a Viewer. Direct subscription navigation showed only permitted security and support areas. |
| MFA and recovery | Confirmed authenticator enrollment, eight unique codes, dismissal, missing-code rejection, normal authenticator login, one-time login, replay rejection, replacement and old-set rejection. Confirmed password change, reset with second-factor enforcement, revocation action and MFA deactivation. Repeated enrollment on the final build and verified the rotated session survived reload without redisplaying codes. |
| Credential forms | Switching modes cleared password and verification fields. |
| Local subscriptions | Starter, Pro, payment failure, grace, Growth recovery, cancellation and restoration worked. Canceled access failed readiness. |

## Automated regression

The final production build and bash verify.sh passed. The script covers enrollment expiry, single-use recovery, credential rollback, changed session identifiers, invalidated peer sessions, role checks, private support tickets, invalid origins, frame restrictions, expired plans, pending invitations, product ceilings, trial restoration, private storefront access, billing provider callbacks and duplicate delivery. It also checks 27 tables for cross-workspace exposure under the scoped role, 13 pricing assertions and a rollback-only read/write comparison across 50 local test workspaces.

## Payments and email

bash payments-qa.sh runs three suites. It passed with 86 payment, 13 email delivery and 102 customer email checks. The last are described under Emails to customers.

payments-test.py drives /pay, /hooks, /business and /plans-hook against Stripe's official stripe-mock, which rejects any request that does not match Stripe's API for the version the Stripe library pins. stripe-proxy.py supplies the documented states stripe-mock cannot hold, such as a completed Checkout Session, a lapsed hold or a refusal to cancel one. Webhook events wrap stripe-mock's sample objects and are signed as Stripe documents. The suite covers:

- Connect onboarding
- Online payment and its webhook, duplicate and forged deliveries, and events from another account
- Refunds that succeed, are pending or require action, and that fail later
- Deposit hold, capture, release and lapse
- Kept deposits on an order with a discount and tax, and editing that order afterwards
- Recovering a payment whose webhook never came, expiring finished or open links, and a fresh link for a shopper
- Subscription checkout, billing portal and billing webhooks

email-test.py runs the real worker against a local Resend stand-in with every other outside connection blocked. It covers:

- Message shape and queue bookkeeping
- A failed operator alert not stopping the worker
- /health reporting a rejected sender, emails that keep failing, and an https site without email
- Recovery after a fix

With the payment and email fixes reverted, 25 payment and 8 email checks fail.

These suites do not show that real Stripe or Resend accept the account setup, that webhooks reach a public host, or that email is delivered to inboxes. A sandbox run with real test keys is still needed.

## Emails to customers

emails-test.py runs the real server and worker against the Resend stand-in, which also signs the delivery reports as Resend documents. It passed 102 checks:

- The store's name as sender and its address for replies, wording with booking details, the plain and HTML text, tests and previews
- Every reminder once, inside the store's hours and time zone, and none for bookings it no longer fits
- Delivered, bounced and spam reports, also twice, out of order or with a forged signature; no email to an address that bounced; pausing a store's offers after spam reports and the operator allowing them again
- Who may get offers in the United States, Canada and elsewhere, one offer a week, booking emails before offers, and a limit for each store
- Unsubscribing from the page and with the mail program's own button, joining again, and staff not being able to undo it
- The sign-up form, its coupon and Welcome email, its limits against abuse, the list, its search and its export
- What each role and plan may see and change, history without payment links, erasing a customer and closing a store

agreement-test.py checks the reminders for quotes and unsigned agreements with a real SignuDoc: none on the day they are sent, one two days later and one before a quote runs out, none to people who do not want offers, and that the link in the reminder can be signed.

The new pages were used in Chromium at desktop and iPhone size: every button on the Emails page, the editor and its Back button, the history on orders and customers, the card, foot-of-page form and box at checkout, and the unsubscribe page. At 320 pixels wide axe-core found no accessibility problems on them and nothing scrolled sideways. This found that the buttons beside a customer's email history were refused by the server; they work now and have a check.

A database made by the previous version, with an email waiting and one sent, was updated twice in a row and kept both.

These checks do not show how real mail programs display the emails, whether they reach the inbox rather than spam, or that Resend's live webhooks arrive.

## Setup time, delivery and deposits

bash verify.sh runs operations-rules-test.mjs (the rules in app/lib.js and app/areas.js) and operations-test.py, which passed with 47 checks against a running server: gaps around timed and whole-day rentals, an item's own times, staff allowing less time, delivery areas, fees and minimums, stores that only deliver, canceling with and without a rain check, and the owner's new booking email. payments-test.py covers booking deposits, payment links, balance reminders and rain checks against stripe-mock.

items-test.py, also in verify.sh, passed 54 checks against a running server: amounts with units in the store, orders and emails; bundles with counts; items the customer keeps (finished on delivery, taken from stock once, promised to one customer only, no security deposit); counting an order back in with a charge, a refund first when the charge was already paid, found pieces and later orders left short; and the Crew role. For that role it reads the whole reply the server sends and fails on any price, payment, stock or report field, on customers without a current job, and on every change a crew may not make. payments-test.py covers a missing piece paid from a security deposit.

The same features were used in Chromium by a made-up party rental business: typing 150 chairs and 12 feet in the store on a phone-size screen, 18 bundles on one order, a balloons-only delivery, and a crew member delivering, taking payment and counting two chairs short before the owner set the charge. The new screens were checked for overflow and small tap targets at 320 pixels wide.

A made-up bounce-house business was also run through a busy weekend in Chromium: setup, bookings from a phone, signing, card deposits, overlapping bookings, a phone order, a signed quote, the crew's delivery run and a storm cancellation. Stripe's own checkout page was replaced by a stand-in page and a signed webhook. Safari, Firefox and real phones were not tested.

## Rental agreements

bash agreement-qa.sh passed 93 checks against a real SignuDoc 0.9.9 running locally, with Stripe's stripe-mock for payment links, set up from scratch through its own endpoints, with no stand-ins:

- A guest books through the real storefront and signs with the store's own Sign the rental agreement button inside the store page; the store confirms it with SignuDoc. The signed PDF names the booking, customer, item and total; the certificate is a separate file naming the signer; only signed-in staff can download them.
- An agreement the owner emails is signed from SignuDoc's own invitation email and SignuDoc's webhook alone marks it signed, with one owner email. With the webhook switched off in SignuDoc, the order stays sent until Check status records the signature.
- A decline in SignuDoc's page shows the reason and emails the owners; an expired agreement signed after an extension is recorded; the worker voids the agreement of a canceled booking at SignuDoc; editing a signed booking marks it out of date and allows an updated one.
- Guest limits: wrong keys and another booking's key are refused, a guest cannot restart an agreement the owner canceled, the switch turned off gives no signing handle, and a framed store emails instead.
- Forged, stale, replayed and unrelated webhooks change nothing; refused ones are logged. The agreement PDF is byte-for-byte the same on every build, so a retried send gets the first envelope back.

- Signed quotes: a draft sent as a quote and signed from SignuDoc's email is reserved; the customer gets one Booking confirmed email and, from the real worker, one Stripe payment link for exactly the signed total; the owners are told; the signed PDF reads as a quote with its validity. The same acceptance arriving twice changes nothing.
- Quotes that cannot be booked as signed are recorded, not reserved, and the owner's email gives the reason: the draft was edited, tax changed, the item was booked by someone else (named), a one-use coupon was spent, the booking was canceled. A draft with out-of-date prices is refused.
- The store reserving, canceling or replacing while a quote is out; a signature whose webhook was missed, recorded when the store tries to cancel or replace the quote; an earlier signed quote still downloadable; declined and expired quotes; a store without card payments.
- Stripe refusing the payment link: the booking stays reserved, the worker waits between tries, a later try succeeds, and after five the owner is told. A booking canceled first gets no link.
- With five of these safeguards removed on purpose (edited draft, changed price, canceled booking, missed webhook, wait between tries), the matching checks failed.

SignuDoc's email stayed on disk; nothing was sent. Real email delivery, a public SignuDoc host, a store on a custom domain in a real browser, and legal review of agreement terms were not tested.

## Contracts

contract-test.py passed 33 checks (it runs in verify.sh), reading the text back out of the PDFs with pdftotext. 13 of the agreement-qa.sh checks cover contracts in a real browser (Chromium) and a real SignuDoc:

- In the browser: writing a contract with headings, bold, lists, alignment, booking details, a merged table and a page break; pasting from a word processor; previewing before saving; saving with Ctrl+S; opening it again unchanged. Text typed over someone else's newer version stays on screen and overwrites nothing.
- Leaving: repeated Escape and the browser's Back button ask first and keep the text; nobody can leave during a save, and a save that is lost leaves the text unsaved.
- Signing: a contract written in the editor is sent, signed in SignuDoc's page and downloaded with the booking filled in. Deleting the contract afterwards leaves the signed document as it was, and a new delivery address marks it out of date.
- Printing: contracts replace the plain terms only where they are in use, in the order of the list; a missing address or phone prints as a line and is reported; pasted spaces print as spaces; a quote for paper names its date. Contracts that would not fit in one document together are refused when saved.
- Limits and access: bad, oversized, nested and unknown content is refused or dropped; four saves at once leave one winner; only the owner changes contracts, managers can print them, and other staff, other stores and the public store get nothing.

Not tested: Safari, Firefox and real phones (phone-size screenshots only), and a legal review of the ready-made contracts.

## Recovery and publishing on this release

In the built-in browser an isolated business login requested recovery and verified its mailbox. The test platform operator signed in, reviewed the case, recorded a simulated callback reference and confirmed with fresh MFA. The claimant opened the independent completion link. A wrong handoff code was rejected. The correct code allowed a new password and authenticator. Eight new codes were displayed. The previous password failed and the replacement credentials worked.

A separate disposable store on port 3188 rejected a mismatched confirmation. After correct confirmation the UI showed seven of seven steps complete. The guest store displayed the saved headline and tripod. A local guest added it to the cart and received booking request number 1. Take offline returned the store page to HTTP 404.

The service tests also verified cancellation, denial, non-operator rejection, incomplete verification, replay refusal, old session and code invalidation, incomplete and stale publication rejection, draft isolation, updates to the live design and anonymous booking. The local installation on port 3177 passed a backup and restore rehearsal, two migration passes, workspace, configuration and preference comparisons, health checks and the recovery-page check.

## Remaining boundaries

No live external mailbox, independent customer identity, telephone carrier, public hosting, real Stripe or external DNS was involved. The callback and mailbox were simulated. A support professional remains responsible for the independent evidence check. No existing business was published or taken offline. No payment was made.
