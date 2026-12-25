# Relay

Relay is booking and storefront software for equipment rental businesses: items with photos, orders, quotes, customers, a rental calendar, delivery runs for one or more crews, reports with sales tax, a public store that takes bookings and quote requests, Stripe payments and deposits, customer emails and texts, visitor stats, QuickBooks Online, rental agreements, staff roles, two-factor sign-in and account recovery. A store can say rental, equipment and customer in its own words. Businesses use it on a Starter, Growth or Pro plan.

This repository holds the core rental app only. The marketing modules of the original Relay bundle (Social Studio, Forme Studio, Funnels, Growth outreach and Social Listening) were removed. The app does not need them.

Where to look:

- **You run a rental business.**
  - To begin: [Getting started](#getting-started), [Launch review](#launch-review), [The store's own words](#the-stores-own-words), [Subscription, size and security](#subscription-size-and-security).
  - Every day: [Orders](#orders), [From hand-over to return](#from-hand-over-to-return), [Crews and the day's run](#crews-and-the-days-run), [Working in Relay](#working-in-relay).
  - What you offer: [Your store](#your-store), [Items, bundles and returns](#items-bundles-and-returns), [Photos and files](#photos-and-files), [Checkout questions, quotes and jobs per day](#checkout-questions-quotes-and-jobs-per-day), [Store domains](#store-domains), [Visitor stats](#visitor-stats).
  - Money: [Setup time, delivery and deposits](#setup-time-delivery-and-deposits), [Card payments, refunds and deposits](#card-payments-refunds-and-deposits), [Customers, reports and sales tax](#customers-reports-and-sales-tax), [QuickBooks](#quickbooks).
  - Writing to customers: [Emails](#emails-to-customers), [Texts](#texts), [Rental agreements](#rental-agreements), [Contracts](#contracts).
- **You run Relay on a server:** [Deployment checklist](#deployment-checklist), [Settings on the server](#settings-on-the-server), [Upgrading](#upgrading), [Turning on card payments and email](#turning-on-card-payments-and-email), [The store's own address for email](#the-stores-own-address-for-email), [Texts](#texts), [Store domains](#store-domains), [Visitor stats](#visitor-stats), [QuickBooks](#quickbooks), [Rental agreements](#rental-agreements), [Storage and database roles](#storage-and-database-roles), [Security operations](#security-operations), [Local regression checks](#local-regression-checks).
- **You change the code:** [Local regression checks](#local-regression-checks), [Adding sentences](#adding-sentences), [Styling and fonts](#styling-and-fonts).

## Open the app

This is the way to try Relay on a Mac. It needs Node 24+ and Homebrew's PostgreSQL 16 in `/opt/homebrew`. For a server, go to the [Deployment checklist](#deployment-checklist).

1. Run `./launch.command` in this folder. The first time it makes a database, installs the packages and builds the app. Then it starts the worker and the web service. Leave the window open; Control-C stops both.
2. Open http://127.0.0.1:3177 and press "Create business". Give it a name, a store address and your email.
3. No email leaves the computer. To see the link that Relay would have sent, open a second window in this folder and run `source local.sh`, then `npm run inbox`. Open the link within an hour and choose a password of at least 12 characters. Setup opens.

A new business starts empty, private and with a 30-day trial of Growth. "Business" in the menu leads back to Setup, the subscription and the security settings.

- **From the old SQLite version.** A workspace that was brought over with `server/import.mjs` is called Studio and has internal Pro access without a subscription. Sign in as owner@relay.local with your staff password. If you never changed it, it is in the file `~/Library/Application Support/Relay/owner`.
- **Trying things out.** Use a separate browser profile for each test business. Try plans in a business you can throw away: a simulated plan stays. After "Simulate failed payment" you can go on for seven days, and after "Cancel test subscription" nothing can be changed, until you choose a plan again. Whoever uses the computer can read every waiting message. Do not turn on real email with a test database.

### A test business with half a year of work

An empty business shows little of what Relay does. This makes one that looks as if somebody had run it for six months. Relay has to be running, from `./launch.command`. In a second window in this folder:

```bash
source local.sh
npm run demo -- "Sunny Day Party Rentals"
```

It takes about 20 seconds and ends with where to sign in, the email, a password and the address of the store. The password is shown this once. The same one opens the sign-in of a crew and the account of a customer.

- **How it looks.** The theme "Party", the headline "Make their day unforgettable." with the small line "Atlanta party rentals" above it, a photo for the home screen, and a mark of its own as logo and icon, drawn for the example.
- **What it holds.** 29 items with photos, short facts, stock, deposits and prices by the day, by the hour, by the foot or once for all, under seven headings. The tents, the big inflatables and the balloon garland are delivery only. Three bundles, coupons, questions at checkout, delivery areas and miles, two crews, a store page with its texts, and a sign-up form. 18 customers and 41 bookings: finished ones over six months, among them a damage charge, missing chairs and a rain check, what is out and due today, the next weekend and the next two months. A booking request, a request for a quote and a sent quote are open. All dates count from today, and the same name on the same day gives the same store.
- **It is in Atlanta, Georgia.** The cities and postal codes are real, so that delivery areas and distances work. The sales tax is the 8.9% that [Georgia lists](https://dor.georgia.gov/sales-tax-rates-general) for the City of Atlanta from October 1, 2026, on every booking and also on its delivery. Only the public school pays none.
- **It is made up.** The people, streets and phone numbers do not exist, and emails end in example.com. The rental terms and policies are an example and not legal advice: have your own checked before you use any of it for real customers.
- **Your own name and email.** Any name works, and each name makes one more business. The store address comes from the name. If it is taken, the command says so and changes nothing. `--email you@example.com` after the name sets the owner's email, and `RELAY_DEMO_PASSWORD` a password of your own with at least 12 characters.
- **Its days.** The command records half a year at once. It gives each payment and deposit its date as staff do, so the activity log and the emails name that day. Staff cannot choose the day of a booking, a hand-over, a cancellation, an invoice or a rain check. The command sets those in the database at the end, for this one business. Emails and the activity log themselves are from the time you ran the command.
- **Only here.** Everything else goes through the running app, as its pages do, and the command refuses unless Relay runs on this computer with its email switched off. It does not turn on cards, texts, QuickBooks, visitor stats or a domain of its own.
- **Getting rid of it.** "Delete business" refuses, because the bookings hold money that was paid. In the same window run `psql -v store=sunny-day-party-rentals -f demo/remove.sql`, with the store address of the business. It removes the business with everything in it and the sign-ins that belong to no other one. To keep it and only close its store, use "Take offline" under Business.
- **The photos** in `demo/photos` come from Unsplash and are free to use under the [Unsplash License](https://unsplash.com/license). `demo/photos/README.md` names each photographer with a link to the photo.

## Owner workflows

### Getting started

- **Setup** remembers the last step on the current device. Set the time zone and the opening hours under Business profile. "Today" is the store's own day everywhere, by that time zone. Without opening hours, customers who choose times can choose any, also at night.
- **Currency.** USD, CAD, EUR, AUD or GBP. A new store starts in the money of its time zone. You can change it as long as you have no items and no orders. Nothing is converted.
- **Items.** Add them in Inventory, or import a list (see [Working in Relay](#working-in-relay)). Imported items stay hidden until you tick "Show in storefront" on each. An item that is on an order cannot be deleted; to stop offering it, turn that tick off. Give each one its [short facts and a category](#the-list-in-your-store).
- **Settings** has days, fees, deposits, questions and terms. Workspace and staff, at the top, has the payment connection and staff invitations.
- **Test booking.** Under "Test a rental" in Setup, "Run test booking" prices one of the first visible item the way the store does. No booking is saved, nothing is charged and no email is sent.

### Orders

- **An order** shows customer, dates, status, items, answers, delivery, total and payments, and then the buttons. Closed sections hold the rest: Stripe payments (the owner's), Rental agreement, Photos and files, Emails and texts, and Documents. A red note on one says when a certificate runs out too early or an email did not arrive.
- **Its prices.** An order keeps the prices, tax, discount and deposit it was booked with, whatever you change on it or in Settings later. The same goes for its coupon, for the charges of its answers and for the rule its deposit goes by. The dates, minimum and limits of a coupon only count when it is booked. When today's would make a difference, "Edit order" says what the order comes to with them and has the button "Use today’s prices". Only an item that you add later has today's price. If you give the order to another customer, the items keep their prices, but the discount, the tax and the deposit rule are the ones this customer has today, and the coupon has to be good today.
- **Changing an order.** "Edit order" is there until the order is handed over; for later, see [From hand-over to return](#from-hand-over-to-return). "Back to draft" gives its items free for others, so it asks first. It is not there once money was taken or a deposit is held.
- **What blocks a change.** While a card payment link is open, equipment can go out and come back, and nothing else about the order can change. The order says when the link ends by itself; the owner can press "Expire link" before that. If the link is for a deposit hold, end it before you count the order back in. While a deposit is held on a card, the order cannot be edited or canceled.
- **Finding an order.** The search field on Orders and Search (Ctrl K) take a number, a name, an email, a phone number in any form, an address or an item. The filters "Late" and "With shortage" show what needs you. "Dates from … until" shows orders with at least one day in that time.
- **Invoices**, under Documents, keep the items and prices of the day they were made. What was paid and what is left are always as of now. "Finalize and email" sends one to the customer, with a button to pay when card payments are on. If the order changed since, the invoice says so. Then make and finalize a new one: the old one stays in the list as "Replaced" and counts nowhere.
- **Printing.** Orders, packing slips and documents print in full, on Letter and A4. The customer's paper has the store's address, phone and email, the items, each payment and what is left, but not your notes, tags and statuses.

### Your store

- **Storefront** in the menu opens your store in a new tab, as a preview while it is private. You change its look and texts under Business, Storefront. "Save draft" keeps the changes apart from what customers see, and "Preview draft" shows them. [Launch review](#launch-review) says how to publish and how to take the store offline. If you fill in "Rental agreement" under Customer policies, publishing puts that text in place of the Rental terms in Settings.
- **Its look** is under Business, Storefront: four themes, three kinds of letters and your own accent color. "Studio" stands on a cool light gray, "Ink" on a neutral one with a black banner, "Meadow" on a pale green, and "Party" on warm cream. Buttons, prices and what is chosen have your accent color, made darker where white on it could not be read, and the tints behind them come from it as well. Without a color of your own that is a deep violet. "Playful" are round, heavy letters for the headline and the name of the store. Your headline, texts and prices stay as they are with each of them.
- **The small line above the headline**, under Homepage there, is for where you are or what you do, such as "Atlanta party rentals". It takes 40 characters at most and is written in small capitals. Left empty, there is none.
- **A photo for the home screen**, "Home screen photo" there, is what your store opens with on a phone. Take a wide, bright one with the rental in the right or lower half, because the headline stands at the top left. Relay makes it smaller, for a phone to 120 KB at most, so it is there quickly also with a weak signal. Like a logo it is seen by customers once you publish, and "Remove" takes it away.
- **On a customer's phone like an app.** Somebody who adds your store to the home screen, in Safari with "Share" and "Add to Home Screen", gets it with your icon and a short name, and it opens without the bars of the browser. The icon is your favicon, or your logo, or else the first letter of your name on your accent color. A name of more than 14 letters is cut after a word. What lies in the cart is gone when the phone closes the store, as with a closed tab.
- **Its items** stand under headings, in the order you choose, each with a line of short facts: see [The list in your store](#the-list-in-your-store).
- **On a phone** the first items and their prices are on the first screen. Above them stand the store's name with buttons for calling, the account and the cart, your headline, and the two dates with the times in a sentence under them. Delivery and deposit are said there in a line each, and "More" shows the rest. A long text of yours is cut after two lines, with "More". The call button is there when your contact text has a phone number, and numbers and email addresses in that text can be tapped.
- **The dates** are filled in with your next open day until a customer chooses their own, and the store says so: "Prices are for our next open day". Where the days they chose cost something other than the rate, the item says that amount too: "$10 for your dates".
- **Its address** is `/store?shop=SLUG`. The embed code puts `/?store=SLUG` in an iframe on another website. Some browsers keep nothing for a page in a frame: signing in can fail there, and a reload can empty the cart. Then use the direct link.
- **Opening days and closures.** For a holiday, fill in "Closed from" and "Reopen on" under Settings, "Operating days and closures". Once both are saved, nobody can book in between. The store shows its open days, its hours and a coming closure. A customer cannot book a pickup time that is over, nor the same day after closing time; staff can still enter such an order.
- **The cart stays** as long as the browser tab is open, also after a reload, Back or signing in: items, dates, coupon and what the customer typed. After Back from the card page, the customer finds the request and a button to pay it. On a shared computer the customer should close the tab, because until then the browser keeps what they typed in readable form.
- **Coupons** are worked out again after each change of the cart. When a code no longer holds, the reason stands beside it. "First rental day" and "Last rental day" are days of the rental, not days on which somebody books. If a coupon has "Stack with customer discount", the coupon and the customer's own discount are both taken from the full price. For a customer with 10% off, the coupon pays at most the other 90% of the items it is for. So with a coupon of $60, a chair for $20 is free, and the setup for $50 beside it costs $45 before tax, with one chair or with three. Without that box such a coupon is refused for a customer with a discount.
- **A code with "One use per customer"** is used up when a request with it is paid or confirmed. A customer who is signed in with a confirmed email is then refused it. A guest gets it again, because a refusal would tell a stranger that this person books with you. The order, and your email about it, then say on which other order the code was used, and you decide. Leave it, or press "Take the code off" and save the order. The price then goes up. For a booking, the customer's email says why. For a quote request no email does, so tell them yourself. A booking request is saved with "Reserve order", and that confirms it too.

### Working in Relay

- **Staying signed in.** You stay signed in for 7 days after your last visit, and type your password again after 90 days at most. If that happens with something open, sign in and go on: what you typed is still there.
- **Closing a form** with something typed in it asks first, also with the phone's Back. An order that you were typing survives a reload in that tab, and says that it is not saved yet.
- **Several people at once.** Your save goes through although somebody else saved something meanwhile. Only when you both changed the same thing, or a price your order rests on, nothing is saved yet: the page says what they changed and keeps what you typed. Look at it and save again. When customers book one right after the other, a save can also be refused with "Orders or settings changed. Refresh before saving." What you typed stays, so save again.
- **Connection lost while saving.** Press Save or Refresh again. If the first try arrived after all, Relay says so and does not save it twice.
- **Importing.** A CSV file can bring up to 500 items or customers, 500 KB in all. Relay finds the columns by the names in the first row and names a missing column or the row it cannot read. A list of items can have two more columns, and both can be left out: "Short facts", the line of at most 80 characters under the name in your store, and, when your store delivers, "Delivery only" with yes or no, where an empty cell means no. If the list was saved by Excel on Windows, look at the names with accents before you import. An import adds records and does not look for ones that are already there.
- **Exporting.** Files from Relay open in Excel with their accents, and a spreadsheet can add up the amounts and sort the dates. Text that starts like a formula gets an apostrophe in front.
- **Connections** is the page for services outside Relay: [Texts](#texts), [the store's address](#store-domains), [the address emails come from](#the-stores-own-address-for-email), [QuickBooks](#quickbooks) and [Visitor stats](#visitor-stats). A card appears once the operator has set up what it needs. When one needs attention, the menu shows a dot. Managers see QuickBooks and the email address; the rest is the owner's.

### Subscription, size and security

- **Subscription.** The owner and open invitations count as staff. An invitation is open for 7 days unless you press "Cancel invite". With Stripe set up, its billing portal handles updates and cancellation. Without it, a local installation simulates plan changes, invoices, a failed payment and cancellation. After a change made directly in Stripe, check what the store may use.

  | Plan    | Items     | Staff | Photos and files | Automations, offers by email, visitor stats, QuickBooks, own domain |
  | ------- | --------- | ----- | ---------------- | ------------------------------------------------------------------- |
  | Starter | 100       | 2     | 1 GB             | No                                                                  |
  | Growth  | 1,000     | 5     | 5 GB             | Yes                                                                 |
  | Pro     | unlimited | 15    | 20 GB            | Yes                                                                 |

- **When a trial or plan ends.** The day stands on Overview and under Business. Owners get an email a week before, a day before and when it is over. After that nothing can be saved, and visitors read that the store takes no bookings right now, with its name, email and phone. Emails to customers then have no button to pay, sign or accept a quote. Everything is there again once you choose a plan. After a failed payment you have seven days. A store with more items than its plan allows stops in the same way.
- **An announcement that is going out when the plan ends** pauses. Up to ten emails that were written already can still leave. The notice about the plan says how far it got, and an owner can press "Stop it" there, or "Take it back" for one that is planned. If nobody does, it goes on by itself if the store has a plan again within a week of the day it was meant for.
- **How large a store can get.** Relay sets no limit on orders and customers. The largest store it was tried with had 5,000 orders, about 20 a week for five years. There, saving a booking takes about 0.15 seconds, one after the other. In a test 40 people booked different things in the same moment, and the last one had the booking after 5 seconds. With 100 people it was 12. Whoever would wait longer than 20 seconds reads "Many people are using this store right now. Try again in a minute." Nothing is booked then.
- **Security** has password changes, the authenticator and signing out other sessions. Turning the authenticator on signs out other sessions and shows eight recovery codes once. Keep them in your password manager: each works one time in place of the authenticator, also after a password reset. You can replace them all. If the authenticator and the codes are both lost, follow the verified procedure in SUPPORT-RECOVERY.md. Do not bypass verification. Somebody you take off the team loses the sign-in and can be invited again.
- **Deleting a business** is permanent and asks for the password, a confirmation text and the authenticator if it is on. It is refused until the subscription is canceled, and while a booking is requested, reserved or out, a payment link is open, a deposit is held, Relay waits for Stripe's answer, or any booking, a finished one too, holds money that was paid. Photos and files are not in the export, so save the ones you need first. Relay gives back its access to the store's number at Twilio and to QuickBooks, and deletes the store's visits, its email domain and the sign-ins of staff who work for no other business. What is in QuickBooks stays there, and so do agreements in SignuDoc.
- **Platform operator.** Locally this is owner@relay.local, because `local.sh` puts that address in `RELAY_ADMIN`. In a new installation, create a business with that address. After enrolling an authenticator in Security, the operator gets the Platform tab: usage, estimated revenue at list prices before discounts and taxes, failed payments and webhooks, staff counts, support, feature flags and audited inspection. Inspection is read-only and limited to metadata. The preview flag adds an inventory summary to Setup. The owner of a store that you suspend reads so after signing in, and can still write to Support and stop announcements. Whoever belongs to another store as well is signed in to that one.

## Deployment checklist

This is a local release. No external accounts, domains, DNS records, subscriptions or payment credentials come with it.

1. Use a secured host with Node 24+, PostgreSQL 16 and the PostgreSQL client tools. Never source `local.sh` there.
2. Put the [settings](#settings-on-the-server) in the host's secret store. Give the web service and the worker the same ones. Only [backups](#backups) can need a different `DATABASE_URL` for the worker.
3. Run `npm ci`. Apply `server/schema.sql`, `server/commerce.sql`, `server/core.sql` and `server/recover.sql` in this order with `psql -v ON_ERROR_STOP=1`, using the migration role described in [Storage and database roles](#storage-and-database-roles).
4. As the same migration role, make the login of the app. Put it in `DATABASE_URL` and set `RELAY_RUNTIME=1`. Without that setting this login may not read any table.

   ```sql
   CREATE ROLE relay_app LOGIN NOINHERIT PASSWORD 'long, random, letters and digits only';
   GRANT relay_runtime TO relay_app WITH INHERIT FALSE, SET TRUE;
   ```

5. Run `npm run build` and start the web service. `npm start` listens on 127.0.0.1:3177, for a proxy on the same server. If the host itself leads traffic to Relay, use `node_modules/.bin/next start`. It listens on every address of the server, on the port in `PORT`.
6. Start `npm run worker` as a second service. It sends the emails and texts and does everything that happens by itself.

Then check these:

- **Proxy.** Relay must be behind HTTPS and must not be reachable around the proxy. It counts what one visitor does at one store. In five minutes that is 5 bookings or quote requests (20 in a day), 250 page requests of each kind, 60 questions about a distance and 20 photos for checkout questions (60 for the whole store). On the pages of a store it goes by the last address in X-Forwarded-For, which the proxy must write, also for staff who are signed in. If that is not the visitor's own address, for example because a CDN stands in front of the proxy, set `RELAY_IP_HEADER`. With the wrong header all visitors of a store share one limit, so a sixth booking in five minutes is refused, and the visitor stats take them all for one person. Signing in, signing up and links from emails allow 12 tries in five minutes for each email address or link.
- **Photos and files.** On a hosted Relay with many stores set `RELAY_MEDIA_BUCKET`. Without it every picture makes the database and every backup larger. It can be set later: files already in PostgreSQL stay there and keep working. The credentials need s3:PutObject, s3:GetObject and s3:DeleteObject on this bucket, because Relay deletes files itself. Keep the bucket private and encrypted. With versioning on, a deleted file is only hidden, so add a lifecycle rule that removes old versions after, for example, 30 days. That protects against mistakes and still gets rid of an erased customer's files.
- **Backups.** Set them up as in [Backups](#backups), watch the disk and practice a restore. Keep `RELAY_MFA_KEY` apart from the dumps. A restore needs the same key: it locks the authenticators and the stores' keys for Twilio and QuickBooks.
- **Slow or broken storage.** Relay gives S3 3 seconds to connect and 10 seconds for a request, and tries twice at most. A backup goes to its bucket in parts of 16 MB, with two minutes and a second try for each.
- **Worker.** It does a round about every 30 seconds, in named steps. A fault is logged as "Worker step failed: name" or "Worker store failed: id", and the rest goes on. `node server/worker.mjs --once` does one round and ends with exit code 1 if a step failed, so a scheduler can report it. A failed backup does not change the exit code. With `RELAY_BACKUPS` set it also waits until the backup is done, so do not let the scheduler start a second one before the first has ended. Every step that calls another service starts nothing new after 10 to 15 seconds, and the one for emails after 25, so one service that hangs does not hold up the others for long. The step "card payments" is reported as long as Stripe does not answer about a refund or a deposit; Relay asks again in the next round. "How a card page ended is not known yet", again and again for one store, means that Stripe refuses Relay for that store's account. Once an hour it removes what nothing uses: item photos and logos two days after they were added. Files to delete from S3 are on the list `media_trash`. If S3 does not answer they stay on it, and the step "tidy" is reported.
- **Monitoring.** Point an independent uptime monitor at `/health`. It returns 503 when the worker has stopped, when email is broken or not set up, or when the SQL files of this version were not applied. In the last case its "tables" field is "outdated", no page opens, and the log of the web service names what is missing. Its "email" field is "rejected" while Resend refuses the API key or sender, "failing" when an email was given up on and none was accepted in the last day (for example a malformed `RELAY_FROM`) or when emails wait and none was accepted for half an hour, and "not configured" on an https site without email settings. Alerts to `RELAY_ALERT_EMAIL` go through Resend too, so while it is down only your monitor tells you. A worker restart clears an old rejection; the next send records a fresh one. An alert about webhooks with a wrong signature comes once a day at most. If you just set one up, check its signing secret. If not, it was a stranger, as anybody can call these addresses.
- **Many people at once.** [How large a store can get](#subscription-size-and-security) says what people at a large store notice. Other stores do not wait for it, but a web server makes one page at a time: while dozens of people book at a large store, a page of another store can take 0.4 seconds longer, and while dozens who are signed in look at it, a second. A second web server of the same version on the same database helps. With 60,000 orders in ten large stores, a round of the worker took 8 seconds, and the worker 400 MB of memory.
- **Test servers.** Never run the fixture servers in production.
- **Policies.** The policy fields are blank texts for each store. They are not approved legal terms, a privacy program, a data processing agreement or consent handling for other trackers. Arrange legal review, incident response, an external security assessment, data retention, account recovery and recovery drills before opening paid signups.

### Backups

With `RELAY_BACKUPS` set, the worker makes one dump a day with `pg_dump`. It uses the login in its own `DATABASE_URL`, and only the migration role, which owns the tables, may dump them. The login of the app gets "permission denied". Choose one:

- **A scheduler makes the dumps.** Leave `RELAY_BACKUPS` unset and run `pg_dump -Fc` once a day as the migration role. The worker keeps its few rights.
- **The worker makes them.** Give the worker, and not the web service, the migration role in `DATABASE_URL`. Keep `RELAY_RUNTIME=1`: the rest of its work is then done as `relay_runtime`. Secure the folder, because each dump has every store in it.

Always end `DATABASE_URL` with an `sslmode`. Without one Relay connects without TLS, while `pg_dump` asks for a verified certificate and fails.

- `?sslmode=disable`: no TLS, for example on a private network.
- `?sslmode=verify-full`: TLS with a certificate that is checked. If your provider has a certificate authority of its own, add `&sslrootcert=/path/to/ca.pem`. If it is a public one, set `PGSSLROOTCERT=system` for the worker, because `pg_dump` needs it.
- `?sslmode=no-verify`: TLS without checking the certificate. Only Relay knows this word. In commands you type yourself, such as `psql`, `pg_dump` and `pg_restore`, write `require` in its place.

A dump may take up to six hours, and emails and texts do not wait for it. A backup that fails is logged as "Relay needs attention PostgreSQL backup failed:" with the reason, and tried again ten minutes later. `RELAY_ALERT_EMAIL` gets the reason too, once an hour at most. Only a backup that was cut off, for example because the server stopped, leaves an unfinished file. Its name has a number after `.dump`; delete it.

With `RELAY_BACKUP_BUCKET` set, each dump is then copied to that bucket:

- **Rights.** The credentials need s3:PutObject and s3:AbortMultipartUpload on it. A large dump goes there in parts, and when a copy fails Relay removes the parts that arrived.
- **Lifecycle rule.** Add a rule to the bucket that removes unfinished multipart uploads after a day. When the worker is stopped in the middle of a copy, nobody else removes those parts, and you pay for them.
- **Not copied yet.** Until a dump is in the bucket, an empty file with its name and `.unsent` stands beside it in the folder. Leave that file there: Relay goes by it, and copies the dump later without making it again.
- **Older dumps.** A dump that was in the folder before you set the bucket is not copied, not even today's. Copy those yourself if you want them there.

No real bucket was used in the tests, so check on the next day that the first dump arrived.

Relay never deletes a dump. Decide how long you keep them: customers who were anonymized are still in the older ones.

A dump does not contain PostgreSQL roles, and without them `pg_restore` reports errors and leaves out the rights of the app. To restore on a new PostgreSQL server:

1. Make the migration role, with the same name as before, and two empty databases that it owns.
2. As that role, apply the four SQL files to the first database. That makes the roles `relay_scoped` and `relay_runtime`, which count for the whole server. You can drop this database afterwards.
3. Make the login of the app as in step 4 of the [Deployment checklist](#deployment-checklist).
4. As the migration role, run `pg_restore --exit-on-error -d SECOND_DATABASE FILE.dump`, and put the second database in `DATABASE_URL`.

If a store uses QuickBooks, do the steps under [After restoring a backup](#after-restoring-a-backup) before the worker starts. Relay's dump does not contain the database of Umami. Back that up with your own tools.

### Settings on the server

These are all the environment variables Relay reads. Restart the web service and the worker after a change. At the start both say in their log when `RELAY_ORIGIN`, `RELAY_MFA_KEY`, `RELAY_DOMAIN_TARGET` or `RELAY_DOMAIN_IP` cannot be right ("Relay setting: ..."), and start anyway. Texts have none of their own, as each store enters its own Twilio account, but they need `RELAY_MFA_KEY`.

| Setting                                                                                                                                                                                   | What it is                                                                                                                                            | Without it                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                                                                                                                            | PostgreSQL connection with the login of the app. See [Backups](#backups) for the worker                                                               | The standard `PG...` variables count, as on the desktop                                                          |
| `RELAY_ORIGIN`                                                                                                                                                                            | Relay's own https address, in small letters and without a slash at the end                                                                            | Sign-in and every change are refused. With http no email is sent                                                 |
| `RELAY_MFA_KEY`                                                                                                                                                                           | 64 random hexadecimal characters (32 bytes) that lock authenticator secrets and the stores' keys for Twilio and QuickBooks. Never change or commit it | Authenticators, texts and QuickBooks cannot be set up or used. The desktop makes its own, `mfa.key`              |
| `RELAY_RUNTIME`                                                                                                                                                                           | `1` makes web and worker take the role `relay_runtime`                                                                                                | They work with all rights of their login                                                                         |
| `RELAY_ADMIN`                                                                                                                                                                             | Verified email of the platform operator, in lower case. The operator also needs an authenticator                                                      | Nobody has the Platform tab                                                                                      |
| `RELAY_ALERT_EMAIL`                                                                                                                                                                       | Where alerts for the operator go                                                                                                                      | Alerts are only in the worker's log                                                                              |
| `RELAY_IP_HEADER`                                                                                                                                                                         | Header that holds the visitor's address, for the limits on visitors and for visitor stats                                                             | The last address in X-Forwarded-For counts                                                                       |
| `RELAY_BACKUPS`                                                                                                                                                                           | Folder for a daily database dump by the worker. See [Backups](#backups) first                                                                         | No backups are made                                                                                              |
| `RELAY_BACKUP_BUCKET`                                                                                                                                                                     | Private bucket for a copy of each dump. Needs `RELAY_BACKUPS` and what [Backups](#backups) says                                                       | Dumps are only in the folder                                                                                     |
| `RELAY_MEDIA_BUCKET`                                                                                                                                                                      | Private bucket for logos, photos and files                                                                                                            | They are kept in PostgreSQL                                                                                      |
| `RELAY_S3_ENDPOINT`                                                                                                                                                                       | Address of an S3-compatible service                                                                                                                   | Amazon S3 is used                                                                                                |
| `AWS_REGION` and the standard AWS credentials                                                                                                                                             | Access to the buckets. Amazon S3 needs the region of the bucket                                                                                       | The region is `auto`, which suits services like Cloudflare R2. Without credentials the buckets refuse everything |
| `RESEND_API_KEY`, `RELAY_FROM`                                                                                                                                                            | Resend's key and the verified sender of all email                                                                                                     | No email leaves. On a hosted system nobody can sign up, be invited or reset a password                           |
| `RELAY_FROM_OFFERS`                                                                                                                                                                       | Another verified sender for offers, so that spam reports about them count less against booking emails                                                 | Offers come from `RELAY_FROM`                                                                                    |
| `RESEND_WEBHOOK_SECRET`                                                                                                                                                                   | Signing secret of Resend's webhook                                                                                                                    | "Sent" is the last step a store sees, and addresses that bounce are not noticed                                  |
| `RESEND_DOMAINS_KEY`                                                                                                                                                                      | A Resend key with full access. See [The store's own address for email](#the-stores-own-address-for-email)                                             | Stores are not offered it. Their emails leave from `RELAY_FROM`                                                  |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                                                                                                                              | Card payments of the stores' customers                                                                                                                | Stores cannot take cards                                                                                         |
| `RELAY_BILLING_KEY`, `RELAY_BILLING_WEBHOOK`                                                                                                                                              | Subscriptions of the stores                                                                                                                           | Nobody can subscribe. The desktop simulates it                                                                   |
| `RELAY_PRICE_STARTER`, `RELAY_PRICE_GROWTH`, `RELAY_PRICE_PRO`                                                                                                                            | Stripe's price for each plan                                                                                                                          | That plan cannot be chosen                                                                                       |
| `SIGNUDOC_URL`, `SIGNUDOC_API_KEY`, `SIGNUDOC_WEBHOOK_SECRET`                                                                                                                             | The signing service. All three are needed                                                                                                             | No e-signing. Contracts still print                                                                              |
| `RELAY_DOMAIN_TARGET`                                                                                                                                                                     | Name that the domains of stores point to, like stores.example.com. What is not a name is ignored                                                      | See the next row                                                                                                 |
| `RELAY_DOMAIN_IP`                                                                                                                                                                         | The server's addresses, with commas between, for domains without anything in front                                                                    | Owners are asked to use www. or rent. in front. With neither, stores are not offered a domain                    |
| `RELAY_HOST`                                                                                                                                                                              | For the `Caddyfile` only: the host name in `RELAY_ORIGIN`                                                                                             | Caddy has no name for Relay's own address                                                                        |
| `UMAMI_URL`, `UMAMI_API_KEY`                                                                                                                                                              | Where Relay reaches your Umami, and a key for it. See [Visitor stats](#visitor-stats)                                                                 | No visitor stats: no page and no card                                                                            |
| `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET`                                                                                                                                                | Keys of your app at Intuit. See [QuickBooks](#quickbooks)                                                                                             | Stores are not offered QuickBooks, and its addresses answer 404                                                  |
| `INTUIT_ENV`                                                                                                                                                                              | `sandbox` for sandbox keys                                                                                                                            | Production keys are expected                                                                                     |
| `RELAY_CAPTCHA_SITE`, `RELAY_CAPTCHA_SECRET`                                                                                                                                              | Google reCAPTCHA v3 keys for customer sign-up                                                                                                         | Owners cannot turn that check on                                                                                 |
| `PORT`                                                                                                                                                                                    | Port for `node_modules/.bin/next start`. `npm start` always uses 3177                                                                                 | 3000                                                                                                             |
| `RELAY_LOCAL`, `PGHOST`, `PGPORT`, `PGDATABASE`                                                                                                                                           | Set by `local.sh` on the desktop. `RELAY_LOCAL` opens the test inbox and simulated plans: never set it on a hosted system                             | Without `RELAY_LOCAL` Relay runs as a hosted system                                                              |
| `RELAY_DATA_DIR`                                                                                                                                                                          | Desktop only: folder of the old SQLite version for `server/import.mjs`                                                                                | `~/Library/Application Support/Relay`                                                                            |
| `SIGNUDOC_DIR`, `SIGNUDOC_NODE_BIN`, `AGREEMENT_SHOTS`, `CHECKOUT_SHOTS`, `PAGES_SHOTS`, `UPGRADE_DUMP`, `UPGRADE_FROM`, `UMAMI_DIR`, `ORDERS`, `LIVES`, `SEED`, `STEPS`, `FROM`, `FOCUS` | For the [checks](#local-regression-checks) only                                                                                                       | See there                                                                                                        |

Other lines in the log that point to a setting:

- "Refused a change from https://..., because RELAY_ORIGIN is ...": people open Relay at another address than `RELAY_ORIGIN`, often http instead of https. It is logged once after each start.
- `NO_RELAY_MFA_KEY`: the key is missing or is not 64 hexadecimal characters.
- `OTHER_RELAY_MFA_KEY`: this is not the key that the saved secrets were locked with.
- `RUN_MIGRATE_SECRETS`: step 4 of [Upgrading](#upgrading) was left out.

## Upgrading

Never let two versions run at once, also not for the minute in which a host starts the new one beside the old one (a rolling or zero-downtime deploy). Set the host so that the old web service and the old worker have stopped before the new ones start. This version notes on an order that it waits for Stripe's answer about a refund. A release from before commit 2bdaf77 does not know that note and lets staff refund again, and the customer gets the money twice.

1. Back up the database with `pg_dump -Fc` as the migration role. Stop the worker. The web service can stay up until step 3.
2. Get the files of the new version. As the same migration role as before, which owns the tables, apply the SQL files with `psql -v ON_ERROR_STOP=1`, always all of them and in this order: `server/schema.sql`, `server/commerce.sql`, `server/core.sql`, `server/recover.sql` and, on the desktop only, `server/desktop-role.sql`. They add what is missing, take away one old rule (one cart for each email address) and can be applied again. Never apply those of an older version while this one runs: every save is then refused with "Operation failed. Try again." until those of this version are applied again. Do it at a quiet time: the tables are locked for a few seconds, and a page used at that moment can answer "Operation failed. Try again." If a file stops with "deadlock detected", nothing of that file was saved: apply it again and go on from there.
3. Stop the web service and run `npm ci`. `sharp`, which makes photos smaller, needs its prebuilt binary for the server's system.
4. Run `node server/migrate-secrets.mjs` if the database comes from a version that kept authenticator secrets as plain text. It needs the same `DATABASE_URL`, `RELAY_RUNTIME` and `RELAY_MFA_KEY` as the web service. If there is nothing to do, it changes nothing. Pending customer links from a build that stored raw tokens have to be sent again.
5. If a CDN or a second proxy stands in front, set `RELAY_IP_HEADER` now. Without it a busy store starts to refuse bookings. Proxy in the [Deployment checklist](#deployment-checklist) says why.
6. Run `npm run build`, start the web service, then the worker. If step 2 was left out, no page opens and the worker does nothing, also no backup. Its log says why.
7. Everything else is optional. Add what you want and restart both:
   - the event refund.created in [Stripe's webhook](#turning-on-card-payments-and-email) for card payments
   - the right s3:AbortMultipartUpload and a lifecycle rule for the bucket of the [backups](#backups)
   - `RELAY_MEDIA_BUCKET` for photos and files
   - `RELAY_DOMAIN_TARGET`, `RELAY_DOMAIN_IP` and `RELAY_HOST` for [store domains](#store-domains)
   - `RESEND_DOMAINS_KEY` and three more events in Resend's webhook for [the store's own address for email](#the-stores-own-address-for-email)
   - `UMAMI_URL` and `UMAMI_API_KEY` for [visitor stats](#visitor-stats)
   - `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET` and `INTUIT_ENV` for [QuickBooks](#quickbooks)

On the desktop, stop the older service, back up, get the files of the new version, run `npm ci` and `npm run build`, then `launch.command` with the same local account. It does steps 2 and 4 and starts both services. It does not install or build again by itself when an earlier build is there.

What changes for stores that are there already. No order is worked out again, and what owners wrote themselves stays as it is.

New since commit 9641727. There is nothing to set for it:

- **Codes with "One use per customer"** are not refused to guests any more. The order and your email about it say when the code was used before. Tell stores that have such codes. Requests that were waiting during the upgrade do not say it.
- **One email for a booking that is paid right away.** The email about a request now waits while the customer can pay by card on the page. In the history of the order it can stand as "Waiting" for half an hour, which is no fault.
- **QuickBooks.** The memo of what Relay sends for new bookings has a ref, which tells two bookings with the same number apart. Bookings from before get none. Nothing is sent again because of the upgrade.
- **Announcements.** An owner can stop one after the plan has ended, also in a store that you suspended.
- **Large stores** save much faster.
- **Card refunds that failed** stand on the Overview under Needs attention until they are settled, also those from before the upgrade, with their date. Relay cannot know which of them a store settled long ago: it had no way to record cash for an order that was only paid by card. If the customer has the money, record it with "Refund" and the real date, or the day the card refund failed if that is later, or press "Nothing to give back any more" on the order. Those that failed before the day the order was canceled do not come up, because the store decided about that money then. A refund that Stripe declined, or that never reached Stripe, left nothing on the order before this version, so it is listed only from now on. Tell stores that take cards.
- **Items can be delivery only.** Nothing changes until a store ticks it on an item. The export of the inventory has one more column at the end in stores that deliver, and older lists can still be imported.
- **Everything looks different,** for customers, staff and crews: letters, colors, corners and the place of some buttons. What people can do is the same. Tell your stores before you update. A store keeps its theme, its letters and its accent color, and all three look a little different now. One that never chose a color changes from blue to a deep violet.
- **A theme "Party", the letters "Playful", a small line above the headline and a photo for the home screen** are new under Business, Storefront. A store has none of them until its owner chooses one. A store that is open to the public can be added to the home screen of a phone, with the owner's favicon, logo or first letter as its icon.
- **The items of a store stand under headings,** one for each category, as soon as they have two or more. Categories were only for the staff before. So tell owners to look at theirs, to put them in order in Settings, under "Storefront and checkout", or to turn "Group items by category" off there. Each item can also have short facts, one line under its name; without them the store shows the start of the description. The export of the inventory has a column for them after "Barcode". See [The list in your store](#the-list-in-your-store).
- **A discount of a customer** also counts when they create an account with the same, confirmed email. So do a tax rate and a deposit of their own. Accounts from before stay on the record they have: enter the discount there. The form of any other record of theirs has a button that opens it.
- **A coupon beside a customer's own discount** pays for no more than that discount leaves of its items. Together they could take off more before, so some new orders cost a little more than the same order did. Orders, quotes and drafts from before keep their price, also when somebody changes them. Where the new rule makes a difference, "Edit order" names today's higher price beside theirs, although no price of the store changed. "Use today's prices" gives an order the new rule. So does another customer, or a code that was taken off, saved and typed in again.

If you come from a commit before 9641727, also:

- **Closure dates count without a tick.** Before, the dates under "Operating days and closures" did nothing until "Away mode" was ticked. That tick is gone: a store with both dates filled in is closed between them. Ask owners to look at theirs before customers do. Dates in the past do nothing.
- **Orders keep their prices.** An order keeps the prices, tax, discount and deposit it has now. New prices, tax rates and answers about tax on delivery are for new orders, unless staff press "Use today’s prices" in Edit order. But an order from before does not say how its discount and deposit were worked out. The first time it is edited, Relay goes by the customer's discount, the coupon and the deposit rule of that day, and by the same ones from then on. The deposit is only worked out again when the price or the items change. Look at the total and the deposit before you save. If the coupon was deleted, take the code off and type the discount.
- **Items by the hour ask for times.** A store with a visible item that is charged by the hour, or by tiers in hours or minutes, now asks customers for a start and an end time, whatever its setting says. Before, such an item was charged for whole days. Stores without opening hours should set them.
- **Tiered prices without an end** stay as they are. The launch review and the item's form name items for which a rental longer than the last tier costs nothing more.
- **When a trial or plan is over**, visitors read that the store takes no bookings right now, with its name, email and phone. Owners get emails before and when it is over, but not about one that ended more than three days ago. For a plan that was canceled before the upgrade, Relay names no day until Stripe sends its next event about it.
- **Sign-ins last.** Staff stay signed in until they have not used Relay for 7 days, for 90 days at most. The SQL files add one column for this, `sessions.started`. Nobody is signed out by the upgrade, but whoever is signed in then types the password once more within a week.
- **Late and forgotten orders.** What was checked out and never counted back in counts as away, however old it is, and customers cannot book it for today or tomorrow. A reserved order that nobody marked as handed over stands on the Overview from the day after its first day. Clear up what is long over.
- **Refunds and deposits.** A refund asks whether the customer still has to pay the amount. For older refunds Relay does not know, and does not ask the customer by itself. If the amount is not owed, press "They do not owe that any more" on the order, best before you charge anything else there: after a charge the customer is asked for both, and the button names the amount of the refund. Keeping a deposit needs a reason. A page that was open during the upgrade has to be loaded again before it can keep one.
- **Figures.** Revenue on the Overview is the money that came in during the last 30 days, and no longer what was paid for orders that began then. Of several final invoices for one order only the last one counts.
- **Downtime** includes its last day. What was entered before ends when it did.
- **Only if you already ran a commit from 59cb2f7 to c7cf998:** a charge that was added to an order later now has its own sales tax, whatever else is on the order. The total of such an order can change by a cent, and by more if the order has both a discount and something without tax. Look at what is left to pay on those, and at the total before you save another change to an order from those versions.

If you come from a commit before 02372cc, also:

- Orders, payments and quotes carry the store's own day and not the server's. Older dates stay as they are.
- Some standard sentences read differently, so that they also fit [the store's own words](#the-stores-own-words): "On rent" is "Out", "Equipment performance" is "Item performance", "Rental period" is "Dates", and the ready-made contract says a few things differently.
- The one checkout question of older stores is still asked, and older orders keep their answer. Both move to the new form the next time they are saved.
- Amounts in exported files are plain numbers.
- "Quote follow-up" also covers quotes sent by email. Relay adds by itself that the quote was sent again, when that is true. An owner who wrote it in their own words should take it out on the Emails page.
- A card payment runs the automations for "Payment", as cash does. Owners who have some should look at them.
- "Online bookings" on the Visitors page counts only orders made in the store since the upgrade.
- The photo of each older item moves to the new place by itself, a few at a time, and shows all the while.
- The custom domain is under Connections. Domains that were verified before keep working. Replace a Caddy file made by the old `node server/domains.mjs` with the `Caddyfile` here when you can.
- A customer who signs in to the store with a proven email address also sees the bookings made with it as a guest. Anonymizing a customer covers every record with the same email.

To go back to an older release, first wait until no order waits for Stripe's answer. An older release may not know that an order waits, and staff could give the same refund again there.

1. Stop the web service, so that nobody starts another refund. Leave the worker of this version running: it goes on asking Stripe.
2. Run this in `psql` as the migration role, and again until it lists nothing. The login of the app gets "permission denied".

   ```sql
   select space, id from orders where record ? 'awaiting';
   ```

   That usually takes a few minutes, and an hour for a store that closed its Stripe account. While Stripe is down it takes longer.

3. Stop the worker. Restore the backup from before the upgrade to a new, empty database with step 4 under [Backups](#backups), and start the older release on that.
4. What was booked, paid or refunded after the backup is not in it, so look in Stripe before you refund anything from that time. If this version made the backup, run the query there too. For each order it lists, only Stripe shows whether the money moved.

An older release can also run on the database of this version, without a restore. Do steps 1 and 2 first there too, and stop the worker before the older release starts. Do not apply the SQL files of the older release. On the desktop its `launch.command` does that by itself, so go back with the backup there. This was tried with commit 9641727, and with two older releases before the column for sign-ins was added. An older release does not know what stores made with newer features:

- Commit 3b0d610 and every older one: they do not know that a coupon stops at what the customer's own discount leaves. Where the two overlap, an order from this version gets the lower price of before when somebody saves it there, and Relay asks for a refund first if it is paid. Another end can cost more than it should. A quote sent with this version is not booked there when the customer accepts it, until the store saves it again.
- Commit 9641727 and every older one: they do not know the ref in the memos in QuickBooks. If a backup is restored later, they do not find what has one, and send it a second time. So once bookings made with this version went to QuickBooks, do not start an older release on this database, nor on a backup that this version made. The backup from before the upgrade has no such bookings.
- Every release before commit cd29149: where a price came down or was kept after the booking, for example by a refund the customer does not owe again, the order can show another price.
- Commit 92c3baa, from just before the store's own words: a store with its own words reads in the standard ones, and loses its own when somebody saves Settings there.
- Commit a15d017, tried on a database without the tables for checkout questions, quotes by email, texts and QuickBooks: a refund that Stripe has not finished counts as finished, and items whose photo was already moved show their initial. The photos are not deleted and show again with the new release.

## Turning on card payments and email

Do every step in a Stripe sandbox first, then repeat it in live mode: keys and webhook signing secrets differ between the two. The cited background is in docs/research/payments-email.md.

Rental card payments use Stripe Connect. Each business connects its own Stripe Express account and customers pay it directly. Relay takes no application fee. With Express accounts the platform carries dispute, fraud and negative-balance liability, and Stripe now recommends destination charges over direct charges for this setup, so review that before taking live payments.

- Enable Connect, complete the platform profile and set the onboarding brand name, colour and icon.
- Set `STRIPE_SECRET_KEY` to the platform secret key.
- In Developers → Webhooks add a destination for events from Connected accounts, with the Snapshot payload style (not Thin), API version 2026-12-16 to match the Stripe library, and the URL `RELAY_ORIGIN/hooks`. Select checkout.session.completed, checkout.session.expired, payment_intent.canceled, payment_intent.payment_failed, refund.created, refund.updated and refund.failed. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
- Owners connect under Workspace and staff → Stripe payments. Relay does not listen for account.updated, so after onboarding or any change Stripe makes to an account, the owner presses "Connect or refresh Stripe". Once the account can take payments, the button is called "Refresh Stripe status".

Subscriptions of the stores use Stripe Billing, with keys of their own.

- Make three monthly USD prices: $29 for Starter, $69 for Growth and $149 for Pro. Relay shows owners these amounts and counts estimated revenue with them, whatever the prices in Stripe say. To charge something else, change `plans` in `server/commercial.mjs` too. Put the prices in the `RELAY_PRICE_` settings and set `RELAY_BILLING_KEY`.
- Add a second webhook destination for events from Your account, Snapshot payload, the same API version and the URL `RELAY_ORIGIN/plans-hook`. Select customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed. Put its secret in `RELAY_BILLING_WEBHOOK`.
- In Stripe, decide on plan changes, discounts, invoice history, payment retries and cancellation. Save the customer portal configuration in each mode and offer only the three prices there: a subscription on any other price is refused by `/plans-hook`. Create promotion codes in Stripe if you want the checkout's code field to do anything.
- Before production, reconcile duplicate checkout attempts, pending refunds and failed webhook deliveries with Stripe.

Email uses Resend.

- Verify a sending domain in Resend with its SPF and DKIM records, and add a DMARC record. Set `RESEND_API_KEY`, and `RELAY_FROM` on that domain.
- To learn whether email arrived, add a webhook in Resend for the URL `RELAY_ORIGIN/mail-hook` with the events email.delivered, email.bounced, email.complained, email.failed and email.suppressed. Put its signing secret in `RESEND_WEBHOOK_SECRET`.
- To let stores send from their own address, see [The store's own address for email](#the-stores-own-address-for-email).

### Card payments, refunds and deposits

This is what owners see. Refund and keep deposits from the order, not in Stripe's dashboard: Relay does not hear of a refund made there.

**When Stripe is late**

- **A payment that Relay did not hear of.** Once the payment link has ended, Relay asks Stripe by itself what became of it, for a day. For a customer who paid on the page that is after half an hour, and their email about it comes then too. Until then the order keeps the link and offers "Check payment status", which asks at once and records the result, including a deposit hold that has lapsed. "Expire link" checks first too. A customer whose link expired is given a new one.
- **No answer about a refund or a deposit.** Stripe payments on the order says what Relay asked for. Do not do it in Stripe as well. Relay keeps asking and usually knows within a minute or two; "Ask Stripe now" asks at once. The money moves only once, and until the answer is there nobody can change the order or hand it over. If Stripe knows nothing of it after five minutes, it did not happen: the owners are emailed, and you can do it again.
- **The store closed its Stripe account or took Relay off it.** Then Relay cannot look there any more. After an hour such an order is free again, and the owners get the email "Look at a payment in Stripe": only the store's own Stripe dashboard shows whether the money moved. "Expire link" and "Release deposit" still take a link or a held deposit off the order.
- **At the customer's end.** Who pays while Stripe does not answer is asked to try again in a minute. If Stripe refuses the store's account, they are asked to contact the store. An amount under 50 cents cannot be paid by card, and the payment page says so.

**Refunds**

- **Does the customer still have to pay this?** Relay asks this at every refund, except on a canceled order and for a deposit that you kept. "No" takes the price down by what is given back; that is chosen already once the order is over. It comes off what was paid for missing pieces first, if anything was, and then off the rental and its tax. The bill shows the part without tax as "Price adjustment", and the tax is lower by the rest. "Yes" leaves the price, so the amount is open again: the email about the refund and the invoice say so, with a button to pay by card, and Relay reminds the customer of it as of any other balance.
- **When it is done.** A refund counts on the order as soon as Stripe accepts it. Until Stripe is done, which can take days, the order says "Stripe has not finished it yet". Then the customer is emailed. If the refund fails, the money and the price are back as they were, you can refund again, and the owners are emailed. The order also comes under Needs attention, see below. If you made the order cheaper in the meantime, that stays, and too much is paid: give the difference back. You can still count the order back in. A payment link that asked for that money once more is closed. If the customer has just paid it, the owners' email about the payment says how much is too much.
- **When a card refund fails**, the customer still waits for the money. The Overview says so under Needs attention, above the requests: "Refund of $50 to Maria Delgado failed on Apr 5 · order #12". Everybody but a crew sees it. It is there however it failed: Stripe declined it at once, it never got to Stripe, or it failed days later. Two on one order are one row with the sum. Orders that are canceled, archived or a draft again are listed too. On top of the order it says what happened and when, and what to do:
  - "Refund it again" leads to the card payment. While the new refund is on its way there is nothing to do and the row is gone. If that one fails too, the row is back with the same amount.
  - If you gave the money back another way, record that with "Refund". That works up to the amount that failed, also when the order was only paid by card, and that part can then not go back to the card as well. If there is other money on the order, a tick says whether it is for this refund.
  - "Nothing to give back any more" is for a customer who changed their mind or has the money already. It moves no money, emails nobody and changes no payment, and the activity log says who pressed it. The owner, managers and clerks can.
  - After a part was given back, the row says what is left. Canceling the order and keeping the money, or giving a rain check, settles all of it.
  - If you refund another card payment of the order in place of the one that failed, Relay cannot know that this was meant. The order says so; press "Nothing to give back any more". What you kept of a deposit goes back to its card only.
- **Automations.** A card payment runs yours for "Payment", as cash and a rain check do. So does a refund that staff enter for cash or a bank transfer. A card refund and a kept deposit run none.

**Security deposits on a card**

- Card holds last about 7 days. Before authorizing a deposit for a rental that ends later, the order warns about it. If Stripe lets a hold lapse, the order says so and the owners are emailed.
- If Stripe does not release or keep a deposit as you asked, that stands under Needs attention too, until it is released, kept or lapsed.
- "Capture deposit" asks what you keep it for. The customer gets an email with that, what is kept and what is let go. The payment page shows what is kept and why. The amount is a line of its own on the bill, outside discounts and tax, and is paid at the same time, so the balance does not change. Only when missing or broken pieces are still to pay, it goes toward them first. It can be refunded. If it had paid for pieces, the form says how much of that is then left to pay. While a payment link is open, press "Expire link" first.

## The store's own words

A decorator has events and clients, a British firm hires out, a balloon artist offers decor. Under Settings, Your words, the owner or a manager chooses what Relay calls a booking (rental), what the store offers (equipment, item), what people do (rent) and who books (customer). Every plan has it.

- **Choosing.** Start from Rentals, Hire, Events, Decor or Party and change any word after that. A word has 2 to 24 characters: letters, also with accents, spaces, hyphens and apostrophes. The second word of a pair, such as the plural, fills itself in until you write another. "How it reads" shows a few real sentences at once. "Use the standard words" fills in Relay's own. Nothing changes until you save: the owner with "Save settings", a manager with "Save your words".
- **Where they show.** Customers read them in the store, at checkout, in their account, in emails, texts, agreements and on the payment page. Staff and crews read them on their own screens: a store with clients has a Clients page, whose list downloads as `clients.csv`. A ready-made contract takes the words you have when you start it.
- **What stays.** Everything you wrote yourself: the headline, terms, contracts, announcements, and texts and emails you changed. Also the column names that an import asks for, the activity log, and "Customer" in QuickBooks.
- **After a change,** emails that wait to be sent keep the old words. An open page takes the new ones when it next loads something. Staff who have an order open are asked to refresh, and what they typed stays.
- **Language.** The sentences around the words are English. A word in another language works if it is written in Latin letters, but the rest of the sentence stays English.

## Setup time, delivery and deposits

Settings decides when equipment is free, what delivery costs and what a customer pays to hold a date.

- **Setup, travel and cleaning time.** The store picks each length in minutes, hours or days, and an item can have its own setup and cleaning time. Relay keeps the item unavailable for that time around every rental. Travel counts on delivered orders only. Rentals booked by whole days count whole days of these lengths. Staff can allow less time on one order.
- **Delivery.** A store can deliver every order, set areas by postal code with a fee and an order minimum each, and refuse addresses outside them. A postal code entry can be a prefix, so `337` covers 33701 to 33799. Everywhere else costs one flat fee or a price by distance. If only some things have to be brought, such as a tent, choose "Pickup, or delivery if they ask for it" and make those items [delivery only](#items-that-are-only-delivered).
- **Price by distance.** Choose "By distance" under "Delivery price", which is called "Price everywhere else" once there are areas. Set a base fee, the distance it covers, a price for each mile after that and, if wanted, the farthest you deliver and the smallest order. "Try a postal code" shows what a customer would pay. An area's own fee always wins. The store shows the price before the customer books. On an order, Relay fills in the customer's address and postal code, and staff can type any fee. The price is in miles or kilometers, after the store's country. After a change of country the owner has to look at the price and save it again; until then customers are asked to contact the store, and the Overview says why. See [Distances and postal codes](#distances-and-postal-codes).
- **When something does not fit.** If the postal code and the address disagree, the customer is asked to correct one. If the address holds no postal code, the order page and the owners' email say which code the price is for. If a price, tax rate or deposit changed while somebody was at checkout, nothing is booked yet: the page shows the new price, and the customer presses again to accept it.
- **Booking deposit.** The customer pays the full amount, a percentage, a fixed amount or nothing when booking. The rest is due before the rental. If you change a booking that is not paid yet and its total changes, the first payment is worked out again. A paid booking can reserve itself, and Relay can email a reminder with a payment link a set number of days before the rental.
- **Security deposit.** It comes on top of the total and is refundable. A percentage goes by what was booked, not by what you charge or take off later. Relay does not take the deposit by itself.
  - By card, the owner presses "Authorize deposit" under Stripe payments. The customer gets the email "Security deposit for booking #12", which says that it is not a payment. Its link works until the deposit is there. [Card payments, refunds and deposits](#card-payments-refunds-and-deposits) says how to keep it.
  - "Record deposit" is for one that is left with you another way: how much, up to the deposit of the order, how, and on which day. To keep some of it, add a charge, record a payment for it, and then release the deposit.
  - The order says whether it is not taken yet, asked for or held, and the day's run reminds the office at the delivery. The emails about a request and a confirmed booking name the amount.
- **Requests hold items.** A booking request keeps its items for 24 hours. If nothing was paid by then and nobody reserved it, Relay cancels it and emails the customer. A request that was paid stays, also when you gave the money back: reserve it or cancel it. "Unpaid request hold" under Workspace and staff changes the time.
- **Requests that wait for you** are on the Overview under Needs attention. Those with money on them are first and say how much was paid. After them comes what starts first. A row says when a request runs out, if that is today or tomorrow. Press it to open the order, and there "Confirm reservation" or "Cancel order". The number beside Orders and the bell count the same requests, and requests for a quote that nobody answered.
- **Requests that do not wait for you** are not counted. The bell lists them under "Waiting for the customer". While somebody has the card page open, nobody can change that order. And with "Reserve the booking as soon as this payment arrives" in Settings, an unpaid request is up to the customer: Relay reserves it once it is paid by card, or cancels it when its time is over. It does wait for you if you recorded a payment yourself, if it was paid and could not be reserved, if a deposit is held, or if the customer cannot pay by card.
- **Payments you take yourself.** "Add payment" records cash, a check, a bank transfer or an external card terminal. When somebody gives more than they owe, Relay says how much to give back and records what is owed. "Refund" records money you gave back that way, and also a [card refund that failed](#card-payments-refunds-and-deposits) and that you gave back by hand.
- **The date of a payment.** Both forms start with today, by the clock of your store. Choose an earlier date when you record a payment later than it was made, also one from before the booking, up to ten years back. A refund cannot be dated before the payment it gives back. The payment counts on its date in the reports, on the invoice and in QuickBooks. When that is in an earlier month, the form says that the figures of that month change. If the date is not today, the email to the customer names it.
  - "Change date" beside a payment on the order corrects it later. The customer gets no email. The activity log says who changed it, from which date and to which.
  - That works for what staff typed in. Card payments, deposits you kept and rain checks keep the date Relay gave them.
  - A payment you typed in by mistake is taken back with "Refund". Give the refund the date of the payment, and the two cancel out on that day. The customer gets an email about the refund.
- **Cancellations.** "Cancel order" asks first and says whether the customer gets an email. A canceled order cannot be brought back. If it was paid, staff save the money as a rain check or keep it. To give some or all of it back, refund it from the order first and then cancel. A rain check can be used until it expires on another booking of the same person, which means the same email address, also when they booked as a guest again. A security deposit you kept is not part of it.

Owners get an email for each new booking request and each card payment. While the rental agreement is not signed, customers find the button for it on the payment page, also after paying, in the confirmation and in their account.

## Checkout questions, quotes and jobs per day

These are under Settings, on every plan, and off until the owner sets them.

- **Checkout questions.** Up to 12: Yes or no, Choose one, Short text, Number, or Photo (up to three). Each is asked every time, only for deliveries, or only for some items. A Yes, a choice or a number can add a charge. A number is charged for each one counted. A Yes or a choice is charged once or, if the question is about some items, for every piece of them. A question with a charge must be answered. The customer sees the charge in the total before booking. It is taxed like other charges and is a line of its own on the order, the emails and the invoice.
- **Answers on an order.** Staff can change them and their charges; 0 charges nothing. Changing or removing a question changes only new bookings. An answer about a delivery or an item goes, with its charge, when you take the delivery or the item off the order; photos stay. "Send it later" books without the photo, and the order says so. The crew sees answers and photos, never what they cost. An item that a question is only about cannot be removed until the question is changed.
- **Quote requests** are in Settings, Storefront and checkout: Off, Book or ask for a quote, or Only ask for a quote. A request holds nothing and takes no payment. It can be for more than you have and for a day that is full, but not for a day the store is closed. If Relay cannot price the delivery, the order asks you for that price first. Requests are on the Overview under Needs attention and in Orders under Quote requests, and you get an email for each of the first 50 in a day.
- **Sending the quote.** Price the draft and press "Email quote" (Owner, Manager or Clerk), or "Make a link instead" to send it yourself. A quote is good for 14 days, or until the rental starts. The customer types their name and accepts, the booking is reserved at that price, and they are offered the payment. If you change what was quoted, the quote closes until you send it again. "Decline" sends a short email with your words, or none, and does not count as a canceled booking.
- **When an accepted quote cannot be reserved**, because prices, tax, stock or the day's limit changed, the order says why and stands first under Needs attention. The customer hears that you will confirm. Fix the draft and send it again, or reserve it by hand. If its price changed since, Relay names both amounts and does not reserve it from the order. Press "Edit order". The form has the price the customer was sent. Leave it, or press "Use today’s prices", and press "Reserve order" there. To send the quote again, press "Use today’s prices", save the draft and send it.
- **Quotes with a signature.** An emailed quote covers the price and the rental terms. To have your contracts signed, use [Quote for signature](#rental-agreements) instead. Only one of the two can be open.
- **Jobs per day.** The most deliveries, or deliveries and pickups, that a day takes. You can also count the collection on a later day, limit jobs close together (this works with start times), and give special days a number of their own; 0 takes no jobs. The store names the full days and offers the next open one. A signed-in customer can hold a cart for 10 minutes at checkout, and that takes a place too. Requested bookings count, drafts and quotes do not. Staff see how full a day is and can go past the limit with "Take it anyway".

Limits: one number for the whole store, none for a weekday, item, crew or area. One visitor address can send 5 bookings or quote requests in five minutes and 20 in a day. One email address gets a copy of three quote requests in 24 hours at most. The requests themselves all reach you.

## Crews and the day's run

- **Crews.** Settings, Crews and route, has a name for each van or team that goes out on its own, up to 12, and which one gets new jobs. That can also be "Nobody yet, I will choose". Without crews every stop is on one run. The drop-off and the collection of an order can go to different crews, chosen on the order or in the run. Removing a crew gives its upcoming jobs to the crew for new jobs, or to nobody if that is not chosen. Customers never see crew names.
- **The day's run.** Schedule, Delivery run, lists each crew's stops in an order that keeps promised times first and then saves driving. Each stop shows when to be there, when to leave for it, the balance due, and links to call, text and open the route in Google Maps. It warns when it would be late, when there is not enough stock for it, when it needs pieces that another stop brings back first, and when it has no address. "Change order" moves stops and "Use suggested order" goes back. "Print" gives a page for each crew, with the customers' phone numbers.
- **Split the day** shares the open stops between the crews that work that day, first so that nobody is late and then evenly. Nothing changes until you press "Save this split". Stops that already have a crew stay where they are unless you say so.
- **Crew sign-ins.** Invite drivers and helpers as Crew. They see only their jobs: customer name and phone, address, items, answers to checkout questions, notes and what is still owed at the door. The server never sends them prices, revenue, stock or other customers. They mark jobs delivered, count them back in, add photos, record payments and text "On our way". Where nobody marked the delivery, they do it when they come to collect. A crew's count charges nobody: the owner gets an email, and the order has the button "Set the charge". Under Workspace and staff a Crew sign-in can be tied to one crew. It then gets only that crew's stops, and sees none after the crew is removed until the owner chooses again.
- **Working at the same time.** Crews can mark jobs while the office and other crews save. If the office changed the dates, items or address of a job since the crew last looked, the crew is asked to look again first.
- **Who does what.** The owner sets crews, the starting point, prices and who sees which jobs. Managers and clerks give stops to crews, change the order and split the day. Viewers look.

Limits: there is one starting point for all crews, and no working hours or members of a crew. A crew cannot change its own order of stops. From about 60 stops for one crew on one day the suggested order is good, but no longer the best that could be found.

### Distances and postal codes

A distance is the straight line between the middles of two postal codes times 1.35, rounded to whole miles, or to kilometers outside the US and the UK. A drive counts as 8 minutes plus 1.5 minutes a mile. Compared with the roads on 3,186 random trips of 1.5 to 40 miles in five countries, half the estimates were within 1.8 miles and one in ten was more than 6.2 miles off.

- Traffic, tolls and the drive back are not in it. A bay, a river or mountains can make the real drive much longer.
- Two stops in one postal code count as 0 miles and 8 minutes. A stop whose code Relay does not know uses the travel time from Settings, and the run says so.
- Distance never changes the time an item is kept free between bookings.
- No address is sent to a map service. The Google Maps link opens only when a person presses it, with at most 4 stops on a phone and 10 on a computer.

The table of postal codes is part of Relay, in `server/postal`: the US with its territories, Canada, the United Kingdom, Australia and 20 countries that use the euro. Other countries, Greece among them, have one flat fee or areas. A euro store chooses its country on the Business page first. A customer whose code is too new for the table is asked to check it or contact the store. To make the table again, for example once a year, run `node server/build-postal.mjs` (needs `unzip` and internet access), or `node server/build-postal.mjs <folder>` with files that were downloaded before. Then restart the web service, which keeps the table in memory.

Sources: US Census Bureau, 2026 ZIP Code Tabulation Area gazetteer (public domain). GeoNames, https://www.geonames.org, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), changed: one rounded point for each code. United Kingdom: contains Royal Mail data © Royal Mail copyright and database right 2026. The same lines are in `server/postal/README.txt`, and Settings shows the credit; keep both.

## Items, bundles and returns

### The list in your store

What a customer reads first about an item is its name, one line under it and the heading it stands under.

- **Short facts** is that line, in the form of an item right under the name: "13 x 13 ft · up to 8 children · needs an outlet". It has room for 80 characters. Write what decides whether the item fits: its size, for how many people or children, and the space, power or water it needs. The rest belongs in the description. An item without short facts shows the start of its description there.
- **Category** is the heading an item stands under. The form offers the ones you have. Choose names that a customer would look for, and few of them. "chairs" and "Chairs" are one heading: a new item takes the spelling that is there, and if you change it on one item, it changes on all of them. Announcements to customers of that category find the same people as before.
- **Without a category** an item comes last, under "Other equipment", or what your [own words](#the-stores-own-words) call it. The export and the filters of announcements call that category "Equipment", so an item with that very word counts as having none, and its form says so.
- **The order** is in Settings, under "Storefront and checkout": the arrows move a heading up or down. One that is not in that list yet comes after the others. "Sort products" is the order of the items under each heading, and variations stand together. If you give all items of a heading another category, that is a new heading, and you put it in its place once.
- **Finding their way.** From 8 items on, the categories are chips over the list, and each shows the items of one of them. The tiles on the first screen lead there too. From 20 items on the list has a search by name, category, short facts and description, and says how many items it has. It shows the first 30 and "Show all 40".
- **Before and after the dates.** Until a customer chose dates, no item says how many are there, because nobody asked for a day yet. After that each says "3 available", and the list shows "Available only": what is taken on their dates is out of the way. "Show all" brings it back, last and with the reason. An item that has to be chosen first, one with variations or by the foot, says "Choose" and opens its page.
- **Layout**, under Business, Storefront, is how items stand in the list: "Grid" puts two side by side on a phone, three on a tablet and four on a computer, "List" puts them in rows with the photo at the left.
- **The page of an item** opens from its photo or its name, with all its photos, the whole description, the short facts, how it gets to the customer, the deposit, what goes well with it, and the button to add it, which says what that comes to. The questions you ask about the item can be answered there or in the checkout. The page has an address of its own, `/store?shop=SLUG&item=ID`. "Share this item" on it hands that address on, so you can open your store and send a customer just the one bounce house. If the item is hidden or deleted later, the address opens the store.
- **Without headings.** Turn off "Group items by category", and there are no chips and no tiles, only one list. The same goes for a store whose items all have the same category, or none.

Owners and managers write short facts and categories. The order is a setting, so it is the owner's.

### Amounts, types and bundles

- **Amounts and units.** Staff and customers can type an amount as well as step through it. An item can be priced per foot, person or anything else (Priced per, on the item): the store then shows "$25 / foot", and orders, emails and invoices read "12 feet × Balloon garland".
- **Prices by the hour and in tiers.** As soon as a visible item is charged by the hour, or by tiers in hours or minutes, the store asks customers for a start and an end time, whatever the setting for times says. A tiered price has to say what a longer rental than the last tier costs. If it costs nothing more, tick "It costs nothing more".
- **Product type.** A rental comes back and is counted against its dates. A service has no stock. An item the customer keeps, such as balloons or favors, is never collected: it leaves the stock when it is handed over, or has no stock at all if it is made for each order. An order with nothing to bring back is done once it is handed over, takes no security deposit and gets no collection stop.
- **Delivery only** is for what customers cannot fetch themselves: see [Items that are only delivered](#items-that-are-only-delivered).
- **Bundles** are for staff, who add a bundle such as one table and eight chairs to an order at once, several times if needed. The store does not list them. It can suggest one in the cart beside an item: tick it under Cross-sell in the item's form, and "Enable cross-selling" in Settings.
- **Downtime** takes pieces out of use for some days, the last one included.
- **Short of stock.** Overview, the order, the list and the day's run say which booking needs more than there will be, and how many are left for it. Lowering the stock or adding downtime below what is booked asks once more and lists those bookings; "Save anyway" saves it. Longer setup times and closed days are saved at once and then list the bookings they get in the way of. An order that is short can still be saved with a note or another address, but not with more of that item.

### Items that are only delivered

Tick "Delivery only" in the form of an item, such as a wedding tent. The tick is there when customers can choose between pickup and delivery. A store that delivers every order does not need it, and one that does not deliver cannot use it.

- **In the store** the item says "Delivery only". As soon as it is in the cart, the booking is a delivery: the choice is ticked and locked, a sentence names the item, and the address and the price of the delivery are asked for and shown. When the item leaves the cart, the customer's own choice counts again. Relay also refuses a booking, a quote request or a held cart that asks to pick it up. A cart that was open before you ticked it keeps everything in it.
- **Where and when.** Nobody can book it for a place that you do not deliver to, and the store says so. A day that is full for deliveries, or takes none, is full for this item: its card says "No delivery then". The rest can still be picked up.
- **Staff.** A pickup becomes a delivery when you add the first item like this. You can still save it as a pickup, for example when a contractor fetches the tent, and then it stays one. The form says what you are about to save. The customer can accept and pay such a quote as it is.
- **What is booked stays.** Orders from before that somebody picks up can be changed, handed over and extended as always.
- **Switching delivery off** for the whole store is refused while an item is delivery only, and Relay names those items. Turn the tick off for them first. It is in their form also when you deliver every order, and Inventory shows which items have it.
- **Variations** take the setting of their item when you add them. After that each has its own.

### From hand-over to return

- **Handing over.** "Check out", or "Mark delivered", names the customer, the dates, what is still to pay and a deposit that was not taken, and asks for a second press. You can do it from the day before the first day on. The customer gets an email. Pressed by mistake? "Not handed over after all" takes it back until a part was counted in. If the email has left already, the customer gets a short one that it was a mistake.
- **Nobody pressed the button.** From the day after its first day, such an order has the status "Hand-over not marked" and stands on the Overview under Needs attention. You can mark it at any time, also after the last day; no email goes out then.
- **Late.** An order with times is late from the minute it was due, one without from the next day. If you delivered it, it stands on the run of the current day until it is counted in. Customers cannot book the pieces for today or tomorrow, because what is late in the evening may not be back in the morning. Later days stay open. Staff see on which order they are out, and can take a booking anyway with "Allow less time between rentals". Relay charges nothing by itself.
- **Longer or shorter.** "Change the return" gives an order that is out another end. Relay shows the price for the new time at the prices they booked, or leaves it as it is. A discount in percent changes with the price, a fixed one does not. If you leave the price, each item goes on costing what it did, and the order says, for example, "1 day, charged for 4 days". Relay refuses an end for which an item is promised to somebody else, and names that order. If the new price is below what was paid, refund the difference first; it does not come off twice. The customer gets the new end and what is left to pay. An agreement they signed still has the old end, and the order says so.
- **Back early.** The price stays as booked. To charge for the shorter time, use "Change the return" before you count the order back in.
- **Counting back in.** "Return equipment" asks how many pieces came back in good shape, and where the others are.
  - "Still out": they are not charged. The order stays out with them, everybody can book the rest, and "Count the rest" goes on from there.
  - "Missing or broken": they leave the stock and are charged at the price for one lost piece (set on the item, and changeable for each order), outside discounts and tax. The customer gets an email with the charge and, with card payments on, a link to pay. A deposit that you keep goes toward it.
  - When a missing piece turns up, use "Change the count". If the customer has paid for it, refund that first and answer "No". If a deposit that you kept paid for it, the deposit stays on the bill until you refund it.
- **Add a charge** for late days, cleaning or fuel while the order is out or after it. Your sales tax is added to all of it, and no discount comes off it. The customer gets an email with what it is for and, with card payments on, a link to pay. "Take back" removes it until it is paid.
- **Lower the price.** On an order that is out or back, "They do not owe all of that" takes an amount off what is left to pay, also as "Price adjustment", and the customer gets an email. What was paid already goes back with a refund.

Owners, managers and clerks can do all of this, with two exceptions. Only the owner can refund to a card, and keep or release a deposit held on one. A clerk cannot record a deposit or give it back. A crew hands over, counts and records payments, also with an earlier date, and decides no price. It cannot change the date of a payment that is recorded.

## Photos and files

- **Photos of items.** An item takes up to eight, in its form right after name, short facts and category. Add several at once from a computer or a phone, drag them or use "Move earlier" and "Move later", and choose the cover. The text in "What it shows" is read aloud to customers who cannot see the photo. Each variation has its own photos; a new one starts with those of the item it came from. On the store customers swipe through them and open them larger. An item without photos shows its initial.
- **Formats.** JPEG, PNG and WebP. Relay makes photos smaller, turns them upright and removes where they were taken. An iPhone hands over a JPEG by itself; a HEIC file on another computer has to be saved as a JPEG first. Logos keep a see-through background. A phone gets a smaller copy of a photo in the list of a store. Relay makes that copy when a phone first asks for it, and keeps it in memory only.
- **Files of an order.** "Photos and files" on the order takes pictures and PDFs, up to 10 MB each and 40 for each order. Each is a setup photo, damage photo, certificate of insurance, permit or other. A PDF added as a photo is kept as "Other".
- **Certificates that run out.** Give the date the insurance ends. If that is before the rental ends, the order and the Overview say so until there is a newer certificate or date.
- **Crew photos.** Every stop on the run has a "Photos" button, one tap from the phone's camera, and a damage photo can be added while counting back when pieces are missing. A photo that cannot be sent for lack of signal stays on the page and can be sent again; it never arrives twice. It is lost if the page is closed. Most browsers ask before that, an iPhone does not.
- **Show to customer.** A file with that tick is in the customer's My bookings on the store, if the store has customer accounts. No other visitor can open a file of an order, even with its address.
- **Who may add and remove.** Item photos: Owner and Manager. Logo, favicon and home screen photo: Owner. Files of orders: Owner, Manager and Clerk. Crew add setup and damage photos to their own jobs, remove only their own and see every kind but "Other". Viewers look.

A photo takes about 0.2 MB. Business, Subscription, shows how much room is used.

## Customers, reports and sales tax

- **What a customer is worth.** The customer's page starts with what they spent, their bookings, what they owe and any rain check. "Total spent" is what they paid, with tax, after refunds, also for a request you have not confirmed yet and money kept from canceled bookings. Requests, drafts and canceled bookings do not count as bookings.
- **One person, several records.** Every guest checkout makes a new customer record. Records with the same email count as one person: each shows the same figures and lists all of their bookings. A record without an email stands alone. Records are not merged, and a discount, a tax rate or a deposit belongs to one record.
- **Customer list.** It sorts by name, spending, number of bookings, latest booking or longest since a booking. Export customers has the same figures. Somebody with several records has them in one row only, so that a column adds up; the column Note says where. Import CSV reads such a file again and leaves the figures alone.
- **Customer accounts** are under Settings, Customer accounts. Keep "Require a verification code" on. The customer then gets an email with one link, thinks of a password and presses "Confirm my account". That proves the address, so the account shows all bookings made with it, also as a guest, with the files you show them. If you gave somebody with that address a discount, a tax rate or a deposit of their own, the account opens that record, and what you agreed counts in the store too. The customer then sees the name, phone and addresses you have there, and can change them. If several records with that address have terms of their own, the newest of these counts. A discount you give later has to go on the record that has the account. On any other record of theirs, the form tells an owner so, with a button that opens the right one. Bookings there have a button to sign the agreement and to pay what is left. Without the code anybody can open an account under any email address. Such an account shows and changes only what was said in it, but whoever registers with an address that has an account is told so. It stays on its own record, also when a new password confirms the address later.
- **Customer privacy**, in the customer's form, is the owner's only and works on the person, not on one record. "Export customer data" has every record with that email, their bookings and links to the files of those bookings, which open for signed-in staff. "Anonymize customer" removes names, addresses, phone numbers, answers, messages, logins, files and queued emails. Payment links and quotes they were sent stop working, and a document that is out for signing is voided. The postal code and the money stay, so the reports do not change. It is refused while any of the records has a request, an open booking, a card payment that was started, a refund that Stripe has not answered or that failed and is not settled, a deposit being held or a rain check that can still be used.
- **What anonymizing does not reach.** Finalized documents keep what they print, such as the name and the billing address. The audit history, database backups and the emails in your own mailbox can still hold the name. Relay also remembers that an address unsubscribed or a number replied STOP. What QuickBooks, SignuDoc, Stripe, Twilio and Resend keep has to be removed there; for SignuDoc and Resend that is up to the operator.
- **Reports.** "Period" fills in this or last month, quarter or year.
  - Revenue, here and on the Overview, is money that came in on those days, less what went back, whenever the rentals are. A payment counts on its [date](#setup-time-delivery-and-deposits), not on the day somebody typed it in. "Paid so far" is what was paid for the orders on the page.
  - "Item performance" has what was charged for each item, after discounts and without tax.
  - "Customer performance" has one row for each person. "New and repeat customers" compares first bookings with those of people who came back; someone who rented before Relay counts as new once.
  - Payments and Order balances add up in a last row, which the exported file leaves out.

Owners, managers, clerks and viewers see these figures on every plan. Crew and customers do not.

The **Sales tax** report shows taxable sales, sales without tax, and the tax.

- Count by the rental date to see why sales had no tax, the tax charged and the tax collected so far. Count by the payment date if you report tax when money comes in. A part payment then counts for its share of the tax.
- Group by postal code, delivery area or month. Bookings that are not delivered are under "Picked up from you". Deliveries priced by distance or by the flat fee have no area.
- Missing pieces, deposits kept and money kept from canceled bookings are listed apart, because Relay charged no sales tax on them. If the money kept from a canceled booking had sales tax in it, that has its own line: ask the tax office what to do with it. By payment date, such money leaves the sales on the day of the cancellation, which can make a line negative.
- By payment date, refunds of sales have their own line. A booking that got smaller after it was paid counts as a sale on the first day and a refund on the second.
- "Export report" saves the table. "Export bookings" or "Export payments" saves every line behind it. Both add up to the screen to the cent. Export it when you file: the report is worked out from the bookings as they are now, and changing one later can change past figures. So can a payment that is recorded or moved to a date in an earlier month.
- Relay does not file tax, does not know tax rates and does not advise which way to count.

Settings for tax:

- A rate takes three decimals (New York City is 8.875%). A store without sales tax enters 0. An empty rate on a customer means the store's rate.
- **Sales tax on delivery** is charged unless the owner chooses "Do not charge it". That covers every way of pricing a delivery. A delivery line that staff gave another name, like "Cleaning", is taxed as an ordinary charge.
- A new rate, or another answer about delivery, is for new bookings. A booking keeps what it was saved with until staff press "Use today’s prices" in Edit order. If it then comes to less than what was paid, Relay says how much to refund first. A quote that was already sent has to be sent again.
- A discount is shared over everything that was booked, the delivery and items without tax too. A charge that you add later gets none of it.

## Emails to customers

Emails to a store's customers leave under the store's name, and replies go to the store's own email. Owners and managers see them on the Emails page; owners change them.

- **Automatic emails.** Each has a switch, its own wording with booking details to insert, a preview with a real booking, and Send me a test. Those that go out ahead of a date have a number of days or hours to choose. "Send booking emails and reminders" switches off all but the offers; quotes, payment links and invoices always go out. "Get ready" lists what each item needs, from "What the customer should have ready" on the item. The emails cover:
  - the booking: quote request received, request received, finish your booking, confirmed, payment received, balance due
  - the event: get ready, delivery or pickup tomorrow, handed over, return changed, collection or return tomorrow, overdue, returned
  - money and changes: missing or broken items, charge added (also when it is taken back or a price is lowered), refunds, cancellations, an unpaid request that ran out, a declined quote request, a rain check that was used or is about to end
  - offers: quote follow-up, review request, welcome, book again, unfinished booking
- **What they say.** Booking emails have the total and everything the customer answered. While only the booking deposit is due, they ask for that and say that the rest is due before the rental. Reminders before the rental ask for all that is left.
- **Paid right away.** Whoever books and pays by card in one go gets one email. If the payment confirms the booking, that is "Booking confirmed". If you confirm by hand, it is "Payment received", which says that you still have to. It has what was paid, what is left, the security deposit, the agreement to sign and the invoice, if an automation makes one. If you change the booking before it has left, the next email takes its place and has all of that. When the one that should go is switched off, another takes its place: "Payment received" for "Booking confirmed", and the email about the request for "Payment received". So to send none, switch off all three. A text about the confirmed booking, if you send those, comes besides.
- **Not paid yet.** The email about a request waits while the customer can pay on the page: ten minutes, or until the card page closes, about half an hour. It has a link to pay that lasts.
- **Hours.** Reminders and offers go out within the hours the store picks, 9 AM to 6 PM at first, in its time zone. Confirmations and receipts go at once. What a customer is waiting for leaves first, then reminders, then offers.
- **When emails have to wait**, for the sending hours or because the mail service does not answer, Relay looks at the booking again before one leaves. The total and what is left to pay are as of then, and the button to pay is gone when nothing is left. Only an amount that you put into your own words stays as it was. A reminder or a confirmation that is no longer true is not sent, and the history says why. When a hand-over, a charge or a count is put right before its email left, the customer does not hear of the mistake. Relay tries for up to a week, every 15 minutes after the first few tries. An email with a link to sign in is given up after a day. A booking email can arrive twice when Resend took it without an answer and then could not be reached for more than a day; an offer cannot.
- **History.** Each order and customer lists the emails about it, with whether each one arrived. Relay keeps them for two years without the links in them, which open a customer's payment page. An address that bounces gets no more email until someone corrects it or tries it again, and the owners are told once.
- **Links in names.** A name or an address that a customer types cannot bring a link into an email. Web addresses are left out, and example.com is written "example. com".
- **Offers and consent.** An offer is an email that asks for business.
  - Offers need the Growth or Pro plan and the store's postal address and country. They start switched off and carry an unsubscribe link. Nobody gets more than one a week from a store, not counting the Welcome email and the one about an unfinished booking.
  - The country decides who may get them: in the United States anyone who has not unsubscribed; in Canada people who signed up, rented in the last two years or sent a booking or quote request in the last six months; elsewhere only people who signed up. In Canada such a request also counts when somebody else typed that person's address. The unsubscribe link ends it. Book again and announcements go only to people who signed up, in every country.
  - Relay keeps when, where and with what wording someone agreed. Staff cannot bring back someone who unsubscribed. After three spam reports that make up more than 0.08% of the last 30 days' offers, Relay pauses the store's offers until the operator allows them again under Platform. This is not legal advice.
- **Sign-up form.** A store can show a card to visitors after a few seconds, a form at the foot of the page, or both, and thank people with a coupon in the Welcome email. The card never covers the cart or checkout, and someone who closes it does not see it for 30 days. On a phone it is a slim bar at the bottom instead, with a button that opens the form. The bar comes after the same seconds, but not before the visitor has scrolled past the first screen or to the end of a shorter page, and it is gone while something is in the cart, a dialog is open or somebody types. Checkout then has a box for offers, which starts unticked. In a customer's account the box shows whether they get offers now. The list can be searched and exported as CSV.
- **Book again.** Six weeks (2 to 20) before the same weekday a year later, people who signed up and rented then get one email with what they had and a button that fills their cart. It leaves out events that come once, by words you can change such as wedding or funeral, people who booked again or got a new quote, regulars with more than six rentals in the last year, days you are closed or full, and items that are taken. Nobody gets it twice in 300 days.
- **Unfinished booking.** While it is on, checkout has the box "If I do not finish, email me a link to this cart". Whoever ticks it and does not book gets one email after 3 hours (1 to 48), and not more than one in 30 days. Of several carts it is about the newest. It does not go out once a later booking with their address is paid or confirmed. The tick is a yes to this email only. Somebody can type another person's address there, and that person then gets this one email about a cart that is not theirs. Relay deletes the cart when they book from that browser or untick the box, and after a week at the latest; the email address goes after 90 days, unless the person became a customer, joined the list or unsubscribed, or the address bounces.
- **Announcements.** Under Emails, Announcements, the owner writes to everyone who signed up, or to past customers among them by item, category or how long ago they booked. The page says how many get it, and how many are left out and why.
  - It can have a coupon and a button, and goes out now or at a day and hour, in your sending hours. 1,000 people take about 50 minutes, and you can stop it on the way, also after [your plan ended](#subscription-size-and-security).
  - You cannot add people to one by hand. Somebody who agreed on paper or by phone goes on your list first: under Emails, Email list, "Add someone who agreed on paper or by phone".
  - Relay stops it by itself, and tells the owners, when its coupon can no longer be used, when 5 or more addresses and more than 4% bounce, or when it could not go out for a week.
  - Managers can read announcements and send themselves a test.
- **While the store is offline**, announcements go out without the button, and Book again and Unfinished booking send nothing.
- **What came of it.** The Emails page shows the bookings and their total next to each offer and announcement. A booking belongs to the last offer its customer got in the 14 days before. It counts once it is confirmed, and no longer when it is canceled. Relay does not track who opens or clicks.

### The store's own address for email

A store on Growth or Pro can send from its own domain, such as hello@partyco.com. The owner types the address in Connections, "The address your emails come from", and adds the DNS records Relay lists. One of them is Relay's own, a TXT record at `_relay.` and the domain, which proves whose store it is. Relay looks by itself until all of them are there. Until then, and whenever the domain stops working, emails leave from Relay's address, so nothing waits. The owners get one email when it works and one when it stops. Links in emails stay on Relay's address.

A store that moves to Starter goes back to Relay's address at once, and its domain is removed after 30 days. A domain that never works is given up after 14 days.

To offer this:

1. Make a Resend key with full access and set it as `RESEND_DOMAINS_KEY` on the web service and the worker. Leave `RESEND_API_KEY` a sending key, but not one that is limited to a single domain.
2. Add the events domain.updated, domain.deleted and domain.claimed to Resend's webhook. Without them Relay still looks by itself, every few minutes at first.
3. Look at your Resend plan. All domains stand in your one account, so the plan limits them (when this was written: Free 3, Pro 10, Scale 1,000). When it is full, the store is told that Relay cannot set up domains right now, and `RELAY_ALERT_EMAIL` gets one email an hour. Resend allows 10 requests a second for the account, shared by emails and domains.
4. Try it once before the first store does, as no real Resend account or domain was used in the tests. Use a test store on Growth or Pro and a domain that is not in your Resend account yet and has nothing to do with `RELAY_ORIGIN` or `RELAY_FROM`: Relay refuses those. Send an email from it to a few mail programs, look that it arrives from that address and not as spam, and take the domain away again.

Relay never takes over or deletes a domain in your Resend account that it did not put there itself. Domains that stores let go of are on the list `senders_gone` until Resend has deleted them.

## Texts

Relay can text customers about their bookings from the store's own Twilio account, on every plan. The store pays Twilio. There is a welcome with "booking confirmed", the day before, "on our way", a late return and a balance that is due. An order shows its texts under "Emails and texts". Texts are for bookings only, not for offers.

The owner opens Connections, Texts:

1. Open an account at twilio.com, upgrade it from the trial, and buy a number. A trial account only reaches numbers you verified there. A toll-free number is the quickest to get approved in the United States.
2. Copy the Account SID and the Auth Token into Relay and choose the number. If texts to that number go to another service now, Relay says so before it takes them over. If a local number is in a Messaging Service at Twilio, the card says which setting to keep there so that replies still reach Relay.
3. Fill in Twilio's form for the number (toll-free verification, or the campaign for a local number). "Words for Twilio's form" has what to write in it. Relay looks at the approval by itself and says when Twilio has refused it and why.
4. Send yourself a test text. When it arrives, texts are on.

What to know:

- **Who gets texts.** Only people who agreed: with the box at checkout or in their account, which starts unticked, or in person, which staff write down. Relay keeps when, where and with what wording. When two customers share a phone and one takes the yes back, texts about the other's bookings go on. Customers can only tick the box with a number of the store's own country. Staff can write down a yes for a number abroad too, and such texts can cost much more. Customers are only asked when Relay can read the country under Business, Business profile; the card says when it cannot.
- **The first text** goes out once the booking is confirmed or something is paid, or when staff write down that someone agreed. A request alone sends none. A store sends it to at most 50 people a day, and to three from one visitor address, so that nobody can use the store to text strangers. The owners are told when the 50 are reached.
- **STOP** works at once and for good. Only the customer can undo it, by texting START. HELP is answered with the store's name and phone number. Whoever writes in other words that they want no more texts gets none either, and the owners read what they wrote. Every other reply goes to the owners by email, so you call back: Relay has no inbox for texts.
- **When.** In the sending hours of the Emails page, and never before 8 in the morning or after 9 in the evening of the store. A text that would come too late to be of use is not sent. "On our way" goes at once, from the button on a stop of the run, once a day for each stop and direction. The crew can send it too. "Text the balance" on an order sends the payment link. The text about a late return goes by the time the booking ends, if it has one.
- **Words.** Each kind can be switched off and reworded, up to 300 characters. Every text has the store's name and how to stop. Twilio counts a long one as two or three.
- **If something goes wrong.** Relay looks in Twilio's own list before it tries again, so nobody gets a text twice. The order says when a text did not go out or did not arrive. If Twilio no longer accepts the token or the number, the card and the menu say so and the owners get one email. Texts then wait up to a day.
- **Disconnecting**, or deleting the business, takes Relay's address off the number at Twilio.

The operator only needs `RELAY_MFA_KEY`. Relay must be reachable at `RELAY_ORIGIN` over HTTPS, because Twilio calls `/text-hook` there. On the desktop app it cannot: Relay then does not hear whether a text arrived or what people answer. STOP still works, because Twilio itself sends nothing more.

No real Twilio account was used in the tests. Before the first store uses texts, connect one real number, send a test, reply STOP and START, and look that both arrive.

## Store domains

A store on Growth or Pro can have its own address, such as rent.yourcompany.com or yourcompany.com. The owner sets it up on the Connections page, under "Your store's address".

- **Setting it up.** The owner types the address and copies two DNS records: one leads visitors to Relay, one proves the domain is theirs. Then they can close the page. Relay looks every few minutes, less often as days pass, says what it found for each record and what is wrong, and emails the owners when the address works. After 30 days without the records it stops until the owner presses "Check now".
- **After that** Relay looks once a day. If the address stops working, the owners get one email, the menu shows a dot, and emails to customers use Relay's address until it works again.
- **What works there:** the store with photos and delivery prices, booking, paying, customer accounts with their files, and policies. The staff app, its sign-in, and links from emails that open one customer's booking or account stay on Relay's address, so those links still work after a domain is gone.
- **Old addresses and www.** The address on Relay and the embed code keep working. With or without www., one leads to the other. A customer who was signed in on Relay's address signs in once more on the store's.
- **Offline or on Starter.** A store that is not published can get its address ready; visitors see the store there once it is. A store that moves to Starter keeps its address, which leads to the store on Relay until the store is back on Growth or Pro.

To offer this on a server with its own IP address:

1. Pick a name for stores to point at, such as stores.example.com, and give it an A record (and AAAA, if the server has IPv6) with the server's address. Without a proxy in front: at Cloudflare, "DNS only".
2. Open ports 80 and 443. Relay itself stays on 127.0.0.1:3177.
3. Install Caddy 2 and start it with the `Caddyfile` in this folder: `RELAY_HOST=app.example.com caddy run --config Caddyfile`. Nothing in it changes when a store adds a domain. Caddy asks Relay (`/domain-ask`) before it makes a certificate, and Relay says yes only for a domain with a proof. Keep Caddy's data folder: it has the certificates.
4. Set `RELAY_DOMAIN_TARGET=stores.example.com`, and `RELAY_DOMAIN_IP` to the server's address. A domain without anything in front cannot have a CNAME, so it needs the second one.
5. Restart the web service and the worker. The worker is what looks at the domains. It opens each address from the server, so the server must be able to reach its own public address. If it cannot, a new domain stays on "making the security certificate".
6. If stores use reCAPTCHA, turn "Verify the origin of reCAPTCHA solutions" off in its settings. Relay compares the address itself.

On a host that makes the certificates itself (Railway and others), leave both settings out, so that owners are not offered something they cannot finish. Add the domain in the host's settings, send the owner the records it shows, then run `node server/domains.mjs STORE ADDRESS` with the settings of the web service. STORE is the name in the store's address on Relay, after `shop=`. That gives the store the address without a TXT record, and Relay watches it like any other.

## Visitor stats

On Growth and Pro, Visitors in the menu (Owner and Manager) shows how many people come to the store and how many of them book, for 7, 30 or 90 days against the days before. It has the steps to a booking, where people came from, the most viewed items and the kinds of devices. Relay counts with Umami, an open source program that the operator runs beside it. Customers and owners never see Umami. No script or cookie of it is on a store page.

- **How to read it.** Days are the store's own, and the numbers are up to a minute old. A person counts once a calendar month, so somebody who comes in two months counts twice. The share of visitors who booked shows from 20 visitors on. Bookings are Relay's own and never missing; a visit is lost when Umami does not answer.
- **What is counted.** Visits, looking at an item, adding it, starting to fill in details, booking or asking for a quote, and opening the account or the policies, at most 120 in five minutes from one address. Umami gets the page, the website a visitor came from, the utm words of the link, the browser's name and the internet address. It turns the last two into a scrambled number, a kind of device and a rough area, and does not keep the address. Relay sends no names, emails or amounts.
- **Who is not counted.** Bots, staff who are signed in, browsers that ask not to be tracked, and whoever ticks "Do not count my visits on this device" under Store policies. On the store's own address nobody is signed in as staff, so use that box there.
- **Where people are asked first.** Stores in the EU, Iceland, Liechtenstein, Norway, Switzerland and the UK, and stores whose country Relay cannot read, count only people who ticked "Allow optional analytics on this device". Their numbers are low, and the page says so.
- **Privacy notice.** The card in Connections has example words to paste under Business, Storefront, Customer policies. They are not legal advice.
- **Pauses.** Nothing is counted while a store is unpublished, suspended, past its trial or on Starter. Earlier visits are kept.

To offer this:

1. Run Umami 3.5.1 (`ghcr.io/umami-software/umami:3.5.1`) with a PostgreSQL database of its own, bound to 127.0.0.1 or a private network. It must not be reachable from the internet. Give it `DATABASE_URL`, a long random `APP_SECRET` and `DISABLE_TELEMETRY=1`.
2. Sign in as admin, change the first password (umami) and make an API key in your profile.
3. Set `UMAMI_URL`, where Relay reaches it, such as `http://127.0.0.1:3000`, and `UMAMI_API_KEY` on the web service and the worker, and restart both.
4. Check `RELAY_IP_HEADER`: with the wrong header all visitors look like one person. The tests used a build of the same version, not this container, and no real proxy. So visit a published test store in the United States from two networks, such as a computer and a phone without Wi-Fi, not signed in as staff, and look that the page counts two visitors.

The worker makes a website in Umami for each store that is online, usually within a minute, and deletes it with the business. If you start with an empty Umami, Relay makes the websites again as soon as somebody visits. Umami never holds up a store page.

## QuickBooks

On Growth and Pro, Relay writes bookings, payments and refunds into the store's own QuickBooks Online company. The owner connects it under Connections, answers up to four questions and presses "Start sending". Before that nothing leaves Relay, and nothing comes back from QuickBooks into Relay.

| Relay                                                                              | QuickBooks                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer                                                                           | A customer with name, email and phone. One that is there already is used, found by email, or by the same name without an email. Relay never changes customers there                                                                   |
| Booking                                                                            | One invoice, dated the first rental day and due that day. Its memo starts with "Relay booking 1042 (ref 3f9a1c07be)". Leave the memo there: Relay knows the booking by it. It is numbered R1042 when the company uses its own numbers |
| Each payment, also a security deposit that was kept and a rain check that was used | One payment on that invoice, with the day it was paid                                                                                                                                                                                 |
| Each refund, also a rain check that moves to another booking                       | One refund receipt                                                                                                                                                                                                                    |
| A canceled booking with money kept                                                 | The same invoice, rewritten to "Canceled booking" for the money that came in, with its sales tax as a line of its own                                                                                                                 |
| A canceled booking without money                                                   | The invoice is voided, unless it has a payment there that Relay does not know. The list then says what to do                                                                                                                          |

- **The questions.** The income account; where payments land, which is Undeposited Funds unless you choose a bank account; the QuickBooks tax rate; and the first rental day to send. If you typed bookings into QuickBooks yourself, choose a day after them. If another app already sends your Stripe sales to QuickBooks, turn that off, or they count twice.
- **When.** A booking goes over once money came in, or on its first rental day when none has. A request waits until it is reserved, also when it is paid. It goes about 15 minutes after its last change, and after 2 hours at most when it keeps changing. "Send now" does not wait.
- **After a refund** the invoice there can be higher than the bill in Relay. Its line "Paid and later refunded" is money that was paid and went back, and the refund receipt is for the same money. "Paid over the total" is what came in beyond the bill.
- **Never sent:** notes, addresses, photos, documents, drafts, held security deposits, crews, stock and Stripe's fees. The charge for an answer is on the invoice as "Checkout question", without the question or the answer. Add Stripe's fee in QuickBooks when you match a deposit.
- **Sales tax.** Relay sends the exact tax it charged. The rate only decides which tax office it is listed under. With sales tax switched off in QuickBooks, the tax is a line of its own on the invoice.
- **The list** shows each booking as Waiting, Needs a look, In QuickBooks or Left out, with the reason and what to do. "Leave it out" stops updating a booking; what is there stays. "Send it after all" takes it up again. When Relay cannot tell whether something there belongs to the booking, it sends nothing and asks, with "Yes, use it" and "No, send a new one". For an invoice the question names its customer there: if that is somebody else, choose No. Managers can use the list and "Send now". Only the owner connects, chooses, pauses and disconnects.
- **Changed there by hand.** What you fill in on an invoice there stays. Relay looks at it again when the booking changes. If its total or its day is then no longer what Relay sent, Relay does not touch it and puts it under Needs a look, with "Use Relay's version", "Try again" and "Leave it out". An invoice that was voided or deleted there is not made again by itself. "Send a new one" does it, as long as no payment or refund of the booking went over.
- **Another date.** When staff change the date of a payment or refund, the one in QuickBooks gets it too, and nothing else on it changes. What you added to its memo stays. If somebody changed its date or amount there, or it is part of a bank deposit there, Relay does not touch it, and the list says what to do.
- **A mistake that was put right.** A payment and a refund of the same amount that staff typed in with the same date are not sent. If one of them is in QuickBooks already, or gets another date, both go over.
- **Closed books.** What belongs to closed books goes on the day after, with the real day in the memo. An invoice, payment or refund in closed books is not changed; the list says what to do there.
- **Products.** Relay makes up to nine there, such as "Rentals (Relay)", on the income account you chose. That one has [your own word](#the-stores-own-words) from when it is made, like "Events (Relay)", and keeps its name when you change the word later. To move one to another account, edit it in QuickBooks.
- **Pausing, Starter or an unpaid plan.** Bookings wait in Relay and go over later. Disconnecting leaves everything in QuickBooks. Connect the same company again and nothing is sent twice. Another company starts empty: Relay asks the questions again and sends the bookings from the day you choose.
- **When something is wrong** the menu shows a dot, and the owners get one email a week at most. When QuickBooks does not answer, Relay tries again by itself.

Limits: US companies whose currency is the store's, and one company for one Relay business. One product per kind of line, not per rental item. Discounts are taken off the lines. Letters outside Western Europe lose their accents, and other writing is dropped. A rain check from a booking before your first day goes over as a payment, but the refund on that older booking does not; its memo says that no money reached your account.

To offer this:

1. Make an app at developer.intuit.com with the accounting scope only.
2. Redirect URI: `RELAY_ORIGIN/quickbooks/return`, exactly. Disconnect URL: the same address. Launch URL: `RELAY_ORIGIN/#Connections`. Production keys need https and a name, not an IP address; localhost works with sandbox keys only.
3. Set `INTUIT_CLIENT_ID` and `INTUIT_CLIENT_SECRET` on the web service and the worker, and `INTUIT_ENV=sandbox` for sandbox keys. Restart both.
4. Put Intuit's own "Connect to QuickBooks" button in `public/` as `connect-to-quickbooks.svg` or `.png`, unchanged. Intuit requires that button, and the file is not in this repository. Without it Relay shows a plain button with the same words.
5. Do the checks below with a sandbox company.
6. Production keys need a privacy page, terms and Intuit's app assessment. An app that is not listed in their store may be used by customers.

No real Intuit account was used in the tests. Check once with a real sandbox company, before you turn it on for stores:

1. That the tax Relay sends gives the exact total with automated sales tax switched on, on an invoice and on a refund receipt. If not, the booking stops under Needs a look with both amounts, before a payment is sent.
2. How long Intuit remembers a request, and that connecting a company a second time leaves the first connection working.
3. That products are accepted without an expense account.
4. That the company's country reads US or USA.
5. That an invoice dated ahead with a payment of today looks right in Profit and Loss, by cash and by accrual.
6. That a restored backup of a test store works, see [below](#after-restoring-a-backup). Relay asks there for refund receipts by when they were last changed. Intuit's documentation shows that for invoices and payments only. If QuickBooks refuses it, bookings stop under Needs a look and nothing is sent twice.
7. That a payment and a refund receipt take another date, stay on their invoice and keep their amount and tax.

Intuit counts reads and limits them for each app; writes are free. Relay reads about 4 times a day for each connected store, and once or twice for each new customer, changed invoice or changed date of a payment. After a restored backup or a new connection it also reads what was changed there since, 500 entries at a time. "Worker step failed: quickbooks" and "QuickBooks store failed: id" in the log mean a fault in Relay, its database or `RELAY_MFA_KEY`, not one of QuickBooks. Those are on the owner's card. "Intuit refused Relay's own keys or request" means that the `INTUIT_` keys are wrong or belong to the other `INTUIT_ENV`. Only you can put that right.

### After restoring a backup

Run this on the restored database before the worker starts. Relay then looks in QuickBooks for everything first, instead of trusting that Intuit still remembers what was sent since the backup, and compares what it knows with what is there: every invoice, and the date of payments and refunds that staff typed in.

```sql
update quickbooks set planned=null, settings=settings||jsonb_build_object('connected',to_char(now(),'YYYY-MM-DD'),'compare',0);
update quickbooks_bookings set docs=jsonb_set(docs,'{invoice,found}','true') where docs ? 'invoice';
```

- Intuit's access keys change about once a day, so most stores will be asked on their card to connect again.
- Invoices, payments and refunds are not sent twice, also when the booking was changed since. Relay knows them by the ref in the memo, so it does not take a different booking that got the same number for the first one. There are two exceptions, both below: a payment typed in again with another amount, and an entry whose whole memo was written anew.
- Where Relay cannot tell, the booking waits under Needs a look until the store has answered. That can happen with an entry from before there were refs or whose memo somebody changed, with a payment or refund that the store typed in again with another day or way of paying, and with a payment that was put on another invoice there.
- A payment that the store types in again with another amount is a new one for Relay, and goes over as well. Check the amounts before you type them in.
- An invoice that says something else there than Relay now does, because the booking was changed after the backup or the owner changed the invoice by hand, is on the list under Needs a look, with "Use Relay's version".
- A payment or refund whose date was changed after the backup is on the list as well, with both dates. If the one in QuickBooks is right, use "Change date" on the order. If not, correct it in QuickBooks and choose Try again.
- What Relay has no trace of any more it cannot know, and it stays in QuickBooks. Look for these there once. The memo of what Relay sent starts with "Relay booking":
  - two invoices with the same booking number and another ref: the first is of a booking that is gone, the second of the one that has its number now. If the store typed the same booking in again, void the first
  - an entry whose whole memo somebody wrote anew. Relay does not find it and can send it a second time, so void one of the two. Only an invoice in a company that uses its own invoice numbers is still known, by its number
  - bookings, payments and refunds that were made after the backup and are gone from Relay
  - a refund that failed, a payment that was put right, or an unpaid booking that was canceled or changed to $0, before Relay found them again

## Rental agreements

Relay can send each booking's rental agreement for e-signature through SignuDoc (https://github.com/nyllon-software/signudoc), an open-source, MIT-licensed e-signature app run as a separate service. Relay builds the agreement PDF from the order (items, dates, totals, deposit, the contract fields and the store's contracts or terms) and calls SignuDoc's API; SignuDoc collects the signature, seals the PDF and keeps its audit certificate. Relay does not include SignuDoc's code.

To turn it on:

- Run one SignuDoc install for the platform, following its self-hosting guide, at its own https address. Name its organization Relay. Set its document retention so signed agreements are kept as long as you need them: Relay downloads them from SignuDoc on request.
- In SignuDoc's settings, as its administrator: create an API key with write scope; list `RELAY_ORIGIN` under Embedded signing; add a webhook to `RELAY_ORIGIN/sign-hook` for signer.viewed, signer.signed, envelope.completed, envelope.declined, envelope.voided and envelope.expired.
- Set `SIGNUDOC_URL`, `SIGNUDOC_API_KEY` and `SIGNUDOC_WEBHOOK_SECRET` (the webhook's signing secret).

What owners and customers see:

- The owner ticks "Ask customers to sign the rental agreement after they book" under Settings, Workspace and staff, "Rental agreements". A guest who books then gets the button "Sign the rental agreement", which opens SignuDoc's signing page full screen over the store. A store on its own domain, or embedded in another site, emails it instead, because SignuDoc only lets Relay's own address frame it. A guest can start the first agreement or come back to their open one, nothing more.
- Owners and managers can send an order's agreement by email from its "Rental agreement" section, check its status, cancel it, send a new one when the last was declined, canceled or expired, switch an unfinished in-store agreement to email, and download the signed PDF and its audit certificate. The customer has 30 days to sign. Editing a booking after its agreement was sent, or changing its return, marks the agreement out of date and allows an updated one.
- Status comes from SignuDoc's webhooks. "Check status" asks SignuDoc directly, and the worker asks about any open agreement not heard of for an hour, so a missed webhook never leaves one stuck. The worker also voids the agreement of a booking that is canceled. An expired agreement still records a signature if its deadline is extended in SignuDoc. Owners are emailed when an agreement is signed, declined or expires, and the store's contact address gets the sealed copy.

Signed quotes:

- On a draft booking the section is called "Quote for signature" and has the button "Send quote for signature". Relay makes a Quote PDF from the draft and SignuDoc emails it; the customer has 14 days. If its prices, tax or discounts are out of date, press "Edit order", then "Use today’s prices", and save the draft first, so that the quote shows what reserving will charge.
- When the customer signs, Relay reserves the booking with the same checks and automations as "Confirm reservation" on an order, tells the customer and the owners, and, if the store takes card payments, emails a Stripe payment link for what is due: the booking deposit, or the balance.
- A customer is only ever booked on the terms they signed. If the draft was edited, prices changed, a coupon no longer applies, an item was booked by someone else or the booking was canceled, the booking is not reserved: the acceptance stays on record, the customer is told the store will contact them, and the owners are told the reason. Send an updated quote from the same place.
- A declined or expired quote leaves the draft as it was. A signed document that a newer one replaces stays downloadable from the order.
- The worker makes the payment link, within about 30 seconds. It tries five times over about four hours, then tells the owners to make the link by hand. The link works for 23 hours, and the email has a second one that works until the booking is paid. While the first is open the order cannot be edited; "Expire link" under Stripe payments lifts that.

Limits: one SignuDoc install serves every store, so invitations come from the platform's SignuDoc account, the API key's rate limits are shared, and downloads need SignuDoc to be up. The agreement PDF uses the bundled Urbanist font; letters it lacks (for example Cyrillic or Chinese) print as "?" in the PDF, while SignuDoc's own pages and certificate show them. These are simple electronic signatures with an audit trail and a sealed PDF. Have the agreement terms reviewed for your states before relying on them, especially waivers.

## Contracts

The owner can write the contracts that rental agreements and quotes print. The button "Contracts" is in Settings, below "Rental terms". The editor is Tiptap's free, MIT-licensed core; Relay's own code prints the PDF (`server/contract-pdf.mjs`), so there is no paid Tiptap feature or outside service involved.

- Start from a ready-made rental contract or damage waiver, from the store's rental terms, or from a blank page. Headings, bold, italic, underline, strikethrough, bullet and numbered lists, alignment, tables, lines and page breaks all print. Text can be pasted from a word processor; links, pictures and other formatting are dropped.
- "Insert booking detail" adds a blank that Relay fills in for each booking: store name and email, booking number, the customer's name, email, phone and address, delivery address, pickup, return, items, total, tax and security deposit. A detail the booking does not have prints as a line to fill in by hand.
- "Preview" shows the PDF with a real booking or a sample one, before anything is saved. It lists what is still in [square brackets], details the booking lacks and characters the font cannot print.
- A contract prints only in the documents you tick beside "Print in". Contracts in use print after the booking details and before the signature, in place of the plain rental terms, in the order of the list. With none in use, the rental terms print as before. Customers still accept the rental terms at checkout.
- A document that was already sent or signed keeps its text when the contract is edited or deleted. To use a new version on a booking whose agreement is out, cancel it and send it again.
- The owner writes contracts. Managers can preview and print them. With a contract in use, an order's "Contract PDF" and "Quote PDF" buttons open the same document for signing on paper, whether or not SignuDoc is set up; a printed quote names the day its 14 days start. Contracts and quotes made under Documents or by an automation are then records of the booking: they carry no terms or signature line and point to the store's own.

Limits: 20 contracts for each store, 100,000 characters in each, and 60 pages for one printed document. The ready-made contracts are examples, not legal advice; have a lawyer check yours for the states you rent in.

## Launch review

Press "Create business" on the sign-in page and open the link that Relay emails you. A new business starts private, with Setup open. Complete the business profile, operating days, inventory, payment choice, draft and test rental. Offline payments are a preference for recording money you collect yourself; they cannot process cards.

In Business, Setup, Launch, press "Check launch readiness". It lists missing items without opening bookings. Changes to the business profile, the settings, the items or their stock clear the test result, so run the test booking again after them. The check does not verify live payment processing, DNS, email delivery or policy compliance.

When all checks pass, verify the destination and type the store's short name, which the page shows. "Publish saved design" opens the store for bookings. "Publish saved changes" puts a later draft online. What you have not saved is not included. "Take offline" closes the public store and leaves bookings and the draft in place. If somebody changes the business while you confirm, refresh and repeat the check. Publication on 127.0.0.1 does not provide Internet hosting.

## Storage and database roles

Rental records, booking lines, payments, stock movements, customer logins, sessions and verification messages live in separate PostgreSQL tables. Core attributes have typed columns. Options and variable fields still use JSONB. The compatibility layer constructs a workspace object for existing rental logic and synchronizes changed rows inside the transaction. Changes to one store are made one after the other; [How large a store can get](#subscription-size-and-security) says how that was tried. Benchmark larger stores before commercial deployment.

The web service and the worker each keep the stores used last in memory: 32 million characters, about four stores with 5,000 orders. Reading one that is not there takes up to a second. One that does not fit, by calculation from about 25,000 orders on, is read anew each time. You can change records with SQL while Relay runs, and pages show it at once. Leave the triggers of the tables on for that (no `DISABLE TRIGGER`, `session_replication_role` or `pg_restore --disable-triggers`). Without them Relay goes on with what it has in memory and can write over your change. If you had to switch them off, run `update spaces set lists=gen_random_uuid()` afterwards.

- **Migration role.** The SQL files need a login that may create roles. It owns the tables, so use the same one for every upgrade. Keep it separate from the login of the app.
- **Hosted login.** The app's own login may switch to `relay_runtime` and has no rights besides. The [Deployment checklist](#deployment-checklist) has the commands.
- **Stores.** The rental route selects the signed-in business or public store, then switches to `relay_scoped` and that store for the transaction, so PostgreSQL refuses rows of other stores.
- **Everything else.** Staff sign-in, account management, billing, operator pages and the worker have broader access, which the application code limits. They need their own review before deployment.
- **Desktop.** `launch.command` applies `server/desktop-role.sql` for the local Unix socket, and the web server and worker use the login `relay_desktop`. Migrations and backups use the local operator login. Do not install the desktop login on a hosted database.

## Security operations

Keep hosted signing, database and MFA secrets outside source control. The desktop database and local test inbox are intended for a trusted, private Mac. The test inbox contains verification links and customer outbox details. Hosted verification needs working email. Hosted recovery digests and delivered message details use a different format from the desktop outbox.

SUPPORT-RECOVERY.md has the claimant, operator, denial and escalation procedures for a lost authenticator. The reviewer needs an enrolled authenticator and access to the Platform tab. The `/recover` page stays available without a session. All recovery actions use an isolated verification flow.

## Local regression checks

The checks need Node 24+, installed dependencies, a production build, local PostgreSQL 16, Python 3 with requests, and `curl`. With `lsof` installed, most of them stop when a port is taken. They use the database relaycoretest and the same ports, so run them one after another. No real account at any service is used, no real domain is looked up, and no email or text can leave the machine. Never target a live database. See VERIFICATION.md for what they cover.

| Command                 | What it checks                                                                                                | Also needs                                                                         | Free ports                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `bash verify.sh`        | The app, its rules and sentences, random orders, a large store, and an upgrade from commit a15d017            | pdftotext (poppler-utils, or `brew install poppler`)                               | 3187, 3188, 3192, 3221, 3222, 3252                   |
| `bash payments-qa.sh`   | Payments against Stripe's official stripe-mock, emails and email domains against stand-ins for Resend and DNS | stripe-mock (`go install github.com/stripe/stripe-mock@latest`)                    | 3188, 3190, 3192, 3194–3197, 3199, 3254 (UDP)        |
| `bash agreement-qa.sh`  | Agreements, quotes and contracts in a fresh local SignuDoc, checkout and staff pages, with a browser          | stripe-mock, Playwright with Chromium, pypdf for Python, a built SignuDoc checkout | 3188, 3190, 3194, 3196, 3200                         |
| `bash domains-qa.sh`    | Store domains behind a real Caddy with test certificates and a small DNS server                               | stripe-mock, Caddy 2                                                               | 3188, 3190, 3194, 3196, 3199, 3253 (UDP), 3256, 3257 |
| `bash files-qa.sh`      | Photos and files in an S3 stand-in                                                                            |                                                                                    | 3188, 3205                                           |
| `bash texts-qa.sh`      | Texts against a stand-in for Twilio, about ten minutes                                                        |                                                                                    | 3188, 3251                                           |
| `bash visitors-qa.sh`   | Visitor stats against a stand-in for Umami and then a real one, six to eight minutes each                     | A built Umami for the second part                                                  | 3188, 3252, 3300                                     |
| `bash quickbooks-qa.sh` | QuickBooks against a stand-in, and a crash test                                                               |                                                                                    | 3188, 3201                                           |
| `bash outage-qa.sh`     | Stripe, Google, Resend, PostgreSQL and the bucket for backups not answering, about four minutes               |                                                                                    | 3188, 3190, 3199, 3205, 3259                         |

- `demo-test.py`, in `verify.sh`, runs `npm run demo` twice against the test server and looks at the businesses as the owner, a crew, a customer and a visitor. One stays in relaycoretest, the other is removed with `demo/remove.sql`.
- The upgrade test in `verify.sh` needs commit a15d017 in the clone and prints SKIPPED without it. Set `UPGRADE_FROM` to try another commit, and `UPGRADE_DUMP` to a custom-format dump to try the upgrade on a copy of real data. It works in a database of its own, relayupgradetest, and drops it. `outage-qa.sh` does the same with relayoutagetest for its backups.
- `agreement-qa.sh` needs Playwright where Node finds it from this folder. It is not in `package.json`: run `npm install --no-save playwright` and `npx playwright install chromium`. It also needs `SIGNUDOC_DIR` set to the SignuDoc checkout, and `SIGNUDOC_NODE_BIN` set to a Node 24 bin directory if the default node is older. SignuDoc's email stays in `.data/signudoc-test`. Set `AGREEMENT_SHOTS` and `CHECKOUT_SHOTS` to a folder to keep pictures of what the customer sees, and `PAGES_SHOTS` for a picture of each step in `pages-walk.mjs` that fails.
- `visitors-qa.sh` needs `UMAMI_DIR` set to a checkout of Umami at tag v3.5.1 after `pnpm install` and `pnpm build`. It gets a database of its own, umami_test. Without `UMAMI_DIR` only the stand-in is used, and the script says so.
- `LIVES=500 SEED=1000 node orders-test.mjs` takes 500 other stores through random orders, in place of the usual 40. A rule that is broken is printed with its seed and every step before it. A new action on an order needs a step in `orders/steps.mjs`; the rules are in `orders/rules.mjs`.
- `SEED=7 STEPS=5000 node lists-test.mjs` makes 5,000 other changes to a store in place of the usual 300, and compares each with a save of the whole store. Like `large-test.mjs` it needs `PGDATABASE=relaycoretest` and `RELAY_RUNTIME=1`, after `verify.sh` has run once. Code that saves a store has to use `saveStore()` from `server/lists.mjs`, or `large-test.mjs` fails.
- `ORDERS=60000 node figures-test.mjs` tries the money rules on more made-up orders than the usual 6,000. `LIVES` does the same for `node books-test.mjs` (8,000 bookings) and for the crash test of `quickbooks-qa.sh` (120 stores). `FROM` starts the crash test at another store, and `FOCUS=backup` makes one kind of trouble most of the time.
- `local.sh` and `launch.command` assume a Mac with Homebrew PostgreSQL 16. macOS lacks two things: `visitors-qa.sh` needs `setsid`, and `domains-qa.sh` needs GNU sed as `sed`. On Linux the checks also pass with the PostgreSQL 16 binaries on PATH, a server listening on the socket directory `local.sh` sets as `PGHOST` (port 55439), a superuser role for the current login, `USER` set (the Node PostgreSQL driver takes its login name from it), and `uuidgen` on PATH.

### Adding sentences

A sentence that names a rental, equipment, renting or a customer has to work with every [store's own words](#the-stores-own-words). `app/words.js` has them.

- Take them with `const our = useWords()` in a component, or `const our = words(settings)` elsewhere. Keep the name `our`, because the test looks for it. Write the sentence out with the word in it: `Your ${our.booking} is saved.`
- `our.a("booking")` is "a rental" or "an event", and `our.count(6, "thing")` is "6 items". No "is" or "are" after `our.things`, which can be one or many. Write "dates", not "rental period".
- A new file in `app` or `server` goes on one of the three lists in `wording/split.mjs`: what customers see, what staff see, or what Relay sends.
- `node names-test.mjs`, which `verify.sh` runs, fails when a file uses a name that nothing defines. When it does not know a name that browsers or Node bring along, add it to the list at the top. It also fails when an import would find another file on a Mac, whose disk takes `Photos.jsx` and `photos.js` for one name when the ending is left out: write the ending there.
- `node wording-test.mjs`, which `verify.sh` runs, fails when a store with its own words would still read a usual one, when a standard sentence with such a word changed, or when a file is on no list. `node wording-test.mjs store` lists what is left over for customers; `staff` and `mail` do the same for the other two.
- A standard sentence that has to change goes on the `changed` list in `wording/store.mjs`, `staff.mjs` or `mail.mjs`, and a usual word that has to stay on `allowed`, each with the reason.

The test compares with a saved copy, `wording/copy.json`. Make it again after merging other work that brought or changed sentences, never to make the test pass. Commit that work, run `bash wording/copy.sh`, take the entries that are now in the copy off the `changed` lists, and read `git diff wording/` before you commit it.

### The store page on a slow phone

The store and the staff pages open from one page, `app/page.jsx`: it has the data, the cart, what is open and how a change is saved. `app/Storefront.jsx` is what a visitor sees of it, `app/Office.jsx` what the staff see. A visitor waits for the script of the page before anything can be seen, so keep out of it what only staff need:

- A screen only staff see is imported by `app/Office.jsx` or a file behind it. `app/staff.js` brings all of these when the staff pages open. `node names-test.mjs` fails when the part for visitors imports one of them.
- What is only needed after a press, like the text editor, is loaded then, with `dynamic(() => import("./X").catch(outdated), { ssr: false })`. `outdated` (`app/Outdated.jsx`) is for a page that was open while Relay was updated: the file is gone from the server then, and the page says that it has to be loaded again.
- A few lines in the page itself ask for the store's data before the script is there (`askEarly` in `app/here.js`). `load()` takes that answer the first time and asks itself after that.
- pages-test.py fails when the script of a store page has more than 850 KB, about 270 KB as it is sent.

## Styling and fonts

Every color, line, corner and the letters stand in the first part of `app/style.css`, up to "End of the values". Nothing below it and no other style sheet writes a color of its own, so a change there is a change everywhere; `store-rules-test.mjs` reads all of them and fails for a color elsewhere, for a name without a value, and for words that cannot be read on the ground their rule gives them, in each theme and with accent colors that are far too light. The rest of the file is what every page shares: letters, buttons, fields, dialogs, lists, paper.

`app/parts.jsx` has the parts that every screen is made of, for the store, the staff and the crew alike: the head of a phone's screen, the head of a page and of a card, pills, chips, a field in a box with its small label inside, the line with the dates, the steps, rows of money, notes, the bar at the bottom, rows of a list, cards with one large figure. Each has the name of its class, and its rules stand under "Shared parts" in style.css. Use them before you make something of your own.

`app/shop.css` adds the store, `app/checkout.css` the cart, the booking and the pages an email leads to, `app/office.css` the frame of the staff's app with Overview and the orders, `app/field.css` its other pages and the crew's app, `app/contracts.css` the contract editor and `app/console/console.css` the Business page. A visitor of a store does not get the ones of the staff: `app/staff.js` brings them. What two of these files need belongs in style.css, because the others come after it in no certain order.

A store has its own accent color. `colorsOf` in app/look.js works out all that comes with it, the color of buttons, of links and of the tints, and the store page carries them on the element with the class "tenant". What is chosen or pressed is `--accent` with `--on-accent` on it; words in the color on a tint are `--violet` or `--link`, which are dark enough there when `--accent` is not.

What the design follows, and why:

- Solid backgrounds. Text on see-through or gradient layers cannot be checked for contrast, and 83.9% of the million most visited home pages have low-contrast text ([WebAIM 2026](https://webaim.org/projects/million/)). Every colour of text here reaches 4.5:1 and the edges of fields reach 3:1.
- Navigation in view: a sidebar from 961px, a bar along the bottom below that. Hiding a menu behind an icon cut discoverability by more than 20% ([NN/g](https://www.nngroup.com/articles/hamburger-menus/)).
- The price, what is due now and what is due later sit together and stay in view at checkout. Extra costs, distrust with card details and no total up front are among the main reasons people leave a checkout ([Baymard 2026](https://baymard.com/lists/cart-abandonment-rate)).
- Text of 14px or more, apart from a few small labels of 12 or 13px. Fields on phones have 16px (Safari zooms in on anything smaller). Touch targets are 44px, except on the schedule.
- iPhones change what a page asks for. As long as a list, date or time has their own look it gets their size, so `appearance: none` stands beside those fields in style.css. Something new at the edge of the screen needs `env(safe-area-inset-left)` and `-right` for a phone on its side. A number needs `inputMode`, or the whole keyboard comes. A file made in the page goes through `app/save.js`. `node ios-walk.mjs <address of a store page>` walks through a store in Safari's engine.
- On phones each row of a list becomes a card. `app/Table.jsx` copies the column names onto the cells for this.

The list and an item (`app/Rentals.jsx` is the list, `app/Shelf.jsx` what it is made of, `app/Item.jsx` a card and the page of an item, `app/listwork.jsx` what both say of an item: price, how many, why not; their look is in `app/list.css`). No study we found tested party rental stores, so these are findings from other shops and booking sites, carried over with care:

- The height of an entry is the problem of a long list, not the number of items: 2 to 4 entries on a screen are usual, and 15 to 30 items at once are fine ([Baymard](https://baymard.com/research-articles/number-of-items-loaded-by-default)). So two cards stand side by side, and the list shows 30 at first.
- An entry needs its photo, name and price, and gains from one to three facts; names may take 3 to 4 lines ([Baymard](https://baymard.com/research-articles/product-listing-information)). So a phone's card has how many are free, "Delivery" and "Not available then", a wider one the short facts too, in full, and the description is on the page of the item.
- A list without prices tires people ([Baymard, small tour sites](https://baymard.com/research-articles/tours-and-experiences-launch)). So every price is there with its unit before anybody chose a date, and with the amount for their dates after.
- Many look for the dates first, and open fields draw the eye where a plain line is missed. On the sites of small hotels most want to look around first ([Baymard](https://baymard.com/research-articles/travel-accommodations-booking-search)). So the two date fields stay open on top, the times are a sentence, and nothing waits for a date.
- People judge the range of a shop by what its first page shows ([Baymard](https://baymard.com/research-articles/inferring-product-catalog-from-homepage)), and few swipe a row to its end ([NN/g](https://www.nngroup.com/articles/mobile-carousels/)). So the categories stand above the first item, with "All" as the first of them.
- What stays at the top has to be low ([NN/g](https://www.nngroup.com/articles/sticky-headers/)). So the search and the chips scroll away with the list.
- A panel over half the screen is for a short choice and not for reading ([NN/g](https://www.nngroup.com/articles/bottom-sheet/)). So an item is a screen of its own, and Back leaves it.
- Prices and buttons of the cards in a row stand at one height, so that they can be compared. Below 300px, or with text enlarged to that width, each card has a row.

The themes and letters an owner can choose are listed in `app/look.js`, and `server/commercial.mjs` keeps no other. "Studio" and "Modern" are the values at the top of style.css. The others change some of them there: the grounds, the lines and the text on `html`, so that a dialog and the edge around the page have them too, and on `.tenant` the banner of a store without a photo (`--hero`) and the letters of headlines (`--head`). For another theme add its name to the list, its blocks to style.css and the color of its page to `groundOf`, which the bar of a phone and the icon on its home screen take. `store-rules-test.mjs` then checks it with the others.

What a phone needs to keep a store on its home screen comes from `/store/manifest?shop=SLUG` and `/store/icon?shop=SLUG&size=180`, also on a store's own domain. `server/icon.mjs` draws the icon and keeps the last 300 in memory. Its address holds a mark of the look, so a new logo gets a new address. There is no service worker: a store without a connection has no prices and no free dates to show.

Text is set in Inter (OFL, public/inter-license.txt), one file for all weights. Its digits can be of the same width, and 1, l and I look different. The files are the Latin and extended Latin ones from Fontsource, 47 and 82 KB; in the first, the equal-width feature was limited to digits, because it also widened full stops and colons inside amounts and times. A browser loads the second only for a page with letters such as those of Polish or Czech. Until they are there Arial stands in at their width and height, so that no line breaks anew. The letters "Playful" are Titan One (OFL, public/titan-one-license.txt), in the Latin and extended Latin files from Fontsource, 10 and 6 KB. Only a store that chose them loads them, and until they are there Arial Bold stands in at their width, so that the page does not move. Contracts are still written and printed in Urbanist, included under its OFL in public/urbanist-license.txt, so the editor matches the PDF. The bold and italic files that contracts print with are in server/fonts, with the same license beside them.
