// Who a file's sentences are for, so that each sentence of Relay belongs to one of three
// parts: "store" is what a visitor or customer sees in the browser, "staff" the screens of
// the store and its crew, "mail" what Relay writes and sends: emails, texts, documents,
// payment texts, and the errors of the code behind the store. A new file goes in here, or
// wording-test.mjs fails.
const parts = {
  store: `
    app/AgreeTexts.jsx app/Art.jsx app/Box.jsx app/Cart.jsx app/Confirm.jsx app/Coupon.jsx app/DateBoxes.jsx app/Details.jsx app/Fields.jsx
    app/Item.jsx app/listwork.jsx app/Received.jsx app/Review.jsx app/Status.jsx app/Storefront.jsx app/Sum.jsx app/cartwork.jsx
    app/lines.jsx app/parts.jsx app/written.js
    app/Dates.jsx app/Home.jsx app/Menu.jsx app/Rentals.jsx app/Tabs.jsx app/days.js app/screens.js
    app/KeepCart.jsx app/Modal.jsx app/Account.jsx app/MyBookings.jsx app/mine.js app/Questions.jsx app/Answer.jsx app/due.js app/Shelf.jsx
    app/Short.jsx app/Sign.jsx app/Signup.jsx app/shop.js
    app/balance/page.jsx app/cards.js app/cart.js app/here.js app/layout.jsx app/lib.js app/limit.js app/look.js
    app/phone.js app/policies/Choice.jsx app/policies/page.jsx app/pricing.js
    app/pay/card/page.jsx app/pay/card/says.js app/questions.js app/quotes.js app/store/lookup.js app/not-found.jsx app/Beside.jsx
    app/store/icon/route.js app/store/manifest/route.js app/store/page.jsx app/steps.js app/sums.js app/tab.js app/track.js app/unsubscribe/page.jsx app/useDistance.js app/useStep.js
    app/useWords.js app/words.js`,
  staff: `
    app/Dispatch.jsx app/DayBar.jsx app/RouteMap.jsx app/board.js app/placing.js
    app/CustomerForm.jsx app/Inventory.jsx app/ItemForm.jsx app/Office.jsx app/Order.jsx
    app/OrderForm.jsx app/Orders.jsx app/Overview.jsx app/Schedule.jsx app/Search.jsx
    app/SettingsForm.jsx app/Table.jsx app/pages.js
    app/AccountSettings.jsx app/Coupons.jsx app/Part.jsx app/SettingsRules.jsx
    app/Between.jsx app/Pick.jsx app/ask.js app/staff.js app/draft.js app/find.js app/same.js
    app/Advanced.jsx app/Announcements.jsx app/Connections.jsx app/ContractEditor.jsx
    app/Count.jsx app/Crew.jsx app/CrewJobs.jsx app/CrewStop.jsx app/jobs.js app/Crews.jsx app/Customer.jsx app/Customers.jsx
    app/DnsRecord.jsx app/EmailDomain.jsx app/EmailEditor.jsx app/Emails.jsx app/Fold.jsx app/Going.jsx
    app/ItemType.jsx app/Limit.jsx app/Modules.jsx app/OnWay.jsx app/Operations.jsx
    app/OrderLife.jsx app/OrderPapers.jsx app/OrderStripe.jsx app/Outdated.jsx app/CopyLink.jsx
    app/happened.js
    app/Photos.jsx app/photos.js app/Plans.jsx app/Quotes.jsx app/Reports.jsx app/Returns.jsx app/save.js app/SalesTax.jsx app/Sections.jsx app/Split.jsx
    app/Paper.jsx app/Portal.jsx app/Standing.jsx app/Stock.jsx app/TextHistory.jsx app/Unmoved.jsx app/Unsaved.jsx app/Visitors.jsx app/waits.js app/Words.jsx
    app/attention.js app/icons.js app/seek.js app/states.js app/FirstSteps.jsx app/Live.jsx app/Stats.jsx
    app/SignIn.jsx app/slug.js app/Workspace.jsx app/api/crew.js app/api/delivery.js app/areas.js app/business/route.js
    app/connections/cards.jsx app/connections/domain.jsx app/connections/quickbooks.jsx app/connections/route.js
    app/connections/texts.jsx app/connections/visitors.jsx app/console/page.jsx app/csv.js
    app/domain-ask/route.js app/domain-check/route.js app/editor.jsx app/currencies.js app/figures.js app/papers.js
    app/files/route.js app/health/route.js app/ops.js app/plans-hook/route.js
    app/quickbooks/return/route.js app/quickbooks/route.js app/recover/page.jsx app/refunds.js
    app/recovery/route.js app/stops.js app/team/route.js app/visit/route.js
    app/visitors/route.js server/backup.mjs server/build-postal.mjs server/checks.mjs server/commercial.mjs
    server/connections.mjs server/db.mjs server/domains.mjs server/hooks.mjs server/host.mjs
    server/icon.mjs server/import.mjs server/intuit.mjs server/lists.mjs server/media.mjs server/migrate-secrets.mjs
    server/object.mjs server/places.mjs server/quickbooks-page.mjs server/quickbooks.mjs
    server/recovery.mjs server/secrets.mjs server/sending.mjs server/shelf.mjs server/square-account.mjs server/square-card.mjs server/square.mjs server/standing.mjs server/stats.mjs
    server/text-account.mjs server/text-card.mjs server/umami.mjs`,
  mail: `
    app/agreement/route.js app/api/accounts.js app/api/book.js app/api/mine.js app/api/route.js app/api/settings.js
    app/contract.js app/contract/route.js app/emails.js app/emails/route.js
    app/hooks/route.js app/list/route.js app/mail-hook/route.js app/pay/card/take/route.js app/pay/route.js app/square-hook/[store]/route.js
    app/sign-hook/route.js app/templates.js app/text-hook/route.js app/texts.js
    app/texts/route.js server/agreement-pdf.mjs server/agreements.mjs
    server/announcements.mjs server/booking.mjs server/books.mjs server/card-page.mjs server/cards.mjs
    server/carts.mjs server/contacts.mjs server/contract-pdf.mjs server/contracts.mjs
    server/email-pages.mjs server/emails.mjs server/jobs.mjs server/letters.mjs
    server/mail-hook.mjs server/pdf-writer.mjs server/results.mjs server/sign.mjs
    server/signed.mjs server/square-news.mjs server/square-pay.mjs server/stripe.mjs server/text-pages.mjs server/text-send.mjs server/texts.mjs
    server/twilio.mjs server/worker.mjs`,
};
export const names = Object.keys(parts);
const listed = new Map();
for (const part of names)
  for (const file of parts[part].trim().split(/\s+/)) {
    if (listed.has(file)) throw Error(file + " is in two parts");
    listed.set(file, part);
  }
// app/page.jsx opens the store page and the staff's app. The store's part is everything in App
// up to the end of `if (shop) {…}`. The staff's part is what stands above App and below that.
export const split = "app/page.jsx";
export const known = (file) => file === split || listed.has(file);
// `sentence` is one that read.mjs found, and `shopEnds` the line `if (shop) {…}` ends on.
export const partOf = (file, sentence, shopEnds) =>
  file !== split
    ? listed.get(file)
    : sentence.region[0] === "App" && sentence.line <= shopEnds
      ? "store"
      : "staff";
