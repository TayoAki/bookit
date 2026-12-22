# Relay

Relay is booking and storefront software for equipment rental businesses: items with photos, orders, customers, a rental calendar, delivery runs for one or more crews, reports with sales tax, a public store with cart and booking requests, Stripe payments and deposits, customer emails, rental agreements, staff roles, two-factor sign-in and account recovery. Businesses use it on a Starter, Growth or Pro plan.

This repository holds the core rental app only. The marketing modules of the original Relay bundle (Social Studio, Forme Studio, Funnels, Growth outreach and Social Listening) were removed. The app does not need them.

Where to look:

- **You run a rental business:** [Owner workflows](#owner-workflows), [Setup time, delivery and deposits](#setup-time-delivery-and-deposits), [Crews and the day's run](#crews-and-the-days-run), [Items, bundles and returns](#items-bundles-and-returns), [Photos and files](#photos-and-files), [Customers, reports and sales tax](#customers-reports-and-sales-tax), [Emails to customers](#emails-to-customers), [Store domains](#store-domains), [Rental agreements](#rental-agreements), [Contracts](#contracts), [Launch review](#launch-review).
- **You run Relay on a server:** [Deployment checklist](#deployment-checklist), [Settings on the server](#settings-on-the-server), [Upgrading](#upgrading), [Turning on card payments and email](#turning-on-card-payments-and-email), [Store domains](#store-domains), [Storage and database roles](#storage-and-database-roles), [Security operations](#security-operations), [Local regression checks](#local-regression-checks).

## Open the app

Start at http://127.0.0.1:3177 and select Business. The desktop workspace uses owner@relay.local with your existing local staff password. If you haven't changed it, the original staff key file is at `~/Library/Application Support/Relay/owner`. The imported Studio workspace has internal Pro access. No paid subscription was opened. Do billing experiments in a separate disposable workspace. Local simulated plan changes persist and can lock writes until you choose another test plan.

New business signups get a 30-day Growth trial. In local mode, source `local.sh` and run `npm run inbox` in the source directory to see private verification links. Use a separate browser profile for each test business. The local operator can see all pending messages. Do not enable live delivery on a test database.

## Owner workflows

- **Setup** remembers the last step on the current device. Saved business details and progress are stored per workspace. The currency is USD, CAD, EUR, AUD or GBP. It locks once there is inventory or an order, and nothing is converted. Some input labels show $ whatever the currency. Timed rentals use a daily opening and closing time plus operating days, in the store's local time. Reminders, and the dates of payments and cancellations, use the time zone on the Business page.
- **Items and settings.** Add items in Inventory, or import a CSV file with up to 500 of them. Imported items stay hidden until you tick Show in storefront on each. Set days, fees, deposits, questions and terms in Settings. Workspace and staff, at the top of Settings, has the payment connection and staff invitations.
- **Test booking.** Under "Test a rental" in Setup, "Run test booking" prices one of the first visible item the way the store does. No booking is saved, nothing is charged and no email is sent. A store with timed rentals is tried from opening to closing time.
- **An order** shows, from top to bottom: customer, dates and status, a draft's quote, items with their prices, answers and notes, delivery with its crews, total and payments, and the buttons. The owner also has Stripe payments, a closed section above the buttons. Below the buttons are more closed sections: Rental agreement, Photos and files, Emails and texts, and Documents with the quote, contract, invoice, packing slip and Print invoice. A red note on a section says when a certificate runs out too early or an email did not arrive. The printed invoice leaves out the sections, the crews and the distance.
- **Storefront** saves drafts apart from published content. Preview is read only. [Launch review](#launch-review) says how to publish and how to take the store offline. If you fill in "Rental agreement" under Customer policies, publishing puts that text in place of the Rental terms in Settings. The catalog and branding are not a drag-and-drop site builder. The store is at `/store?shop=SLUG`. The embed code puts `/?store=SLUG` in an iframe on another website, where third-party cookie policies can limit sign-in; use the direct link for that.
- **CSV exports** hold numbers as numbers and put text in quotes, so a spreadsheet can add up a column. Text that starts like a formula gets an apostrophe in front.
- **Subscription.** Starter has 100 products, 2 staff and 1 GB for photos and files. Growth has 1,000 products, 5 staff and 5 GB. Pro has unlimited products, 15 staff and 20 GB. The owner and open invitations count as staff. Starter has no automation editing, no offers by email and no domain of its own. With Stripe set up, its billing portal handles updates and cancellation; without it, a local installation simulates plan changes, invoices, a failed payment, seven days of grace and cancellation. Changes made directly in Stripe need a separate check of what the store may use.
- **Security** has password changes, authenticator enrollment and turning it off. Enrollment signs out other sessions and shows eight single-use recovery codes once. Keep them in your password manager. You can replace them all, see how many are left and sign out other sessions. A recovery code stands in for an authenticator code. A password reset still needs a second factor. If the authenticator and the codes are both lost, follow the verified procedure in SUPPORT-RECOVERY.md. Do not bypass verification. Deleting a business is permanent and asks for the password, a confirmation text and the authenticator if it is on. It is refused until the subscription is canceled, while a booking is requested, reserved or out, and while a payment link is open or a deposit is held. It is also refused as long as any booking, a finished one too, holds money that was paid. Photos and files are not in the export, so save the ones you need first.
- **Platform operator.** Locally this is owner@relay.local. After enrolling an authenticator in Security, the operator gets the Platform tab: usage, estimated revenue at list prices before discounts and taxes, failed payments and webhooks, staff counts, support, feature flags and audited inspection. Inspection is read-only and limited to metadata. The preview flag adds an inventory summary to Setup. Support replies enter the mail queue.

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
6. Start `npm run worker` as a second service. It sends the emails and does everything that happens by itself.

Then check these:

- **Proxy.** Relay must be behind HTTPS and must not be reachable around the proxy. It counts how often one visitor uses a store's pages: in five minutes 250 requests of each kind, and 60 questions about a distance, at one store. For visitors who are not signed in as staff it goes by the last address in X-Forwarded-For, which the proxy must write. If that is not the visitor's own address, for example because a CDN stands in front of the proxy, set `RELAY_IP_HEADER`. With the wrong header all visitors of a store share one limit. Signing in, signing up and links from emails allow 12 tries in five minutes for each email address.
- **Photos and files.** On a hosted Relay with many stores set `RELAY_MEDIA_BUCKET`. Without it every picture makes the database and every backup larger. It can be set later: files already in PostgreSQL stay there and keep working. The credentials need s3:PutObject, s3:GetObject and s3:DeleteObject on this bucket, because Relay deletes files itself. Keep the bucket private and encrypted. With versioning on, a deleted file is only hidden, so add a lifecycle rule that removes old versions after, for example, 30 days. That protects against mistakes and still gets rid of an erased customer's files.
- **Backups.** Set them up as in [Backups](#backups), watch the disk and practice a restore. A dump does not contain the PostgreSQL roles `relay_scoped` and `relay_runtime`, so include them in the recovery plan. Keep `RELAY_MFA_KEY` apart from the dumps.
- **Slow or broken storage.** Relay gives S3 3 seconds to connect and 10 seconds for a request, and tries twice at most. A backup gets 10 minutes for each try.
- **Worker.** It does a round about every 30 seconds, in named steps. A fault is logged as "Worker step failed: name" or "Worker store failed: id", and the rest goes on. `node server/worker.mjs --once` does one round and ends with exit code 1 if a step failed, so a scheduler can report it. A failed backup does not change the exit code. Once an hour it removes what nothing uses: item photos and logos two days after they were added. Files to delete from S3 are on the list `media_trash`. If S3 does not answer they stay on it, and the step "tidy" is reported.
- **Monitoring.** Point an independent uptime monitor at `/health`. It returns 503 when the worker has stopped, or when email is broken or not set up. Its "email" field is "rejected" while Resend refuses the API key or sender, "failing" when an email was given up on and none was accepted in the last day (for example a malformed `RELAY_FROM`), and "not configured" on an https site without email settings. A worker restart clears an old rejection; the next send records a fresh one.
- **Test servers.** Never run the fixture servers in production.
- **Policies.** The policy fields are blank texts for each store, with a local cookie preference. They are not approved legal terms, a privacy program, a data processing agreement or consent handling for other trackers. Arrange legal review, incident response, an external security assessment, data retention, account recovery and recovery drills before opening paid signups.

### Backups

With `RELAY_BACKUPS` set, the worker makes one dump a day with `pg_dump`. It uses the login in its own `DATABASE_URL`, and only the migration role, which owns the tables, may dump them. The login of the app gets "permission denied". Choose one:

- **A scheduler makes the dumps.** Leave `RELAY_BACKUPS` unset and run `pg_dump -Fc` once a day as the migration role. The worker keeps its few rights.
- **The worker makes them.** Give the worker, and not the web service, the migration role in `DATABASE_URL`. Keep `RELAY_RUNTIME=1`: the rest of its work is then done as `relay_runtime`. Secure the folder, because each dump has every store in it.

If the database has no TLS, for example on a private network, end `DATABASE_URL` with `?sslmode=disable`. Otherwise `pg_dump` asks for a verified certificate and fails, while the rest of Relay works.

A backup that fails is logged as "Relay needs attention PostgreSQL backup failed" and tried again in the next round. `RELAY_ALERT_EMAIL` hears about it once an hour at most. An unfinished file can stay in the folder. Its name has a number after `.dump`; delete it.

### Settings on the server

These are all the environment variables Relay reads. Restart the web service and the worker after a change.

| Setting                                                                                          | What it is                                                                                                                | Without it                                                                                                       |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                                   | PostgreSQL connection with the login of the app. See [Backups](#backups) for the worker                                   | The standard `PG...` variables count, as on the desktop                                                          |
| `RELAY_ORIGIN`                                                                                   | Relay's own https address, without a slash at the end                                                                     | Sign-in and every change are refused. With http no email is sent                                                 |
| `RELAY_MFA_KEY`                                                                                  | 64 random hexadecimal characters (32 bytes) that lock authenticator secrets. Never change or commit it                    | Authenticators cannot be set up or used. The desktop makes its own, `mfa.key`                                    |
| `RELAY_RUNTIME`                                                                                  | `1` makes web and worker take the role `relay_runtime`                                                                    | They work with all rights of their login                                                                         |
| `RELAY_ADMIN`                                                                                    | Verified email of the platform operator, in lower case. The operator also needs an authenticator                          | Nobody has the Platform tab                                                                                      |
| `RELAY_ALERT_EMAIL`                                                                              | Where alerts for the operator go                                                                                          | Alerts are only in the worker's log                                                                              |
| `RELAY_IP_HEADER`                                                                                | Header that holds the visitor's address                                                                                   | The last address in X-Forwarded-For counts                                                                       |
| `RELAY_BACKUPS`                                                                                  | Folder for a daily database dump by the worker. See [Backups](#backups) first                                             | No backups are made                                                                                              |
| `RELAY_BACKUP_BUCKET`                                                                            | Private bucket for a copy of each dump. Needs `RELAY_BACKUPS` and s3:PutObject                                            | Dumps are only in the folder                                                                                     |
| `RELAY_MEDIA_BUCKET`                                                                             | Private bucket for logos, photos and files                                                                                | They are kept in PostgreSQL                                                                                      |
| `RELAY_S3_ENDPOINT`                                                                              | Address of an S3-compatible service                                                                                       | Amazon S3 is used                                                                                                |
| `AWS_REGION` and the standard AWS credentials                                                    | Access to the buckets. Amazon S3 needs the region of the bucket                                                           | The region is `auto`, which suits services like Cloudflare R2. Without credentials the buckets refuse everything |
| `RESEND_API_KEY`, `RELAY_FROM`                                                                   | Resend's key and the verified sender of all email                                                                         | No email leaves. On a hosted system nobody can sign up, be invited or reset a password                           |
| `RELAY_FROM_OFFERS`                                                                              | Another verified sender for offers, so that spam reports about them count less against booking emails                     | Offers come from `RELAY_FROM`                                                                                    |
| `RESEND_WEBHOOK_SECRET`                                                                          | Signing secret of Resend's webhook                                                                                        | "Sent" is the last step a store sees, and addresses that bounce are not noticed                                  |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                                     | Card payments of the stores' customers                                                                                    | Stores cannot take cards                                                                                         |
| `RELAY_BILLING_KEY`, `RELAY_BILLING_WEBHOOK`                                                     | Subscriptions of the stores                                                                                               | Nobody can subscribe. The desktop simulates it                                                                   |
| `RELAY_PRICE_STARTER`, `RELAY_PRICE_GROWTH`, `RELAY_PRICE_PRO`                                   | Stripe's price for each plan                                                                                              | That plan cannot be chosen                                                                                       |
| `SIGNUDOC_URL`, `SIGNUDOC_API_KEY`, `SIGNUDOC_WEBHOOK_SECRET`                                    | The signing service. All three are needed                                                                                 | No e-signing. Contracts still print                                                                              |
| `RELAY_DOMAIN_TARGET`                                                                            | Name that the domains of stores point to                                                                                  | See the next row                                                                                                 |
| `RELAY_DOMAIN_IP`                                                                                | The server's addresses, with commas between, for domains without anything in front                                        | Owners are asked to use www. or rent. in front. With neither, stores are not offered a domain                    |
| `RELAY_HOST`                                                                                     | For the `Caddyfile` only: the host name in `RELAY_ORIGIN`                                                                 | Caddy has no name for Relay's own address                                                                        |
| `RELAY_CAPTCHA_SITE`, `RELAY_CAPTCHA_SECRET`                                                     | Google reCAPTCHA v3 keys for customer sign-up                                                                             | Owners cannot turn that check on                                                                                 |
| `PORT`                                                                                           | Port for `node_modules/.bin/next start`. `npm start` always uses 3177                                                     | 3000                                                                                                             |
| `RELAY_LOCAL`, `PGHOST`, `PGPORT`, `PGDATABASE`                                                  | Set by `local.sh` on the desktop. `RELAY_LOCAL` opens the test inbox and simulated plans: never set it on a hosted system | Without `RELAY_LOCAL` Relay runs as a hosted system                                                              |
| `RELAY_DATA_DIR`                                                                                 | Desktop only: folder of the old SQLite version for `server/import.mjs`                                                    | `~/Library/Application Support/Relay`                                                                            |
| `SIGNUDOC_DIR`, `SIGNUDOC_NODE_BIN`, `AGREEMENT_SHOTS`, `UPGRADE_DUMP`, `UPGRADE_FROM`, `ORDERS` | For the [checks](#local-regression-checks) only                                                                           | See there                                                                                                        |

## Upgrading

1. Back up the database with `pg_dump -Fc` as the migration role. Stop the worker. The web service can stay up until step 3.
2. Get the files of the new version. As the same migration role as before, which owns the tables, apply the SQL files with `psql -v ON_ERROR_STOP=1`, always all of them and in this order: `server/schema.sql`, `server/commerce.sql`, `server/core.sql`, `server/recover.sql` and, on the desktop only, `server/desktop-role.sql`. They only add what is missing and can be applied again. Do it at a quiet time: the tables are locked for about a second, and a page used in that second can answer "Operation failed. Try again." Nothing is saved halfway.
3. Stop the web service and run `npm ci`. `sharp`, which makes photos smaller, needs its prebuilt binary for the server's system.
4. Run `node server/migrate-secrets.mjs` if the database comes from a version that kept authenticator secrets as plain text. It needs the same `DATABASE_URL`, `RELAY_RUNTIME` and `RELAY_MFA_KEY` as the web service. Running it when there is nothing to do changes nothing. Pending customer links from a build that stored raw tokens have to be sent again.
5. Run `npm run build`, start the web service, then the worker.
6. The new settings are optional. Add those you want and restart both: `RELAY_DOMAIN_TARGET`, `RELAY_DOMAIN_IP` and `RELAY_HOST` for [store domains](#store-domains), `RELAY_MEDIA_BUCKET` for photos and files, and `RELAY_IP_HEADER` if a CDN stands in front.

On the desktop, stop the older service, back up, get the files of the new version, run `npm ci` and `npm run build`, then `launch.command` with the same local account. It does steps 2 and 4 and starts both services. It does not install or build again by itself when an earlier build is there.

What changes for owners:

- Old bookings keep their prices and totals, and no new setting is switched on.
- The photo of each older item moves to the new place by itself, a few at a time. Until then it shows as before. A photo Relay cannot read stays where it was and is still shown.
- The form for a custom domain is gone from Storefront. The domain is under Connections now. Domains that were verified before keep working and count as proven. A Caddy file made by the old `node server/domains.mjs` keeps working for the domains in it; replace it with the `Caddyfile` here when you can.
- On an order, the agreement, emails and documents are in closed sections.
- Anonymizing a customer now covers every record with the same email.
- Amounts in CSV exports are plain numbers.
- Payments are dated by the store's time zone. Older payments keep the date they have.
- An email that could not leave for seven days is no longer sent.

Going back: the release before this one also runs on the new tables, so the code can go back without touching the database. Items whose photo was already moved then show their initial. The photos are not deleted and show again with the new release. For any older release, restore the backup to a separate database first.

## Turning on card payments and email

Do every step in a Stripe sandbox first, then repeat it in live mode: keys and webhook signing secrets differ between the two. The cited background is in docs/research/payments-email.md.

Rental card payments use Stripe Connect. Each business connects its own Stripe Express account and customers pay it directly. Relay takes no application fee. With Express accounts the platform carries dispute, fraud and negative-balance liability, and Stripe now recommends destination charges over direct charges for this setup, so review that before taking live payments.

- Enable Connect, complete the platform profile and set the onboarding brand name, colour and icon.
- Set `STRIPE_SECRET_KEY` to the platform secret key.
- In Developers → Webhooks add a destination for events from Connected accounts, with the Snapshot payload style (not Thin), API version 2026-12-16 to match the Stripe library, and the URL `RELAY_ORIGIN/hooks`. Select checkout.session.completed, checkout.session.expired, payment_intent.canceled, payment_intent.payment_failed, refund.updated and refund.failed. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
- Owners connect under Workspace and staff → Stripe payments. Relay does not listen for account.updated, so after onboarding or any change Stripe makes to an account, the owner presses Refresh Stripe status.

Subscriptions of the stores use Stripe Billing, with keys of their own.

- Make three monthly USD prices and put them in the `RELAY_PRICE_` settings. Set `RELAY_BILLING_KEY`.
- Add a second webhook destination for events from Your account, Snapshot payload, the same API version and the URL `RELAY_ORIGIN/plans-hook`. Select customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed. Put its secret in `RELAY_BILLING_WEBHOOK`.
- In Stripe, decide on plan changes, discounts, invoice history, payment retries and cancellation. Save the customer portal configuration in each mode and offer only the three prices there: a subscription on any other price is refused by `/plans-hook`. Create promotion codes in Stripe if you want the checkout's code field to do anything.
- Before production, reconcile duplicate checkout attempts, pending refunds and failed webhook deliveries with Stripe.

Email uses Resend.

- Verify a sending domain in Resend with its SPF and DKIM records, and add a DMARC record. Set `RESEND_API_KEY`, and `RELAY_FROM` on that domain.
- To learn whether email arrived, add a webhook in Resend for the URL `RELAY_ORIGIN/mail-hook` with the events email.delivered, email.bounced, email.complained, email.failed and email.suppressed. Put its signing secret in `RESEND_WEBHOOK_SECRET`.

What owners see:

- If a payment confirmation never arrives, the order keeps its payment link and offers Check payment status, which asks Stripe and records the result, including a deposit hold that has lapsed since. Expire link checks first too, and a customer whose link expired is given a new one.
- Card holds last about 7 days. Before authorizing a deposit for a rental that ends later, the order warns about it. If Stripe lets a hold lapse, the order says so and the owners are emailed; Capture and Release on a lapsed hold report that instead of failing.
- Capturing a deposit records it as a payment and as a Security deposit kept amount added to the order total after discounts and tax, so the balance due does not change and the amount can be refunded. The customer is emailed that the deposit was kept.
- A refund that Stripe later reports as failed is reversed on the order, can be refunded again, and the owners are emailed.

## Setup time, delivery and deposits

Settings decides when equipment is free, what delivery costs and what a customer pays to hold a date.

- **Setup, travel and cleaning time.** The store picks each length in minutes, hours or days, and an item can have its own setup and cleaning time. Relay keeps the item unavailable for that time around every rental. Travel counts on delivered orders only. Rentals booked by whole days count whole days of these lengths. Staff can allow less time on one order.
- **Delivery.** A store can deliver every order, set areas by postal code with a fee and an order minimum each, and refuse addresses outside them. A postal code entry can be a prefix, so `337` covers 33701 to 33799. Everywhere else costs one flat fee or a price by distance.
- **Price by distance.** The owner chooses "By distance" under "Delivery price", which is called "Price everywhere else" once there are areas. Then they set a base fee, the miles it covers, a price for each mile after that and, if wanted, the farthest they deliver and the smallest order. "Try a postal code" shows what a customer would pay. An area's own fee always wins. The store shows the price before the customer books, and the server works it out again. Staff can type any fee on an order. The price is in miles or kilometers, after the store's country. After a change of country the owner has to look at the price and save it again; until then customers are asked to contact the store, and the Overview says why. See [Distances and postal codes](#distances-and-postal-codes).
- **When the postal code and the address disagree.** The customer is asked to correct one of them. When the address holds no postal code, the order page and the owners' email say which code the price is for, so somebody can look.
- **Booking deposit.** The customer pays the full amount, a percentage, a fixed amount or nothing when booking. The rest is due before the rental. A paid booking can reserve itself, and Relay can email a reminder with a payment link a set number of days before the rental. The security deposit is separate and refundable.
- **Cancellations.** When staff cancel a paid order they can refund it, keep the money, or save it as a rain check that the same customer can use on another booking until it expires.

Owners get an email for each new booking request and each card payment. The page that customers pay from in booking emails also offers the rental agreement when it is not signed yet.

## Crews and the day's run

- **Crews.** Settings, Crews and route, has a name for each van or team that goes out on its own, up to 12, and which one gets new jobs. That can also be "Nobody yet, I will choose". Without crews every stop is on one run. The drop-off and the collection of an order can go to different crews, chosen on the order or in the run. Removing a crew gives its upcoming jobs to the crew for new jobs, or to nobody if that is not chosen. Customers never see crew names.
- **The day's run.** Schedule, Delivery run, lists each crew's stops in an order that keeps promised times first and then saves driving. Each stop shows when to be there, when to leave for it, the balance due, and links to call, text and open the route in Google Maps. It warns when it would be late, when it needs pieces that another stop brings back first, and when it has no address. "Change order" moves stops and "Use suggested order" goes back. "Print" gives a page for each crew.
- **Split the day** shares the open stops between the crews that work that day, first so that nobody is late and then evenly. Nothing changes until you press "Save this split". Stops that already have a crew stay where they are unless you say so.
- **Crew sign-ins.** Invite drivers and helpers as Crew. They see only their jobs: customer name and phone, address, items, notes and what is still owed at the door. The server never sends them prices, revenue, stock or other customers. They mark jobs delivered, count them back in, add photos and record payments. A crew's count charges nobody: the owner gets an email and sets the charge. Under Workspace and staff a Crew sign-in can be tied to one crew. It then gets only that crew's stops, and sees none after the crew is removed until the owner chooses again.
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

- **Amounts and units.** Staff and customers can type an amount as well as step through it. An item can be priced per foot, person or anything else (Priced per, on the item): the store then shows "$25 / foot", and orders, emails and invoices read "12 feet × Balloon garland".
- **Product type.** A rental comes back and is counted against its dates. A service has no stock. An item the customer keeps, such as balloons or favors, is never collected: it leaves the stock when it is handed over, or has no stock at all if it is made for each order. An order with nothing to bring back is done once it is handed over, takes no security deposit and gets no collection stop.
- **Bundles.** A bundle holds a count of each item, such as one table and eight chairs, and staff can add several at once. Bundles saved before counts existed hold one of each.
- **Counting back in.** Returning an order asks how many pieces came back in good shape. Missing and broken ones leave the stock and are charged at the price for one lost piece (set on the item, and changeable for each order), outside discounts and tax. The customer gets an email with the charge and, with card payments on, a link to pay. A security deposit that is kept goes toward that charge first. The count can be changed later, which puts found pieces back. Relay lists the upcoming orders that no longer have enough stock.

## Photos and files

- **Photos of items.** An item takes up to eight, in its form right after name and category. Add several at once from a computer or a phone, drag them or use "Move earlier" and "Move later", and choose the cover. The text in "What it shows" is read aloud to customers who cannot see the photo. Each variation has its own photos; a new one starts with those of the item it came from. On the store customers swipe through them and open them larger. An item without photos shows its initial.
- **Formats.** JPEG, PNG and WebP. Relay makes photos smaller, turns them upright and removes where they were taken. An iPhone hands over a JPEG by itself; a HEIC file on another computer has to be saved as a JPEG first. Logos keep a see-through background.
- **Files of an order.** "Photos and files" on the order takes pictures and PDFs, up to 10 MB each and 40 for each order. Each is a setup photo, damage photo, certificate of insurance, permit or other. A PDF added as a photo is kept as "Other".
- **Certificates that run out.** Give the date the insurance ends. If that is before the rental ends, the order and the Overview say so until there is a newer certificate or date.
- **Crew photos.** Every stop on the run has a "Photos" button, one tap from the phone's camera, and a damage photo can be added while counting back when pieces are missing. A photo that cannot be sent for lack of signal stays on the page and can be sent again; it never arrives twice. It is lost if the page is closed. Most browsers ask before that, an iPhone does not.
- **Show to customer.** A file with that tick is in the customer's My bookings on the store, if the store has customer accounts. No other visitor can open a file of an order, even with its address.
- **Who may add and remove.** Item photos: Owner and Manager. Logo: Owner. Files of orders: Owner, Manager and Clerk. Crew add setup and damage photos to their own jobs, remove only their own and see every kind but "Other". Viewers look.

A photo takes about 0.2 MB. Business, Subscription, shows how much room is used.

## Customers, reports and sales tax

- **What a customer is worth.** The customer's page starts with what they spent, how many bookings they made, the average, their first, last and next booking, what they owe and any rain check. "Total spent" is what they paid, with tax, after refunds, and includes money kept from canceled bookings. Requests, drafts and canceled bookings do not count as bookings.
- **One person, several records.** Every guest checkout makes a new customer record. Relay treats records with the same email as one person: each shows the same figures, says how many other records there are and lists all of their bookings. A record without an email stands alone. Records are not merged.
- **Customer list.** It has bookings, total spent and last booking, and sorts by name, spending, number of bookings, latest booking or longest since a booking. Export customers has the same figures after Name, Email, Phone and Tags. Import CSV reads such a file again and leaves the other columns alone, up to 500 records in one file. It adds records and does not look for ones that are already there.
- **Customer privacy**, in the customer's form, works on the person and not on one record. "Export customer data" has every record with that email, their bookings and links to the files of those bookings, which open for signed-in staff. "Anonymize customer" removes names, addresses, phone numbers, messages, logins, queued emails and files, and payment links and quotes they were sent stop working. The postal code and the money stay, so the reports do not change. It is refused while any of the records has a request, an open booking, a card payment that was started, a deposit being held or a rain check that can still be used.
- **Reports.** "Period" fills in this or last month, quarter or year. "Customer performance" has one row for each person. "New and repeat customers" compares first bookings with those of people who came back; someone who rented before Relay counts as new once.

Owners, managers, clerks and viewers see these figures on every plan. Crew and customers do not.

The **Sales tax** report shows taxable sales, sales without tax, and the tax.

- Count by the rental date to see why sales had no tax, the tax charged and the tax collected so far. Count by the payment date if you report tax when money comes in. A part payment then counts for its share of the tax.
- Group by postal code, delivery area or month. Bookings that are not delivered are under "Picked up from you". Deliveries priced by distance or by the flat fee have no area.
- Missing pieces, deposits kept and money kept from canceled bookings are listed apart, because Relay charged no sales tax on them. If the money kept from a canceled booking had sales tax in it, that has its own line: ask the tax office what to do with it.
- By payment date, refunds of sales have their own line. A booking that got smaller after it was paid counts as a sale on the first day and a refund on the second.
- "Export report" saves the table. "Export bookings" or "Export payments" saves every line behind it. Both add up to the screen to the cent. Export it when you file: the report is worked out from the bookings as they are now, and changing one later can change past figures.
- Relay does not file tax, does not know tax rates and does not advise which way to count.

Settings for tax:

- A rate takes three decimals (New York City is 8.875%). A store without sales tax enters 0. An empty rate on a customer means the store's rate.
- **Sales tax on delivery** is charged unless the owner chooses "Do not charge it". That covers every way of pricing a delivery, for new bookings and for open ones the next time they are saved. If a booking then comes to less than what was paid, Relay says how much to refund first. A quote that was already sent has to be sent again. A delivery line that staff gave another name, like "Cleaning", is taxed as an ordinary charge.
- A discount is shared over everything on the booking, the delivery and items without tax too.

## Emails to customers

Emails to a store's customers leave under the store's name, and replies go to the store's own email. Owners and managers see them on the Emails page; owners change them.

- **Automatic emails.** Each has a switch, its own wording with booking details to insert, a preview with a real booking, and Send me a test. Those that go out ahead of a date have a number of days or hours to choose. They cover the booking (request received, finish your booking, confirmed, payment received, balance due), the event (get ready, delivery or pickup tomorrow, handed over, collection or return tomorrow, overdue, returned), changes and refunds, a rain check that is about to end, and offers (quote follow-up, review request, welcome). "Send booking emails and reminders" switches off all of them but the offers; payment links and invoices always go out. "Get ready" lists what each item needs, from "What the customer should have ready" on the item.
- **Hours.** Reminders and offers go out within the hours the store picks, 9 AM to 6 PM at first, in its time zone. Confirmations and receipts go at once. Booking emails always leave before offers, and one store sends at most ten offers in each round of the worker, so it cannot hold up the others.
- **History.** Each order and customer lists the emails about it, with whether each one arrived. Relay keeps them for two years without the links in them, which open a customer's payment page. An address that bounces gets no more email until someone corrects it or tries it again, and the owners are told once.
- **Offers and consent.** An offer is an email that asks for business. Offers need the Growth or Pro plan and the store's postal address and country, start switched off, carry an unsubscribe link and the one-click header, and nobody gets more than one a week from a store, not counting the Welcome email. The country decides who may get them: in the United States anyone who has not unsubscribed; in Canada people who signed up, rented in the last two years or asked for a quote in the last six months; elsewhere only people who signed up. Relay keeps when, where and with what wording someone agreed. Staff cannot bring back someone who unsubscribed. After three spam reports that make up more than 0.1% of the last 30 days' offers, Relay pauses the store's offers until the operator allows them again under Platform. This is not legal advice.
- **Sign-up form.** A store can show a card to visitors after a few seconds, a form at the foot of the page, or both, and thank people with a coupon that the Welcome email delivers. The card never covers the cart or checkout, and someone who closes it does not see it for 30 days. Checkout then has a box for offers, which starts unticked. In a customer's account the box shows whether they get offers now, so in the United States it is ticked until they untick it or unsubscribe. The list can be searched and exported as CSV.

## Store domains

A store on Growth or Pro can have its own address, such as rent.yourcompany.com or yourcompany.com. The owner sets it up on the Connections page, under "Your store's address". Connections is the page for services outside Relay. It is in the owner's menu once there is something to connect; today that is the domain.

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

## Rental agreements

Relay can send each booking's rental agreement for e-signature through SignuDoc (https://github.com/nyllon-software/signudoc), an open-source, MIT-licensed e-signature app run as a separate service. Relay builds the agreement PDF from the order (items, dates, totals, deposit, the contract fields and the store's contracts or terms) and calls SignuDoc's API; SignuDoc collects the signature, seals the PDF and keeps its audit certificate. Relay does not include SignuDoc's code.

To turn it on:

- Run one SignuDoc install for the platform, following its self-hosting guide, at its own https address. Name its organization Relay. Set its document retention so signed agreements are kept as long as you need them: Relay downloads them from SignuDoc on request.
- In SignuDoc's settings, as its administrator: create an API key with write scope; list `RELAY_ORIGIN` under Embedded signing; add a webhook to `RELAY_ORIGIN/sign-hook` for signer.viewed, signer.signed, envelope.completed, envelope.declined, envelope.voided and envelope.expired.
- Set `SIGNUDOC_URL`, `SIGNUDOC_API_KEY` and `SIGNUDOC_WEBHOOK_SECRET` (the webhook's signing secret).

What owners and customers see:

- The owner turns on Ask customers to sign the rental agreement after they book under Workspace and staff → Rental agreements. A guest who books then gets Sign the rental agreement, which opens SignuDoc's signing page full screen over the store. A store on its own domain, or embedded in another site, emails it instead, because SignuDoc only lets Relay's own address frame it. A guest can start the first agreement or come back to their open one, nothing more.
- Owners and managers can send an order's agreement by email from its Rental agreement section, check its status, cancel it, send a new one when the last was declined, canceled or expired, switch an unfinished in-store agreement to email, and download the signed PDF and its audit certificate. The customer has 30 days to sign. Editing a booking after its agreement was sent marks the agreement out of date and allows an updated one.
- Status comes from SignuDoc's webhooks. Check status asks SignuDoc directly, and the worker asks about any open agreement not heard of for an hour, so a missed webhook never leaves one stuck. The worker also voids the agreement of a booking that is canceled. An expired agreement still records a signature if its deadline is extended in SignuDoc. Owners are emailed when an agreement is signed, declined or expires, and the store's contact address gets the sealed copy.

Signed quotes:

- On a draft booking the section is Quote and offers Send quote for signature. Relay makes a Quote PDF from the draft and SignuDoc emails it; the customer has 14 days. A draft whose prices, tax or discounts are out of date has to be saved again first, so the quote always shows what reserving will charge.
- When the customer signs, Relay reserves the booking with the same checks and automations as the Reserved button, tells the customer and the owners, and, if the store takes card payments, emails a Stripe payment link for what is due: the booking deposit, or the balance.
- A customer is only ever booked on the terms they signed. If the draft was edited, prices changed, a coupon no longer applies, an item was booked by someone else or the booking was canceled, the booking is not reserved: the acceptance stays on record, the customer is told the store will contact them, and the owners are told the reason. Send an updated quote from the same place.
- A declined or expired quote leaves the draft as it was. A signed document that a newer one replaces stays downloadable from the order.
- The worker makes the payment link, within about 30 seconds. It tries five times over about four hours, then tells the owners to make the link by hand. The link works for 23 hours, and the email has a second one that works until the booking is paid. While the first is open the order cannot be edited; Expire link under Stripe payments lifts that.

Limits: one SignuDoc install serves every store, so invitations come from the platform's SignuDoc account, the API key's rate limits are shared, and downloads need SignuDoc to be up. The agreement PDF uses the bundled Urbanist font; letters it lacks (for example Cyrillic or Chinese) print as "?" in the PDF, while SignuDoc's own pages and certificate show them. These are simple electronic signatures with an audit trail and a sealed PDF. Have the agreement terms reviewed for your states before relying on them, especially waivers.

## Contracts

The owner can write the contracts that rental agreements and quotes print, under Settings → Contracts (below Rental terms). The editor is Tiptap's free, MIT-licensed core; Relay's own code prints the PDF (`server/contract-pdf.mjs`), so there is no paid Tiptap feature or outside service involved.

- Start from a ready-made rental contract or damage waiver, from the store's rental terms, or from a blank page. Headings, bold, italic, underline, strikethrough, bullet and numbered lists, alignment, tables, lines and page breaks all print. Text can be pasted from a word processor; links, pictures and other formatting are dropped.
- Insert booking detail adds a blank that Relay fills in for each booking: store name and email, booking number, the customer's name, email, phone and address, delivery address, pickup, return, items, total, tax and security deposit. A detail the booking does not have prints as a line to fill in by hand.
- Preview shows the PDF with a real booking or a sample one, before anything is saved. It lists what is still in [square brackets], details the booking lacks and characters the font cannot print.
- A contract prints only where Print in is ticked. Contracts in use print after the booking details and before the signature, in place of the plain rental terms, in the order of the list. With none in use, the rental terms print as before. Customers still accept the rental terms at checkout.
- A document that was already sent or signed keeps its text when the contract is edited or deleted. To use a new version on a booking whose agreement is out, cancel it and send it again.
- The owner writes contracts. Managers can preview and print them. With a contract in use, an order's Contract PDF and Quote PDF buttons open the same document for signing on paper, whether or not SignuDoc is set up; a printed quote names the day its 14 days start. Contracts and quotes made under Documents or by an automation are then records of the booking: they carry no terms or signature line and point to the store's own.

Limits: 20 contracts for each store, 100,000 characters and 60 printed pages. The ready-made contracts are examples, not legal advice; have a lawyer check yours for the states you rent in.

## Launch review

Create business and follow the verification link to Setup. New businesses start private. Complete the business profile, operating days, inventory, payment choice, draft and test rental. Offline payments are a preference for recording money you collect yourself; they cannot process cards.

In Business → Setup → Launch, run Check launch readiness. It lists missing items without opening bookings. Changes to the business profile, the settings, the items or their stock clear the test result, so run the test booking again after them. The check does not verify live payment processing, DNS, email delivery or policy compliance.

When all checks pass, verify the destination and type the store address exactly. Publish saved design opens bookings on the configured server. Publish saved changes promotes a later draft. Take offline closes the public store and leaves bookings and draft data in place. Unsaved edits are not included. If the saved design or workspace revision changes during confirmation, refresh and repeat the check. Publication on 127.0.0.1 does not provide Internet hosting.

## Storage and database roles

Rental records, booking lines, payments, stock movements, customer logins, sessions and verification messages live in separate PostgreSQL tables. Core attributes have typed columns. Options and variable fields still use JSONB. The compatibility layer constructs a workspace object for existing rental logic and synchronizes changed rows inside the transaction. Writes still serialize per workspace. Benchmark large catalogs before commercial deployment.

- **Migration role.** The SQL files need a login that may create roles. It owns the tables, so use the same one for every upgrade. Keep it separate from the login of the app.
- **Hosted login.** The app's own login may switch to `relay_runtime` and has no rights besides. The [Deployment checklist](#deployment-checklist) has the commands.
- **Stores.** The rental route selects the signed-in business or public store, then switches to `relay_scoped` and that store for the transaction, so PostgreSQL refuses rows of other stores.
- **Everything else.** Staff sign-in, account management, billing, operator pages and the worker have broader access, which the application code limits. They need their own review before deployment.
- **Desktop.** `launch.command` applies `server/desktop-role.sql` for the local Unix socket, and the web server and worker use the login `relay_desktop`. Migrations and backups use the local operator login. Do not install the desktop login on a hosted database.

## Security operations

Keep hosted signing, database and MFA secrets outside source control. The desktop database and local test inbox are intended for a trusted, private Mac. The test inbox contains verification links and customer outbox details. Hosted verification needs working email. Hosted recovery digests and delivered message details use a different format from the desktop outbox.

SUPPORT-RECOVERY.md has the claimant, operator, denial and escalation procedures for a lost authenticator. The reviewer needs an enrolled authenticator and access to the Platform tab. The `/recover` page stays available without a session. All recovery actions use an isolated verification flow.

## Local regression checks

The checks need Node 24+, installed dependencies, a production build, local PostgreSQL 16, Python 3 with requests, and `curl`. With `lsof` installed, most of them stop when a port is taken. They use the database relaycoretest and the same ports, so run them one after another. No real Stripe, Resend or S3 account is used, no real domain is looked up and no email can leave the machine. Never target a live database. See VERIFICATION.md for what they cover.

| Command                | What it checks                                                                   | Also needs                                                       | Free ports                                           |
| ---------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| `bash verify.sh`       | The app, its rules and an upgrade from the version before                        | pdftotext (poppler-utils, or `brew install poppler`)             | 3187, 3188, 3192, 3221, 3222                         |
| `bash payments-qa.sh`  | Payments against Stripe's official stripe-mock, emails against a Resend stand-in | stripe-mock (`go install github.com/stripe/stripe-mock@latest`)  | 3188, 3190, 3192, 3194–3197, 3199                    |
| `bash agreement-qa.sh` | Agreements, quotes and contracts in a fresh local SignuDoc, with a browser       | stripe-mock, Playwright with Chromium, a built SignuDoc checkout | 3188, 3190, 3194, 3196, 3200                         |
| `bash domains-qa.sh`   | Store domains behind a real Caddy with test certificates and a small DNS server  | stripe-mock, Caddy 2                                             | 3188, 3190, 3194, 3196, 3199, 3253 (UDP), 3256, 3257 |
| `bash files-qa.sh`     | Photos and files in an S3 stand-in                                               |                                                                  | 3188, 3205                                           |

- The upgrade test in `verify.sh` needs commit a15d017 in the clone and prints SKIPPED without it. Set `UPGRADE_FROM` to try another commit, and `UPGRADE_DUMP` to a custom-format dump to try the upgrade on a copy of real data. It works in a database of its own, relayupgradetest, and drops it.
- `agreement-qa.sh` needs `SIGNUDOC_DIR` set to the SignuDoc checkout, and `SIGNUDOC_NODE_BIN` set to a Node 24 bin directory if the default node is older. SignuDoc's email stays in `.data/signudoc-test`. Set `AGREEMENT_SHOTS` to a folder to keep pictures of what the customer sees.
- `ORDERS=60000 node figures-test.mjs` tries the money rules on more made-up orders than the usual 6,000.
- `local.sh` and `launch.command` assume a Mac with Homebrew PostgreSQL 16. On Linux the checks also pass with the PostgreSQL 16 binaries on PATH, a server listening on the socket directory `local.sh` sets as `PGHOST` (port 55439), a superuser role for the current login, `USER` set (the Node PostgreSQL driver takes its login name from it), and `uuidgen` on PATH.

## Styling and fonts

`app/style.css` holds the whole look: colours, spacing, controls, the workspace frame, dialogs, the public store and paper. `app/contracts.css` adds the contract editor and `app/console/console.css` the Business page. Change a colour in the list at the top of style.css and it changes everywhere; the public store replaces the blue with the store's own accent, darkened when needed until white text on it is readable (`readable` in app/lib.js).

What the design follows, and why:

- Solid backgrounds. Text on see-through or gradient layers cannot be checked for contrast, and 83.9% of the million most visited home pages have low-contrast text ([WebAIM 2026](https://webaim.org/projects/million/)). Every colour of text here reaches 4.5:1 and the edges of fields reach 3:1.
- Navigation in view: a sidebar from 961px, a bar along the bottom below that. Hiding a menu behind an icon cut discoverability by more than 20% ([NN/g](https://www.nngroup.com/articles/hamburger-menus/)).
- The price, what is due now and what is due later sit together and stay in view at checkout. Extra costs, distrust with card details and no total up front are among the main reasons people leave a checkout ([Baymard 2026](https://baymard.com/lists/cart-abandonment-rate)).
- Text of 14px or more, apart from a few small labels of 12 or 13px. Fields on phones have 16px (Safari zooms in on anything smaller). Touch targets are 44px, except on the schedule.
- On phones each row of a list becomes a card. `table()` in app/page.jsx copies the column names onto the cells for this.

Text is set in Schibsted Grotesk (OFL, public/schibsted-grotesk-license.txt). It was chosen over Urbanist for the screen because its digits can be the same width and 1, l and I look different. The files are the Latin and extended Latin ones from Fontsource; in the first, the equal-width feature was limited to digits, because it also widened full stops and colons inside amounts and times. Contracts are still written and printed in Urbanist, included under its OFL in public/urbanist-license.txt, so the editor matches the PDF. The bold and italic files that contracts print with are in server/fonts, with the same license beside them.
