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

Every suite ran on the production build under RELAY_RUNTIME=1 with PostgreSQL 16, in one database, one after another. Stripe (stripe-mock), Resend, S3, DNS and the certificate authority were stand-ins on this computer. SignuDoc and Caddy were real.

| Suite | Result |
| --- | --- |
| verify.sh | Passed: 47 setup, delivery and cancellation checks, 54 for items and returns, 174 for photos and files, 135 for crews, route and distance, 62 for customer value and sales tax, 31 for all of it together, 37 for the shared groundwork, 33 for contracts, and the suites without a count. |
| payments-qa.sh | Passed: 87 payment, 13 email delivery and 102 customer email checks. |
| agreement-qa.sh | Passed: 95 checks. |
| domains-qa.sh | Passed: 121 checks, and 14 with Caddy in front of Relay's own address too. |
| files-qa.sh | Passed: 45 checks. |

verify.sh covers enrollment expiry, single-use recovery, credential rollback, changed session identifiers, invalidated peer sessions, role checks, private support tickets, invalid origins, frame restrictions, expired plans, pending invitations, product ceilings, trial restoration, private storefront access, billing provider callbacks and duplicate delivery. The scoped role is refused the rows of other stores in 31 tables, seven internal tables entirely, and the secret of a connection. The script also runs 13 pricing assertions and a rollback-only read/write comparison across every workspace in the test database.

Rules that run without a server:

- figures-test.mjs: 6,000 made-up orders (60,000 with ORDERS=60000) with discounts, items without tax, part payments, refunds, failed refunds, kept deposits, missing pieces and cancellations. The parts equal the total and the money paid to the cent on each, and the lines, groups and rows of the sales tax report equal the orders, by rental date and by payment date. Worked examples cover a period that stays as filed when a booking is canceled later, three guest records with one email, a rain check that counts once, periods across years and leap days, three-decimal rates and reading CSV files.
- delivery-rules-test.mjs: the order of a day's stops (along a road, without known places, promised times before distance, no collection before the rental ends, pieces that have to come back first, an order chosen by hand and when it lapses), splitting a day, distances in several countries, postal codes inside addresses, every branch of the price, and the texts and links of the run. A day of 150 stops, a split of 100 stops between 6 crews and a store with 5,000 orders have to stay within a time limit.
- domains-rules-test.mjs: which names are accepted, the domain a name belongs to, every state a domain can be in and the words for it, when to look again, that three bad looks in a row are needed before a working address counts as broken, and that Relay never opens an address inside its own network because a stranger's DNS record says so.
- checkout-rules-test.mjs: rules for checkout questions, quote requests and jobs a day, which no screen uses yet. Every refusal and its words, prices that a visitor cannot set, charges that never double, the edges of "too close together", and 20,000 orders in under 200 ms.
- Rules were broken on purpose, one at a time: 22 of the figures and rates, 20 of the checkout rules, 20 of the stops, prices and crews. Those that first slipped through got tests of their own, and now every one is caught.

## Payments and email

bash payments-qa.sh runs three suites. The 102 customer email checks are described under Emails to customers.

payments-test.py, 87 checks, drives /pay, /hooks, /business and /plans-hook against Stripe's official stripe-mock, which rejects any request that does not match Stripe's API for the version the Stripe library pins. stripe-proxy.py supplies the documented states stripe-mock cannot hold, such as a completed Checkout Session, a lapsed hold or a refusal to cancel one. Webhook events wrap stripe-mock's sample objects and are signed as Stripe documents. The suite covers:

- Connect onboarding
- Online payment and its webhook, duplicate and forged deliveries, and events from another account
- Refunds that succeed, are pending or require action, and that fail later
- Deposit hold, capture, release and lapse
- Kept deposits on an order with a discount and tax, and editing that order afterwards
- Recovering a payment whose webhook never came, expiring finished or open links, and a fresh link for a shopper
- Subscription checkout, billing portal and billing webhooks
- The store's own day on card payments, kept deposits, refunds and failed refunds, in a time zone whose day differs from the server's

email-test.py, 13 checks, runs the real worker against a local Resend stand-in with every other outside connection blocked. It covers:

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

A made-up bounce-house business was also run through a busy weekend in Chromium: setup, bookings from a phone, signing, card deposits, overlapping bookings, a phone order, a signed quote, the crew's delivery run and a storm cancellation. Stripe's own checkout page was replaced by a stand-in page and a signed webhook.

## Photos and files

files-test.py, in verify.sh, passed 174 checks against the running app:

- A photo with a GPS position and lying on its side comes back upright, at most 1600 pixels (800 for the small copy) and without what the phone wrote into it. A see-through logo stays see-through, a WebP logo works.
- An SVG, a GIF, a page named .jpg, half a photo, an 81-megapixel picture, a file over 10 MB with and without a stated size, and a PDF as an item photo are refused with a reason, and leave nothing behind.
- Every role with every kind of file for adding, opening, changing and removing. Another store, another site and an outdated workspace are refused.
- Item photos are public only while the item is on a store that is open to the public, and with accounts set to Browse only for signed-in customers. Files of orders are private: a visitor, another customer, a switched-off login and the customer of a draft get the same 404 as for a file that does not exist.
- PDFs are only ever saved, under their own name, also with accents and quotes in it.
- An item takes eight photos, each once, only its own store's and only item photos. A page that was open before the update still saves its one photo and cannot undo the move.
- The worker moved old JPEG, WebP and PNG photos once. The rest of the store's records and its revision were the same before and after. An unreadable photo stayed as it was.
- Unused photos and logos went after two days; used ones, the draft's logo and photos that variations share stayed. With 20,000 photos on 2,500 items in one store this takes about half a second.
- A photo of an order that is sent again after its answer got lost is there once, also when three copies arrive at the same time, and its name opens nothing to anyone else.
- Photos sent as an answer to a checkout question: refused without such a question, on a closed or unpublished store and as a PDF; the 21st in five minutes refused; invisible to everyone until they belong to a booking.
- Certificates, the 40 files of an order also when four arrive at once, the plan's storage, erasing a customer, removing an order and deleting a business.

files-qa.sh passed 45 checks with files in an S3 stand-in. Both sizes go there and none of the bytes into the database. While S3 answers with an error, cuts the connection or takes only the large copy, adding is refused with a reason, no row stays, and what S3 did take is deleted later. A photo refused after S3 had it is deleted, old photos wait in place while S3 is down, and a file a row still points to is never deleted. A business is deleted while S3 is down, and its files go once it is back. A photo that arrives twice at once is there once, and only the second copy is deleted from S3.

In Chromium at 1360, 390 and 320 pixels, 125 steps:

- Item form: three photos at once, one of them 42 MB and 48 megapixels, were ready in about two seconds; order changed by buttons, keyboard and dragging; saving waits for a slow upload and says why; a failed one is tried again. An older item's photo moves when it is pressed or another is added, stays when there is no connection, and is never dropped by saving. A Clerk and a Viewer see the photos and no buttons.
- Store page: nothing moved on the page while slow pictures arrived (layout shift 0); arrows, arrow keys, swiping, the large view and Escape; a missing picture is left out and not counted; the List layout; another variation starts at its cover.
- Order: a certificate that ends too early; a file ticked for the customer; 12 files on a phone; a 9 MB PDF over a line of 1 megabit in 73 seconds; a PDF saved under its name; a printed run without Photos buttons.
- Crew on a phone: a photo taken with the network cut, the dialog closed, "1 not sent" on the run, sent after reconnecting and seen by the office; a damage photo while counting back does not save the count.
- The photo question for checkout was tested on a page made for the test, as no page asks it yet.

## Crews, the day's run and the price by distance

delivery-test.py, in verify.sh, passed 135 checks:

- Stores that never had these settings; crews through renames, doubles and removals; another store's crews and orders.
- What the public store, a signed-in customer, a store closed to guests and the preview are told: never the start or the crews.
- Prices by distance, by area and flat, a price that changed since the customer saw it, too far, unknown, an address in another place, coupons, a store that moved to another country, a price taken away while a customer books, the owner's email and the limit of 60 distance questions.
- Each role on each new action. A sign-in tied to one crew cannot reach other crews' orders, stops or customers, before and after the owner changes the tie.
- Two crews and the office saving at the same time, an agreement that stays valid when a stop changes crew, a suspended store and a store whose trial is over.
- Eleven rules on the server were broken on purpose. One was not caught at first and has a check of its own now.

In Chromium, a made-up party rental business in St. Petersburg with 14 stops on one day and two vans:

- On a phone, the owner added two crews, split the day, moved one stop, saved, changed a run by keyboard and went back to the suggested order. The driver of Van 2 saw only that van's stops, marked deliveries while the office was saving, was asked to look again at an order the office had changed, and counted a collection back in.
- With three crews at 320 and 1360 pixels: late stops, pieces that another crew collects, a stop without an address, a postal code nobody knows, stops without a crew. The printed run has a page for each crew and no buttons.
- The store's checkout: the price while it is checked, found, too far, unknown, and with the network cut. The total on the page equaled the booking that was made.
- Staff: the order form with the price filled in, a fee typed over it, an unknown code and a failed check; the packing slip, the printed invoice and the exported orders; inviting someone for one crew; removing a crew; what a Viewer and a Clerk can press.
- A second person tried to break it: a house number typed first, double taps on a slow network, settings refused because somebody else saved, two crews with one name, an order canceled while the split was open, a stop moved while a new order came in, a driver whose answer got lost, the split by keyboard only, an expired trial and a suspended store.
- With 5,000 orders in the store, opening the run took 2.1 seconds, the split dialog and the change of order 0.2 seconds. The planner takes about 12 ms for 14 stops, 20 ms for 20, 160 ms for 40 and under a second for 150 on the test machine.

The estimate of a distance was compared once with the roads on 3,186 random trips of 1.5 to 40 miles in five countries: half were within 1.8 miles and one in ten was more than 6.2 miles off.

## Customer value and sales tax

money-test.py, in verify.sh, passed 62 checks:

- Tax rates with three decimals from Settings, the setup page and a customer, and refused rates.
- Delivery left out of tax for orders, drafts, quotes, customers with their own rate and new invoices, and taxed when the line has another name. A changed setting leaves bookings alone until they are saved.
- A visitor pays exactly what the cart shows and cannot choose the tax.
- Payments, refunds, a rain check, a cancellation and a lapsed request carry the store's day, in a time zone whose day differs from the server's.
- An exported list goes back in. Three records of one person count as one, and are erased together or not at all, with every report the same before and after. An archived booking does not stop that. A new customer who gets a deleted record's number is never taken for the removed one.
- A booking that got smaller after it was paid, refunded by the amount Relay names and then changed.
- What Crew and Clerk may not see or do.

Old bookings: a store with 160 bookings and 23 documents was made with the version before. The new version opened the same database: every booking and document came to the same total and tax, before and after "Do not charge it" was chosen. 40 open deliveries could be paid to their old total and not a cent more. The old and the new arithmetic gave the same total, tax and amount due on 60,000 made-up orders. Places where the store's day or the delivery answer is set were broken on purpose, and checks failed for each.

In Chromium at 1360, 390 and 320 pixels: customer list, sorting, a customer with several records, all of the Sales tax report, New and repeat customers, Customer performance and Settings. The customer export and twelve sales tax files were read back and equal the screen in all six ways to count and group. On a phone, the cart's total equaled the booking that was made with delivery taxed, not taxed and with a coupon, and in 48 combinations of own tax rate, own discount, delivery taxed or not, security deposit and coupon. With 5,000 bookings and 3,000 customers, on a processor slowed down four times, the Customers page opens in 0.8 seconds, sorting takes 0.1, and each change of the Sales tax report 0.2 to 0.4. On a slow connection three taps on Save save once, and when the connection drops, Relay says so and keeps what was typed.

## Store domains

domains-qa.sh runs the app behind a real Caddy with the Caddyfile of this folder. Only its ports and certificate authority are changed for the test. A DNS server answers from a file. It passed 121 checks, and 14 more with Caddy also in front of Relay's own address, as on a server:

- Before: a store without a domain works as ever; wrong names are refused with a reason; each record's state step by step; an old AAAA record and Cloudflare's proxy are named.
- Live: Caddy makes a certificate for a proven address and for no other; the store opens there over https without a frame, shows its photos, takes a booking, sets its cookies for that address alone; paying leads back to the address the customer came from; the staff app, its sign-in and staff requests are refused there; a request from another website is refused. An item's photo opens there, a distance is answered and a customer's photo is taken, and that photo is refused from another website.
- After: three bad looks, one email, links back to Relay's address and on again; Starter; a store that is offline; www and the bare domain; another store that proves it owns the same domain, and the email to the one that loses it; a domain from the version before; the command for the operator. A business that is deleted leaves no address behind.
- Two at once: the same address sent twice, two windows of which one removes what the other just added, two stores that prove one name in the same moment (twelve times), and one that waits for its turn without holding a row.
- Honest words: a store that is not published, offline or past its trial is not told that its store is at the address.
- Speed: with 5,000 orders, the certificate question, Relay's own check, the store page, the card and a look each answer in under 0.3 seconds.
- Nothing changes for others: status and headers of 28 addresses, each with GET, HEAD and POST and under two host names, were compared with the build before. The only differences are the case of one header name and the missing iframe on /store?shop=.

In Chromium at 1360, 390 and 320 pixels: every state of the card, the store and its policies on its own address over https, the page for an address without a store, and the Storefront tab; the card with the keyboard alone; an answer that gets lost and is sent again, two windows, switching to another business in a second window, the back button, the longest name DNS allows at 320 pixels, and a booking from cart to the payment button on a store's own address, where the browser asked no other host. Caddy's test certificates start in the very second they are made, so the suite tries once more when the clock is a moment behind.

## Rental agreements

bash agreement-qa.sh passed 95 checks against a real SignuDoc 0.9.9 running locally, with Stripe's stripe-mock for payment links, set up from scratch through its own endpoints, with no stand-ins:

- A guest books through the real storefront and signs with the store's own Sign the rental agreement button inside the store page; the store confirms it with SignuDoc. The signed PDF names the booking, customer, item and total; the certificate is a separate file naming the signer; only signed-in staff can download them.
- An agreement the owner emails is signed from SignuDoc's own invitation email and SignuDoc's webhook alone marks it signed, with one owner email. With the webhook switched off in SignuDoc, the order stays sent until Check status records the signature.
- A decline in SignuDoc's page shows the reason and emails the owners; an expired agreement signed after an extension is recorded; the worker voids the agreement of a canceled booking at SignuDoc; editing a signed booking marks it out of date and allows an updated one.
- Guest limits: wrong keys and another booking's key are refused, a guest cannot restart an agreement the owner canceled, the switch turned off gives no signing handle, and a framed store emails instead. So does a store on its own address, and another website cannot start an agreement.
- Forged, stale, replayed and unrelated webhooks change nothing; refused ones are logged. The agreement PDF is byte-for-byte the same on every build, so a retried send gets the first envelope back.
- Signed quotes: a draft sent as a quote and signed from SignuDoc's email is reserved; the customer gets one Booking confirmed email and, from the real worker, one Stripe payment link for exactly the signed total; the owners are told; the signed PDF reads as a quote with its validity. The same acceptance arriving twice changes nothing.
- Quotes that cannot be booked as signed are recorded, not reserved, and the owner's email gives the reason: the draft was edited, tax changed, the item was booked by someone else (named), a one-use coupon was spent, the booking was canceled. A draft with out-of-date prices is refused.
- The store reserving, canceling or replacing while a quote is out; a signature whose webhook was missed, recorded when the store tries to cancel or replace the quote; an earlier signed quote still downloadable; declined and expired quotes; a store without card payments.
- Stripe refusing the payment link: the booking stays reserved, the worker waits between tries, a later try succeeds, and after five the owner is told. A booking canceled first gets no link.
- With five of these safeguards removed on purpose (edited draft, changed price, canceled booking, missed webhook, wait between tries), the matching checks failed.

SignuDoc's email stayed on disk; nothing was sent. A public SignuDoc host and a legal review of the agreement terms were not tested.

## Contracts

contract-test.py passed 33 checks (it runs in verify.sh), reading the text back out of the PDFs with pdftotext. 13 of the agreement-qa.sh checks cover contracts in a real browser (Chromium) and a real SignuDoc:

- In the browser: writing a contract with headings, bold, lists, alignment, booking details, a merged table and a page break; pasting from a word processor; previewing before saving; saving with Ctrl+S; opening it again unchanged. Text typed over someone else's newer version stays on screen and overwrites nothing.
- Leaving: repeated Escape and the browser's Back button ask first and keep the text; nobody can leave during a save, and a save that is lost leaves the text unsaved.
- Signing: a contract written in the editor is sent, signed in SignuDoc's page and downloaded with the booking filled in. Deleting the contract afterwards leaves the signed document as it was, and a new delivery address marks it out of date.
- Printing: contracts replace the plain terms only where they are in use, in the order of the list; a missing address or phone prints as a line and is reported; pasted spaces print as spaces; a quote for paper names its date. Contracts that would not fit in one document together are refused when saved.
- Limits and access: bad, oversized, nested and unknown content is refused or dropped; four saves at once leave one winner; only the owner changes contracts, managers can print them, and other staff, other stores and the public store get nothing.

Not tested: a legal review of the ready-made contracts.

## Everything together

together-test.py, 31 checks in verify.sh, runs one business that uses it all:

- An item with photos, booked by a customer with a delivery priced by distance and left out of sales tax, for exactly the price the page showed.
- Two crews, of which only the one that has the order sees it, its photos and its permit, may add to it, and loses all of that when the order goes to the other crew.
- The photo that the office ticks for the customer, a count with a damage photo, and the sales tax report by postal code.
- A person with two records, whose export has the files of both, and who takes the files of both along when anonymized, and nobody else's.

With four rules broken on purpose in one build (a crew's reach, the export of one record only, a second way of writing amounts, a PDF kept as a photo) seven of the 31 checks fail.

In Chromium the combined app was walked through at 1360, 390 and 320 pixels as the owner, as the driver of one van on a phone and as a customer on a phone: settings for tax, distance and crews saved in one go; an item with three photos; a booking with a 22 mile delivery; the order with its crews, a certificate that ends too early and a file for the customer; splitting the day; the driver's own stops, a setup photo, two chairs short with a damage photo; the customer list, a person with three records and the sales tax report. No page scrolled sideways. The main browser runs of the photos, delivery and money parts were repeated on the combined code; those of the store domains were not. axe finds nothing new. It still names two older things: the search and account buttons at computer size, and small bars and buttons in the Overview's schedule on a phone.

Found and fixed by it: an order listed each item twice; the item form showed the cover twice and had its photos far below; amounts were written as $49 on a page and $49.00 in the message next to it; My bookings, the packing slip and documents wrote dates as 2026-12-27; a PDF was called a setup photo; and a closed "Stripe payments" box was printed on invoices.

## Upgrade and groundwork

| Check | Observed result |
| --- | --- |
| New tables on an empty database | The SQL files applied twice without an error. |
| Upgrade | A database made with the SQL of a15d017 and filled, once with samples and once by that version's own regression run, was upgraded twice. All 41 tables and documents kept their contents. A deliberately broken upgrade made the test fail. A domain from the version before becomes a proven one, once, and roles from before have no crew. |
| Previous version on the new tables | Its own verify.sh, payments-qa.sh and agreement-qa.sh passed on the database upgraded with the groundwork. |
| Nothing visible changed | The groundwork and the build before it ran side by side on copies of one database. 494 GET replies for Owner, Manager, Clerk, Crew, Viewer and a guest were the same. The same bookings, payments, status changes, counts and refusals gave the same replies, emails, history and stored records. The only differences were the intended ones after erasing a customer. |
| Upgrade while in use | The previous version kept serving three stores under constant load while the SQL files were applied twice. All files went through, 6 of about 1,000 requests were refused with "Try again", and every order that was accepted was there afterwards. The previous version's own SQL files cause the same few refusals. |
| Worker | The previous and the new worker made the same emails and left the same records on copies of one database with every kind of reminder due and with old and new emails waiting. One store with a broken time zone did not keep the next store from its turn, and the run ended with exit code 1. |
| Limits | 250 requests from one address passed and the next was refused, while another address and another store still got in. A made-up address in front of the real one changed nothing. Sign-in and sign-up stayed at 12 for each email from changing addresses. |
| Erasing | Three records with one email in different capitals were refused while one booking was open, and then erased together. A search of eight tables found no name, email, phone or street of theirs. An old payment link answered 404. |
| Store pages | The replies hold neither the store's starting address nor its crews or its daily limit, also with accounts set to Browse. |
| Connections | Owner and Manager can open it, other roles get 403 and visitors 401. With temporary test cards: owner-only actions, a refused foreign origin, rollback on a fault, one email for one problem, and the limit of 12 tries. |
| S3 that hangs | A request gave up after 20 seconds in all, where the previous version was still waiting after 30. Deleting a business returned after nine seconds and kept the file names. |

## Recovery and publishing on this release

In the built-in browser an isolated business login requested recovery and verified its mailbox. The test platform operator signed in, reviewed the case, recorded a simulated callback reference and confirmed with fresh MFA. The claimant opened the independent completion link. A wrong handoff code was rejected. The correct code allowed a new password and authenticator. Eight new codes were displayed. The previous password failed and the replacement credentials worked.

A separate disposable store on port 3188 rejected a mismatched confirmation. After correct confirmation the UI showed seven of seven steps complete. The guest store displayed the saved headline and tripod. A local guest added it to the cart and received booking request number 1. Take offline returned the store page to HTTP 404.

The service tests also verified cancellation, denial, non-operator rejection, incomplete verification, replay refusal, old session and code invalidation, incomplete and stale publication rejection, draft isolation, updates to the live design and anonymous booking. The local installation on port 3177 passed a backup and restore rehearsal, two migration passes, workspace, configuration and preference comparisons, health checks and the recovery-page check.

## Remaining boundaries

No live external mailbox, independent customer identity, telephone carrier, public hosting or external DNS was involved, and no real account at Stripe, Resend or any other service. The callback and mailbox were simulated. A support professional remains responsible for the independent evidence check. No existing business was published or taken offline. No payment was made.

Not tested:

- Real iPhones and Android phones and their cameras, Safari and Firefox, a screen reader, and a printer. Prints were saved as PDF.
- A real S3 bucket with versioning and a lifecycle rule.
- A real certificate from Let's Encrypt, a real domain at a real DNS company, Railway, a real proxy or CDN in front of Relay, and reCAPTCHA on a store's address.
- The upgrade of a hosted database, going back to the release before after photos were moved (what README.md says about it follows from the code), and the desktop app on macOS for this version.
- Google Maps itself (the links were checked, not opened), real drives and traffic, and postal codes against addresses of real customers.
- Spreadsheet programs themselves (the files were read by a script), and whether the way the sales tax report counts fits a certain state's form.
