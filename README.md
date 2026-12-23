# Relay

Relay is booking and storefront software for equipment rental businesses: items with photos, orders, quotes, customers, a rental calendar, delivery runs for one or more crews, reports with sales tax, a public store that takes bookings and quote requests, Stripe payments and deposits, customer emails and texts, visitor stats, QuickBooks Online, rental agreements, staff roles, two-factor sign-in and account recovery. A store can say rental, equipment and customer in its own words. Businesses use it on a Starter, Growth or Pro plan.

This repository holds the core rental app only. The marketing modules of the original Relay bundle (Social Studio, Forme Studio, Funnels, Growth outreach and Social Listening) were removed. The app does not need them.

Where to look:

- **You run a rental business:** [Owner workflows](#owner-workflows), [The store's own words](#the-stores-own-words), [Setup time, delivery and deposits](#setup-time-delivery-and-deposits), [Card payments, refunds and deposits](#card-payments-refunds-and-deposits), [Checkout questions, quotes and jobs per day](#checkout-questions-quotes-and-jobs-per-day), [Crews and the day's run](#crews-and-the-days-run), [Items, bundles and returns](#items-bundles-and-returns), [Photos and files](#photos-and-files), [Customers, reports and sales tax](#customers-reports-and-sales-tax), [Emails to customers](#emails-to-customers), [Texts](#texts), [Store domains](#store-domains), [Visitor stats](#visitor-stats), [QuickBooks](#quickbooks), [Rental agreements](#rental-agreements), [Contracts](#contracts), [Launch review](#launch-review).
- **You run Relay on a server:** [Deployment checklist](#deployment-checklist), [Settings on the server](#settings-on-the-server), [Upgrading](#upgrading), [Turning on card payments and email](#turning-on-card-payments-and-email), [The store's own address for email](#the-stores-own-address-for-email), [Texts](#texts), [Store domains](#store-domains), [Visitor stats](#visitor-stats), [QuickBooks](#quickbooks), [Storage and database roles](#storage-and-database-roles), [Security operations](#security-operations), [Local regression checks](#local-regression-checks).
- **You change the code:** [Local regression checks](#local-regression-checks), [Adding sentences](#adding-sentences), [Styling and fonts](#styling-and-fonts).

## Open the app

This is the way to try Relay on a Mac. It needs Node 24+ and Homebrew's PostgreSQL 16 in `/opt/homebrew`. For a server, go to the [Deployment checklist](#deployment-checklist).

1. Run `./launch.command` in this folder. The first time it makes a database, installs the packages and builds the app. Then it starts the worker and the web service. Leave the window open; Control-C stops both.
2. Open http://127.0.0.1:3177 and press "Create business". Give it a name, a store address and your email.
3. No email leaves the computer. To see the link that Relay would have sent, open a second window in this folder and run `source local.sh`, then `npm run inbox`. Open the link within an hour and choose a password of at least 12 characters. Setup opens.

A new business starts empty, private and with a 30-day trial of Growth. "Business" in the menu leads back to Setup, the subscription and the security settings.

- **From the old SQLite version.** A workspace that was brought over with `server/import.mjs` is called Studio and has internal Pro access without a subscription. Sign in as owner@relay.local with your staff password. If you never changed it, it is in the file `~/Library/Application Support/Relay/owner`.
- **Trying things out.** Use a separate browser profile for each test business. Try plans in a business you can throw away: a simulated plan stays, and an unpaid one stops all changes until you choose another. Whoever uses the computer can read every waiting message. Do not turn on real email with a test database.

## Owner workflows

- **Setup** remembers the last step on the current device. Saved business details and progress are stored per workspace. The currency is USD, CAD, EUR, AUD or GBP. It locks once there is inventory or an order, and nothing is converted. Some input labels show $ whatever the currency. Timed rentals use opening hours and operating days, in the store's local time. Set the hours under Business profile: without them customers can choose any time, also at night. "Today" is the store's own day everywhere, by the time zone on the Business page: on orders and payments, for coupons and quotes, in emails, texts and reports.
- **Items and settings.** Add items in Inventory, or import a CSV file with up to 500 of them and 500 KB. Imported items stay hidden until you tick Show in storefront on each. Set days, fees, deposits, questions and terms in Settings. Workspace and staff, at the top of Settings, has the payment connection and staff invitations.
- **Test booking.** Under "Test a rental" in Setup, "Run test booking" prices one of the first visible item the way the store does. No booking is saved, nothing is charged and no email is sent. A store with timed rentals is tried from opening to closing time.
- **An order** shows, from top to bottom: customer, dates and status, a draft's quote, items with their prices, answers and notes, delivery with its crews, total and payments, and the buttons. The owner also has Stripe payments, a closed section above the buttons. Below the buttons are more closed sections: Rental agreement, Photos and files, Emails and texts, and Documents with the quote, contract, invoice, packing slip and Print invoice. A red note on a section says when a certificate runs out too early or an email did not arrive. The printed invoice leaves out the sections, the crews and the distance.
- **Changing an order.** "Save order" keeps a reserved order reserved. "Back to draft" gives its items free for others, so it asks first. It is not there once money was taken or a deposit is held. While a card payment link is open, the order cannot be changed or handed over until the link is paid, runs out or the owner presses "Expire link". While a deposit is held on a card, the order cannot be edited or canceled. The order says so in both cases. "Refund to the card" and "Release or keep the deposit" take the owner to Stripe payments; "Refund" is for cash and other payments.
- **Storefront** in the menu opens your store in a new tab, as a preview while it is private. You change its look and texts under Business, Storefront. "Save draft" keeps the changes apart from what customers see, and "Preview draft" shows them, read only. [Launch review](#launch-review) says how to publish and how to take the store offline. If you fill in "Rental agreement" under Customer policies, publishing puts that text in place of the Rental terms in Settings. The catalog and branding are not a drag-and-drop site builder. The store is at `/store?shop=SLUG`. The embed code puts `/?store=SLUG` in an iframe on another website, where third-party cookie policies can limit sign-in; use the direct link for that.
- **Connections** is the page for services outside Relay. Owners find there [Texts](#texts), [the store's address](#store-domains), [the address emails come from](#the-stores-own-address-for-email), [QuickBooks](#quickbooks) and [Visitor stats](#visitor-stats). A card appears once the operator has set up what it needs. When one needs attention, the menu shows a dot. Managers see QuickBooks and the email address; the rest is the owner's.
- **CSV exports** hold numbers as numbers and put text in quotes, so a spreadsheet can add up a column. Text that starts like a formula gets an apostrophe in front.
- **Subscription.** Starter has 100 products, 2 staff and 1 GB for photos and files. Growth has 1,000 products, 5 staff and 5 GB. Pro has unlimited products, 15 staff and 20 GB. The owner and open invitations count as staff. An invitation is open for 7 days unless you press "Cancel invite". Starter has no automations, no offers by email, no visitor stats, no QuickBooks and no domain of its own, for the store or its emails. With Stripe set up, its billing portal handles updates and cancellation; without it, a local installation simulates plan changes, invoices, a failed payment, seven days of grace and cancellation. Changes made directly in Stripe need a separate check of what the store may use.
- **How large a store can get.** Relay sets no limit on orders and customers. The largest store it was tried with had 5,000 orders, which is about 20 a week for five years. There, saving a booking or another change takes one to two seconds, and the page after it about a second. Changes to one store are made one after the other. So when dozens of people book in the same moment, some of them wait, and after 20 seconds they read "Many people are using this store right now. Try again in a minute." Nothing is booked then. In a test 40 people booked at once in such a store: 11 had their booking within 20 seconds, and the others read that sentence.
- **Security** has password changes, authenticator enrollment and turning it off. Enrollment signs out other sessions and shows eight single-use recovery codes once. Keep them in your password manager. You can replace them all, see how many are left and sign out other sessions. A recovery code stands in for an authenticator code. A password reset still needs a second factor. If the authenticator and the codes are both lost, follow the verified procedure in SUPPORT-RECOVERY.md. Do not bypass verification. Deleting a business is permanent and asks for the password, a confirmation text and the authenticator if it is on. It is refused until the subscription is canceled, while a booking is requested, reserved or out, and while a payment link is open, a deposit is held or Relay waits for Stripe's answer. It is also refused as long as any booking, a finished one too, holds money that was paid. Photos and files are not in the export, so save the ones you need first. Relay then also takes its address off the store's number at Twilio, gives back its access to QuickBooks, and deletes the store's visits, its email domain and the sign-ins of staff who work for no other business. What is in QuickBooks stays there, and so do agreements in SignuDoc. Somebody you take off the team loses the sign-in in the same way, and can be invited again.
- **Platform operator.** Locally this is owner@relay.local, because `local.sh` puts that address in `RELAY_ADMIN`. In a new installation, create a business with that address. After enrolling an authenticator in Security, the operator gets the Platform tab: usage, estimated revenue at list prices before discounts and taxes, failed payments and webhooks, staff counts, support, feature flags and audited inspection. Inspection is read-only and limited to metadata. The preview flag adds an inventory summary to Setup. Support replies enter the mail queue.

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
- **Worker.** It does a round about every 30 seconds, in named steps. A fault is logged as "Worker step failed: name" or "Worker store failed: id", and the rest goes on. `node server/worker.mjs --once` does one round and ends with exit code 1 if a step failed, so a scheduler can report it. A failed backup does not change the exit code. With `RELAY_BACKUPS` set it also waits until the backup is done, so do not let the scheduler start a second one before the first has ended. Every step that calls another service starts nothing new after 10 to 15 seconds, and the one for emails after 25, so one service that hangs does not hold up the others for long. The step "card payments" is reported as long as Stripe does not answer about a refund or a deposit; Relay asks again in the next round. Once an hour it removes what nothing uses: item photos and logos two days after they were added. Files to delete from S3 are on the list `media_trash`. If S3 does not answer they stay on it, and the step "tidy" is reported.
- **Monitoring.** Point an independent uptime monitor at `/health`. It returns 503 when the worker has stopped, when email is broken or not set up, or when the SQL files of this version were not applied. In the last case its "tables" field is "outdated", no page opens, and the log of the web service names what is missing. Its "email" field is "rejected" while Resend refuses the API key or sender, "failing" when an email was given up on and none was accepted in the last day (for example a malformed `RELAY_FROM`) or when emails wait and none was accepted for half an hour, and "not configured" on an https site without email settings. Alerts to `RELAY_ALERT_EMAIL` go through Resend too, so while it is down only your monitor tells you. A worker restart clears an old rejection; the next send records a fresh one. An alert about webhooks with a wrong signature comes once a day at most. If you just set one up, check its signing secret. If not, it was a stranger, as anybody can call these addresses.
- **Many people at once.** [How large a store can get](#owner-workflows) says what people at a large store notice. Other stores do not wait for it, but a web server makes one page at a time: while dozens of people who are signed in or book use a large store, a page of another store can take a second longer. A second web server of the same version on the same database helps. With 58,000 orders in all stores together, a round of the worker took 16 seconds.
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

| Setting                                                                                                                                 | What it is                                                                                                                                            | Without it                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                                                                          | PostgreSQL connection with the login of the app. See [Backups](#backups) for the worker                                                               | The standard `PG...` variables count, as on the desktop                                                          |
| `RELAY_ORIGIN`                                                                                                                          | Relay's own https address, in small letters and without a slash at the end                                                                            | Sign-in and every change are refused. With http no email is sent                                                 |
| `RELAY_MFA_KEY`                                                                                                                         | 64 random hexadecimal characters (32 bytes) that lock authenticator secrets and the stores' keys for Twilio and QuickBooks. Never change or commit it | Authenticators, texts and QuickBooks cannot be set up or used. The desktop makes its own, `mfa.key`              |
| `RELAY_RUNTIME`                                                                                                                         | `1` makes web and worker take the role `relay_runtime`                                                                                                | They work with all rights of their login                                                                         |
| `RELAY_ADMIN`                                                                                                                           | Verified email of the platform operator, in lower case. The operator also needs an authenticator                                                      | Nobody has the Platform tab                                                                                      |
| `RELAY_ALERT_EMAIL`                                                                                                                     | Where alerts for the operator go                                                                                                                      | Alerts are only in the worker's log                                                                              |
| `RELAY_IP_HEADER`                                                                                                                       | Header that holds the visitor's address, for the limits on visitors and for visitor stats                                                             | The last address in X-Forwarded-For counts                                                                       |
| `RELAY_BACKUPS`                                                                                                                         | Folder for a daily database dump by the worker. See [Backups](#backups) first                                                                         | No backups are made                                                                                              |
| `RELAY_BACKUP_BUCKET`                                                                                                                   | Private bucket for a copy of each dump. Needs `RELAY_BACKUPS` and what [Backups](#backups) says                                                       | Dumps are only in the folder                                                                                     |
| `RELAY_MEDIA_BUCKET`                                                                                                                    | Private bucket for logos, photos and files                                                                                                            | They are kept in PostgreSQL                                                                                      |
| `RELAY_S3_ENDPOINT`                                                                                                                     | Address of an S3-compatible service                                                                                                                   | Amazon S3 is used                                                                                                |
| `AWS_REGION` and the standard AWS credentials                                                                                           | Access to the buckets. Amazon S3 needs the region of the bucket                                                                                       | The region is `auto`, which suits services like Cloudflare R2. Without credentials the buckets refuse everything |
| `RESEND_API_KEY`, `RELAY_FROM`                                                                                                          | Resend's key and the verified sender of all email                                                                                                     | No email leaves. On a hosted system nobody can sign up, be invited or reset a password                           |
| `RELAY_FROM_OFFERS`                                                                                                                     | Another verified sender for offers, so that spam reports about them count less against booking emails                                                 | Offers come from `RELAY_FROM`                                                                                    |
| `RESEND_WEBHOOK_SECRET`                                                                                                                 | Signing secret of Resend's webhook                                                                                                                    | "Sent" is the last step a store sees, and addresses that bounce are not noticed                                  |
| `RESEND_DOMAINS_KEY`                                                                                                                    | A Resend key with full access. See [The store's own address for email](#the-stores-own-address-for-email)                                             | Stores are not offered it. Their emails leave from `RELAY_FROM`                                                  |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                                                                            | Card payments of the stores' customers                                                                                                                | Stores cannot take cards                                                                                         |
| `RELAY_BILLING_KEY`, `RELAY_BILLING_WEBHOOK`                                                                                            | Subscriptions of the stores                                                                                                                           | Nobody can subscribe. The desktop simulates it                                                                   |
| `RELAY_PRICE_STARTER`, `RELAY_PRICE_GROWTH`, `RELAY_PRICE_PRO`                                                                          | Stripe's price for each plan                                                                                                                          | That plan cannot be chosen                                                                                       |
| `SIGNUDOC_URL`, `SIGNUDOC_API_KEY`, `SIGNUDOC_WEBHOOK_SECRET`                                                                           | The signing service. All three are needed                                                                                                             | No e-signing. Contracts still print                                                                              |
| `RELAY_DOMAIN_TARGET`                                                                                                                   | Name that the domains of stores point to, like stores.example.com. What is not a name is ignored                                                      | See the next row                                                                                                 |
| `RELAY_DOMAIN_IP`                                                                                                                       | The server's addresses, with commas between, for domains without anything in front                                                                    | Owners are asked to use www. or rent. in front. With neither, stores are not offered a domain                    |
| `RELAY_HOST`                                                                                                                            | For the `Caddyfile` only: the host name in `RELAY_ORIGIN`                                                                                             | Caddy has no name for Relay's own address                                                                        |
| `UMAMI_URL`, `UMAMI_API_KEY`                                                                                                            | Where Relay reaches your Umami, and a key for it. See [Visitor stats](#visitor-stats)                                                                 | No visitor stats: no page and no card                                                                            |
| `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET`                                                                                              | Keys of your app at Intuit. See [QuickBooks](#quickbooks)                                                                                             | Stores are not offered QuickBooks, and its addresses answer 404                                                  |
| `INTUIT_ENV`                                                                                                                            | `sandbox` for sandbox keys                                                                                                                            | Production keys are expected                                                                                     |
| `RELAY_CAPTCHA_SITE`, `RELAY_CAPTCHA_SECRET`                                                                                            | Google reCAPTCHA v3 keys for customer sign-up                                                                                                         | Owners cannot turn that check on                                                                                 |
| `PORT`                                                                                                                                  | Port for `node_modules/.bin/next start`. `npm start` always uses 3177                                                                                 | 3000                                                                                                             |
| `RELAY_LOCAL`, `PGHOST`, `PGPORT`, `PGDATABASE`                                                                                         | Set by `local.sh` on the desktop. `RELAY_LOCAL` opens the test inbox and simulated plans: never set it on a hosted system                             | Without `RELAY_LOCAL` Relay runs as a hosted system                                                              |
| `RELAY_DATA_DIR`                                                                                                                        | Desktop only: folder of the old SQLite version for `server/import.mjs`                                                                                | `~/Library/Application Support/Relay`                                                                            |
| `SIGNUDOC_DIR`, `SIGNUDOC_NODE_BIN`, `AGREEMENT_SHOTS`, `UPGRADE_DUMP`, `UPGRADE_FROM`, `UMAMI_DIR`, `ORDERS`, `LIVES`, `FROM`, `FOCUS` | For the [checks](#local-regression-checks) only                                                                                                       | See there                                                                                                        |

Other lines in the log that point to a setting:

- "Refused a change from https://..., because RELAY_ORIGIN is ...": people open Relay at another address than `RELAY_ORIGIN`, often http instead of https. It is logged once after each start.
- `NO_RELAY_MFA_KEY`: the key is missing or is not 64 hexadecimal characters.
- `OTHER_RELAY_MFA_KEY`: this is not the key that the saved secrets were locked with.
- `RUN_MIGRATE_SECRETS`: step 4 of [Upgrading](#upgrading) was left out.

## Upgrading

Never let two versions run at once, also not for the minute in which a host starts the new one beside the old one (a rolling or zero-downtime deploy). Set the host so that the old web service and the old worker have stopped before the new ones start. This version notes on an order that it waits for Stripe's answer about a refund. An older one does not know that note and lets staff refund again, and the customer gets the money twice.

1. Back up the database with `pg_dump -Fc` as the migration role. Stop the worker. The web service can stay up until step 3.
2. Get the files of the new version. As the same migration role as before, which owns the tables, apply the SQL files with `psql -v ON_ERROR_STOP=1`, always all of them and in this order: `server/schema.sql`, `server/commerce.sql`, `server/core.sql`, `server/recover.sql` and, on the desktop only, `server/desktop-role.sql`. They only add what is missing and can be applied again. Do it at a quiet time: the tables are locked for a few seconds, also in a large database, and a page used at that moment can answer "Operation failed. Try again." Nothing is saved halfway. If a file stops with "deadlock detected", somebody used Relay just then. Nothing of that file was saved: apply it again and go on from there.
3. Stop the web service and run `npm ci`. `sharp`, which makes photos smaller, needs its prebuilt binary for the server's system.
4. Run `node server/migrate-secrets.mjs` if the database comes from a version that kept authenticator secrets as plain text. It needs the same `DATABASE_URL`, `RELAY_RUNTIME` and `RELAY_MFA_KEY` as the web service. Running it when there is nothing to do changes nothing. Pending customer links from a build that stored raw tokens have to be sent again.
5. If a CDN or a second proxy stands in front, set `RELAY_IP_HEADER` now. Without it a busy store starts to refuse bookings. Proxy in the [Deployment checklist](#deployment-checklist) says why.
6. Run `npm run build`, start the web service, then the worker. If step 2 was left out, no page opens and the worker does nothing: it makes no backup, and says why in its log and in one alert an hour.
7. Everything else is optional. Add what you want and restart both:
   - the event refund.created in [Stripe's webhook](#turning-on-card-payments-and-email) for card payments
   - the right s3:AbortMultipartUpload and a lifecycle rule for the bucket of the [backups](#backups)
   - `RELAY_MEDIA_BUCKET` for photos and files
   - `RELAY_DOMAIN_TARGET`, `RELAY_DOMAIN_IP` and `RELAY_HOST` for [store domains](#store-domains)
   - `RESEND_DOMAINS_KEY` and three more events in Resend's webhook for [the store's own address for email](#the-stores-own-address-for-email)
   - `UMAMI_URL` and `UMAMI_API_KEY` for [visitor stats](#visitor-stats)
   - `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET` and `INTUIT_ENV` for [QuickBooks](#quickbooks)

On the desktop, stop the older service, back up, get the files of the new version, run `npm ci` and `npm run build`, then `launch.command` with the same local account. It does steps 2 and 4 and starts both services. It does not install or build again by itself when an earlier build is there.

What changes for owners:

- Old bookings keep their prices and totals, and no new setting is switched on.
- The one checkout question of older stores is still asked, and older orders keep their answer. Both move to the new form the next time they are saved.
- Orders, payments and quotes carry the store's own day. Where the server runs on UTC, a booking at 9 in the evening in New York used to carry tomorrow's date. Older dates stay as they are.
- A few standard sentences read differently, so that they also fit [the store's own words](#the-stores-own-words). On the Overview, "On rent" is "Out"; an order itself says "Checked out", as before. "Equipment schedule" is "Schedule of equipment", and the report "Equipment performance" is "Item performance". "Rental period" is "Dates" in the list of orders and on agreements and quotes. In emails, "See what we rent" is "See our equipment" and "Your rental was due back" is "Your return was due". In the ready-made contract, "The equipment stays the property of the store" is "The store stays the owner of the equipment", and some sentences about returning, care and damage are put differently.
- What owners wrote or saved themselves stays as it is: contracts, emails, announcements, terms and the headline.
- "Quote follow-up" also covers quotes sent by email. Its standard text used to say that the quote was sent again in a separate email. Relay now adds that sentence itself when it is true, and leaves it out of a text an owner saved before. An owner who said the same in other words should take it out on the Emails page.
- A card payment runs the automations for "Payment". Before, only payments that staff entered did. Owners who have some should look at them.
- A refund counts on the order as soon as Stripe accepts it, also one that was waiting during the upgrade. Relay no longer asks customers by itself for money the store gave back. [Card payments, refunds and deposits](#card-payments-refunds-and-deposits) has the details.
- Orders made in the store are marked as such from now on. "Online bookings" on the Visitors page counts only those.
- The photo of each older item moves to the new place by itself, a few at a time. Until then it shows as before. A photo Relay cannot read stays where it was and is still shown.
- The form for a custom domain is gone from Storefront. The domain is under Connections now. Domains that were verified before keep working and count as proven. A Caddy file made by the old `node server/domains.mjs` keeps working for the domains in it; replace it with the `Caddyfile` here when you can.
- A rental that was checked out and never counted back in counts as away now, however old it is. If it was delivered, it also stands on today's run. Count in what came back long ago, or customers cannot book it for today.
- On an order, the agreement, emails and documents are in closed sections. The buttons to save, cancel and refund an order have changed; see Changing an order in [Owner workflows](#owner-workflows).
- A customer who signs in to the store with a proven email address now also sees the bookings made with it as a guest.
- Anonymizing a customer now covers every record with the same email.
- Amounts in CSV exports are plain numbers.
- Emails that cannot leave wait for a week at most, and Relay looks at them again before they go. See [Emails to customers](#emails-to-customers).

To go back to an older release, first wait until no order waits for Stripe's answer. An older release does not know that an order waits, and staff could give the same refund again there.

1. Stop the web service, so that nobody starts another refund. Leave the worker of this version running: it goes on asking Stripe.
2. Run this in `psql` as the migration role, and again until it lists nothing. The login of the app gets "permission denied".

   ```sql
   select space, id from orders where record ? 'awaiting';
   ```

   That usually takes a few minutes, and an hour for a store that closed its Stripe account. While Stripe is down it takes longer.

3. Stop the worker. Restore the backup from before the upgrade to a new, empty database with step 4 under [Backups](#backups), and start the older release on that.
4. What was booked, paid or refunded after the backup is not in it, so look in Stripe before you refund anything from that time. If you restored a backup that this version made, run the query there too before you start the older release. For each order it lists, only Stripe shows whether the money moved.

An older release can also run on the database of this version, without a restore. Do steps 1 and 2 first there too, and stop the worker before it starts. Only one was tried that way, commit 92c3baa, the version just before the store's own words. An older release does not know what stores made with newer features. A store with its own words reads in the standard ones, and loses its own when somebody saves Settings there. Commit a15d017 was tried earlier, on a database without the tables for checkout questions, quotes by email, texts and QuickBooks. With it, a refund that Stripe has not finished counts as finished, and items whose photo was already moved show their initial; the photos are not deleted and show again with the new release.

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

This is what owners see.

- If a payment confirmation never arrives, the order keeps its payment link and offers Check payment status, which asks Stripe and records the result, including a deposit hold that has lapsed since. Expire link checks first too, and a customer whose link expired is given a new one.
- When Stripe does not answer about a refund, or about a deposit that you keep or release, a message says so, and Stripe payments on the order says what Relay asked for and that it has no answer yet. Do not do it in Stripe as well. Relay keeps asking and usually knows within a minute or two; "Ask Stripe now" in the same place asks at once. The money moves only once. Until the answer is there, nobody can change the order or hand it over. The buttons are still there, but whoever saves reads "Relay is waiting for Stripe's answer about this order. Try again in a few minutes." If Stripe knows nothing of it after five minutes, it did not happen: the owners are emailed, and you can do it again.
- If the store closed its Stripe account or took Relay off it, Relay cannot look there any more. After an hour such an order is free again, and the owners get the email "Look at a payment in Stripe": only the store's own Stripe dashboard shows whether the money moved. "Expire link" and "Release deposit" still take a payment link or a held deposit off the order.
- A customer who pays while Stripe does not answer is asked to try again in a minute. If Stripe refuses the store's account, they are asked to contact the store.
- Card holds last about 7 days. Before authorizing a deposit for a rental that ends later, the order warns about it. If Stripe lets a hold lapse, the order says so and the owners are emailed; "Capture deposit" and "Release deposit" on a lapsed hold report that instead of failing.
- Capturing a deposit records it as a payment and as a Security deposit kept amount added to the order total after discounts and tax, so the balance due does not change and the amount can be refunded. The customer is emailed that the deposit was kept. While a payment link is open it is refused; press Expire link first.
- A refund counts on the order as soon as Stripe accepts it. Until Stripe is done, which can take days, the order says "Stripe has not finished it yet". Then the customer is emailed. If the refund fails, the money is back on the order and can be refunded again, and the owners are emailed. A payment link that asked for that money once more is closed. If the customer has just paid it, the owners' email about the payment says how much is too much. Refund from the order, not in Stripe's dashboard: Relay does not hear of a refund made there.
- A refund does not lower the price, so the same amount is open again on the order and on the payment page. When nothing else is open, Relay does not ask the customer for it: there is no reminder and no pay button in other emails. When more is open, the reminder asks for all of it. If they do not owe it any more, lower the price with "Edit order", which an order has until it is checked out. You can still send the payment link yourself. In QuickBooks it is a refund, and nothing is open.
- A card payment runs your automations for "Payment", as cash and a rain check do. So does a refund that staff enter for cash or a bank transfer. A card refund and a kept deposit run none.
- An amount under 50 cents cannot be paid by card, and the payment page says so.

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
- **Delivery.** A store can deliver every order, set areas by postal code with a fee and an order minimum each, and refuse addresses outside them. A postal code entry can be a prefix, so `337` covers 33701 to 33799. Everywhere else costs one flat fee or a price by distance.
- **Price by distance.** The owner chooses "By distance" under "Delivery price", which is called "Price everywhere else" once there are areas. Then they set a base fee, the miles it covers, a price for each mile after that and, if wanted, the farthest they deliver and the smallest order. "Try a postal code" shows what a customer would pay. An area's own fee always wins. The store shows the price before the customer books, and the server works it out again. Staff can type any fee on an order. For a customer who is there already, a new order fills in the address and the postal code; when no code is known, the form asks for it, as the price depends on it. The price is in miles or kilometers, after the store's country. After a change of country the owner has to look at the price and save it again; until then customers are asked to contact the store, and the Overview says why. See [Distances and postal codes](#distances-and-postal-codes).
- **When the postal code and the address disagree.** The customer is asked to correct one of them. When the address holds no postal code, the order page and the owners' email say which code the price is for, so somebody can look.
- **When the price changed** while somebody was at checkout, nothing is booked yet. That can be a new tax rate, another first payment or security deposit, or a coupon that was typed and not applied. The page shows the new price, and the customer presses again to accept it.
- **Booking deposit.** The customer pays the full amount, a percentage, a fixed amount or nothing when booking. The rest is due before the rental. If you change a booking that is not paid yet and its total changes, the first payment is worked out again. A paid booking can reserve itself, and Relay can email a reminder with a payment link a set number of days before the rental.
- **Security deposit.** It comes on top of the total and is refundable. Relay does not take it by itself. The owner presses "Authorize deposit" under Stripe payments, and the customer gets an email with a link that works until the deposit is there. "Record deposit" is for one you take yourself. The order says whether it is not taken yet, asked for or held, and the day's run reminds the office at the delivery. The emails about a request and a confirmed booking name the amount.
- **Requests hold items.** A booking request keeps its items for 24 hours. If nothing was paid by then and nobody reserved it, Relay cancels it and emails the customer. "Unpaid request hold" under Workspace and staff changes the time.
- **Cancellations.** "Cancel order" asks first and says whether the customer gets an email. A canceled order cannot be brought back. If it was paid, staff save the money as a rain check or keep it. To give some or all of it back, refund it from the order first and then cancel. A rain check can be used until it expires on another booking of the same person, which means the same email address, also when they booked as a guest again. A security deposit you kept is not part of it.

Owners get an email for each new booking request and each card payment. The page that customers pay from in booking emails also offers the rental agreement when it is not signed yet.

## Checkout questions, quotes and jobs per day

These are under Settings, on every plan, and off until the owner sets them.

- **Checkout questions.** Up to 12: Yes or no, Choose one, Short text, Number, or Photo (up to three). Each is asked every time, only for deliveries, or only for some items. A Yes, a choice or a number can add a charge. A number is charged for each one counted. A Yes or a choice is charged once or, if the question is about some items, for every piece of them. A question with a charge must be answered. The customer sees the charge in the total before booking. It is taxed like other charges and is a line of its own on the order, the emails and the invoice.
- **Answers on an order.** Staff can change them and their charges; 0 charges nothing. Changing or removing a question changes only new bookings. "Send it later" books without the photo, and the order says so. The crew sees answers and photos, never what they cost. An item that a question is only about cannot be removed until the question is changed.
- **Quote requests** are in Settings, Storefront and checkout: Off, Book or ask for a quote, or Only ask for a quote. A request holds nothing and takes no payment. It can be for more than you have and for a day that is full, but not for a day the store is closed. If Relay cannot price the delivery, the order asks you for that price first. Requests are on the Overview under Needs attention and in Orders under Quote requests. You get an email for each, and after 50 in one day one email about the rest.
- **Sending the quote.** Price the draft and press "Email quote" (Owner, Manager or Clerk). "Make a link instead" gives you the link to send yourself, once. A quote is good for 14 days, or until the rental starts. The customer types their name and accepts, the booking is reserved at that price, and they are offered the payment. If you change what was quoted, the quote closes until you send it again. A request that has no payment yet also has "Decline". It sends a short email with your words, or none, and does not count as a canceled booking.
- **When an accepted quote cannot be reserved**, because prices, tax, stock or the day's limit changed, the order says why and stands first under Needs attention. The customer hears that you will confirm. Fix the draft and send it again, or reserve it by hand. By hand, too, a quote is only reserved at the price the customer was sent. If that changed, Relay names both amounts, and you edit and save the draft first.
- **Quotes with a signature.** An emailed quote covers the price and the rental terms. To have your contracts signed, use [Quote for signature](#rental-agreements) instead. Only one of the two can be open.
- **Jobs per day.** The most deliveries, or deliveries and pickups, that a day takes. You can also count the collection on a later day, limit jobs close together (this works with start times), and give special days a number of their own; 0 takes no jobs. The store names the full days and offers the next open one. A customer who is signed in can hold a cart for 10 minutes at checkout, and that takes a place too. Requested bookings count, drafts and quotes do not. Staff see how full a day is and can go past the limit with "Take it anyway".

Limits: one number for the whole store, none for a weekday, item, crew or area. One email address can have three quote requests waiting. One visitor address can send 5 bookings or quote requests in five minutes and 20 in a day.

## Crews and the day's run

- **Crews.** Settings, Crews and route, has a name for each van or team that goes out on its own, up to 12, and which one gets new jobs. That can also be "Nobody yet, I will choose". Without crews every stop is on one run. The drop-off and the collection of an order can go to different crews, chosen on the order or in the run. Removing a crew gives its upcoming jobs to the crew for new jobs, or to nobody if that is not chosen. Customers never see crew names.
- **The day's run.** Schedule, Delivery run, lists each crew's stops in an order that keeps promised times first and then saves driving. Each stop shows when to be there, when to leave for it, the balance due, and links to call, text and open the route in Google Maps. It warns when it would be late, when it needs pieces that another stop brings back first, and when it has no address. "Change order" moves stops and "Use suggested order" goes back. "Print" gives a page for each crew.
- **Split the day** shares the open stops between the crews that work that day, first so that nobody is late and then evenly. Nothing changes until you press "Save this split". Stops that already have a crew stay where they are unless you say so.
- **Crew sign-ins.** Invite drivers and helpers as Crew. They see only their jobs: customer name and phone, address, items, answers to checkout questions, notes and what is still owed at the door. The server never sends them prices, revenue, stock or other customers. They mark jobs delivered, count them back in, add photos, record payments and text "On our way". A crew's count charges nobody: the owner gets an email and sets the charge. Under Workspace and staff a Crew sign-in can be tied to one crew. It then gets only that crew's stops, and sees none after the crew is removed until the owner chooses again.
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
- **Counting back in.** Returning an order asks how many pieces came back in good shape. Missing and broken ones leave the stock and are charged at the price for one lost piece (set on the item, and changeable for each order), outside discounts and tax. The customer gets an email with the charge and, with card payments on, a link to pay. A security deposit that is kept goes toward what is still open of that charge. The count can be changed later, which puts found pieces back. Relay lists the upcoming orders that no longer have enough stock.
- **Late returns.** What was checked out and is not counted back in by the end of its last day counts as away. If it was delivered, it stands on the run of the current day as an overdue collection, day after day until it is counted in. The Overview counts it under "Due or overdue", also when the customer picked it up. Customers cannot book the pieces for today. Staff see on which order they are still out, and can take a booking anyway with "Allow less time between rentals". From tomorrow on they can be booked, because most late returns come back the same day.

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

- **What a customer is worth.** The customer's page starts with what they spent, how many bookings they made, the average, their first, last and next booking, what they owe and any rain check. "Total spent" is what they paid, with tax, after refunds. It includes money kept from canceled bookings and money for a request you have not confirmed yet. Requests, drafts and canceled bookings do not count as bookings.
- **One person, several records.** Every guest checkout makes a new customer record. Relay treats records with the same email as one person: each shows the same figures, says how many other records there are and lists all of their bookings. A record without an email stands alone. Records are not merged.
- **Customer list.** It has bookings, total spent and last booking, and sorts by name, spending, number of bookings, latest booking or longest since a booking. Export customers has the same figures after Name, Email, Phone and Tags. Import CSV reads such a file again and leaves the other columns alone, up to 500 records and 500 KB in one file. It adds records and does not look for ones that are already there.
- **Customer accounts** are under Settings, Customer accounts. Keep "Require a verification code" on. A customer who proved their address that way sees all bookings made with it, also as a guest, with the files you show them. Without it anybody can open an account under any email address. Such an account shows and changes only what was said in it, so it does not tell whether the address gets offers. But whoever registers with an address that has an account is told so. With the code, the page says the same to everybody, and somebody who has an account gets an email to reset the password.
- **Customer privacy**, in the customer's form, is the owner's only. It works on the person and not on one record. "Export customer data" has every record with that email, their bookings and links to the files of those bookings, which open for signed-in staff. "Anonymize customer" removes names, addresses, phone numbers, answers, messages, logins, files, queued emails, what Relay emailed you about their orders, and why they declined to sign. Payment links and quotes they were sent stop working, and a document that is out for signing is voided within about a minute. The postal code and the money stay, so the reports do not change. It is refused while any of the records has a request, an open booking, a card payment that was started, a refund that Stripe has not answered, a deposit being held or a rain check that can still be used.
- **What anonymizing does not reach.** Finalized documents keep what they print, such as the name and the billing address, and nothing else of the order. The audit history, database backups and the emails in your own mailbox can still hold the name. Relay also remembers that an address unsubscribed or a number replied STOP. The name in QuickBooks, signed agreements in SignuDoc, and what Stripe, Twilio and Resend keep stay there. Remove them there; for SignuDoc and Resend that is up to the operator.
- **Reports.** "Period" fills in this or last month, quarter or year. "Customer performance" has one row for each person. "New and repeat customers" compares first bookings with those of people who came back; someone who rented before Relay counts as new once.

Owners, managers, clerks and viewers see these figures on every plan. Crew and customers do not.

The **Sales tax** report shows taxable sales, sales without tax, and the tax.

- Count by the rental date to see why sales had no tax, the tax charged and the tax collected so far. Count by the payment date if you report tax when money comes in. A part payment then counts for its share of the tax. Money for a booking you have not confirmed yet is only in the count by payment date.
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

- **Automatic emails.** Each has a switch, its own wording with booking details to insert, a preview with a real booking, and Send me a test. Those that go out ahead of a date have a number of days or hours to choose. They cover the booking (quote request received, request received, finish your booking, confirmed, payment received, balance due), the event (get ready, delivery or pickup tomorrow, handed over, collection or return tomorrow, overdue, returned), changes and refunds, a declined quote request, a rain check that is about to end, and offers (quote follow-up, review request, welcome, book again, unfinished booking). "Send booking emails and reminders" switches off all of them but the offers; quotes, payment links and invoices always go out. "Get ready" lists what each item needs, from "What the customer should have ready" on the item.
- **Hours.** Reminders and offers go out within the hours the store picks, 9 AM to 6 PM at first, in its time zone. Confirmations and receipts go at once. What a customer is waiting for leaves first, then reminders, then offers. One store sends at most ten offers in each round of the worker, so it cannot hold up the others.
- **When emails have to wait.** If the mail service does not answer, Relay tries for up to a week, every 15 minutes after the first few tries. Before an email about a booking leaves, Relay looks at the booking again. A reminder or a confirmation that is no longer true is not sent, and the history says why. Neither is a request for money that was paid. News of a payment, a refund or a cancellation still goes, with what is left to pay now. Only an amount that you put into your own words stays as it was. An email with a link to sign in is given up after a day. A booking email can arrive twice when Resend took it without an answer and then could not be reached for more than a day; an offer cannot.
- **History.** Each order and customer lists the emails about it, with whether each one arrived. Relay keeps them for two years without the links in them, which open a customer's payment page. An address that bounces gets no more email until someone corrects it or tries it again, and the owners are told once.
- **Links in names.** A name or an address that a customer types cannot bring a link into an email. Web addresses are left out, and example.com is written "example. com".
- **Offers and consent.** An offer is an email that asks for business. Offers need the Growth or Pro plan and the store's postal address and country, start switched off, carry an unsubscribe link and the one-click header, and nobody gets more than one a week from a store, not counting the Welcome email and the one about an unfinished booking. The country decides who may get them: in the United States anyone who has not unsubscribed; in Canada people who signed up, rented in the last two years or asked for a quote in the last six months; elsewhere only people who signed up. Book again and announcements go only to people who signed up, in every country. Relay keeps when, where and with what wording someone agreed. Staff cannot bring back someone who unsubscribed. After three spam reports that make up more than 0.08% of the last 30 days' offers, Relay pauses the store's offers until the operator allows them again under Platform. This is not legal advice.
- **Sign-up form.** A store can show a card to visitors after a few seconds, a form at the foot of the page, or both, and thank people with a coupon that the Welcome email delivers. The card never covers the cart or checkout, and someone who closes it does not see it for 30 days. Checkout then has a box for offers, which starts unticked. In a customer's account the box shows whether they get offers now, so in the United States it is ticked until they untick it or unsubscribe. The list can be searched and exported as CSV.
- **Book again.** Six weeks (2 to 20) before the same weekday a year later, people who signed up and rented then get one email with what they had and a button that fills their cart. It leaves out events that come once, by words you can change such as wedding or funeral. It also leaves out people who booked or asked again, regulars with more than six rentals in the last year, days you are closed or full, and items that are taken. Nobody gets it twice in 300 days.
- **Unfinished booking.** While it is on, checkout has the box "If I do not finish, email me a link to this cart". Whoever ticks it and does not book gets one email after 3 hours (1 to 48), and not more than one in 30 days. The tick is a yes to this email only, not to offers. Relay deletes the cart when they book or untick the box, and after a week at the latest. The email address and what is left of the email go after 90 days, unless the person became a customer, joined the list or unsubscribed, or the address bounces. People who are signed in do not see the box.
- **Announcements.** Under Emails, Announcements, the owner writes to everyone who signed up, or to past customers among them by item, category or how long ago they booked. It can have a coupon and a button, and goes out now or at a day and hour. The page says how many get it, and how many are left out and why. You cannot add people to an announcement by hand. Somebody who agreed on paper or by phone goes on your list first: under Emails, Email list, "Add someone who agreed on paper or by phone". It goes out in your sending hours, ten people about every 30 seconds, so 1,000 people take about 50 minutes, and you can stop it on the way. Relay stops it by itself when its coupon can no longer be used, when 5 or more addresses and more than 4% bounce, or when it could not go out for a week, and tells the owners. The rule of one offer a week counts here too. Managers can read announcements and send themselves a test.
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

- **Who gets texts.** Only people who agreed: with the box at checkout or in their account, which starts unticked, or in person, which staff write down. Relay keeps when, where and with what wording. In an account the box is only about that customer's own yes: they cannot learn or change what somebody else said about the same number. When two customers share a phone and one takes the yes back, texts about the other's bookings go on. Customers can only tick the box with a number of the store's own country. Staff can write down a yes for a number abroad too, and such texts can cost much more. Relay reads the country from Business, Business profile; without one it goes by the store's currency. If it cannot read the country, customers are not asked about texts, and the card says so.
- **The first text** goes out once the booking is confirmed or something is paid, or when staff write down that someone agreed. A request alone sends none. A store sends it to at most 50 people a day, and to three from one visitor address, so that nobody can use the store to text strangers. The owners are told when the 50 are reached.
- **STOP** works at once and for good. Only the customer can undo it, by texting START. HELP is answered with the store's name and phone number. If somebody writes in other words that they want no more texts, Relay stops as well, and the owners get an email with what they wrote. Every other reply goes to the owners by email. Relay has no inbox for texts, so you call back.
- **When.** In the sending hours of the Emails page, and never before 8 in the morning or after 9 in the evening of the store. A text that would come too late to be of use is not sent. "On our way" goes at once, from the button on a stop of the run, once a day for each stop and direction. The crew can send it too. "Text the balance" on an order sends the payment link.
- **Words.** Each kind can be switched off and reworded, up to 300 characters. Every text has the store's name and how to stop. Twilio counts a long one as two or three.
- **If something goes wrong.** Relay looks in Twilio's own list before it tries again, so nobody gets a text twice. The order says when a text did not go out or did not arrive. If Twilio no longer accepts the token or the number, the card and the menu say so and the owners get one email. Texts then wait up to a day, and so do those of a store whose trial or subscription has ended.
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

| Relay                                                                              | QuickBooks                                                                                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer                                                                           | A customer with name, email and phone. One that is there already is used, found by email, or by the same name without an email. Relay never changes customers there |
| Booking                                                                            | One invoice, dated the first rental day and due that day. Its memo says "Relay booking 1042". It is numbered R1042 when the company uses its own numbers            |
| Each payment, also a security deposit that was kept and a rain check that was used | One payment on that invoice, with the day it was paid                                                                                                               |
| Each refund, also a rain check that moves to another booking                       | One refund receipt                                                                                                                                                  |
| A canceled booking with money kept                                                 | The same invoice, rewritten to "Canceled booking" for the money that came in, with its sales tax as a line of its own                                               |
| A canceled booking without money                                                   | The invoice is voided                                                                                                                                               |

- **The questions.** The income account; where payments land, which is Undeposited Funds unless you choose a bank account; the QuickBooks tax rate; and the first rental day to send. If you typed bookings into QuickBooks yourself, choose a day after them. If another app already sends your Stripe sales to QuickBooks, turn that off, or they count twice.
- **When.** A booking goes over once money came in, or on its first rental day when none has. It goes about 15 minutes after its last change, and after 2 hours at most when it keeps changing. "Send now" does not wait.
- **Never sent:** notes, addresses, photos, documents, drafts, held security deposits, crews, stock and Stripe's fees. The charge for an answer is on the invoice as "Checkout question", without the question or the answer. Add Stripe's fee in QuickBooks when you match a deposit.
- **Sales tax.** Relay sends the exact tax it charged. The rate only decides which tax office it is listed under. With sales tax switched off in QuickBooks, the tax is a line of its own on the invoice.
- **The list** shows each booking as Waiting, Needs a look, In QuickBooks or Left out, with the reason and what to do. "Leave it out" stops updating a booking; what is there stays. "Send it after all" takes it up again. Managers can use the list and "Send now". Only the owner connects, chooses, pauses and disconnects.
- **Changed there by hand.** What you fill in on an invoice there stays. Relay looks at it again when the booking changes. If its total or its day is then no longer what Relay sent, Relay does not touch it and puts it under Needs a look, with "Use Relay's version", "Try again" and "Leave it out".
- **Closed books.** What belongs to closed books goes on the day after, with the real day in the memo. An invoice in closed books is not changed; the list says what to do there.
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

Intuit counts reads and limits them for each app; writes are free. Relay reads about 4 times a day for each connected store, and once or twice for each new customer or changed invoice. "Worker step failed: quickbooks" and "QuickBooks store failed: id" in the log mean a fault in Relay, its database or `RELAY_MFA_KEY`, not one of QuickBooks. Those are on the owner's card. "Intuit refused Relay's own keys or request" means that the `INTUIT_` keys are wrong or belong to the other `INTUIT_ENV`. Only you can put that right.

### After restoring a backup

Run this on the restored database before the worker starts. Relay then looks in QuickBooks for everything first, instead of trusting that Intuit still remembers what was sent since the backup, and compares every invoice it knows with the one there.

```sql
update quickbooks set planned=null, settings=settings||jsonb_build_object('connected',to_char(now(),'YYYY-MM-DD'),'compare',0);
update quickbooks_bookings set docs=jsonb_set(docs,'{invoice,found}','true') where docs ? 'invoice';
```

- Intuit's access keys change about once a day, so most stores will be asked on their card to connect again.
- Payments and refunds are not sent twice, and neither is an invoice, with one exception: a booking whose invoice was sent after the backup and that then has both another customer and another first day gets a second invoice. Relay cannot tell it from a different booking that was given the same number after the restore, so it leaves the first one alone.
- An invoice that says something else there than Relay now does, because the booking was changed after the backup or the owner changed the invoice by hand, is on the list under Needs a look, with "Use Relay's version".
- What Relay has no trace of any more it cannot know, and it stays in QuickBooks. Look for these there once; their memo starts with "Relay booking":
  - two invoices with the same booking number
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
- Owners and managers can send an order's agreement by email from its "Rental agreement" section, check its status, cancel it, send a new one when the last was declined, canceled or expired, switch an unfinished in-store agreement to email, and download the signed PDF and its audit certificate. The customer has 30 days to sign. Editing a booking after its agreement was sent marks the agreement out of date and allows an updated one.
- Status comes from SignuDoc's webhooks. "Check status" asks SignuDoc directly, and the worker asks about any open agreement not heard of for an hour, so a missed webhook never leaves one stuck. The worker also voids the agreement of a booking that is canceled. An expired agreement still records a signature if its deadline is extended in SignuDoc. Owners are emailed when an agreement is signed, declined or expires, and the store's contact address gets the sealed copy.

Signed quotes:

- On a draft booking the section is called "Quote for signature" and has the button "Send quote for signature". Relay makes a Quote PDF from the draft and SignuDoc emails it; the customer has 14 days. A draft whose prices, tax or discounts are out of date has to be saved again first, so the quote always shows what reserving will charge.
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

Rental records, booking lines, payments, stock movements, customer logins, sessions and verification messages live in separate PostgreSQL tables. Core attributes have typed columns. Options and variable fields still use JSONB. The compatibility layer constructs a workspace object for existing rental logic and synchronizes changed rows inside the transaction. Changes to one store are made one after the other; [How large a store can get](#owner-workflows) says how that was tried. Benchmark larger stores before commercial deployment.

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

| Command                 | What it checks                                                                                                | Also needs                                                       | Free ports                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| `bash verify.sh`        | The app, its rules and sentences, and an upgrade from commit a15d017                                          | pdftotext (poppler-utils, or `brew install poppler`)             | 3187, 3188, 3192, 3221, 3222, 3252                   |
| `bash payments-qa.sh`   | Payments against Stripe's official stripe-mock, emails and email domains against stand-ins for Resend and DNS | stripe-mock (`go install github.com/stripe/stripe-mock@latest`)  | 3188, 3190, 3192, 3194–3197, 3199, 3254 (UDP)        |
| `bash agreement-qa.sh`  | Agreements, quotes and contracts in a fresh local SignuDoc, checkout and staff pages, with a browser          | stripe-mock, Playwright with Chromium, a built SignuDoc checkout | 3188, 3190, 3194, 3196, 3200                         |
| `bash domains-qa.sh`    | Store domains behind a real Caddy with test certificates and a small DNS server                               | stripe-mock, Caddy 2                                             | 3188, 3190, 3194, 3196, 3199, 3253 (UDP), 3256, 3257 |
| `bash files-qa.sh`      | Photos and files in an S3 stand-in                                                                            |                                                                  | 3188, 3205                                           |
| `bash texts-qa.sh`      | Texts against a stand-in for Twilio, about ten minutes                                                        |                                                                  | 3188, 3251                                           |
| `bash visitors-qa.sh`   | Visitor stats against a stand-in for Umami and then a real one, six to eight minutes each                     | A built Umami for the second part                                | 3188, 3252, 3300                                     |
| `bash quickbooks-qa.sh` | QuickBooks against a stand-in, and a crash test                                                               |                                                                  | 3188, 3201                                           |
| `bash outage-qa.sh`     | Stripe, Google, Resend, PostgreSQL and the bucket for backups not answering, about four minutes               |                                                                  | 3188, 3190, 3199, 3205, 3259                         |

- The upgrade test in `verify.sh` needs commit a15d017 in the clone and prints SKIPPED without it. Set `UPGRADE_FROM` to try another commit, and `UPGRADE_DUMP` to a custom-format dump to try the upgrade on a copy of real data. It works in a database of its own, relayupgradetest, and drops it. `outage-qa.sh` does the same with relayoutagetest for its backups.
- `agreement-qa.sh` needs Playwright where Node finds it from this folder. It is not in `package.json`: run `npm install --no-save playwright` and `npx playwright install chromium`. It also needs `SIGNUDOC_DIR` set to the SignuDoc checkout, and `SIGNUDOC_NODE_BIN` set to a Node 24 bin directory if the default node is older. SignuDoc's email stays in `.data/signudoc-test`. Set `AGREEMENT_SHOTS` to a folder to keep pictures of what the customer sees.
- `visitors-qa.sh` needs `UMAMI_DIR` set to a checkout of Umami at tag v3.5.1 after `pnpm install` and `pnpm build`. It gets a database of its own, umami_test. Without `UMAMI_DIR` only the stand-in is used, and the script says so.
- `ORDERS=60000 node figures-test.mjs` tries the money rules on more made-up orders than the usual 6,000. `LIVES` does the same for `node books-test.mjs` (8,000 bookings) and for the crash test of `quickbooks-qa.sh` (120 stores). `FROM` starts the crash test at another store, and `FOCUS=backup` makes one kind of trouble most of the time.
- `local.sh` and `launch.command` assume a Mac with Homebrew PostgreSQL 16. macOS lacks two things: `visitors-qa.sh` needs `setsid`, and `domains-qa.sh` needs GNU sed as `sed`. On Linux the checks also pass with the PostgreSQL 16 binaries on PATH, a server listening on the socket directory `local.sh` sets as `PGHOST` (port 55439), a superuser role for the current login, `USER` set (the Node PostgreSQL driver takes its login name from it), and `uuidgen` on PATH.

### Adding sentences

A sentence that names a rental, equipment, renting or a customer has to work with every [store's own words](#the-stores-own-words). `app/words.js` has them.

- Take them with `const our = useWords()` in a component, or `const our = words(settings)` elsewhere. Keep the name `our`, because the test looks for it. Write the sentence out with the word in it: `Your ${our.booking} is saved.`
- `our.a("booking")` is "a rental" or "an event", and `our.count(6, "thing")` is "6 items". No "is" or "are" after `our.things`, which can be one or many. Write "dates", not "rental period".
- A new file in `app` or `server` goes on one of the three lists in `wording/split.mjs`: what customers see, what staff see, or what Relay sends.
- `node wording-test.mjs`, which `verify.sh` runs, fails when a store with its own words would still read a usual one, when a standard sentence with such a word changed, or when a file is on no list. `node wording-test.mjs store` lists what is left over for customers; `staff` and `mail` do the same for the other two.
- A standard sentence that has to change goes on the `changed` list in `wording/store.mjs`, `staff.mjs` or `mail.mjs`, and a usual word that has to stay on `allowed`, each with the reason.

The test compares with a saved copy, `wording/copy.json`. Make it again after merging other work that brought or changed sentences, never to make the test pass. Commit that work, run `bash wording/copy.sh`, take the entries that are now in the copy off the `changed` lists, and read `git diff wording/` before you commit it.

## Styling and fonts

`app/style.css` holds the whole look: colours, spacing, controls, the workspace frame, dialogs, the public store and paper. `app/contracts.css` adds the contract editor and `app/console/console.css` the Business page. Change a colour in the list at the top of style.css and it changes everywhere; the public store replaces the blue with the store's own accent, darkened when needed until white text on it is readable (`readable` in app/lib.js).

What the design follows, and why:

- Solid backgrounds. Text on see-through or gradient layers cannot be checked for contrast, and 83.9% of the million most visited home pages have low-contrast text ([WebAIM 2026](https://webaim.org/projects/million/)). Every colour of text here reaches 4.5:1 and the edges of fields reach 3:1.
- Navigation in view: a sidebar from 961px, a bar along the bottom below that. Hiding a menu behind an icon cut discoverability by more than 20% ([NN/g](https://www.nngroup.com/articles/hamburger-menus/)).
- The price, what is due now and what is due later sit together and stay in view at checkout. Extra costs, distrust with card details and no total up front are among the main reasons people leave a checkout ([Baymard 2026](https://baymard.com/lists/cart-abandonment-rate)).
- Text of 14px or more, apart from a few small labels of 12 or 13px. Fields on phones have 16px (Safari zooms in on anything smaller). Touch targets are 44px, except on the schedule.
- On phones each row of a list becomes a card. `table()` in app/page.jsx copies the column names onto the cells for this.

Text is set in Schibsted Grotesk (OFL, public/schibsted-grotesk-license.txt). It was chosen over Urbanist for the screen because its digits can be the same width and 1, l and I look different. The files are the Latin and extended Latin ones from Fontsource; in the first, the equal-width feature was limited to digits, because it also widened full stops and colons inside amounts and times. Contracts are still written and printed in Urbanist, included under its OFL in public/urbanist-license.txt, so the editor matches the PDF. The bold and italic files that contracts print with are in server/fonts, with the same license beside them.
