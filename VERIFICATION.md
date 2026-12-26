# Relay Access verification

## Local installation

The service is bound to 127.0.0.1 on port 3177. The database and worker health checks passed. PostgreSQL showed the application connected as relay_desktop. The migration ran twice on a restored copy before installation. The original workspace data, configuration and preferences matched after the local upgrade. The pre-upgrade backup is stored separately under ~/Library/Application Support/Relay/backups-pg.

## Previous onboarding checks in the built-in browser

All account interactions ran on isolated loopback fixtures. No real emails were sent. Only temporary stores on the test server were published.

| Workflow                        | Observed result                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Signup and owner verification   | The disposable inbox link opened password creation. The new owner landed directly in Setup on a Growth trial.                                                                                                                                                                                                                                                                                                            |
| Profile, checkout and inventory | Progress advanced after saving the business, operating days, pickup settings and three lighting kits at $45 per day.                                                                                                                                                                                                                                                                                                     |
| Payments                        | Offline selection, undo and reselection updated progress. A local Connect fixture returned charges and payouts enabled. Two workspaces showed separate connected and disconnected states.                                                                                                                                                                                                                                |
| Draft and preview               | Custom heading appeared in owner preview. The public store displayed Store offline.                                                                                                                                                                                                                                                                                                                                      |
| Rental test                     | The one-day rehearsal returned $45 and confirmed no inventory was reserved.                                                                                                                                                                                                                                                                                                                                              |
| Launch review                   | Empty setup listed six missing items. Completed setup passed while remaining private at six of seven steps. A confirmed settings save invalidated the rehearsal. Repeating the test restored readiness.                                                                                                                                                                                                                  |
| Additional business             | A duplicate URL was rejected. A unique URL opened a separate trial with zero products, orders and completed steps. Switching back preserved the original business.                                                                                                                                                                                                                                                       |
| Staff access                    | A canceled invitation was rejected. A replacement created a Viewer. Direct subscription navigation showed only permitted security and support areas.                                                                                                                                                                                                                                                                     |
| MFA and recovery                | Confirmed authenticator enrollment, eight unique codes, dismissal, missing-code rejection, normal authenticator login, one-time login, replay rejection, replacement and old-set rejection. Confirmed password change, reset with second-factor enforcement, revocation action and MFA deactivation. Repeated enrollment on the final build and verified the rotated session survived reload without redisplaying codes. |
| Credential forms                | Switching modes cleared password and verification fields.                                                                                                                                                                                                                                                                                                                                                                |
| Local subscriptions             | Starter, Pro, payment failure, grace, Growth recovery, cancellation and restoration worked. Canceled access failed readiness.                                                                                                                                                                                                                                                                                            |

## Automated regression

Every suite ran on a production build of this version under RELAY_RUNTIME=1 with PostgreSQL 16 and Node 22, in seven sandboxes with a new database each, on December 26, 2026 (UTC). verify.sh ran in three parts at the same time and visitors-qa.sh in two. Stripe (stripe-mock, and a stand-in of its own in outage-qa.sh), Google's check against robots, Resend, DNS, Twilio, QuickBooks, S3 and the certificate authority were stand-ins on this computer. SignuDoc, Caddy and Umami 3.5.1 were real. No account at any of these companies was used.

| Suite            | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| verify.sh        | Passed: 1,520 lines of PASS. 101 setup, delivery and cancellation checks, 81 for items, returns, the crew and lists, 91 for hand-over, return, charges and shortages, 180 for photos and files, 187 for crews, route and distance, 134 for customer value and sales tax, 18 for working at the desk, 47 for signing up and signing in, 272 for checkout, 82 for what an email address tells a stranger, 40 for the store's own words, 59 for all of it together, 79 for the test business, 51 for the shared groundwork, 34 for contracts, and the suites without a count. |
| payments-qa.sh   | Passed: 707 checks. 192 payment, 84 for the emails around a payment, 28 email delivery, 136 customer email and 267 news checks.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| square-qa.sh     | Passed: 411 checks. 106 for the card "Card payments" and its key, 133 for money on good and bad days, 129 for the rules one by one, and 43 in a browser, from pasting the key to a refund.                                                                                                                                                                                                                                                                                                                                                                                 |
| agreement-qa.sh  | Passed: 445 checks. 120 with a real SignuDoc, and 325 of what staff and customers find in the pages, in Chromium.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| domains-qa.sh    | Passed: 142 checks. 128, and 14 with Caddy in front of Relay's own address too.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| files-qa.sh      | Passed: 48 checks, in 36 lines of PASS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| texts-qa.sh      | Passed: 247 checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| quickbooks-qa.sh | Passed: 339 checks, and the crash test with 120 stores.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| outage-qa.sh     | Passed: 71 checks, in about four minutes. The stand-ins for Stripe, Google, Resend and the bucket for backups answer late, lose answers or refuse, and PostgreSQL ends its connections.                                                                                                                                                                                                                                                                                                                                                                                    |
| visitors-qa.sh   | Passed: 137 checks. 70 against the stand-in and 67 against Umami 3.5.1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

These are the numbers of the last run, with all suites on the same version. Every script ended with exit code 0 and no failed check. The timings, the longer runs and the browser runs under each part below were made on that part before the parts were combined, unless it says otherwise.

verify.sh covers enrollment expiry, single-use recovery, credential rollback, changed session identifiers, invalidated peer sessions, role checks, private support tickets, invalid origins, frame restrictions, expired plans, pending invitations, product ceilings, trial restoration, private storefront access, billing provider callbacks and duplicate delivery. The scoped role is refused the rows of other stores in 32 tables, seven internal tables entirely, and the secret of a connection. The script also runs 18 pricing assertions and a rollback-only read/write comparison across every workspace in the test database, with a new order, task and document that must leave the rows of the others alone.

Rules that run without a server:

- checks-test.mjs, with the test database: settings that cannot be right, the name taken out of RELAY_DOMAIN_TARGET, the codes for a missing and for another RELAY_MFA_KEY, that the card "Card payments" says so before anybody copies a key at Square for nothing, the line in the log about another address, what pg_dump is told for each way to write DATABASE_URL, and that every table and column in the SQL files is in the database.
- operations-rules-test.mjs: when equipment is free, that a late rental keeps it for today and tomorrow, delivery and deposits, how much of a deposit is offered for missing pieces that are partly paid, what each role may do, and the money rules every page shares. The lines of a bill add up to its total, money the store gave back is asked for by nobody but the store, what is due first, and a rain check is never worth a security deposit the store kept.
- life-rules-test.mjs and desk-rules-test.mjs: see [Two walks through real businesses](#two-walks-through-real-businesses).
- orders-test.mjs with the folder orders: see [What an order costs after it is booked](#what-an-order-costs-after-it-is-booked).
- lists-test.mjs and large-test.mjs, with the test database: see [Large stores](#large-stores).
- names-test.mjs, in verify.sh, reads every file of the app and fails when a name is used that nothing defines. A build does not find that, and one such name once broke the order form for whoever pressed "+ Charge". It also fails when an import without its ending fits two files on a disk that ignores capitals, as a Mac's does. Until then five parts of the pages were built from the wrong file there, and the build said so in one line only. On a file system that ignores capitals (ciopfs) pages-test.py passed 23 of its checks before, because the owner's pages did not open, and passes all of them now. On other disks the build is the same as before, byte for byte.
- words-test.mjs and wording-test.mjs: see [The store's own words](#the-stores-own-words).
- figures-test.mjs: what each item was charged after discounts, and 6,000 made-up orders (60,000 with ORDERS=60000) with discounts, items without tax, part payments, refunds, failed refunds, kept deposits, missing pieces and cancellations. The parts equal the total and the money paid to the cent on each, and the lines, groups and rows of the sales tax report equal the orders, by rental date and by payment date. Worked examples cover a period that stays as filed when a booking is canceled later, three guest records with one email, a rain check that counts once, money for a booking that is not confirmed yet, periods across years and leap days, three-decimal rates and reading CSV files.
- delivery-rules-test.mjs: the order of a day's stops (along a road, without known places, promised times before distance, no collection before the rental ends, pieces that have to come back first, an order chosen by hand and when it lapses, a late collection that stays on today's run), splitting a day, the postal code a new order takes from an earlier one, distances in several countries, postal codes inside addresses, every branch of the price, and the texts and links of the run. A day of 150 stops, a split of 100 stops between 6 crews and a store with 5,000 orders have to stay within a time limit.
- crew-rules-test.mjs: what a crew reads about a stop, what stands in its way and the one button it has in each state, when a stop was done in the store's time, and the sum below a count, where twenty feet of garland are one piece. It also fills an order with prices, deposits, card payments and email addresses, and finds none of them in what a crew is sent. The one amount there is what is left to pay at the door.
- board-test.mjs, in verify.sh, for the dispatch board: who has which stop, the line under its heading, the hour, words and pill of a stop, what comes next on the day and only today, what needs a look before anybody opens a stop, and a run whose order is being changed.
- domains-rules-test.mjs: which names are accepted, the domain a name belongs to, every state a domain can be in and the words for it, when to look again, that three bad looks in a row are needed before a working address counts as broken, and that Relay never opens an address inside its own network because a stranger's DNS record says so.
- checkout-rules-test.mjs: rules for checkout questions, quote requests and jobs a day. Every refusal and its words, prices that a visitor cannot set, charges that never double, every reason why a coupon does not hold, the store's clock in another time zone, the edges of "too close together", and 20,000 orders in under 200 ms.
- steps-test.mjs: what each step of a booking holds, what is still wrong in it, which step a refusal of the server belongs to, and that every sum is the server's own to the cent.
- cart-rules-test.mjs: links to a cart that are old, cut off or made up, and whether a store would still take a cart, with the day's limit and in a store that prices each rental first. Nothing is offered for a day that is closed or full.
- steps-test.mjs: the steps of the checkout, and what stands there after sending: a request with and without card payments, one that needs no payment, one that a payment confirms, a quote request, and what the same page says once it is paid, reserved, changed or over. Its sums, how long it is held in the store's own time, and that "reserved" is never said before it is. A store that takes no more cards, and somebody who left the card page before it was known whether they paid.
- due-test.mjs: the page of a payment link in every state of a quote or a booking, with its sums, the amounts a card can pay, the security deposit and the agreement. Whoever comes back from the card page before Relay hears of the payment is not asked to pay again, and hears it when no charge was found.
- card-page-test.mjs: the page with Square's card field in every state, what it asks Square, the colors it gives the field, and what a browser allows on that page. "You were not charged" only stands there while nothing was sent, and whoever may have paid is not offered to pay again. When the connection was lost, it says whether the card has to be typed once more.
- pages-test.py, in Chromium on a phone: a quote from the store is opened by its link and accepted. It asks for the name and then for the tick, reading the rental terms does not set the tick, and afterwards the page and the order both say that the date is reserved.
- payments-test.py: all that the server sends to the page of a payment link, name by name, so that nothing else of the store, an item or the customer gets there unseen. A store that wrote a phone number about reaching it is called from there, as on its store page.
- pages-test.py, in Chromium at 768, 1024, 1181 and 1280 pixels: the lists of items, customers and coupons fit beside the menu with long names in them, their last column is in sight, and no word of a name or a code is broken in two.
- store-rules-test.mjs: see [The list in the store](#the-list-in-the-store).
- text-rules-test.mjs: phone numbers of several countries and which of them Relay texts, how many texts some words take, the fields, what counts as STOP, START and HELP in a reply, when a text may go in the store's time zone, that no reminder asks for money the store gave back, and what the crew's button may do.
- visitors-rules-test.mjs, against a stand-in for Umami: when a day begins in several zones and on the nights the clocks change, which countries ask first, everything a visit sends, who is never counted, one website for a store whatever fails and none for a deleted store, and the numbers of the page.
- books-test.mjs: 8,000 random bookings, priced, changed, extended, charged for later, lowered, paid in parts, refunded, canceled, moved as rain checks, with refunds that fail later. After each event what QuickBooks should hold is compared with Relay's figures to the cent: money in and out, balance, tax and taxed sales. Also run once with 20,000.
- Rules were broken on purpose, one at a time: 22 of the figures and rates, 20 of the checkout rules, 20 of the stops, prices and crews. Those that first slipped through got tests of their own, and now every one is caught.

## Payments and email

bash payments-qa.sh runs five suites. The 136 customer email checks and the 267 news checks are described under Emails to customers.

payments-test.py, 191 checks, drives /pay, /hooks, /business and /plans-hook against Stripe's official stripe-mock, which rejects any request that does not match Stripe's API for the version the Stripe library pins. stripe-proxy.py supplies the documented states stripe-mock cannot hold, such as a completed Checkout Session, a lapsed hold or a refusal to cancel one. Webhook events wrap stripe-mock's sample objects and are signed as Stripe documents. The suite covers:

- Connect onboarding
- Online payment and its webhook, duplicate and forged deliveries, and events from another account
- Refunds that succeed, are pending or require action, that fail later, and older ones that were waiting during the upgrade, also of a kept deposit
- Whether a refund is still owed: the price, the reminders and the button to pay after each answer, and after a refund that failed
- A rain check after a pending refund and after a kept deposit
- Deposit hold, capture with its reason, release and lapse, and keeping a deposit while a payment link is open
- The emailed link for a deposit, which still works after its first card form has ended and until the deposit is there, and which emails name the deposit
- One email with a payment link and not two, and no balance reminder on the day of the booking
- The first payment after an edit, and every automation on a card payment
- Kept deposits on an order with a discount and tax, and editing that order afterwards
- Recovering a payment whose webhook never came, expiring finished or open links, and a fresh link for a shopper
- Two guests with one email address and a code that works once: both can pay, and the store reads it in the email about the money
- Subscription checkout, billing portal and billing webhooks, one that was signed ten minutes ago and the same one twice
- 20 webhooks with a wrong signature, which are one row and one alert a day, next to a real failure, which still counts
- The store's own day on card payments, kept deposits, refunds and failed refunds, in a time zone whose day differs from the server's

paid-mail-test.py, 84 checks, counts and reads every email of each way to book and pay, with the real worker and the clock moved:

- Paid on the page: one email, and the history says why the one about the request was not needed. The payment is noticed by the webhook, also twice, by "Check payment status", by "Expire link" on a link that was paid, by pressing the button again, and by the worker when the webhook got lost
- Whoever closes the tab or the card page, a hold that runs out, and a store without card payments
- Confirmed by the payment, by hand, or not at all because somebody else had the last one
- One of the three emails switched off, two of them, and all
- The invoice of an automation, also when the store changes the booking before the email has left
- What the store does meanwhile: confirm, cancel, change the dates, take cash, send a link of its own, take a code off, or give the booking to another customer
- Resend down in between, and the store's own wording with its preview
- Later payments, refunds, deposits and quotes, which are as before

Of the first 65 of them 38 failed on commit 9641727. By hand, about fifty bookings went another way each, with the clock moved for up to two hours, and every email was read in full. Two workers and the webhook met on the same payment six times: one payment, one email to the customer and one to the owner. In Chromium at 390, 320 and 1360 pixels, with axe and by keyboard: the receipt, the page after the card page, the page for the balance, the Emails page and the email itself.

Known and left as it is:

- When the webhook got lost, the customer's email comes once the card page has ended, about half an hour later.
- A store that switched off "Booking canceled" and cancels a request within its first ten minutes: the customer gets no email at all.
- A store that switched off "Booking confirmed", takes a code off and then records cash before the email about the request has left: the customer reads the new total without the reason.
- When staff give a paid booking to another customer and change nothing else before "Booking confirmed" has left, it goes to the first one.

email-test.py, 28 checks, runs the real worker against a local Resend stand-in with every other outside connection blocked. It covers:

- Message shape and queue bookkeeping
- A failed operator alert not stopping the worker
- /health reporting a rejected sender, emails that keep failing, and an https site without email
- Resend down for hours: no email is given up, the next try is never more than 16 minutes away, /health says so after half an hour, and all leave when it is back. After a week Relay stops
- A reminder whose day is over, which is not sent, a late confirmation, which is, and a password link that ran out, which is forgotten
- The order in which emails leave: one store's confirmations do not wait for another's thirty nor for its sixty reminders, and several go at once while Resend takes a second for each
- Recovery after a fix

With the first payment and email fixes reverted, 25 payment and 8 email checks failed. The later ones are under [When a service does not answer](#when-a-service-does-not-answer).

These suites do not show that real Stripe or Resend accept the account setup, that webhooks reach a public host, or that email is delivered to inboxes. A sandbox run with real test keys is still needed.

## Card payments with Square

square-qa.sh runs four parts against square-stand-in.py, a stand-in for Square written after Square's own description of its API. It refuses fields that Square does not know, keys for one try that are too long or used for something else, holds that are over and refunds beyond what is left. It can answer late, lose an answer before or after the work, say that a payment is not known yet, and send its news early, twice, in the wrong order or with a wrong signature. No real key, card or account was used.

- square-card-test.py, the card "Card payments" under Connections: every wrong thing somebody can paste has its own sentence, such as the Application ID, the secret, a key of Stripe or only the dots. A key that is refused, one of another business, one in another currency, one of an account that cannot take cards yet, and the test key. Several locations, a new key, stop, change over and disconnect. When Square lets a store take cards at last, the owners get one email, and none if they looked themselves. When money is still open, the card lists each order and says which of them wait for the owner. Only the owner sees the card. The key is in no answer and not in the database but for the sealed row. With connections-walk.mjs it is gone through on a phone as well, from the first steps of a new store.
- square-money-test.py, mostly without Square's news: paying, declined cards, eight presses at once, every way in which an answer can be missing, holds that are released, kept in part, run out or are kept in Square at the same moment, refunds that wait, fail or come to light later, a key that ends in the middle, another business, test money, and somebody who tries out stolen cards. After a restored backup that does not know that somebody has paid, the money gets on the order whoever comes first: the customer who pays again, the office that takes the page off or looks how it stands, the worker, or the owner who pastes the key of another business. With a key that Square refuses, the order does not wait and the money comes to light with the next key. Late money ends a page that asks for it once more, also when Square does not answer just then. A payment that Square leaves unfinished, and one of which a part went back in Square before Relay knew of it. A deposit that is released while Square refuses the key is listed as still held, and let go as soon as a key works.
- square-test.py goes through the rules about card money one by one. One page to pay on for each order, whoever presses how often. An amount or a key that somebody makes up is refused. News that cannot be written down is asked for again and counts once. While nine customers wait for a slow Square, a tenth books at the same store at once, and whoever waits for a Square that never answers hears so in less than 25 seconds. What cannot change while a page is open, a deposit is held or an answer is missing: price, status, deposit, the customer and the store. Which role may do what, a plan that is over, a store that is suspended, and one with its own address. The emails for each case, and that none asks for money while nobody knows whether it was paid. Every entry is on the store's own day, tried in a time zone where that is another one than the server's. Then the store changes to Stripe and back with a payment, a deposit, a refund and a page open at each: everything ends where it began, and neither company is asked about what is the other's. The question in README.md before an older release finds what is open, and nothing afterwards. No key, card or word of Square's own is in an answer, an email, the logs or a dump of the database, and no customer of a store with Square reads the name Stripe.
- square-pages-test.py with square-walk.mjs, in Chromium with the owner at a computer and the customer on a phone: the owner pastes a key and presses one button, a customer books and pays the booking deposit, the office asks for a security deposit, keeps $15 of it and gives $20 of the payment back. Before that three cards that do not work, "Not now" and the phone's own Back. The bank asks whether it is them, says no, or never answers. An answer that gets lost: the page says that nobody knows yet and offers nothing to pay with, and finds out by itself, also if they go back to their booking before that. A line that is dead for one press, and for longer. A store that stops taking cards while somebody wants to pay, and the card page of another booking in the same tab. Square's field that does not load. The page to pay on with letters of twice the size on a small phone. The store that only tries it out. The browser gets the field from the stand-in under Square's own address, so what the page may load is held to the real rules, and it cannot be opened inside another page.

In verify.sh: square-rules-test.mjs has the signature with Square's own example, what each answer of Square means and what a pasted text is. orders-test.mjs lives through each of its random stores three times: with Stripe, with Square, and with a store that changes from one to the other. books-test.mjs and the crash test of quickbooks-qa.sh pay every second booking at Square: a card is a card there, and test money never gets into the books. upgrade-test.sh checks that a store that took cards with Stripe before still does after the upgrade.

Eight rules were taken out of the app, all in one build. square-test.py failed for each of them and nowhere else, and square-pages-test.py for the last one: a suspended store takes no payment, the limit for cards that do not work, no email that asks for money while nobody knows, news that is asked for again, the store's own day, a page that ends when a refund fails, nothing about the customer in what the page is told, and that the page cannot be framed.

Faults that came to light in these checks, all fixed, each with a check that fails without the fix:

- Test money of Square was left out of QuickBooks row by row, but was still in what counts as paid there, and would have been sent as an earlier payment.
- "Check payment status" said that the customer had not paid yet, although Square had the money and only its answer had got lost.
- In the minute in which Square starts to refuse the key, "Expire link" only said "Try again in a few minutes". For test money it then asked the owner to look for a payment that nobody made.
- After a restored backup, "Expire link" took a page off its order without asking Square whether somebody had paid there, and nobody looked for that money later.
- When money came to light on an earlier page, the open page after it could still be paid for the whole amount.
- "Release deposit" with a key that Square refuses took the deposit off the order, and nothing let go of it once a new key worked.
- A payment that Square leaves approved but unfinished held up its order for a week. One of which a part had gone back in Square already was not found, if Square lowers its amount as its guide says.
- Relay finished a payment that Square had left unfinished, also when the store had taken its page off the order and the customer had paid in another way since. That charged them twice.
- Whoever went back from the card page before Square had answered was offered to pay once more on their booking. A second page was refused, but nothing said why.
- "Request received" kept its button to pay after the store had stopped taking cards, and every press on it failed.
- The card page of another booking, opened in the same tab, came back to the own booking and said that this one was paid.
- On a server without RELAY_MFA_KEY, pasting a key ended in "Operation failed. Try again."
- A card page, or a link to pay with, opened on the address of another store on the same Relay, so the money of somebody who trusts that address could go to the wrong business.
- Square's test key took the place of real cards at Stripe: the store went on as if it were paid, and no money moved.
- When somebody took Relay's address off at Square, or Relay moved to another one, Square's news never came again. The worker found what they would have told, but up to an hour later.
- News of any size were read before their signature was checked, from every service.
- Found by one of 300 other random stores: a refund is given up on, as Square does not answer. The store gives that money back in cash and refunds a part of the rest to the card, and then Square turns out to have made the first refund after all. The order offered more to give back by hand than it had, $200 of $70 in the check. The same code did this with Stripe before.

Not tried, as it needs a real Square account: whether a pasted key shows its application and no end, whether a new key of another application of the same business can finish the holds of the first, how a real bank answers when only a part of a hold is kept or a second refund comes during the first, the fields for the card and the bank's question themselves, and Square's news to a store's address. README.md says what to do before the first real customer: one small real payment, a deposit of which a part is kept, and a refund in two parts.

## Emails to customers

emails-test.py runs the real server and worker against the Resend stand-in, which also signs the delivery reports as Resend documents. It passed 136 checks:

- The store's name as sender and its address for replies, wording with booking details, the plain and HTML text, tests and previews
- Every reminder once, inside the store's hours and time zone, and none for bookings it no longer fits
- Delivered, bounced and spam reports, also twice, out of order or with a forged signature; no email to an address that bounced; pausing a store's offers after spam reports and the operator allowing them again
- Who may get offers in the United States, Canada and elsewhere, one offer a week, booking emails before offers, and a limit for each store
- Unsubscribing from the page and with the mail program's own button, joining again, and staff not being able to undo it
- The sign-up form, its coupon and Welcome email, its limits against abuse, the list, its search and its export
- An account opened with somebody else's email address, with and without a verification code, and links in names and addresses
- A reminder of a quote that an owner saved with the old wording
- Emails that waited while the booking was canceled, paid, moved or changed: what is no longer true is not sent and the history says why, the news still goes, and amounts are the ones of now. The email about a return says what is still owed
- What each role and plan may see and change, history without payment links, erasing a customer and closing a store

agreement-test.py checks the reminders for quotes and unsigned agreements with a real SignuDoc: none on the day they are sent, one two days later and one before a quote runs out, none to people who do not want offers, and that the link in the reminder can be signed. Three workers at once make one reminder.

The new pages were used in Chromium at desktop and iPhone size: every button on the Emails page, the editor and its Back button, the history on orders and customers, the card, foot-of-page form and box at checkout, and the unsubscribe page. At 320 pixels wide axe-core found no accessibility problems on them and nothing scrolled sideways. This found that the buttons beside a customer's email history were refused by the server; they work now and have a check.

A database made by the previous version, with an email waiting and one sent, was updated twice in a row and kept both.

news-test.py, 267 checks, covers Book again, Unfinished booking, Announcements, their results and the store's own address, against stand-ins for Resend, with its Domains API, and DNS:

- Nobody who did not agree: past customers, people who only ticked the box for their cart and people staff typed in get neither announcements nor Book again, with the store in the United States, Canada and the United Kingdom. The list of who got an announcement is compared with the list of who signed up. A made-up group in the request is not taken.
- Nobody who left a second ago: people unsubscribe while their email waits in the queue, before their turn came, and with the button of their mail program while the worker is sending.
- Nobody twice: Send pressed twice, two workers at once, an email service that takes an email and does not answer, and the same with the store's address changing in between. When the answer to an offer stays unclear for 23 hours, Relay does not try again and says so in the history. An email that was on its way to a service that failed is not tried again once someone pressed Stop.
- Book again: the same weekday a year later; events that come once, by tag and by note, but not a tag like Memorial Day; items that are taken, hidden or partly free; people who booked, canceled or had an offer this week; regulars; two orders of one person.
- Unfinished booking: nothing stored while it is off or without the tick, nor from another website or a robot, nor in a store that shows its items only after sign-in; the cart is gone after booking, also with another address, after taking the tick away and after a week. One that somebody else keeps with the same address stays. It brings no email any more once a booking with that address is paid or confirmed, and still does after one that nobody paid. Of several carts of one address the newest that is due brings one, and it does not have a name that only a stranger typed. The 41st new cart of a store in an hour is not kept.
- Announcements: groups compared with the same question asked in SQL, sending hours, the day the clocks change, scheduling, stopping, using one again, a coupon that ends, many wrong addresses, offers paused by Relay, an email service that takes no more today, a second window that changed the text, a category that was renamed or items that are gone (nobody gets it instead of everyone), and a store that goes offline.
- Announcements once nothing can be saved any more, for a canceled plan, an ended trial, an overdue payment, more items than the plan takes and a suspended store: the owner reads how far it got, stops it or takes back a planned one, and nothing more goes out after renewing. One that nobody stopped goes on, or is over after a week. Everything else stays refused, also to a manager, a clerk and a viewer. The owner of a suspended store who has another one signs in to that.
- Results: a request that is confirmed later, a booking that changes or is canceled, one after 14 days, one of two offers.
- The store's own address: a domain of another store, of Relay and of another Resend account; no email from a domain whose store has not proved it, also after another store let it go; a full Resend plan; a domain that stops working and comes back; losing the plan; removing it while Resend is down; a domain Resend made but whose answer got lost; a Resend account that refuses everything. A domain that stood in Relay's Resend account before is neither handed to a store nor deleted. The key is in no log and no answer.
- Every read and write of these pages as a visitor, a manager, a clerk, a viewer, a crew member and the owner of another store, and for a suspended store and an ended trial.

The checks with an ended plan use one worker and up to 20 people. By hand it was an announcement to 40 people whose plan ended after the second email, with two workers and three presses on "Stop it" at once: 6 had left, and none after that, also not after renewing.

With 5,000 orders, 3,000 contacts and 20,000 emails in the history, the worker needed 23 to 53 ms for the reminders and 96 to 150 ms for an announcement, besides reading the store. The Emails page takes about 0.05 s.

In Chromium at 390, 320 and 1360 pixels: the box at checkout and the link on another device, also for a store where customers sign in first; writing, scheduling, sending and stopping an announcement; the domain with its records; answers that got lost; two windows; the phone's Back button; leaving right after a change; "Stop it" on Overview, Business, Emails and the page of a suspended store. axe finds nothing on the new parts.

These checks do not show how real mail programs display the emails, whether they reach the inbox rather than spam, or that Resend's live webhooks arrive.

## Setup time, delivery and deposits

bash verify.sh runs operations-rules-test.mjs (the rules in app/lib.js and app/areas.js) and operations-test.py, which passed with 101 checks against a running server: gaps around timed and whole-day rentals, an item's own times, staff allowing less time, delivery areas, fees and minimums, stores that only deliver, canceling with and without a rain check, a guest's rain check on a later guest booking, the owner's new booking email, a rental that was not brought back (on today's run, not to be booked by a guest for today or tomorrow, staff read on which order it is, free again from the day after), stock below the bookings, closure dates, items by the hour that ask for times, tiers without an end, a store whose trial ends and the emails its owner gets about it, a booking that cannot become a draft while money or a deposit is on it, and no email about a canceled draft nobody had heard of. payments-test.py covers booking deposits, payment links, balance reminders and rain checks against stripe-mock.

items-test.py, also in verify.sh, passed 81 checks against a running server: amounts with units in the store, orders and emails; bundles with counts; items the customer keeps (finished on delivery, taken from stock once, promised to one customer only, no security deposit); counting an order back in with a charge, a refund first when the charge was already paid, found pieces and later orders left short; and the Crew role. For that role it reads the whole reply the server sends and fails on any price, payment, stock or report field, on customers without a current job, and on every change a crew may not make. payments-test.py covers a missing piece paid from a security deposit.

The same features were used in Chromium by a made-up party rental business: typing 150 chairs and 12 feet in the store on a phone-size screen, 18 bundles on one order, a balloons-only delivery, and a crew member delivering, taking payment and counting two chairs short before the owner set the charge. The new screens were checked for overflow and small tap targets at 320 pixels wide.

A made-up bounce-house business was also run through a busy weekend in Chromium: setup, bookings from a phone, signing, card deposits, overlapping bookings, a phone order, a signed quote, the crew's delivery run and a storm cancellation. Stripe's own checkout page was replaced by a stand-in page and a signed webhook.

## Checkout questions, quote requests and jobs per day

checkout-test.py, in verify.sh, passed 272 checks against the running app:

- A customer cannot lower or skip a charge. Requests that leave the question out, send no answers, claim the charges came to nothing, name a choice that does not exist, send a number below zero or a half, or send lines, discounts, taxes, prices and a status of their own are refused or ignored, and the stored total is right to the cent. When the price, the first payment or the security deposit is not what the page showed, after a new tax rate or with a coupon that was not applied, nothing is booked until the page shows it.
- Two customers cannot both take the last place. Two requests at the same moment, ten rounds: one gets the place each time. Two customers who accept quotes for the last tents at the same moment: one is reserved, the other is on record as not reserved.
- Emailed quotes, accepted on the last day, a day late, after the draft was edited, after the tax changed, after a newer quote, with another key, with a made-up total, without a name or the tick, twice in a row, four times at once, and after the booking was canceled, declined or reserved by hand. By hand it is refused after the tax changed. One booking and one email of each kind every time. The page of the quote shows the customer's answers, and another answer makes it another quote.
- What the store writes on a draft stays with the store. After a quote ended, or was accepted without being reserved, a charge added to the draft is not on the customer's page, nor are its dates or its new total.
- An answer whose question became another kind or lost that choice: kept with its charge, the charge changed by staff, then answered anew.
- A request that is sent twice, because its answer got lost: one booking, one email to the customer and one to the store, and both answers lead to it. One that was changed in between says that the first one stands. The page can ask whether a request arrived, and that makes none.
- Requests that a booking would not pass: more than the stock, a full day, no delivery price. Refused: closed days, missing phone, missing answer, under the smallest order.
- Limits on public requests, also that a refused request does not count and that the next visitor is not held up, the three copies a day for one email address, and the one email after 50 requests.
- Staff: the same order saved three times, quantities doubled, a charge waived, delivery switched off, a question removed. Crew and viewers cannot send quotes, and the crew's data has no charges. Erasing a customer removes the answers and keeps the amounts.
- Coupons, the total and answers in the emails, the phone number a signed-in customer types and the country an address starts in.
- Photos of answers: a made-up one, one of another store, one used before. No booking is left of any of them.

With 5,000 orders the store page and a booking took as long with the limit as without. Typing in the order form above that list took about 0.9 s a letter and now takes about 0.15 s.

In Chromium at 390, 320 and 1360 pixels: the settings with sorting, saving and a second tab that saved first; the checkout with every kind of question; a full day, times too close together and deliveries that are full while pickup is not; both quote modes; the request answered on a phone; the quote accepted at 320 pixels with an answer that got lost on the way; a changed quote; a declined request; the order form and order page with answers; a crew's stop; a viewer; the packing slip; the customer's own list; a store for members only; no network while accepting a quote; a store without an email address; a photo that fails and is sent again; two taps on a slow network; a message, an order and questions being typed while somebody else saves. Sending a quote and filling in the acceptance form also by keyboard alone. axe finds nothing on the new parts.

Fixed after looking, among others: words cut off in the settings on a phone, a receipt that opened below its heading, the reason a delivery is not possible standing off screen, an order page that kept saying "Quote request" after the quote was sent, and typed questions and messages lost after Refresh.

## What an email address tells a stranger

address-test.py, in verify.sh, passed 82 checks. It sends the same request for an address the store knows well and for one it never saw, and compares the status, the headers, the cookies and the whole text. Only new keys, the time a request is held until, the number of somebody's own record and the typed address are left out:

- The price of a cart with a code, a booking, a quote request, a kept cart, the sign-up form, signing in, a forgotten password, a new account, a made-up code from an email, an account that moves to the address, and one that never confirmed its address.
- A code that was used before: the store reads it on the order and in its email. It is on no customer's page, in no answer, in no email to the customer and not in what a crew gets. The customer whose address it is, signed in, is told at checkout.
- A cart that somebody else keeps with the address stays, after a booking and after a quote request with it.
- What the store agreed with somebody. A guest who types the address pays the full price. The account they open once the address is confirmed is on the record that has the discount, a tax rate (also none) or a deposit of their own, and a booking there comes to it. Of two such records the newer one counts, two logins can share the record of a company, and somebody without any of it gets a record of their own. Whoever registers without confirming the address gets none of it. The customer can change their name, phone and address there, and not what was agreed. A discount on another record of theirs does not count, and what the form says there names the record that has the account and whether its address was confirmed. The rule was broken in eight ways, and the script failed each time. In pages-test.py an owner opens the other record of somebody who has an account, reads where the account is, and gets there with the button.

The first version of the script had 57 checks. On commit 9641727 26 of them failed and 12 were not reached. By hand, whole flows of up to 17 steps, from the price to a second booking after the first was paid, gave the same answers for a known and an unknown address.

How long an answer takes has no check. Measured 60 times for a known and an unknown address: a booking 94 and 92 ms, signing in 82 and 84, a new account 66 and 62, a forgotten password 63 and 60. That is within the spread of one operation.

In Chromium at 390, 1360 and 320 pixels, with axe, which found nothing: the order with the note, Edit order after "Take the code off", also by keyboard, the coupon form, the quote request with its receipt, and the form of a customer whose account is on another record.

What still differs, on purpose:

- A store that does not confirm email addresses tells whoever registers with an address that has an account to sign in. One that confirms them gives everybody the same answer.
- What somebody sends in with another person's address reaches that address: the email about each booking request, up to the limit for visitors, three copies of quote requests a day, and one email about a cart in 30 days. The person's own fourth quote request of that day, or own cart in those 30 days, then brings none.
- In Canada a booking or quote request counts as six months' permission for offers, also one that somebody else sent.
- When the store takes a code off, whoever has the link of that booking sees the higher price.

## Photos and files

files-test.py, in verify.sh, passed 180 checks against the running app:

- A photo with a GPS position and lying on its side comes back upright, at most 1600 pixels (800 for the small copy) and without what the phone wrote into it. A see-through logo stays see-through, a WebP logo works.
- An SVG, a GIF, a page named .jpg, half a photo, an 81-megapixel picture, a file over 10 MB with and without a stated size, and a PDF as an item photo are refused with a reason, and leave nothing behind.
- Every role with every kind of file for adding, opening, changing and removing. Another store, another site and an outdated workspace are refused.
- Item photos are public only while the item is on a store that is open to the public, and with accounts set to Browse only for signed-in customers. Files of orders are private: a visitor, another customer, a switched-off login and the customer of a draft get the same 404 as for a file that does not exist.
- An account shows the bookings somebody made as a guest, and their files, only once the email address is proven. It goes by the address they sign in with, not by one the store typed.
- PDFs are only ever saved, under their own name, also with accents and quotes in it.
- An item takes eight photos, each once, only its own store's and only item photos. A page that was open before the update still saves its one photo and cannot undo the move.
- The worker moved old JPEG, WebP and PNG photos once. The rest of the store's records and its revision were the same before and after. An unreadable photo stayed as it was.
- Unused photos and logos went after two days; used ones, the draft's logo and photos that variations share stayed. With 20,000 photos on 2,500 items in one store this takes about half a second.
- A photo of an order that is sent again after its answer got lost is there once, also when three copies arrive at the same time, and its name opens nothing to anyone else.
- Photos sent as an answer to a checkout question: refused without such a question, on a closed or unpublished store and as a PDF; the 21st in five minutes refused; invisible to everyone until they belong to a booking.
- Certificates, the 40 files of an order also when four arrive at once, the plan's storage, erasing a customer, removing an order and deleting a business.

files-qa.sh passed 48 checks with files in an S3 stand-in. Both sizes go there and none of the bytes into the database. While S3 answers with an error, cuts the connection or takes only the large copy, adding is refused with a reason, no row stays, and what S3 did take is deleted later. A photo refused after S3 had it is deleted, old photos wait in place while S3 is down, and a file a row still points to is never deleted. A business is deleted while S3 is down, and its files go once it is back. A photo that arrives twice at once is there once, and only the second copy is deleted from S3.

In Chromium at 1360, 390 and 320 pixels, 125 steps:

- Item form: three photos at once, one of them 42 MB and 48 megapixels, were ready in about two seconds; order changed by buttons, keyboard and dragging; saving waits for a slow upload and says why; a failed one is tried again. An older item's photo moves when it is pressed or another is added, stays when there is no connection, and is never dropped by saving. A Clerk and a Viewer see the photos and no buttons.
- Store page: nothing moved on the page while slow pictures arrived (layout shift 0); arrows, arrow keys, swiping, the large view and Escape; a missing picture is left out and not counted; the List layout; another variation starts at its cover.
- Order: a certificate that ends too early; a file ticked for the customer; 12 files on a phone; a 9 MB PDF over a line of 1 megabit in 73 seconds; a PDF saved under its name; a printed run without Photos buttons.
- Crew on a phone: a photo taken with the network cut, the dialog closed, "1 not sent" on the run, sent after reconnecting and seen by the office; a damage photo while counting back does not save the count.

## Crews, the day's run and the price by distance

delivery-test.py, in verify.sh, passed 187 checks:

- Stores that never had these settings; crews through renames, doubles and removals; another store's crews and orders.
- What the public store, a signed-in customer, a store closed to guests and the preview are told: never the start or the crews.
- Prices by distance, by area and flat, a price that changed since the customer saw it, too far, unknown, an address in another place, coupons, a store that moved to another country, a price taken away while a customer books, the owner's email and the limit of 60 distance questions.
- Each role on each new action. A sign-in tied to one crew cannot reach other crews' orders, stops or customers, before and after the owner changes the tie.
- A crew's day on a phone, in pages-test.py in Chromium: what is done today, tomorrow through the calendar button, the next stop, its own screen and the phone's way back, and the rest of an order counted back in. The amount left to pay is the only one on these screens, and nothing is wider than the phone.
- Two crews and the office saving at the same time, an agreement that stays valid when a stop changes crew, a suspended store and a store whose trial is over.
- Eleven rules on the server were broken on purpose. One was not caught at first and has a check of its own now.

pages-test.py, which agreement-qa.sh runs, walks over the dispatch board in Chromium: the numbers of the day, a stop that opens in its place with the call and the way there, a stop without a crew that gets one with two presses, another order by the keyboard alone, taken back and saved, "Split the day" that saves nothing by itself, all of it at 320 pixels, and a day without stops.

pages-field.mjs, part of the same walk, is for the crew's app, the board and what the pages of the staff share: a customer's name of 49 letters at 390 and 320 pixels and the title of the crew's app in letters twice as large; the day of the crew, its dialogs and the count with all letters twice as large at 320 pixels, where no word breaks or runs out of its button; the town on the map and the routes behind the names of the crews; an assignment that is refused far down the board; the office, Business and the sign-in without a connection and with an error page of the server in place of an answer; the calendar on a computer whose day is not the store's; the title of a page, the way past the menu, the business by its name and an address that leads nowhere; an empty calendar with and without a search; the form of a new customer; Reports beside Overview, with a large sum of money at 320 pixels; the row of pages under Business on a phone; and the board and the crew's app of a store whose trial is over.

In Chromium, a made-up party rental business in St. Petersburg with 14 stops on one day and two vans:

- On a phone, the owner added two crews, split the day, moved one stop, saved, changed a run by keyboard and went back to the suggested order. The driver of Van 2 saw only that van's stops, marked deliveries while the office was saving, was asked to look again at an order the office had changed, and counted a collection back in.
- With three crews at 320 and 1360 pixels: late stops, pieces that another crew collects, a stop without an address, a postal code nobody knows, stops without a crew. The printed run has a page for each crew and no buttons.
- The store's checkout: the price while it is checked, found, too far, unknown, and with the network cut. The total on the page equaled the booking that was made.
- Staff: the order form with the price filled in, a fee typed over it, an unknown code and a failed check; the packing slip, the printed invoice and the exported orders; inviting someone for one crew; removing a crew; what a Viewer and a Clerk can press.
- A second person tried to break it: a house number typed first, double taps on a slow network, settings refused because somebody else saved, two crews with one name, an order canceled while the split was open, a stop moved while a new order came in, a driver whose answer got lost, the split by keyboard only, an expired trial and a suspended store.
- With 5,000 orders in the store, opening the run took 2.1 seconds, the split dialog and the change of order 0.2 seconds. The planner takes about 12 ms for 14 stops, 20 ms for 20, 160 ms for 40 and under a second for 150 on the test machine.

The estimate of a distance was compared once with the roads on 3,186 random trips of 1.5 to 40 miles in five countries: half were within 1.8 miles and one in ten was more than 6.2 miles off.

## Items that are only delivered

The checks are in the suites of the parts they belong to. Those of the rules and the server were written first and failed on the version before.

- cart-rules-test.mjs, checkout-rules-test.mjs, delivery-rules-test.mjs and desk-rules-test.mjs: the delivery that an item brings into a cart and the customer's own choice that comes back without it, a saved cart with such an item on a full day and in a store that stopped delivering, the sentences with one, three and more names, no advice to pick up what cannot be picked up, and the column in an imported list with yes, no, nothing and something else.
- delivery-test.py: the setting on, off, left out by an older page and refused in a store that does not deliver; the item as a visitor sees it; a booking, a quote request, a held cart and a try of a coupon that ask for a pickup, each refused with the reason; the same with delivery, for the price that was shown; places outside the areas and too far away; an import, the variations of an item and the test booking of Setup; switching delivery off for the store, refused with the names; and staff who save, change, hand over and extend a pickup with such an item.
- checkout-test.py: a day that is full for deliveries is full for the item and not for the others, and a quote that staff sent as a pickup is accepted by the customer and reserved.
- payments-test.py: such a quote is accepted and its booking deposit paid by card, still as a pickup without a delivery price.
- together-test.py: an unfinished cart with such an item gets its email, whose link keeps that the customer had not chosen delivery, and a pickup is refused at the store's own address too.
- pages-test.py, in Chromium: an owner ticks it in the form of the item while a customer has it in a cart to pick up. The booking is refused with the reason, and the page goes on as a delivery with everything that was typed. The choice is locked and names the item, is free again without it, also after a reload, and a recommendation brings it back. The booking has its delivery price, and the next cart is a pickup again. A place outside the areas, a month that is full for deliveries or has none, and a store where nothing can be picked up. An order by staff that becomes a delivery, is none without the item, stays the pickup they chose, also after it was saved and with a second such item. And a store that delivers everything: its orders start with the delivery price, and the form of an item has the tick that has to go before delivery can be switched off.
- demo-test.py: in the test business the tents, the big inflatables and the balloon garland are delivery only and no booking picks one up. A visitor who wants to pick up the wedding tent is refused.

At 390 and 1360 pixels the store, the cart, the list of items, the form of an item, the import and the order form were looked at.

## The list in the store

The short facts of an item, the headings items stand under and their order. The checks are in the suites of the parts they belong to.

- store-rules-test.mjs: which items stand under which heading and in what order, with an order of the owner, a part of one, names that are gone, none and headings switched off; each way to sort, inside the headings; variations that stay together; items without a category last, also in the store's own words; and spellings that differ in capitals and spaces, for a new item, one that moves and one that is saved as it was. The lowest price on a tile counts a chair for $5 a chair and no foot of garland, nothing that is gone and nothing free. A word of 16 letters or more may break between two syllables, and what somebody reads is the same name.
- items-test.py: the short facts as a visitor gets them, 80 characters and 81, left out by a page from before, emptied, in variations and in an import, with the row of a line that is too long. A heading written another way on one item changes on the others, and an item that is only saved again changes none. The order in Settings keeps headings that exist, each once, and another setting leaves it alone. A visitor gets no heading of hidden items, and none at all where they have to sign in first. Managers and clerks are refused the order, and clerks the short facts too. Items and stores from before have neither and work.
- news-test.py: an announcement to a category finds the same people after the category was written another way, and does not get those of another spelling that became the same heading.
- desk-rules-test.mjs and figures-test.mjs: the column "Short facts" of a list, with and without it, too long, and in a file that Relay wrote and reads again; and that a page which does not know the order of the headings does not reset it.
- pages-test.py, in Chromium: the two fields in the form of an item with the headings to choose from, the sentence for somebody who types the word that counts as no category, and the order in Settings, changed with the keyboard, saved and loaded again.
- demo-test.py: every item of the test business has short facts that its description does not repeat, and stands under one of at most seven headings, whose order is set.

At 390 and 1300 pixels the form of an item, the order in Settings and the import were looked at.

The store page itself, on a phone unless it says otherwise, in pages-test.py in Chromium:

- The chips of the categories, how many items the list says it has, two items side by side and the first price on the first screen. A chip and a tile show one category, which Back leaves in one step. "Show all" brings the rest, and the keyboard goes on with the first new one. One category, seven items, or headings switched off: no chips. Before somebody chose dates nothing says how many are there; after that what is taken is out of the way, and one press shows it last, with why.
- At 195, 320, 360, 390, 430, 768, 1024 and 1360 pixels nothing moves sideways and no text of a card is cut at its side, with a name of 50 letters, a price of $1,250 and one per person. On a tablet and a computer, where cards have them, short facts of 80 characters are there to their end.
- The search by name, short facts and description, what is called so before what mentions it, how many there are, nothing found, and clearing it with the button and Escape.
- The page of an item: it has an address, the whole description and the button to add it on the screen, which says what the amount comes to and leads to the cart afterwards. After Back the list is where it was, with the keyboard on that item. It counts as one look at the item. A link to an item opens it, also after a reload, and leads to the list from there; one to an item that is gone opens the store.
- The sentence about the dates before and after somebody chose them, the times behind "Change times", the price of two days beside the rate, delivery in short and in full, a long introduction, links in the contact text, and the bar with total and dates, which leaves while a number is typed. On a computer all of that is in view at once.
- The first screen of a phone at 390 x 664: the owner's small line, headline and introduction stand on the photo in this order, above the button to the dates, and the first two tiles are whole above the bar. How people get their order and the town of the pickup address stand below. Seven categories show four tiles, and "View all" has a chip for each. A tile of a computer opens the list with that category, and the dates are fields in the photo.
- The calendar on a Wednesday noon, for a store that is closed on Mondays, wants two days ahead and has every job of one Thursday. The week begins on Monday. A closed day, a full one and one that is too soon change nothing and say why, and only then are there days to choose from that work. The arrows go by day and week with one stop of the Tab key. A return after closing time cannot be used. Pressed at 390 x 664, 375 x 553, 320 x 568 and 195 x 332, a day that cannot be had is in view together with its answer, which stands above the button, and the button does not go on with a day nobody chose. The times are written as "10:00 AM", and "Pickup" and "Delivery" stand under their question with 44 pixels for a finger. Choosing "Delivery" there names the two days Start and End and is kept. From the cart it leads back to the cart, and closing it changes nothing.
- Little room, at 195, 320 and 390 pixels with an amount of five figures, an item that says what one of them is and a word wider than the screen: the button of the bar goes below the amount, the counter stays in its card, and the name of the screen is whole. A photo in large is never wider than its screen, at five widths.
- A screen reader hears that something went into the cart, and the tab of the browser has the name of the screen or of the item.
- The bar at the bottom says how much the cart comes to, and leaves while a number is typed. The menu has the phone number, email, hours, areas with their fees and smallest orders, what holds a date, the policies and the owner's texts, and stays open after a reload.
- A store that is paused, and one that asks for a sign-in first, say so.
- Booking in three steps: each has an address and begins at its name for the keyboard, going on names what is missing and puts the keyboard in that field, and Back goes one step back with everything still typed. A reload stays in the step and keeps all but the ticks. A tax that the owner raises between the last step and the press is said with the new total, and nothing is sent before a second press. A date that somebody else took meanwhile leads back to the dates.
- Where booking goes no further, on a phone and on a computer: more than there is, and an address without a price. "Ask for a quote instead" takes the amount along, says that nothing is booked, and the request can be sent. What is wrong with the address is said once.
- What ends while somebody books: a sign-in, in a store that needs none and in one that does, with everything typed still there, and the store's plan. The connection that breaks just when the request arrived: sent again, after a reload, and changed before it is sent again, there is one booking, its page leads to the payment, and only the last one says that the change is not in it.
- A link to a cart has the address of the cart: a reload stays there, and Back leads to the store. After a request was sent, the list is the list again and the empty cart leads back to the request. A quote request that the store reserved meanwhile says so in the tab that asked for it.
- At 195, 320 and 390 pixels with an item for $1,234.56 a day, 250 of them: no step of the checkout moves sideways, the bar shows its amount and button whole, everything to press reaches 20 pixels above and below its middle, and the Tab key finds no field under the bar. The bar for sign-ups fits a narrow phone and leaves where the same form is in view.

On the page as it was before, all of these fail except the last. The page was looked at with 29, 50 and 300 items, with one category, without photos, with long names in another language, in both layouts, with both themes, with accounts and quotes in each setting and with own colors, at 320, 390, 768 and 1360 pixels. The contrast of all text on it was worked out in 13 such settings, and none is below 4.5:1.

## A customer's account

- account-rules-test.mjs, in verify.sh: what the server gives away of an order to its customer, and what its card in the account says. The pill in the customer's words, the days, the way it gets there, each item with its amount, the sums, the security deposit apart from the total, until when it is held, and the one thing to do next: accept, sign, pay, or contact the store by phone, else by email. A quote without a price shows none, nor one the store is changing. What is ahead stands above what is over, and a booking with something left to do counts as ahead.
- checkout-test.py: a quote the store sent can be opened from the account of whoever asked for it and accepted there, by nobody else, and not while the store changes it.
- pages-test.py: a new account starts with what was typed at checkout, the link in the email leads to one password and one button, also on a phone that is slow to draw the next screen, and the bar and the card for sign-ups come and go when they should.

## The look of a store and a phone's home screen

home-test.py, in verify.sh, passed 53 checks against the running app:

- The small line above the headline is kept in the draft and shown in the preview, and visitors read it once it is published. One of more than 40 characters is refused with a sentence, and a store may have none.
- The theme "Party" and the letters "Playful" are kept in the draft, shown in the preview and seen by visitors once they are published. A name that is not on the list becomes the first one. Only a store that chose the letters names their file in its page. A store that never chose anything has neither theme, letters nor photo, and works.
- The photo for the home screen: a noisy one of nothing but grass has at most 300 KB, and its small copy at most 120 KB. It is not cut, stands upright, and has forgotten where it was taken; a small one is not made larger. A page named .jpg, a PDF, half a photo and one over 10 MB are refused. A draft's photo opens for the owner alone, a live one for every visitor. Every other role is refused, and so is a photo that is no home screen photo in its place. Removed, it goes from the draft at once and from the store with the next publishing.
- What a phone keeps: the manifest has the name of the store as it is, a short one, its own address and the color of its theme, and the page names it together with an icon for an iPhone. The icon is the favicon, else the logo on the color of the store, else the first letter of the name on the accent color, and a sign when there is no such letter. Pictures that cannot be read leave the letter. A new look gets a new address, and sizes nobody asks for get a 404.
- A store that is private, offline, suspended or without a plan answers like one that does not exist, and its page names neither.

Also in other suites:

- store-rules-test.mjs reads the look from the first part of style.css. Text has at least 4.5:1 on each ground of all four themes, and what shows by its edge alone 3:1. The same holds for the owner's own color: as white on buttons, as words on the page and as words on the tints that come from it, also when it is far too light. Each rule of every style sheet that sets words on a ground of its own is worked out in each theme with five such colors. No style sheet writes a color of its own, and none uses a name without a value. The files of Inter have every letter of English, German, Spanish, Polish, Czech and Turkish and the signs of the currencies, and those of "Playful" every letter of English, German, Spanish, Polish and French. Names of a store and the short ones that come out of them.
- files-test.py and files-s3-test.py: a home screen photo of the draft stays, one that nobody uses goes after two days, and both copies leave S3.
- domains-qa.sh: on a store's own address the manifest and the icon come without the name of the store, whatever name is added.
- demo-test.py: the test business has all of it.

In Chromium and in WebKit, the engine of Safari, at 320, 390 and 1280 pixels, the store with "Party" was looked at with its list, the page of an item and the cart, and the owner's page with its photo. In Chromium also the sign-in, long names in German, Polish and Spanish, and text at 200%. The letters of the headline were held back and let go with five names at three widths: the headline kept its height each time, and nothing below it moved. Chromium finds nothing in the way of installing the store as an app. The other three themes, and a store that never chose, were compared with and without the new rules of the style sheet: every picture is the same, up to one step of color where the browser's own two pictures differ as much.

## iPhones

Chromium shows a page the way it was written. An iPhone changes some of it, and says so only in the source of WebKit, Safari's engine. No real iPhone was there for these checks.

pages-test.py, in Chromium, checks the cause of each:

- Lists, days and times do not have the look of an iPhone, which makes a list 29 pixels high and a box for a date wider than its place. All of them are as high as the other fields.
- A form that somebody may only read is not faded to 40%.
- A finger moves the open dialog, and the page behind it stays where it is.
- With the phone on its side nothing to press is under the camera or at the round corners: the pages of the staff, their menu, a contract, the store and an item. Chromium is told how wide those edges are.
- A file that the page makes, like an export, is there for at least 40 seconds. Safari asks first whether to save it.
- No number of the page becomes a link to call it.
- $13,625.75 stays on one line at 320 pixels.
- Somebody opens the link to pay, goes to the card page and swipes back. The buttons work. Before, they stayed off until the page was loaded again.

ios-walk.mjs goes through the store in WebKit itself, at 320 and 393 pixels: the first screen, the calendar, the menu, the list, an item, and the three steps of a booking, with delivery, with everything unfolded and with what is missing said at the fields. It gives the fields the sizes of an iPhone and fails when two things to press cover each other, stand outside of their place, are too low for a finger, or when the page moves sideways. With the two date boxes as they were before, it names them. pages-test.py runs it. It needs WebKitWebDriver (the packages webkit2gtk-driver and xvfb on Debian and Ubuntu), and prints that it was skipped where that is missing.

names-test.mjs fails when a field for a number does not ask for the digits. An iPhone shows its whole keyboard then. A field that takes less than zero is left alone, because the digits come without a minus.

The pages of customers and staff were also looked at side by side in Chromium and in WebKit for Linux, at 375, 393 and 430 pixels: from the cart to the receipt, the store account, a quote to accept, the link to pay, an agreement to sign, orders, schedule, items with photos, the crew's day, emails, settings and the setup pages. The keyboard of an iPhone, the bars of Safari and the camera cannot be seen that way.

## Customer value and sales tax

money-test.py, in verify.sh, passed 134 checks:

- Tax rates with three decimals from Settings, the setup page and a customer, and refused rates.
- Delivery left out of tax for orders, drafts, quotes, customers with their own rate and new invoices, and taxed when the line has another name. A changed price, rate or setting leaves bookings alone until staff take today's prices.
- A visitor pays exactly what the cart shows and cannot choose the tax.
- Payments, refunds, a rain check, a cancellation and a lapsed request carry the store's day, in a time zone whose day differs from the server's.
- At eight in the evening in New York, when the server is a day ahead, the first day a customer can book, the date of the booking and handing it out the same evening follow the store's day.
- An exported list goes back in. Three records of one person count as one, and are erased together or not at all, with every report the same before and after. An archived booking does not stop that. A new customer who gets a deleted record's number is never taken for the removed one.
- A booking that got smaller after it was paid, refunded by the amount Relay names and then changed.
- An invoice that is made by a payment, and the lines of the invoice email, which add up to its total.
- Invoices after a payment, a refund, a change and a second invoice; money by the day it came in; sales tax of a canceled booking; the files people download.
- What Crew and Clerk may not see or do.

Old bookings: a store with 160 bookings and 23 documents was made with the version before. The new version opened the same database: every booking and document came to the same total and tax, before and after "Do not charge it" was chosen. 40 open deliveries could be paid to their old total and not a cent more. The old and the new arithmetic gave the same total, tax and amount due on 60,000 made-up orders. Places where the store's day or the delivery answer is set were broken on purpose, and checks failed for each.

In Chromium at 1360, 390 and 320 pixels: customer list, sorting, a customer with several records, all of the Sales tax report, New and repeat customers, Customer performance and Settings. The customer export and twelve sales tax files were read back and equal the screen in all six ways to count and group. On a phone, the cart's total equaled the booking that was made with delivery taxed, not taxed and with a coupon, and in 48 combinations of own tax rate, own discount, delivery taxed or not, security deposit and coupon. With 5,000 bookings and 3,000 customers, on a processor slowed down four times, the Customers page opens in 0.8 seconds, sorting takes 0.1, and each change of the Sales tax report 0.2 to 0.4. On a slow connection three taps on Save save once, and when the connection drops, Relay says so and keeps what was typed.

## Store domains

domains-qa.sh runs the app behind a real Caddy with the Caddyfile of this folder. Only its ports and certificate authority are changed for the test. A DNS server answers from a file. It passed 128 checks, and 14 more with Caddy also in front of Relay's own address, as on a server:

- Before: a store without a domain works as ever; wrong names are refused with a reason; each record's state step by step; an old AAAA record and Cloudflare's proxy are named.
- Live: Caddy makes a certificate for a proven address and for no other; the store opens there over https without a frame, shows its photos, takes a booking, sets its cookies for that address alone; paying leads back to the address the customer came from; the staff app, its sign-in, staff requests and QuickBooks' addresses are refused there; a request from another website is refused. An item's photo opens there, a distance is answered and a customer's photo is taken, and that photo is refused from another website.
- After: three bad looks, one email, links back to Relay's address and on again; Starter; a store that is offline; www and the bare domain; another store that proves it owns the same domain, and the email to the one that loses it; a domain from the version before; the command for the operator. A business that is deleted leaves no address behind.
- Two at once: the same address sent twice, two windows of which one removes what the other just added, two stores that prove one name in the same moment (twelve times), and one that waits for its turn without holding a row.
- Honest words: a store that is not published, offline or past its trial is not told that its store is at the address.
- Speed: with 5,000 orders, the certificate question, Relay's own check, the store page, the card and a look each answer in under 0.3 seconds.
- Nothing changes for others: status and headers of 28 addresses, each with GET, HEAD and POST and under two host names, were compared with the build before. The only differences are the case of one header name and the missing iframe on /store?shop=.

In the same run, on a phone in a browser (connections-walk.mjs): the owner reads both DNS records, each value beside its button.

In Chromium at 1360, 390 and 320 pixels: every state of the card, the store and its policies on its own address over https, the page for an address without a store, and the Storefront tab; the card with the keyboard alone; an answer that gets lost and is sent again, two windows, switching to another business in a second window, the back button, the longest name DNS allows at 320 pixels, and a booking from cart to the payment button on a store's own address, where the browser asked no other host. Caddy's test certificates start in the very second they are made, so the suite tries once more when the clock is a moment behind.

## Texts

texts-qa.sh passed 247 checks with the real server and worker against a stand-in for Twilio (twilio-stand-in.py), which signs its calls as Twilio documents and can hang, drop the line, answer with a fault, lose a text or hide its list:

- Nobody gets a text who did not agree: not for a confirmed booking, not from the buttons of the store, the office or the crew, and not before the booking is confirmed. The yes is kept with where, when and the words that stood there.
- STOP drops what is waiting and stops everything after it, also in their own words, while texts are paused, for an erased customer, from a number Relay never texted, and when Relay did not hear it and learns it from the next refusal. Only START from that phone undoes it, not staff and not another tick. An old START that Twilio sends again after a STOP changes nothing.
- A customer who types a stranger's number sees no difference and cannot stop its texts. When two customers share a phone and one takes the yes back or is erased, the yes of the other stays.
- Nothing goes twice: three workers at once, a line that drops after Twilio took the text, no answer for 13 seconds, a fault as the answer, an answer nobody can read, and a worker killed after Twilio took the text. Relay then looks in Twilio's list and sends again only if the text is not there. While the list cannot be read it sends nothing.
- While Twilio hangs, booking and confirming take no longer.
- No text asks for money the store gave back.
- Calls to /text-hook without a signature, with another key's or with one changed field change nothing.
- The set-up in every state Twilio has: test account, suspended account, number not registered, in review, refused with the reason, approved, taken away, token changed.
- 24 customers who book at the same moment with the box ticked all get their booking. Before a fix, each held the store while it waited for a second connection to the database, and the bookings failed after 8 seconds.
- A store whose trial has ended or that is suspended texts nobody, and its owner cannot connect, look or test until it is back.
- A text that Twilio took and that does not arrive after all shows on the order and on the crew's button. The crew hears that it failed, not why.
- A booking that staff give to another customer is confirmed to that customer. A confirmation is not lost after an order was erased.
- Hours in the store's zone, words of the store's own, limits on first texts for each visitor and store, each role on each action, erasing a customer, disconnecting, deleting the business, and a log without numbers, words or tokens.
- With 5,000 customers and bookings each page and button of texts answers in under 0.4 seconds.

In the same run, on a phone in a browser (connections-walk.mjs): the tick at checkout with a number that Relay does not text, then with another one; the store's first letter on the last screen of a store without a logo; the owner who changes a text and sees every detail that can go into it; the crew's button; and what was sent, on the order.

In Chromium at 1360, 390 and 320 pixels: connecting by an owner, the tick at checkout by keyboard, My bookings, the policies, the history on an order and a customer, and the crew's button. The checkout was also tried with odd numbers, back, reload and pressing twice. Twice axe named a state that passes: a link scrolled half under the fixed header, and a button while it fades from grey to blue.

## Visitor stats

visitors-qa.sh runs the real server and worker, first against a stand-in (umami-stand-in.py) and then, when UMAMI_DIR names a built Umami, against that. It passed 70 checks against the stand-in and 67 against Umami 3.5.1. What both check:

- What is counted, in a store, on its own address and by staff of other stores, and what never is: bots, staff, browsers that ask not to be tracked, unknown items, other websites, more than 120 visits in five minutes from one address.
- A store in Germany and one without a country count only who agreed. On Starter nothing is counted and nothing asked.
- Every number of the page against visits made for it, over 7, 30 and 90 days.
- With Umami stopped in the middle of an answer and with Umami gone, the slowest customer who came, looked, added and booked waited under 0.1 seconds for any answer. 60 visits at once did not hold up the store either. The page says after five seconds that visitor stats do not answer, and a worker round ends within its time.
- An Umami that lost a website gets it again under the same id at the next visit.
- A deleted business: its website, visits and visitors are gone from Umami's own database, also when Umami was gone at that moment.
- With 5,000 bookings the page takes 0.1 seconds with the real Umami.

The real Umami found what the stand-in had hidden: it answers 500, not 404, when asked to delete a website it does not have, and Relay would have asked every hour for good. That is fixed, and the stand-in now answers the same way. The tests also found that stores waiting for a website could keep deleted ones from their turn while Umami hangs; both now go side by side.

In the same run, on a phone in a browser (connections-walk.mjs): the page with nine visitors and with 49, for a month and for a week, and the way there from the card.

In Chromium at 1360, 390 and 320 pixels: a customer who comes by a link with a source, looks, adds, types a name and reads the policies, objects there and is not counted any more; the page with many visitors, few, none, no answer, no connection and a store that asks first; each role; a store inside another website; reload and back; two answers that come in the wrong order; and a browser that blocks site data, which now says that it cannot remember the choice.

## QuickBooks

No real Intuit account was used. quickbooks-fixture.mjs is a stand-in written after Intuit's documentation: sign-in, access keys that end, refresh keys that change with each use, request ids that are remembered, unique names, balances, closed books, sales tax on, off and worked out otherwise, and refusals with Intuit's error numbers. It keeps a list of everything a correct app never does, such as a payment above the open balance or a second use of a code. That list has to be empty at the end.

quickbooks-qa.sh passed 339 checks through the running app (quickbooks-test.py). They cover connecting and every way it can fail, roles, plans, the questions, each kind of booking, changes by hand, removed invoices, customers and products, invoices moved to another customer there, customers made one, addresses QuickBooks refuses, sales tax switched off and on, another currency, closed books, every silence of QuickBooks at every write, throttling, ended access, two presses at once, pausing, disconnecting and connecting again, a second business, restored backups with another customer, another day and numbers that were given again, the questions about an entry that may be the booking's, a new invoice for one that was removed, entries whose ref was taken out or that were moved to another invoice, changes in QuickBooks while Relay reads, a store with its own words, whose product is "Events (Relay)" and stays that after another change, deletion, emails to the owners, and that no key, company number or request is in a reply, a log or the audit list.

In the same run, on a phone in a browser (connections-walk.mjs): the bookings that went over, and the four answers under Settings.

The crash test in the same script (quickbooks-lives.mjs) passed with 120 stores. It looks for anything sent twice and any wrong amount:

- It takes stores with several bookings through random weeks. Two workers send at the same time, the process is ended before or after any question to the database or to QuickBooks, QuickBooks hangs, answers late, answers with an error after it did the work, or loses the answer, bookings change while they are sent and change their customer, the owner moves invoices to other customers, and Relay's list goes back to a backup of up to three days ago while Intuit has forgotten the request ids. Some stores use one QuickBooks company one after the other. In three scenes the process ends at every single step in turn. In the end the stand-in's books are compared entry by entry with Relay's list, and booking by booking with Relay's figures.
- A longer run with a backup most of the time (FOCUS=backup): 3,000 stores with 15,141 entries and 2,339 restored backups. 1,915 times a booking got another customer and another day at once, 1,606 times a different booking got the number of one that was gone, and 934 amounts were typed in again on another day. Nothing was there twice. The owner was asked 110 times about an entry that was the booking's own, and once about an invoice that Relay itself had voided.
- What the test accepts after a restored backup only, and counts: an entry stays in QuickBooks when Relay no longer asks for it (a refund that failed since, a payment put right, an unpaid booking that was canceled or came to $0). That happened 15 times in the 3,000 stores, and README.md tells the operator. When the process ends in the very moment Relay renews its keys, the owner is asked to connect again, and nothing is sent twice then.
- On commit 9641727, 15 of 160 stores had a real fault, such as a second invoice or the invoice of another booking. 131 more failed only because entries have no ref there.
- With each safeguard of that version taken out in turn, the crash test failed. That was not repeated since. Without the look whether an invoice was changed by hand, the checks through the app failed.

Not in the repository: random stores that restored whole backups, also twice in a row and an older one after a newer one, while the owner took refs out of memos and changed dates there. 4,000 stores with 18,291 entries and 4,370 restored backups had nothing twice. In a company with 20,100 later invoices the one of a booking was found.

Known and left as it is: when somebody writes the whole memo of an entry anew, nothing there points to the booking, and after a restored backup the entry can be sent a second time. Only an invoice in a company that uses its own invoice numbers is still known, by its number. README.md says what to look for.

With 5,000 bookings, planning takes under a second in the worker and holds no lock, a round without changes 7 ms, the list 11 ms.

In Chromium at 320, 390 and 1360 pixels, by keyboard too: connecting and coming back, refusing, the questions with the count, the list with its search, pages and buttons, every state that needs the owner, pause, the plan, two windows, lost answers, lost network, the manager's view, disconnecting, the added sentence when a customer is anonymized, the questions about an invoice and about a payment with both answers, and a removed invoice. The last changes of the wording of these questions were not looked at in a browser. No sideways scroll and no axe finding on the card. At 320 and 390 pixels no target is under 44 pixels; at 1360, for a mouse, buttons and menus are 40 to 41 high.

## Rental agreements

bash agreement-qa.sh passed 120 checks against a real SignuDoc 0.9.9 running locally, with Stripe's stripe-mock for payment links, set up from scratch through its own endpoints, with no stand-ins:

- A guest books through the real storefront and signs with the store's own Sign the rental agreement button inside the store page; the store confirms it with SignuDoc. The signed PDF names the booking, customer, item and total; the certificate is a separate file naming the signer; only signed-in staff can download them.
- An agreement the owner emails is signed from SignuDoc's own invitation email and SignuDoc's webhook alone marks it signed, with one owner email. With the webhook switched off in SignuDoc, the order stays sent until Check status records the signature.
- A decline in SignuDoc's page shows the reason and emails the owners; an expired agreement signed after an extension is recorded; the worker voids the agreement of a canceled booking at SignuDoc; editing a signed booking marks it out of date and allows an updated one.
- Guest limits: wrong keys and another booking's key are refused, a guest cannot restart an agreement the owner canceled, the switch turned off gives no signing handle, and a framed store emails instead. So does a store on its own address, and another website cannot start an agreement.
- Forged, stale, replayed and unrelated webhooks change nothing; refused ones are logged. The agreement PDF is byte-for-byte the same on every build, so a retried send gets the first envelope back.
- Signed quotes: a draft sent as a quote and signed from SignuDoc's email is reserved; the customer gets one Booking confirmed email and, from the real worker, one Stripe payment link for exactly the signed total; the owners are told; the signed PDF reads as a quote with its validity. The same acceptance arriving twice changes nothing.
- Quotes that cannot be booked as signed are recorded, not reserved, and the owner's email gives the reason: the draft was edited, tax changed, the item was booked by someone else (named), a one-use coupon was spent, the booking was canceled. A draft with out-of-date prices is refused.
- The store reserving, canceling or replacing while a quote is out; a signature whose webhook was missed, recorded when the store tries to cancel or replace the quote; an earlier signed quote still downloadable; declined and expired quotes; a store without card payments.
- Stripe refusing the payment link: the booking stays reserved, the worker waits between tries, a later try succeeds, and after five the owner is told. A booking canceled first gets no link. While Stripe has not answered about another payment of the booking, the link waits.
- A store whose data cannot be read does not keep the worker from the agreements of the others.
- A quote by email and one for signature on the same draft: only one can be open, sending one for signature closes the emailed one, and when the customer accepts while the store sends the other, the booking is reserved or out for signature, never both.
- Anonymizing a customer takes the reason for declining and voids a quote that is out.
- At checkout, in Chromium: a coupon that was typed and not applied, then a new tax rate. Each time the customer reads the price first, and the third press books it.
- With five of these safeguards removed on purpose (edited draft, changed price, canceled booking, missed webhook, wait between tries), the matching checks failed.

SignuDoc's email stayed on disk; nothing was sent. A public SignuDoc host and a legal review of the agreement terms were not tested.

## Contracts

contract-test.py passed 34 checks (it runs in verify.sh), reading the text back out of the PDFs with pdftotext. 13 of the agreement-qa.sh checks cover contracts in a real browser (Chromium) and a real SignuDoc:

- In the browser: writing a contract with headings, bold, lists, alignment, booking details, a merged table and a page break; pasting from a word processor; previewing before saving; saving with Ctrl+S; opening it again unchanged. Text typed over someone else's newer version stays on screen and overwrites nothing.
- Leaving: repeated Escape and the browser's Back button ask first and keep the text; nobody can leave during a save, and a save that is lost leaves the text unsaved.
- Signing: a contract written in the editor is sent, signed in SignuDoc's page and downloaded with the booking filled in. Deleting the contract afterwards leaves the signed document as it was, and a new delivery address marks it out of date.
- Printing: contracts replace the plain terms only where they are in use, in the order of the list; a missing address or phone prints as a line and is reported; pasted spaces print as spaces; a quote for paper names its date; missing pieces and a kept deposit are lines, and the lines add up to the total. Contracts that would not fit in one document together are refused when saved.
- Limits and access: bad, oversized, nested and unknown content is refused or dropped; four saves at once leave one winner; only the owner changes contracts, managers can print them, and other staff, other stores and the public store get nothing.

Not tested: a legal review of the ready-made contracts.

## Everything together

together-test.py, 59 checks in verify.sh, runs one business that uses it all:

- An item with photos, booked by a customer with a delivery priced by distance and left out of sales tax, for exactly the price the page showed.
- Two crews, of which only the one that has the order sees it, its photos and its permit, may add to it, and loses all of that when the order goes to the other crew.
- The photo that the office ticks for the customer, a count with a damage photo, and the sales tax report by postal code.
- A person with two records, whose export has the files of both, and who takes the files of both along when anonymized, and nobody else's.
- A quote for a place too far to price, with crews, sales tax and files on the same order. The day's limit, checkout answers and crews beside Book again. The box at checkout and its link in a store that has its own address.
- An erased person and a deleted business are looked for in every table the database has, by name, email, phone, street and the words of an answer. Before erasing, the person is found in nine or more tables, among them carts, texts, consents and a QuickBooks request that waits for an answer; afterwards in none. After the business is deleted no table with a store column has a row of it, and two notes remain: the website that still has to go from Umami and the email domain that has to go from Resend. An alert that was emailed to the owner's own address can still hold a customer's name.
- The tax, the taxed sales, the delivery fees and the money for QuickBooks are the same as in the sales tax report and on the orders.
- A booking carries the store's own day, not the server's.

With four rules broken on purpose in one build (a crew's reach, the export of one record only, a second way of writing amounts, a PDF kept as a photo) seven of the first 31 checks failed.

Other suites check what connects the parts. A quote request and a declined one do not go to QuickBooks; an accepted one does, with the charge for an answer as "Checkout question" and without the question or the answer. When a business is deleted, Relay's address is taken off its number at Twilio. A declined request counts on the Visitors page under "Asked for a quote" and not as a booking.

In Chromium the combined app was walked through at 1360, 390 and 320 pixels as the owner, as the driver of one van on a phone and as a customer on a phone: settings for tax, distance and crews saved in one go; an item with three photos; a booking with a 22 mile delivery; the order with its crews, a certificate that ends too early and a file for the customer; splitting the day; the driver's own stops, a setup photo, two chairs short with a damage photo; the customer list, a person with three records and the sales tax report. No page scrolled sideways. The main browser runs of the photos, delivery and money parts were repeated on the combined code; those of the store domains were not. axe finds nothing new. It still names two older things: the search and account buttons at computer size, and small bars and buttons in the Overview's schedule on a phone.

Found and fixed by it: an order listed each item twice; the item form showed the cover twice and had its photos far below; amounts were written as $49 on a page and $49.00 in the message next to it; My bookings, the packing slip and documents wrote dates as 2026-12-27; a PDF was called a setup photo; and a closed "Stripe payments" box was printed on invoices.

After checkout questions, quotes, texts, visitor stats and QuickBooks were added, the combined app was walked through again in Chromium with all stand-ins running. The owner at a computer connected texts, QuickBooks and an email domain on one Connections page. Customers at 390, 320 and 1360 pixels booked with every box ticked, and asked for a quote. There was a full day, and a store that only takes quotes with the email that leads back to the cart. The owner on a phone priced a request, sent it, confirmed a booking and texted the balance; the customer accepted at 320 pixels; the driver of one van saw the answers and, as the only amount, what is owed at the door, and texted "on our way". No box was ticked beforehand, and nobody was texted before the booking was confirmed or the quote accepted. No page scrolled sideways. axe names the same two older things.

Found and fixed by that: at checkout on a phone, a question that still needed an answer was hidden under the dialog's title when the browser jumped to it, and with the Tab key links, a photo button and the dates could end up under the title or the total. Seen and left as it was: at 320 pixels the last lines of the notes box can still be under the total, and a store name with a long word can break inside that word.

## A test business

demo-test.py, 79 checks in verify.sh and about 35 seconds, runs `npm run demo` against the test server and looks at what it made:

- The command: it refuses without RELAY_LOCAL, for an address that is not this computer, with real email switched on, without a name or with one that has no letters, for an option it does not know and with a short password. It says so when Relay is not running, and makes nothing then.
- As the owner: items, prices, customers and bookings of each kind are there. Needs attention has the booking request and the quote request, and besides them only bookings that are not paid in full and what was due back earlier that day. No item is promised more often than there are pieces, no booking starts or ends on the day the store is closed, and a delivery costs what its area or its miles cost.
- The reports, with the app's own code: the sales tax report comes to what the bookings cost, and the money by day, by customer and by new and repeat customers to what was paid.
- Its days: money came in all through the half year and never before a booking was made or after today. Each payment and deposit got its date in Relay, as staff give it, and the activity log and the emails name it. What went out was handed over just before it began and was back in time. The numbers of the bookings go up with their days, an invoice is from the day of its last payment, and the rain check is good for a year from the storm.
- As a crew: its sign-in sees the jobs of its own van and no prices.
- As a visitor: every item has a photo with a description, and every photo opens in both sizes. Every bundle can be booked. An item that somebody else has on that day cannot.
- As a customer: she signs in and sees her own bookings and no other. Nobody got an email about a booking from before.
- Again: the same name is refused and changes nothing, another name gives the same store, and demo/remove.sql takes one business away with its sign-ins and leaves the other as it was.

It passed as well with the clock of the computer one to six days ahead, so on every weekday, and on a computer in New Zealand, where it is already the next day. It also ran three times beside a working worker. In Chromium the store, its cart, account, policies and sign-up form, the owner's pages, some orders, the day's run and the crew's page were looked at, at 1360 and 390 pixels. No page reported an error.

A second look, as the owner of the business and as three of its customers, found and fixed in Relay, each with a check in pages-test.py or shared-test.py that fails on the version before:

- The rental terms stood in one block in the cart and beside "Create account". They keep their lines now.
- From 1341 to about 1475 pixels the balance of an order was cut off when a customer has a long name, until the table was scrolled. Dates go on two lines up to 1500 pixels now.
- On a phone a long name went on under the initials and not beside them. On Documents the amounts stood on the other side of their column than its title.
- The buttons under "Recommended for your rental" in the cart touched each other.
- The owners of all stores on one Relay together could save their sign-up form 12 times in five minutes, and put a text of an email back 12 times, because both were counted like signing up. Now they are counted for each owner, like the rest of the Emails page.

Seen then and changed since: Overview listed a request for a quote under Needs attention, but not a booking that waits to be reserved. See [What waits for the store](#what-waits-for-the-store). Left as it was: the address `/#Storefront`, which no button leads to, shows the customers under the title Storefront.

Not tested: the command on a Mac, for which README.md is written, and whether the rental terms would hold up in court.

## The page of an order

An order is a page and no longer a dialog. office-rules-test.mjs checks what it says of an order in every state: the pills, the five steps, the note on top and the next step, which is only offered where the server takes it. pages-test.py, in Chromium, goes through it as staff do:

- From the list to the page and back: the address, and the list as it was left, with its search. A link to an order, a reload, and one that is not there.
- "View history" and "Edit order" open above it, and closing them leaves it as it was. Handing over, counting back, a charge, another end, money in and out, a deposit and a cancellation each start there and are seen there afterwards.
- With a deposit held on a card, "Edit order" and "Cancel order" are not there, and the page says why. Somebody else's change while a form is open leads back to the page, with what happened.
- A deposit that the card let go of by itself stands there also after the return, with the day and the buttons to take it again. The email about it sends the owner to this page.
- What is still owed back stands there after the return as well: money that was paid too much, by card and by hand, for the owner and for somebody who may not refund to a card, and a hold that ran out. Each has its button, and the button opens the form with the amount.
- When the plan is over, the order says so and offers no card payment.
- Two businesses in two tabs: the first tab asks which one it is about, "Go on with" leads back to the open order with what was typed, and nothing was saved into the other one. Somebody else's sign-in in the second tab is not taken back.
- The order form keeps its total and its button in sight on a phone, whatever is unfolded. A refusal stays until the next try, also over the refresh that comes every 30 seconds. After a button that goes away, and after Back, the keyboard goes on where it was.
- A day that takes no more jobs is named with the number it has and the number it takes.
- Looked at next to its picture at 1440 pixels, and at 1024, 768, 430, 390 and 320 pixels, on phones in WebKit too. Names of 45 letters, amounts of seven digits and long words of a store's own move Overview, Orders and an order sideways at no width. On a phone that shows everything twice as large, which leaves 195 pixels, the three stay inside the screen as well, one thing stands below the other, and no word breaks into its letters.

## What waits for the store

The rows of Needs attention come from app/attention.js, and so does the number at Overview in the menu. Whether a request waits for the store is decided in app/waits.js. The checks without a browser are in desk-rules-test.mjs and office-rules-test.mjs:

- Whose turn it is with 14 kinds of request, each in a store that confirms bookings itself and in one where the payment does: unpaid, paid in part, paid and given back, with a deposit held, with the card page open, closed a moment ago or closed days ago, with a time that is over, from before Relay noted a time, with nothing to pay at first, and with a coupon that was used up meanwhile. Also in a store that takes no cards.
- What each row says and opens, the order of all kinds of rows, and that 60 requests stay below an accepted quote and an order that is short of stock.

In pages-test.py, in Chromium: two requests from the store come up on Overview while it is open. The number in the menu, the one on the card and the figure above it go up by two as well. The one that is paid in part goes first and says how much, and the list of orders offers the same step for it. The other one is reserved from its row, and the row goes. A canceled one goes too. In a store where payments reserve, an unpaid one is not counted, and the list of orders asks nobody to review it. The figure "Needs attention" opens all rows of the card on the same page; that every other figure opens a list with as many orders as it says is in office-rules-test.mjs. The search at the top opens with Ctrl K, finds orders, customers with their orders, and items, and Enter opens what is chosen.

Looked at with 1, 6 and 60 requests and long names, at 1360 and 390 pixels, as Owner, Manager, Clerk and Viewer. A crew has a page of its own and gets none of this.

## Card refunds that failed

A refund to a card that fails is listed under Needs attention until it is settled. That is worked out from the payments of the order, in app/refunds.js. The checks are in the files that had the subject:

- desk-rules-test.mjs: what the row says after each way to fail and each way to settle it, in one or several steps. A new refund that is on its way, goes through or fails again. Two failed refunds of one card payment and of two, a kept deposit, a canceled order that failed before or after its cancellation, a refund that nobody can know about, orders from before this. Where the row stands among the others, what somebody reads who had the order open when it was settled, and that 5,000 orders with failed refunds take no noticeable time.
- orders-test.mjs: its random steps let Stripe decline a refund and staff say that nothing is to be given back. After each step it holds that no more can go back by hand than is on the order, and that no more can go back to a card than Stripe has of it. The difference is exactly what was given back by hand. For every refund that somebody waits for then, all of this is tried: declined again, refunded, failed again, given back in cash, and the button. Apart from the random steps: a refund that fails when the order is a draft again, cash with a day before the card refund failed, cash that is for something else, and a deposit that was kept.
- payments-test.py, with the real server and worker: a refund that fails later, one that had gone through and fails, one that Stripe declines at once. Cash for an order that was only paid by card, up to the amount and not a cent more, and that Stripe is then not asked for the same money. Who may press the button and what the activity log says. What a Viewer and a crew are sent, a canceled order, a deposit that was not released, and that a customer who still waits is not anonymized.
- outage-test.py: a refund that never reached Stripe, and one that nobody can look up any more. While Relay is still asking, nothing is listed.
- pages-test.py, in Chromium at 390 and 1360 pixels: from the row to the order, "Refund it again", a part in cash, the row with the rest, what a Viewer reads, and the button with its question. A draft that holds the money of a failed refund, and what the order says when another card payment was refunded since.

What the reports, the tax and QuickBooks make of a refund that fails is checked by the suites that were there before.

## The store's own words

In the repository:

- wording-test.mjs, in verify.sh: a store with its own words finds no rental, equipment, rent or customer in what customers see, what staff see or what Relay sends. What stays on purpose is listed with a reason in the folder wording. For a store with the standard words, 375 sentences and 103 emails, texts and documents read as in the saved copy from the version just before, except for the changes listed there. The test was tried with mistakes put in on purpose: a changed standard email, error and document, a word the store does not have, a new leftover and a file on no list. It found each one.
- words-test.mjs, in verify.sh: the ready sets, plurals, "a" or "an", what an owner may type (markup, 300 letters, numbers and other alphabets are refused, and an empty field means the standard word), a word that is saved twice, the emails about accounts and the file name of a document.
- words-test.py, in verify.sh, passed 40 checks: only the owner and a manager save words; settings saved by a page from before keep them; one sentence in each place they reach; an email the owner wrote stays as typed.
- texts-test.py and quickbooks-test.py: "set up your event" in a text, and the product "Events (Relay)".

In Chromium, with stand-ins for Twilio, Resend, Intuit, Umami and DNS. Nothing answered for Stripe and SignuDoc; their states were written into the test database.

- The whole app was walked through as visitor, customer, owner, manager, clerk, viewer and crew, the owner also at 390 pixels, with an order and a quote in every state and every card of Connections connected, waiting and broken. This was done with invented words and with each of Hire, Events, Decor and Party, about 21,300 texts each time. A script looked for "a event", "1 events" and the like, and the sentences with a store's word in them were read. The only usual words left were in emails sent before the store chose its words.
- The same walk with the standard words, on this version and on the one before: every sentence that differs was changed on purpose.
- Words that change while pages are open: a clerk with a half-written order is asked to refresh and loses nothing, a quiet page takes the new words by itself, and a visitor with an open cart can still book.
- Odd words, such as names that code uses, one word for everything and Vietnamese letters, open every page and PDF without an error. Markup, web addresses, hidden characters and a word of a million letters are refused, and the saved words stay.
- The version before on the database of a store with its own words reads, sells and saves, in the standard words. Saving its settings form drops the store's words.
- Words of 24 letters at 320, 390 and 1360 pixels: no page scrolls sideways and nothing overlaps. The cart works by keyboard alone at 320 pixels. axe finds nothing that comes from the words.

Found and fixed by it: saving Settings twice after a change of words kept Relay's emails about accounts as if the owner had written them; a word with a capital İ could be saved once and then stopped every later save; closing the cart on a phone lost the place of the keyboard; and a row of the contract editor was wider than a phone of 320 pixels.

Seen and left as it was: a made-up word of 24 times w or m makes Customers, Connections and Settings scroll sideways by 20 to 62 pixels on a phone of 320 pixels. The table of the ready-made contract scrolls sideways in the editor on a phone, and axe asks for a way to reach it by keyboard; it was so before.

## Three last reviews: money, privacy, upgrade

The reviews looked for mistakes in the app with all its features. What they found is fixed and has checks in the suites above. The new checks were also run against the version before the fixes.

**Money.** All 14 findings were reproduced on the version before, and at least one check for each fails there. Two of them, the balance of a canceled booking and the words "Rain check used", are tested in the rule the pages share, and the pages were looked at.

- 1,380 random steps of bookings, payments, refunds, cancellations and rain checks in USD, GBP, EUR and CAD. After each one the order, payment page, emails, reports and the Stripe stand-in were compared to the cent, with no difference. Some steps found nothing to do.
- QuickBooks stand-in in USD and GBP: a refund that fails before and after it was sent there, and one that fails after it went through.
- Six people adding cash at once, and a card payment, cash, an edit, two refunds and a cancellation in the same moment. Every answer of "saved" was there once.
- In Chromium at 1360, 390 and 320 pixels: an order with a refund that is not finished, the cancel dialog, a canceled order and the list of orders. The refused checkout was looked at at 390 pixels only.

**Privacy.** At least one check of every fix fails on the version before, with two exceptions that were not seen failing there: the sign-ins of a deleted business, because the old version stops the test earlier, and that a typed number does not tell whether it gets texts, because that check was corrected after the run. shared-test.py checks that anonymizing leaves a final invoice what it prints and no more, and that the sign-ins of removed people and deleted businesses go while those of people who work elsewhere stay. private.py checks that a crew cannot open the preview of an offline store, and access.py that the operator's inspection has no customer's name.

**Upgrade.** upgrade-test.sh starts the new version on the old tables: /health answers 503 "outdated", and the worker refuses with one alert and changes nothing. After the SQL files both work. A failing pg_dump and a folder that cannot be made give the reason in the log and leave no file. Tried by hand and not in the repository:

- PostgreSQL that takes only TLS 1.3, with a certificate of a private authority: the SQL files, the worker and pg_dump with verify-full, require and no-verify.
- The web service killed at each of the 26 points of a booking: the booking and its email are both saved or neither.
- The worker killed at 100 points of a round, and at 180 points of a round that sends 14 bookings to the QuickBooks stand-in. After the next rounds nothing was there twice and nothing was missing. QuickBooks of a store whose worker was killed waits up to three minutes.
- The worker of the version before next to two new ones, five times: every email and text went out once. That was before orders noted that they wait for Stripe; two versions at once are not safe any more, see [When a service does not answer](#when-a-service-does-not-answer).
- The SQL files on 1.8 GB, with 300 stores, 210,000 orders, 600,000 emails and 2,000 photos inside items, while three clients read and wrote: the tables were locked for 2.3 seconds in all.
- Six upgrades of the version before while customers booked and staff saved. Of 273 answered bookings none was lost or doubled. In each run two or three requests got "Operation failed. Try again." and saved nothing.
- npm ci from the public registry into an empty folder.

## Three kinds of business

In one review a bounce house store, a balloon store and a table and chair store were run through Relay for sixteen days with a moved clock. It had 25 findings. All were real and are fixed. The new checks are in the suites above, and in each script that got some, at least one fails on the version before.

pages-test.py with pages-walk.mjs is new and runs in agreement-qa.sh, because that suite has a browser. None of the 11 checks it had then passed on the version before:

- Cancel order asks first and says who is told. A count that somebody typed stays when somebody else saves meanwhile.
- With a deposit held, Edit order and Cancel order are off, the order says why, and one press leads to what helps.
- A new order takes the postal code and address of its customer, and those of another one when that is chosen.
- The Back button in the editor of an announcement, the period of the reports, and what a viewer is offered.
- Where the keyboard goes on after Add and after booking.

In Chromium at 1360, 390 and 320 pixels, with axe: orders with a held deposit, late and canceled orders, the count and item forms while somebody else saves, the schedule, a new order with delivery, the payment page, setup, sign-up, invitations, the store with two pale accent colors, and checkout by keyboard. Also the packing slip, the printed invoice and the contract editor. axe names one thing there: at 320 pixels a table inside the contract editor cannot take the focus by itself.

Not tested by a script, only looked at: the steps of setup, the hint at sign-up, the heights and late days in the schedule. The amount that "Capture deposit" offers has a test for its rule, not for the page.

Checks changed on purpose: payments-test.py expected a second email with a payment link right after the one about the request, which has that link already, and a balance reminder on the day of the booking. cart-rules-test.mjs expected an older sentence about minimum days and notice.

## Two walks through real businesses

An equipment hire store with its first bookings, and a month of a tent and chair business, were walked through Relay from the first item to the reports. What they found is fixed. Two further reviews of the fixes had 26 more reports, two of them about the same thing. All 26 were real and are fixed, and for each at least one check fails on the code from before.

New scripts:

- life-rules-test.mjs and life-test.py, 91 checks, both in verify.sh, for the time between booking and return: when an order is late with and without times; a hand-over marked late and taken back; a return in part; another end with each kind of discount; later charges and their tax; a missing piece that was paid for and turns up; a price that is lowered; shortages and clashes. After each step they look at the stock, the store, which emails go out and what a clerk, a crew and a viewer may do.
- entry-test.py, 47 checks in verify.sh, for getting in: a new business from an email, a password and a name, with an address of its own when three of one name open at the same moment. What each link says it is for, and that it works once. The password from the sign-up counts only in the browser it was typed in, so whoever signs up with the email of somebody else does not get into their business. An email that has an account gets the same answer and another email, one an hour. Invitations, a new password, and the code of an authenticator, which is asked for only after the right password. Twelve tries for an email or a link, however it is written. pages-test.py goes the same way in Chromium, on a phone of 320 pixels and on a computer.
- desk-rules-test.mjs and desk-test.py, 18 checks, both in verify.sh: which changes may go through after somebody else saved, a save without an answer, searching, broken files, how long a sign-in lasts, and the sentence for whoever is signed out.
- pages-desk.mjs, with pages-walk.mjs in agreement-qa.sh, now 321 checks together: asking before a form closes, a typed order after a reload, two people saving at once, signing in again over a typed order, searching, importing, removing staff; the cart after a reload, Back, the card page and a new account in another browser; the coupon through five changes; hand-over, charges, returns and refunds as staff see them; prints as PDF; and a store whose trial is over.

"One booking through everything" in money-test.py follows two bounce houses by the hour and 20 chairs with a coupon: longer while they are out, back in two parts, charged for being late, paid in two parts, refunded in part. The order, its invoice, the customer's figures, the money by day, the sales tax report by both dates and what goes to QuickBooks have one total, $535, and one tax, $35.

The other suites got checks for what changed in their part:

- Payments: a refund that is owed again, not owed again or failed; a kept deposit needs a reason; a card page that is open while pieces come and go; the email for a deposit hold.
- Emails and texts: the emails before and after a trial ends; the total and what is left in one that waited; no button to pay when nothing is left; no date in numbers.
- Agreements: the button to sign after paying, in two emails, on the payment page and in the account, for nobody else, and not once it is signed.

The last new checks of these walks were run on the code from before them. operations-test.py passed 99 of 101 there, payments-test.py 145 of 154, emails-test.py 134 of 135, agreement-test.py 118 of 119 and texts-test.py 238 of 239. The rule tests, life-test.py and checkout-test.py stop there at something that was not in it yet, so the checks behind that point were run by themselves.

In Chromium at 1360, 390 and 320 pixels, with axe: the settings, the order in its states and every new form, orders with their filters, documents, reports, the schedule, the run, the crew's page, setup, the store with its cart, checkout and account, and the pages of a store whose trial ended. Nothing is wider than the screen; the tabs under Business scroll sideways on a phone, as before. axe names one thing, an empty heading over the Edit buttons in the Downtime list, which was there before.

By keyboard alone: hand-over and taking it back, a charge, another end, a deposit, a payment, a refund, counting back, "Save anyway", today's prices, choosing a customer, a document, and confirming an account.

By hand with stand-ins for Stripe, Resend and QuickBooks, before the last fixes: a new store from sign-up to publishing, and two bookings from the phone of the customer to the invoice. One was by the hour with a coupon, a longer return, a piece that came back late, a late charge and a refund in part. The other was a delivery with a card hold, missing chairs paid from the deposit and a refund that is owed again. All figures agreed after each step.

On paper, Letter and A4, a list of 58 items had all 58, each once.

Speed, before the last fixes: with 5,000 orders of five items, 1,000 of them upcoming, all shortages take 0.1 to 0.2 seconds, and longer cleaning times against every booking 0.4. With 5,000 orders and 5,000 customers the first letter of a search takes 38 ms and the next ones 2 to 13 ms.

Checks changed on purpose:

- A late item was away today only and is now away tomorrow as well. The tick for closure dates is gone. A delivery at 8:00 no longer waits for a collection at 20:00 of the same day.
- Stock below the bookings asks first. A deposit is kept only with a reason. An order keeps its prices, so a changed price of an item no longer stops it.
- life-test.py marks an email as sent before it takes the hand-over or the charge back, because two unsent emails now cancel each other.
- What stops a count is somebody else taking a payment, and no longer somebody saving a customer.

## What an order costs after it is booked

One more review looked only at the amounts on an order, whatever is done to it after the booking: a program with random orders, and the same by hand in the browser. They had 17 and 5 reports, and all 22 were real. The program found eight more while those were being fixed, among them a kept deposit that paid for a piece again after it had turned up, a count that raised the sales tax, and a later charge that Relay did not ask for. All 30 are fixed.

orders-test.mjs, in verify.sh, calls the app's own request handlers, with its arithmetic and its emails. Only the database, Stripe and the clock are replaced.

- First come the reports, step by step, with exact amounts. For each of the 21 that are about amounts or emails at least one check fails on the code from before. The 22nd was the crash of "+ Charge", which names-test.mjs and a page check cover.
- Then 40 random stores go through about 650 steps, the same ones each time, in half a minute. Each lives three times: with Stripe, with Square, and changing from one to the other with money open at both. Staff and visitors book. Orders are changed, handed over, made longer or shorter, counted in parts, charged for later and lowered in price. They are paid and refunded in cash and by card, with refunds that wait or fail and deposits that are kept and given back. In between the store changes its prices, tax, deposit rule, coupons, collections and questions.
- After every step: what is left to pay follows from what was done, and Relay asks for it. The emails have the right amounts, and the sales tax report adds up to the orders. A change that is taken back leaves what was there, and saving an order as it is changes nothing. At the end QuickBooks holds as open what Relay says is left.
- It also ran with other stores: 8,800 of them, about 140,000 steps, and 4,400 more, about 69,000 steps, on the code of that time. Nothing was found then.
- Other runs since then found three rare faults, which commit 9641727 has too. The first: an item can make an order cheaper, because it has no tax or because a customer's discount and a coupon take off more than it costs. When such an item was added after a refund and taken off again, the customer was asked for a part of that refund. The second: a piece was counted as missing and then as found while the customer was to get money back, and they were charged for a part of it. The third: after a refund that was partly for a missing piece and partly for money paid too much, QuickBooks got 46 cents less tax than Relay had collected. All three were fixed, with checks in orders-test.mjs.
- One more look at just those fixes worked out 73 cases by hand first and compared them with the app. The first of the three was not right: after a refund that Relay itself had asked for, the next item came cheaper by the same amount once more. That was in commit 5fabb72. Three faults were older. The customer was asked again for money that the store had given back, once a missing piece turned up that nobody had paid for. "They do not owe $110.00 any more" could take off more than it named. And a kept deposit that could not be refunded did not go toward pieces missed in the meantime. All four are fixed, each with a check in orders-test.mjs that fails without the fix. After that 4,300 other stores, 67,458 steps, broke no rule, and QuickBooks agreed with Relay in 1,200 more.
- Known and left as it is, because it needs several rare things on one order and is about a few dollars: two items added after a refund and taken off in another order than they came can leave $2 to $4 of it to pay again. When everything was given back and an added item brings the price to exactly zero, taking it off asks for the whole price again. On an order that is overpaid because a refund failed, pieces that were missed and found can change what goes back by a few dollars. So can a part of a kept deposit that could not be refunded either: it counts as kept, and no longer as paid for the pieces, until the store refunds it again.

A coupon beside a customer's discount in percent used to take off more than its items cost. With 10 percent and a coupon of $60, a chair for $20 beside a setup of $50 came to $47.30 with tax, and two chairs to $45.10. Now it is $49.50 for one, two or three chairs, and $62.70 for four, where the coupon is used up. orders-test.mjs has these amounts, the same with the discount on the customer's record, by hand as an amount, with a coupon in percent and with a longer rental. An order from before keeps $47.30 when it is saved, and gets $49.50 with today's prices, for another customer, or with its code taken off, saved and typed in again. A draft from before is booked and sent at $47.30, and a quote that went out before is booked at the $47.30 that the customer accepted. That was wrong in the first version of this change, which left such a quote unbooked. Somebody else then worked out 40 cases by hand and compared 47,492 random orders with a formula of their own, and 12,096 steps on orders made by commit 3b0d610 with what that version does: they differ only where the new rule is meant. In the browser, at 390 and 1360 pixels, one order had the same amount in the form, on its page, in the emails, on the invoice and the quote, on the customer's page to pay, in the card payment and in the reports, for staff, a signed-in customer and a guest. 4,000 random orders with random prices, coupons and discounts then get something more: none is cheaper before tax, none costs less than by the old rule, and wherever the two take off less than the items cost, nothing has changed. The random stores check the same after each change of an order. The rule was broken on purpose in five ways, and the script failed each time.

The program of the review checks more and is not in the repository. It takes made-up stores through random steps in the same way, through the app's own handlers with the database, Stripe and the clock replaced. It ran with 900 stores at each of 11 starting points, about 179,000 steps, and found nothing.

After that somebody who had not seen the work read the changes and opened 892 orders of the version before in this one. Two things were wrong in the app and are fixed, each with a check in orders-test.mjs that fails without the correction: "Edit order" took a later charge off that was already paid, without asking for a refund first, and an email that had waited could say "Nothing is left to pay." while the store still had to decide about a refund. The random steps now take later charges off in the form, too. That was after the longer run of the program above.

New in the other suites: life-test.py puts a wrong count right before and after its email left, and changes the deposit rule before a booked order gets one more piece. quickbooks-test.py checks what is open there after a refund that lowered the price.

Orders from before, tried by hand and not in the repository:

- 20,000 orders as the version before saved them, 7,654 of them with a price that stayed at another end, have the same total, tax, balance and lines. None of them had a charge that was added later.
- The tax of such a charge is worked out in another way now. Of made-up orders with one, every fourth comes to one cent more or less. With both a discount and an item without tax most differ, by up to $2.91 in this trial.
- An order as versions before commit 59cb2f7 saved it does not say how its discount and deposit were worked out. Edited now, it takes the customer's discount, the coupon and the deposit rule of that day, and cannot be saved with a coupon that was deleted. One saved by versions from there to c7cf998 has the discount and the coupon, but not the deposit rule, nor which items a coupon for collections was for. Those two are taken as they are that day.

README.md says under Upgrading what to look at on such orders.

In Chromium with a stand-in for Stripe: "+ Charge" on the order form, a charge after a kept deposit went back, "They do not owe that any more", chairs that are missed after a refund, a wrong count that is corrected, keeping a deposit and giving it back, "Change the return" with both prices, and the amount a card payment starts with. axe found nothing on them, and nothing was wider than the screen.

Checks changed on purpose:

- pages-test.py: an order whose price stayed shows what each item costs for the time it is charged for, in place of a line "Price adjustment". Its total, tax and balance are the same. Item performance now counts a charge that came later at its own price: $43.18 for the item in place of $48.93, with the same sum.
- life-rules-test.mjs: such an order has no amount in the field for what came off its price.
- checkout-rules-test.mjs: the answer about a delivery goes with the delivery, also when the store no longer asks the question.
- books-life.mjs, the random bookings for QuickBooks, is stricter: what is open there may differ from what Relay says is left only by refunds of which the store did not say whether they are owed again.

## The store page on a slow phone

What a visitor waits for, and what a page does that was open during an update. The checks are in pages-test.py, files-test.py, files-s3-test.py and names-test.mjs. In the browser:

- A store page asks for its data once, also in the address for an embedded store and for the preview of its staff. It asks before its script is there. The script stays under 850 KB.
- An owner has typed something and opens a part of the page that is no longer on the server. The page says that it has to be loaded again and keeps what was typed. In the version before, the whole page was gone. A page that could not load the screens of the staff says so, and Refresh opens it.
- On a phone the sign-up card is a slim bar. It is not there on the first screen, while a field has the focus, with something in the cart or while its own form is open. Closed it does not come back. A computer has the card.

Without a browser: a phone's copy of a photo is 540 pixels at most, upright, smaller than the one for a computer and no file more. Whoever may not see the photo does not get it. With S3 it is made from the small copy, which is fetched once, and while S3 is down the answer is an error that is not remembered. names-test.mjs fails when the part of the page for visitors uses a screen of the staff.

## Five known issues

Five things that were known and left open in commit 9641727 are fixed: what a visitor could learn about an email address and do to somebody else's cart, the speed of large stores, three emails for a booking that is paid at once, an announcement that could not be stopped after the plan ended, and a second invoice in QuickBooks after a restored backup. The checks are in the parts above and in [Large stores](#large-stores). In Chromium at 390 and 1360 pixels the same steps were walked through on that commit and on this version:

| What was done                                                                  | Commit 9641727 | This version                       |
| ------------------------------------------------------------------------------ | -------------- | ---------------------------------- |
| From "Request booking" to the receipt, in a store with 5,000 orders            | 3.4 to 3.6 s   | 0.4 to 0.5 s, the first time 1.0 s |
| Emails to a customer who books and pays by card                                | 3              | 1                                  |
| The same with a security deposit, an agreement and an invoice                  | 4              | 1                                  |
| An announcement to 40 people. The plan ended after 30, and was renewed later   | all 40 got it  | stopped by the owner, 30 got it    |
| Invoices of one booking with another customer and day, after a restored backup | 2              | 1                                  |

Checks changed on purpose:

- checkout-test.py expected the fourth quote request of one address to be refused. It comes in now, and only three are confirmed there by email.
- news-test.py expected a quote that became a booking to take the cart of that address along. The cart stays, and the email about it does not go out.
- payments-test.py expected the invoice of an automation in an email of its own. It is in the one about the payment.
- orders-test.mjs has a stand-in for the database, which now knows the new way to save. No rule and no step was changed.

## Large stores

Relay used to read and write all of a store for each change. Now it keeps the store in memory and saves the rows that changed. Commit 9641727 and this version were measured in turn, three times each, on a new copy of one database: a store with 5,000 orders, 3,000 customers and 800 items, and 200 stores with 40 orders each. The computer had four cores and did other work beside it. PostgreSQL ran without fsync, as in all suites here.

| In a store with 5,000 orders                          | Commit 9641727                          | This version                              |
| ----------------------------------------------------- | --------------------------------------- | ----------------------------------------- |
| One booking, nobody else there                        | 1.9 to 2.8 s                            | 0.12 to 0.20 s                            |
| 40 people book different things at once               | 9 booked, the others refused after 20 s | all booked, the last after 4.7 to 5.0 s   |
| 100 people at once                                    | 9 or 10 booked                          | all booked, the last after 11.1 to 12.2 s |
| Staff save an order, a payment, a customer or an item | 2.1 to 2.8 s                            | 0.22 to 0.33 s                            |
| The first look at the store after a start             | 1.7 to 1.9 s                            | 0.8 to 0.9 s                              |
| The next booking after a change by hand in SQL        | 2.1 to 2.6 s                            | 0.6 to 0.9 s                              |
| Staff open Relay                                      | 0.20 to 0.26 s                          | 0.14 to 0.19 s                            |
| The store page                                        | 6 to 9 ms                               | 8 to 10 ms                                |
| A booking at a small store                            | 55 to 67 ms                             | 22 to 27 ms                               |
| A page of another store while 40 or 100 people book   | the slowest 0.10 to 0.13 s              | the slowest 0.07 to 0.38 s                |
| A round of the worker with ten such stores            | 14 to 15 s                              | 7.4 to 8.1 s                              |

A page of another store was quicker before, because the web server mostly waited for PostgreSQL then. Two web servers, tried once with the worker and staff beside them, booked 40 people in 5.8 seconds. The round of the worker was measured before the parts were combined.

New checks, all in verify.sh but the last:

- lists-test.mjs makes 300 random changes to two stores, in one by the app's way to save and in the other as whole documents. After each change every value of every table has to be the same in both, and what is in memory the same as in the tables. Then come errors and refusals of which nothing may stay, changes by hand in SQL, three processes that make 120 changes in turn, a server that is far behind, also by 300 changes of 1,000 rows each, a store's page that tries to save another store, the SQL files of an earlier version, a store that does not fit into memory, orders moved to another store, and a store put back from a backup.
- large-test.mjs counts what a change asks of PostgreSQL in a store with 2,000 orders, and not milliseconds. A booking moves 12 KB, reads 5 rows and writes 3. Before, it moved 1,703 KB and read more than 32,000 rows. It uses the plan that PostgreSQL may keep for all stores, which is the worst case for a large store beside many small ones. It also fails when a file saves a store in another way.
- outage-test.py lets 40 people book at once in a store with 5,000 orders while the worker goes over the stores. All get it, each has a booking of their own, and other stores answer as usual. On commit 9641727 24 were booked and 16 refused.

Nine rules of the new way to save were broken on purpose, one at a time, and lists-test.mjs failed for each.

An independent look at the new way to save compared 51,000 random changes with the SQL files of commit 9641727 and found no difference. Two faults were in reading. A second web server or a worker that had not looked at a large store while about 100 customers or items were removed could not open it any more: "Operation failed. Try again." after 12 seconds, also for a booking. And a store's document that was replaced by hand in SQL with one without any list went on showing the old ones. Both are fixed, with a check each in lists-test.mjs.

Tried by hand and not in the repository:

- 7,500 more random changes with lists-test.mjs. orders-test.mjs with 1,200 other stores and 18,947 steps broke no rule, and neither did 1,400 more on the finished version. From another starting point one store in 300 did, on commit 9641727 too. That is fixed, see [What an order costs after it is booked](#what-an-order-costs-after-it-is-booked). 600 random stores ended the same, with the same emails, on commit 9641727 and on this version.
- 31 random runs of 400 or 500 steps by another script, with three processes, both database roles, ended connections, answers that got lost and odd values, compared with the SQL files of commit 9641727: the documents were the same at the end.
- Three processes with four people saving in each, while somebody changes the store by hand and cancels statements: 318 bookings were confirmed, and each is there once.
- Two web servers and the worker for 150 seconds, while PostgreSQL's work was canceled or its connection ended about 70 times: 40 bookings, 42 changes by staff and 213 by hand, none lost or doubled. Whoever was hit read "Operation failed. Try again.", and nothing of that was saved.
- A dump of 61 stores, restored to a new database, gave the same stores.

Known and left as it is:

- Staff who save while others book can read "Orders or settings changed. Refresh before saving.", because each booking counts as a change of the store. With a booking every few seconds 42 of 79 changes went through, and none of 49 with three visitors who booked again and again.
- Staff get all orders with every answer. That is most of what they wait for at a large store.

## When a service does not answer

A review of what happens under load and while other services are down had 14 findings. Eight were repeated on commit 92c3baa, the version it looked at; the other six were clear from the code. All are fixed, and at least one new check for each fails on that version. Two further reviews then looked for what those fixes had missed and had 14 more findings. 13 led to a change of the code or of README.md. The last one, a booking email that can arrive twice after more than a day without Resend, is meant that way.

outage-qa.sh runs the real server and worker. Its stand-in for Stripe keeps sessions, payments and refunds. It can answer late, do the work and drop the line, drop the line without doing it, or refuse everything:

- A refund, a kept deposit and a checkout whose answer got lost. A second press or the worker finds out, and Stripe did each once. Until then nobody can change the order.
- News in the wrong order: a late answer about a deposit while a newer refund waits, the news that a refund began after the news that it failed, and the worker's late answer while somebody presses again.
- A payment link that asks for money whose refund failed: it is closed, or the owner reads that it was paid too much.
- The customer's own page for a deposit: three taps at once, paying for the booking first, a form that got lost, and no news from Stripe.
- Stripe refusing everything for an order that waits, a link, a deposit, a customer who pays and an owner who connects.
- Nine customers paying at nine stores while Stripe takes four seconds, and nine opening an account while Google does not answer. The pages of other stores load as usual.
- A store that somebody is changing, looked at by a visitor, staff, the team page and the business page. Twenty bookings that wait in line, and eight people who hang up while they wait.
- What is saved, or typed into the database by hand, is on the store's page at once. Whoever comes with a made-up cookie gets the page that is ready for strangers.
- PostgreSQL ending all connections under the server and the worker, also while emails are on their way.
- A bucket for backups that does not answer, that fails in the middle of a copy, and that works again. The copy is the same, byte for byte, and the dump is made once.

The first version of the script had 39 checks, of which 10 passed on 92c3baa. The review added 19, of which 18 were seen failing on the build before it. Nine checks in emails-test.py came from the review too, and seven of them failed there.

By hand, before the change for large stores, on a store with 5,000 orders and 60 other stores on the same server:

- 16 people looking at the large store at once: 128 pages, the slowest in 1.8 seconds, none refused. At ten stores beside it 400 pages, the slowest in 0.4 seconds. Before, 16 of 51 and 60 of 120 were refused.
- 40 people booking the last item, and the last place of a day: one booking and one email each time.
- 60 people who booked and hung up within two seconds: one of them was booked, and the next customer was served in 2 seconds.
- 40 people with a made-up cookie at once: all had the page after 0.6 seconds, before 3.0.
- Two web servers on one database, on Node 24 too: 30 changes on one were on the other's page at once, and the last item went once.
- Resend down for an hour, with the clock moved: all ten emails left in the first round after it. Resend taking 8 seconds for each email with about 60 waiting: a new booking's email left after 168 seconds.
- A bucket that takes connections and never answers: a booking's email left within 40 seconds, and /health stayed well. A dump of 2.6 GB was copied to the stand-in in about three minutes.
- Twilio cut off or unreadable for five rounds: one text on the phone.
- SignuDoc silent with 60 open agreements: a round of the worker took 23 seconds. Ten owners who waited for SignuDoc, Twilio or Intuit were told so after 8 to 15 seconds, and other stores loaded in 0.3 seconds or less.

In Chromium at 390, 320 and 1360 pixels: an order that waits for Stripe about a refund, a kept and a released deposit. "Ask Stripe now" was pressed at 390 pixels, and axe looked at the refund at 1360 and found nothing.

An old and a new version running at once gave a waiting refund back twice when a review tried it. No code of the new version can prevent that, so README.md says never to do it.

## The store's own day

A server on UTC counts the wrong day in the evening of a store in New York. Orders, quotes, coupons, deposits, stock, offers, announcements, letters and the example of a contract now all take the store's day. The suites count days the same way. Those of commit 9641727 also passed between midnight UTC and midnight in New York. This version was tested by day there. One can fail: visitors-test.py, when midnight in Chicago falls inside its run. Two tests were changed on purpose: contract-test.py expected the date of UTC on a quote for signing on paper and now expects the store's, and agreement-test.py counts its reminders from the store's day.

## The date of a payment

Staff can choose the day of a payment, a refund or a deposit that changed hands outside Relay, and change that of a payment or refund later. The checks are in the files that had the subject:

- life-rules-test.mjs: which days are taken, each refusal word for word, a refund that would come before its payment, a payment that would go behind its refund, and which rows of an order can get another day.
- figures-test.mjs: random orders whose payments were typed in another order than they were made give the same sales tax, money by day and tax shares as the same orders typed in order. The list itself is never sorted. Worked examples have a refund that is typed after a cancellation, dated before it and after it.
- orders-test.mjs: its random steps choose days and change them, and one more rule says that on no day more had gone back than had come in.
- money-test.py: a payment without a day, as from a page that was open before the update, gets the store's today, also in a time zone whose day differs from the server's. The email names another day than today, the activity log has both days of a change, nobody is written to about a change, and what a Clerk, a Crew and a Viewer may do.
- pages-test.py: the form in a browser whose day is not the store's, the sentence about an earlier month, a refusal that keeps what was typed, the list by day, and the button "Change date", which a card payment does not have.
- books-test.mjs and quickbooks-lives.mjs: random bookings get payments with another day, and payments that are in QuickBooks move. In the end each entry there has the day it has in Relay, and money by day is the same in both. Once all is there, one more date is changed: nothing but that date may follow, above all no change of the invoice. The random weeks check the days after a restored backup too, unless the owner said "Yes, use it" to an entry of another day.
- quickbooks-test.py: a changed date reaches QuickBooks once and changes nothing else on the entry, also when the answer is lost or the worker is killed in the middle. Closed books, an entry that was changed, deposited or removed there, a payment and a refund of one day that part later, and entries from before this. A date or a booking that is put back to what it was while the answer to the change is lost. What somebody added to the memo. After a restored backup: a date that was changed since, and two payments of one amount and one day that are not taken for the same one.

Tried by hand and not in the repository: 30,000 random orders without a chosen day, 398 of them with a day out of order as after a change of the store's time zone. Payments, tax shares, money by day, customer figures, 6,000 sales tax reports and what goes to QuickBooks were the same as with the code of commit b94101f. Fourteen rules were broken on purpose, one at a time: nine about days and figures and five about the way to QuickBooks. life-rules-test.mjs, figures-test.mjs or books-test.mjs failed for each. 1,500 stores went through random weeks in which a backup was restored 842 times and payments got another date. Nothing was in QuickBooks twice, and nothing was on another day than in Relay unless the owner had said "Yes, use it" to it.

No real QuickBooks company was used. README.md lists what to try with one.

## Upgrade and groundwork

| Check                                   | Observed result                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New tables on an empty database         | The SQL files applied twice without an error.                                                                                                                                                                                                                                                                                                                               |
| Upgrade                                 | A database made with the SQL of a15d017 and filled, once with samples and once by that version's own regression run, was upgraded twice. All 40 tables, and the stores as the app reads them, kept their contents. A deliberately broken upgrade made the test fail. A domain from the version before becomes a proven one, once, and roles from before have no crew.       |
| Previous version on the new tables      | Its own verify.sh, payments-qa.sh and agreement-qa.sh passed on the database upgraded with the groundwork. With the SQL files that came with the fixes for outages, verify.sh, payments-qa.sh and texts-qa.sh of commit 92c3baa passed.                                                                                                                                     |
| Upgrade from commit 9641727             | A database that commit 9641727 had used kept everything: open card pages, holds, waiting emails, carts, an announcement with 10 of 30 sent and QuickBooks. Links in old emails still worked. The old web service stayed up while the SQL files were applied twice and guests booked. All 378 bookings were there once, and two requests read "Operation failed. Try again." |
| SQL files of 9641727 under this version | Four bookings at two stores were refused with "Operation failed. Try again.", and every store was as before. With the SQL files of this version applied again, everything worked.                                                                                                                                                                                           |
| Nothing visible changed                 | The groundwork and the build before it ran side by side on copies of one database. 494 GET replies for Owner, Manager, Clerk, Crew, Viewer and a guest were the same. The same bookings, payments, status changes, counts and refusals gave the same replies, emails, history and stored records. The only differences were the intended ones after erasing a customer.     |
| Upgrade while in use                    | The previous version kept serving three stores under constant load while the SQL files were applied twice. All files went through, 6 of about 1,000 requests were refused with "Try again", and every order that was accepted was there afterwards. The previous version's own SQL files cause the same few refusals.                                                       |
| Worker                                  | The previous and the new worker made the same emails and left the same records on copies of one database with every kind of reminder due and with old and new emails waiting. One store with a broken time zone did not keep the next store from its turn, and the run ended with exit code 1.                                                                              |
| Limits                                  | 250 requests from one address passed and the next was refused, while another address and another store still got in. A made-up address in front of the real one changed nothing, and neither did a made-up sign-in cookie. Sign-in and sign-up stayed at 12 for each email from changing addresses.                                                                         |
| Erasing                                 | Three records with one email in different capitals were refused while one booking was open, and then erased together. A search of eight tables found no name, email, phone or street of theirs. An old payment link answered 404.                                                                                                                                           |
| Store pages                             | The replies hold neither the store's starting address nor its crews or its daily limit, also with accounts set to Browse.                                                                                                                                                                                                                                                   |
| Connections                             | Owner and Manager can open it, other roles get 403 and visitors 401. With temporary test cards: owner-only actions, a refused foreign origin, rollback on a fault, one email for one problem, and the limit of 12 tries.                                                                                                                                                    |
| S3 that hangs                           | A request gave up after 20 seconds in all, where the previous version was still waiting after 30. Deleting a business returned after nine seconds and kept the file names.                                                                                                                                                                                                  |

## Recovery and publishing on this release

In the built-in browser an isolated business login requested recovery and verified its mailbox. The test platform operator signed in, reviewed the case, recorded a simulated callback reference and confirmed with fresh MFA. The claimant opened the independent completion link. A wrong handoff code was rejected. The correct code allowed a new password and authenticator. Eight new codes were displayed. The previous password failed and the replacement credentials worked.

A separate disposable store on port 3188 rejected a mismatched confirmation. After correct confirmation the UI showed seven of seven steps complete. The guest store displayed the saved headline and tripod. A local guest added it to the cart and received booking request number 1. Take offline returned the store page to HTTP 404.

The service tests also verified cancellation, denial, non-operator rejection, incomplete verification, replay refusal, old session and code invalidation, incomplete and stale publication rejection, draft isolation, updates to the live design and anonymous booking. The local installation on port 3177 passed a backup and restore rehearsal, two migration passes, workspace, configuration and preference comparisons, health checks and the recovery-page check.

## Remaining boundaries

No live external mailbox, independent customer identity, telephone carrier, public hosting or external DNS was involved, and no real account at Stripe, Square, Resend, Twilio, Intuit or any other service. The callback and mailbox were simulated. A support professional remains responsible for the independent evidence check. No existing business was published or taken offline. No payment was made.

Not tested:

- Real iPhones and Android phones and their cameras, Safari itself and Firefox, a screen reader, and a printer. What stands in for an iPhone is under [iPhones](#iphones). Prints were saved as PDF.
- A real S3 bucket with versioning and a lifecycle rule, and one that takes a backup in parts.
- Real accounts at Stripe, Resend, Twilio, Google, Intuit, SignuDoc or S3 during an outage, Relay's own subscription page while Stripe hangs, and texts that wait while other services hang.
- Stores with more than about 6,000 orders, more than 100 people at one store, running for days, a network between Relay and PostgreSQL, and several web servers while Stripe sends them news of one subscription at once.
- The suites on Node 24, which README.md asks for. They ran on Node 22.
- A real certificate from Let's Encrypt, a real domain at a real DNS company, Railway, a real proxy or CDN in front of Relay, and reCAPTCHA on a store's address.
- The upgrade of a hosted database, and the desktop app on macOS for this version.
- Google Maps itself (the links were checked, not opened), real drives and traffic, and postal codes against addresses of real customers.
- A real Resend account with a store's own domain, that domain's DNS company, and how mail programs show the emails, also the one that has a payment, the agreement and an invoice in it, and long words of the store's own.
- Texts with a real Twilio account, real phones and phone companies, Twilio's approval of a number, and texts on the desktop app. What Twilio answers is taken from its documentation.
- Umami in the container that README.md describes (a build of the same version was used), and months of real visitors.
- A real Intuit account (README.md lists what to check with one), whether QuickBooks finds refund receipts by when they were last changed, whether a customer's statement there shows the memo, Intuit's own button image, and a store with real books of many thousands of customers.
- A real Square account: see [Card payments with Square](#card-payments-with-square).
- Stripe's own card page (Back was tried with a page in its place, and the email that waits for it with the time Stripe is asked to end it), a store in a frame on another website in browsers that keep nothing for it, and mail apps that open links in a browser of their own.
- A day with several hundred quote requests.
- Random bookings in AUD, random steps after the booking in anything but US dollars, and the sentence on the payment page for an amount under 50 cents.
- Spreadsheet programs themselves (the files were read by a script), and whether the way the sales tax report counts fits a certain state's form.
