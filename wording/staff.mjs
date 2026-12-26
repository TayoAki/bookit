// "staff": The screens of the store and its crew.
// See wording-test.mjs. `most` is how many leftovers there may be, and it only goes down.
export const most = 0;

// What reads differently now for a store that chose no words, and has to: {was, now, why}.
// Write […] for a part that varies, as `node wording-test.mjs staff` does.
const found =
  "The customer of an order is found by typing, not in a list of everybody.";
export const changed = [
  {
    file: "app/page.jsx",
    was: "Customers get no delivery price. […]",
    now: "Customers get no delivery price",
    why: "A row of Needs attention on Overview has a title now, and below it what is wrong.",
  },
  {
    file: "app/page.jsx",
    was: "Certificate for #[…] runs out […], before the rental ends. Add a new one.",
    now: "[…], before the rental ends",
    why: "The same: the title is the order and that its certificate runs out.",
  },
  {
    file: "app/Returns.jsx",
    was: "This piece leaves your stock. The office decides what the customer is charged.",
    now: "Saving the count records what came back; it does not charge the customer.",
    why: "What a crew reads below its count, in the words of its new screen.",
  },
  {
    file: "app/Returns.jsx",
    was: "These pieces leave your stock. The office decides what the customer is charged.",
    now: "Saving the count records what came back; it does not charge the customer.",
    why: "The same for more than one piece.",
  },
  {
    was: "Customer deposit ($)[…]",
    now: "Customer deposit ([…])[…]",
    why: "A field for money has the sign of the store's currency.",
  },
  {
    was: "Delivery can be marked from the day before the rental.",
    now: "Delivery can be marked from […], the day before the rental starts.",
    why: "Names the day.",
  },
  {
    was: "Pickup must be within the rental dates.",
    now: "Pickup can be marked from […], the day before the rental starts.",
    why: "Somebody may only remember to mark it once the order is over.",
  },
  {
    was: "The customer can pay from it any time until the booking is paid.",
    now: "The customer can pay from it any time until the booking is paid. You can also copy the link and send it yourself.",
    why: "The order asks this in a dialog now, which says all of it in one paragraph.",
  },
  {
    was: "Card holds last about […] days and this rental ends […], so a hold placed now may lapse before the return.",
    now: "The customer gets an email with a card page for […]. It is held on their card, and no money moves. Card holds last about […] days and this rental ends […], so a hold placed now may lapse before the return.",
    why: "The same: one paragraph in a dialog.",
  },
  {
    was: "Return outstanding equipment first.",
    now: "[…]: this order needs […], and you have […] here. Still out: […]. Count that back in first.",
    why: "Says which item, how many and which order has them.",
  },
  {
    was: "You refunded […], so that much is open again. Relay does not remind the customer of it. If they do not owe it, lower the price with Edit order.",
    now: "You refunded […], so that much is open again. Relay does not remind the customer of it.",
    why: "A button beside it takes the amount off the price, also on an order that is out.",
  },
  {
    file: "app/page.jsx",
    was: "Customer[…]",
    now: "Customer",
    why: found,
  },
  {
    file: "app/page.jsx",
    was: "Select customer",
    now: "Choose a customer from the list, or add a new one.",
    why: found,
  },
  {
    file: "app/page.jsx",
    was: "[…]New customer",
    now: "New customer",
    why: "The button in the head of the office has a drawn plus instead of a written one.",
  },
  {
    file: "app/page.jsx",
    was: "Export customers",
    now: "Export",
    why: "The button stands in the head of the list, and screen readers still hear the whole.",
  },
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
    now: "[…] is for dates […].",
    why: "“Event period” is not said, and the dates are.",
  },
  {
    was: "This customer already used the code.",
    now: "This customer already used […]. It works once for each.",
    why: "It says which code, and why once is all.",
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
  {
    file: "app/Run.jsx",
    was: "Arrive by the time shown to be ready for every customer, using the setup and travel times in Settings.",
    now: "Arrive by […]",
    why: "The board says it at each stop, with the time (app/board.js).",
  },
];

// Usual words that stay for every store: {file, text, why}, without `text` for a whole file.
export const allowed = [
  {
    file: "app/SignIn.jsx",
    text: /^(Your rental company|Made for party and event rentals)$/,
    why: "What Relay is for, before there is a store.",
  },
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
    file: "app/pages.js",
    text: "Customers",
    why: "The name of the page in code and in its address. The menu, the heading and the phone's bar show it through titlesFor.",
  },
  {
    file: "app/Office.jsx",
    text: "Customers",
    why: "The same name, beside the page that opens with it.",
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
