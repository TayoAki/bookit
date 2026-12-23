// "staff": The screens of the store and its crew.
// See wording-test.mjs. `most` is how many leftovers there may be, and it only goes down.
export const most = 0;

// What reads differently now for a store that chose no words, and has to: {was, now, why}.
// Write […] for a part that varies, as `node wording-test.mjs staff` does.
export const changed = [
  {
    was: "Equipment performance",
    now: "Item performance",
    why: "“items performance” and “decor performance” do not read well, and the report has a line for each item.",
  },
  {
    was: "See what we rent",
    now: "See our equipment",
    why: "“See what we book” says something else.",
  },
  {
    was: "Button: See what we rent",
    now: "Button: See our equipment",
    why: "The same button in the plain text of the preview.",
  },
  {
    was: "Button: See what we rent · Coupon: […]",
    now: "Button: See our equipment · Coupon: […]",
    why: "The same button beside a coupon.",
  },
  {
    was: "Who rented",
    now: "Who booked",
    why: "“Who evented” is not a word. Everybody books.",
  },
  {
    was: "An offer is an email that asks for business. Offers start switched off, carry an unsubscribe link, and nobody gets more than one a week from you. The unfinished booking email is the exception, because they asked for it. Payment links and invoices always go out. The emails for customers’ sign-in and passwords are under Settings.",
    now: "An offer is an email that asks for business. Offers start switched off, carry an unsubscribe link, and nobody gets more than one a week from you. The unfinished booking email is the exception, because they asked for it. Payment links and invoices always go out. The sign-in and password emails for customers are under Settings.",
    why: "No “’s” after a word that may be a name or end in anything.",
  },
  {
    was: "An offer is an email that asks for business. Offers start switched off, carry an unsubscribe link, and nobody gets more than one a week from you. The unfinished booking email is the exception, because they asked for it. […] Payment links and invoices always go out. The emails for customers’ sign-in and passwords are under Settings.",
    now: "An offer is an email that asks for business. Offers start switched off, carry an unsubscribe link, and nobody gets more than one a week from you. The unfinished booking email is the exception, because they asked for it. […] Payment links and invoices always go out. The sign-in and password emails for customers are under Settings.",
    why: "The same with the sentence about the mailing address in it.",
  },
  {
    was: "Rental: it comes back",
    now: "It comes back",
    why: "The kind of an item, not a booking: “Event: it comes back” is wrong.",
  },
  {
    was: "Hi […], this is […]. We are on our way to collect the rental.",
    now: "Hi […], this is […]. We are on our way to collect the equipment.",
    why: "Nobody collects an event. They collect what was brought.",
  },
  {
    was: "Example: after a delivered rental ends at 2:00 PM, the same item can start its next delivered rental at […].",
    now: "Example: after a rental with delivery ends at 2:00 PM, the same item can start its next one at […].",
    why: "“A delivered event” is wrong.",
  },
  {
    was: "How customers get their rental[…]",
    now: "How customers get their order[…]",
    why: "Nobody gets their event. The choices below it say order as well.",
  },
  {
    was: "We deliver every rental",
    now: "We deliver every order",
    why: "“We deliver every event” means something else.",
  },
  {
    was: "Preview rental store ↗",
    now: "Preview your store ↗",
    why: "“Party store” and “event store” are other shops.",
  },
  {
    was: "Delivery to […] starts at […] of rentals.",
    now: "Delivery to […] starts at […] of equipment.",
    why: "The smallest order is a sum of what they book: “$200.00 of events” is wrong.",
  },
  {
    was: "Rental period outside coupon dates.",
    now: "These dates are outside the coupon dates.",
    why: "“Event period” is not said.",
  },
  {
    was: "On rent",
    now: "Out",
    why: "A state of the stock, not a booking.",
  },
  {
    was: "Equipment schedule",
    now: "Schedule of equipment",
    why: "“Items schedule” does not read well.",
  },
  {
    was: "Rental period",
    now: "Dates",
    why: "“Event period” is not said.",
  },
  {
    was: "Search orders, gear, customers",
    now: "Search orders, equipment, customers",
    why: "“Gear” was a third name for the same thing.",
  },
  {
    was: "Rental products",
    now: "Everything but services",
    why: "What the choice shows: all that is not a service.",
  },
  {
    was: "Equipment is tied up from […] to […], with setup, travel and cleaning.",
    now: "Tied up from […] to […], with setup, travel and cleaning.",
    why: "“Equipment is” and “items are”: the sentence has to do without the verb.",
  },
  {
    was: "[…] sends rental customers texts about their own booking: confirmation, a reminder the day before, on our way, a late return, and a balance due. No marketing.",
    now: "[…] texts its customers about their own booking: confirmation, a reminder the day before, on our way, a late return, and a balance due. No marketing.",
    why: "“Event clients” does not read well.",
  },
];

// Usual words that stay for every store: {file, text, why}, without `text` for a whole file.
export const allowed = [
  {
    file: "app/console/page.jsx",
    why: "Relay's own console, before and beside the store's app.",
  },
  {
    file: "server/domains.mjs",
    text: /\brent\.(yourcompany|\[…\])/,
    why: "Part of a web address, given as an example.",
  },
  {
    file: "app/connections/domain.jsx",
    text: /\brent\.yourcompany/,
    why: "Part of a web address, given as an example.",
  },
  {
    file: "app/connections/visitors.jsx",
    text: /, Storefront, Customer policies\.$/,
    why: "The name of a section in Relay's own console, where the owner has to look for it.",
  },
  {
    file: "server/quickbooks.mjs",
    text: "Customer",
    why: "What Intuit calls that kind of entry in its own interface.",
  },
  {
    file: "app/page.jsx",
    text: "Customers",
    why: "The name of the page in code and in its address. The menu, the heading and the phone's bar show it through titlesFor.",
  },
  {
    file: "app/SalesTax.jsx",
    text: "Rental date",
    why: "The value of a choice. The page shows “{Booking} date” for it.",
  },
  {
    file: "app/figures.js",
    text: "Rental date",
    why: "The value of the same choice.",
  },
  {
    file: "app/files/route.js",
    text: "Customer",
    why: "Kept with a photo sent at checkout, as who sent it. No page shows it.",
  },
];
