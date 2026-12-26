// "mail": What Relay writes and sends: emails, texts, documents, payment texts and errors.
// See wording-test.mjs. `most` is how many leftovers there may be, and it only goes down.
export const most = 0;

// What reads differently now for a store that chose no words, and has to: {was, now, why}.
// Write […] for a part that varies, as `node wording-test.mjs mail` does.
const rents = "Nobody rents an event: “rent” is the word of some stores only.",
  comesBack =
    "An event or a party does not come back, what was handed out does.",
  oneOrMany =
    "“it” and “is” fit equipment but not items: what a store offers can be one or many.";
const pricedThen =
  "An order keeps the prices it was booked with, and whoever edits it chooses.";
const dated = "A date is written with the month as a word everywhere.";
const twoNow = "The company that takes the card can be Square now.";
// Lines of emails that are new or say more now.
export const added = [
  {
    line: "Booking deposit due now: USD […]",
    why: "Also the reminder to finish a booking says what is due later.",
  },
  {
    line: "hold.[…]",
    why: "The email that asks for a deposit on a card is one of its own: it is no payment.",
  },
  {
    line: "extended.[…]",
    why: "A new email, for another end of an order that is out.",
  },
  {
    line: "charge.[…]",
    why: "A new email, for a charge on an order that is out or back.",
  },
  {
    line: "released.[…]",
    why: "A new email, for a deposit on a card that the store lets go of.",
  },
  {
    line: "undone.[…]",
    why: "A new email, for a hand-over that was marked by mistake.",
  },
  {
    line: "Total: USD […]",
    why: "An email about a booking says what it comes to.",
  },
  ...["requested", "reserved", "paid"].map((kind) => ({
    line: kind + ".hint: […]",
    why: "Which of these goes out when somebody pays right away.",
  })),
];
const together =
  "Whoever pays right away gets one email about it, and the Emails page says which.";
export const changed = [
  {
    was: "The customer accepted the quote for booking #[…], but Relay could not create a Stripe payment link. Create one from the order's Stripe payments panel.",
    now: "The customer accepted the quote for booking #[…], but Relay could not create a payment link. Create one under Payment on the order.",
    why:
      "The order is a page now, and what is done with a card stands in its card “Payment”. " +
      twoNow,
  },
  {
    was: "When a customer books in your store",
    now: "When a customer books in your store and does not pay by card right away",
    why: together,
  },
  {
    was: "When a booking is confirmed, or changed after that",
    now: "When a booking is confirmed, by you or by a payment, or changed after that",
    why: together,
  },
  {
    was: "When a payment comes in",
    now: "When a payment comes in, unless Booking confirmed already says so",
    why: together,
  },
  {
    was: "Left to pay: USD […]\n\nBooking #",
    now: "Left to pay: USD […]\n\nPay by card: https://relay.example/#preview\n\nBooking #",
    why: "The preview of “Booking confirmed” has the button that the email has.",
  },
  // When a booking is, inside a sentence for the owners.
  ...[
    "The […] for booking #[…] ([…] – […]) was […]: […]. The booking is now reserved. Relay is emailing the customer a payment link. The booking could not be reserved: […] […] Open the order in Relay for details.",
    "The […] for booking #[…] ([…] – […]) was […]: […]. The booking is now reserved. Relay is emailing the customer a payment link. The booking could not be reserved: […] Open the order in Relay for details.",
    "The […] for booking #[…] ([…] – […]) was […]: […]. The booking is now reserved. Relay is emailing the customer a payment link. […] Open the order in Relay for details.",
    "The […] for booking #[…] ([…] – […]) was […]: […]. The booking is now reserved. Relay is emailing the customer a payment link. Open the order in Relay for details.",
    "The […] for booking #[…] ([…] – […]) was […]. The booking is now reserved. Relay is emailing the customer a payment link. The booking could not be reserved: […] […] Open the order in Relay for details.",
    "The […] for booking #[…] ([…] – […]) was […]. The booking is now reserved. Relay is emailing the customer a payment link. The booking could not be reserved: […] Open the order in Relay for details.",
    "The […] for booking #[…] ([…] – […]) was […]. The booking is now reserved. Relay is emailing the customer a payment link. […] Open the order in Relay for details.",
    "The […] for booking #[…] ([…] – […]) was […]. The booking is now reserved. Relay is emailing the customer a payment link. Open the order in Relay for details.",
    "The customer paid […] for booking #[…] ([…] – […]), but Relay could not reserve it: […] Open the order to confirm it or refund the payment.",
  ].map((was) => ({ was, now: was.replace("[…] – […]", "[…]"), why: dated })),
  {
    was: "Stripe released the […] security-deposit hold for booking #[…] ([…] – […]). The customer's card is no longer held. Authorize the deposit again from the order if you still need it.",
    now: "[…] released the […] security-deposit hold for booking #[…] ([…]). The customer's card is no longer held. Authorize the deposit again from the order if you still need it.",
    why: dated + " " + twoNow,
  },
  {
    was: "Stripe has not finished this refund yet. It counts on the order already. Relay emails the customer when it goes through, and you if it fails.",
    now: "[…] has not finished this refund yet. It counts on the order already. Relay emails the customer when it goes through, and you if it fails.",
    why: twoNow,
  },
  {
    was: "We have refunded you. Card refunds usually take a few business days to arrive.",
    now: "We have refunded you.",
    why: "Not every refund goes to a card. The email of a card refund says it below, with the card.",
  },
  {
    was: "2030-01-12 10:00 to 2030-01-13 16:00",
    now: "Sat, Jan 12, 2030, 10:00 AM to Sun, Jan 13, 2030, 4:00 PM",
    why: dated,
  },
  {
    was: "days from 2030-01-07.",
    now: "days from Jan 7, 2030.",
    why: dated,
  },
  {
    was: "Prices, tax or discounts changed since the customer was sent this quote. It says […] and would now be […]. Edit and save the draft, then confirm it.",
    now: "Prices, tax or discounts changed since the customer was sent this quote. It says […] and would now be […]. Press “Edit order” to choose which of the two it gets, and reserve it there.",
    why: pricedThen,
  },
  {
    was: "Prices changed after the quote was sent. The customer accepted a total of […] and a deposit of […]; reserving now would make them […] and […]. Save the draft and send an updated quote.",
    now: "Prices changed after the quote was sent. The customer accepted a total of […] and a deposit of […]; reserving now would make them […] and […]. Press “Edit order” and “Use today’s prices”, save the draft and send the quote.",
    why: pricedThen,
  },
  { was: "See what we rent", now: "See our equipment", why: rents },
  {
    was: "You get this because you rented from us, asked us about a rental or signed up for our emails.",
    now: "You get this because you booked with us, asked us about a rental or signed up for our emails.",
    why: rents,
  },
  {
    was: "Last year you rented from {store_name}.",
    now: "Last year you booked with {store_name}.",
    why: rents,
  },
  {
    was: "Last year you rented from {store_name}. If you are planning it again, now is a good time to book: {next_event} is still open for the items below.",
    now: "Last year you booked with {store_name}. If you are planning it again, now is a good time to book: {next_event} is still open for the items below.",
    why: rents,
  },
  {
    was: "Last year you rented from Bright Tents.",
    now: "Last year you booked with Bright Tents.",
    why: rents,
  },
  {
    was: "people who signed up, people who rented in the last two years, and people who asked for a quote in the last six months",
    now: "people who signed up, people who booked in the last two years, and people who asked for a quote in the last six months",
    why: rents,
  },
  {
    was: "Past customers who signed up, who rented […], with no booking for […] month",
    now: "Past customers who signed up, who booked […], with no booking for […] month",
    why: rents,
  },
  {
    was: "Past customers who signed up, who rented […], with no booking for […] months",
    now: "Past customers who signed up, who booked […], with no booking for […] months",
    why: rents,
  },
  {
    was: "Past customers who signed up, who rented […]",
    now: "Past customers who signed up, who booked […]",
    why: rents,
  },
  {
    was: "What you chose under Who rented is not in your store any more. Choose again.",
    now: "What you chose under Who booked is not in your store any more. Choose again.",
    why: rents,
  },
  {
    was: "Your rental was due back on […]. Please bring it back today, or reply to tell us when you can.",
    now: "Your return was due on […]. Please bring everything back today, or reply to tell us when you can.",
    why: comesBack,
  },
  {
    was: "Your rental was due back on {end}. Please bring it back today, or reply to tell us when you can.",
    now: "Your return was due on {end}. Please bring everything back today, or reply to tell us when you can.",
    why: comesBack,
  },
  {
    was: "The rental came back first.",
    now: "The equipment came back first.",
    why: comesBack,
  },
  {
    was: "The customer already had the rental.",
    now: "The customer already had the equipment.",
    why: comesBack,
  },
  { was: "collect the rental", now: "collect the equipment", why: comesBack },
  {
    was: "Every rental here is delivered. Enter a delivery address.",
    now: "Every booking here is delivered. Enter a delivery address.",
    why: "An event is not delivered.",
  },
  {
    was: "Choose a positive rental period up to 365 days.",
    now: "Choose valid dates, 365 days at most.",
    why: "A period of days is not an event or a party.",
  },
  {
    was: "Check the minimum rental period and advance booking window.",
    now: "Check the minimum number of days and the advance booking window.",
    why: "A period of days is not an event or a party.",
  },
  {
    was: "Rental period: ",
    now: "Dates: ",
    why: "A period of days is not an event or a party.",
  },
  {
    was: "Rental period: […] to […]",
    now: "Dates: […] to […]",
    why: "A period of days is not an event or a party.",
  },
  {
    was: "Test rental",
    now: "Test booking",
    why: "The order of the owner's test of the store, which is deleted again. Nobody reads it.",
  },
  {
    was: "The customer rents: […]. The equipment stays the property of the store.",
    now: "The customer agrees to rent: […]. The store stays the owner of the equipment.",
    why: "No word for “rents”, and “stays” does not fit more than one.",
  },
  {
    was: "The customer rents: {items}. The equipment stays the property of the store.",
    now: "The customer agrees to rent: {items}. The store stays the owner of the equipment.",
    why: "No word for “rents”, and “stays” does not fit more than one.",
  },
  {
    was: "The rental starts on […] and ends on […]. The customer checks the equipment at pickup and tells the store about any problem before using it.",
    now: "The booking starts on […] and ends on […]. The customer checks the equipment at pickup and tells the store about any problem before the first use.",
    why: "An event does not start at pickup. " + oneOrMany,
  },
  {
    was: "The rental starts on {pickup} and ends on {return}. The customer checks the equipment at pickup and tells the store about any problem before using it.",
    now: "The booking starts on {pickup} and ends on {return}. The customer checks the equipment at pickup and tells the store about any problem before the first use.",
    why: "An event does not start at pickup. " + oneOrMany,
  },
  {
    was: "Equipment returned late is charged at",
    now: "Anything returned late is charged at",
    why: oneOrMany,
  },
  {
    was: "Equipment returned late is charged at [late fee] for each day or part of a day.",
    now: "Anything returned late is charged at [late fee] for each day or part of a day.",
    why: oneOrMany,
  },
  {
    was: "use the equipment only for its intended purpose",
    now: "use the equipment only for the intended purpose",
    why: oneOrMany,
  },
  {
    was: "use the equipment only for its intended purpose and follow the store's instructions;",
    now: "use the equipment only for the intended purpose and follow the store's instructions;",
    why: oneOrMany,
  },
  {
    was: "keep it secure and protected",
    now: "keep everything secure and protected",
    why: oneOrMany,
  },
  {
    was: "not lend it, rent it out, alter it or repair it without",
    now: "not lend, rent out, alter or repair anything without",
    why: oneOrMany,
  },
  {
    was: "not lend it, rent it out, alter it or repair it without the store's written agreement;",
    now: "not lend, rent out, alter or repair anything without the store's written agreement;",
    why: oneOrMany,
  },
  {
    was: "return it clean, complete",
    now: "return everything clean, complete",
    why: oneOrMany,
  },
  {
    was: "if it cannot be repaired, its replacement value.",
    now: "if repair is not possible, the replacement value.",
    why: oneOrMany,
  },
  {
    was: "The customer is responsible for loss of or damage to the equipment from pickup until return, and pays the reasonable cost of repair or, if it cannot be repaired, its replacement value.",
    now: "The customer is responsible for loss of or damage to the equipment from pickup until return, and pays the reasonable cost of repair or, if repair is not possible, the replacement value.",
    why: oneOrMany,
  },
  {
    was: "accidental damage to the rented equipment up to",
    now: "accidental damage to the equipment up to",
    why: rents,
  },
  {
    was: "For a fee of [waiver fee], the store will not charge the customer for accidental damage to the rented equipment up to [limit], after the first [amount the customer pays].",
    now: "For a fee of [waiver fee], the store will not charge the customer for accidental damage to the equipment up to [limit], after the first [amount the customer pays].",
    why: rents,
  },
  {
    was: "Rental agreements are not set up on this server.",
    now: "Signing is not set up on this server.",
    file: "server/sign.mjs",
    why: "server/sign.mjs does not know the store. server/agreements.mjs, which does, says it first and in the store's words.",
  },
  {
    was: 'inline; filename="rental-agreement-[…].pdf"',
    now: 'inline; filename="[…]"',
    why: "Only the code changed: the file has the same name as before, and the store's word where it chose one.",
  },
  {
    was: "Stripe could not refund […] for booking #[…]. The customer has not been refunded; the amount is back on the order and can be refunded again.",
    now: "[…] could not refund […] for booking #[…]. The customer has not been refunded; the amount is back on the order and can be refunded again. Until that is settled the order stands under “Needs attention” on Overview.",
    why:
      "A card refund that failed is listed on Overview until it is settled, and the email says where to look. " +
      twoNow,
  },
];

// Usual words that stay for every store: {file, text, why}, without `text` for a whole file.
const letOut = {
  text: "not lend, rent out, alter or repair anything without the store's written agreement;",
  why: "“rent out” is what a customer may not do with it: let somebody else have it for money.",
};
export const allowed = [
  { file: "app/contract.js", ...letOut },
  {
    file: "agreement with the ready-made contract rental",
    text: "• " + letOut.text,
    why: letOut.why,
  },
  {
    file: "server/contacts.mjs",
    text: "Customer account",
    why: "Kept with a yes to offers as where it came from. It is a record, not a label.",
  },
  {
    file: "app/hooks/route.js",
    text: "Rental payments",
    why: "The name of the webhook in the operator's list of failed deliveries.",
  },
  {
    file: "app/api/route.js",
    text: /^Removed customer \[…\]$/,
    why: "The name kept in the books for somebody who was anonymized. Older ones have it already, so it stays one name for good.",
  },
  {
    file: "server/agreements.mjs",
    text: /^Rental agreements (on|off)$/,
    why: "The activity log, which keeps one name for a thing for good.",
  },
  {
    file: "server/contacts.mjs",
    text: "Customer",
    why: "A value the Emails page asks for (app/Emails.jsx), which says it in the store's words.",
  },
  {
    file: "server/books.mjs",
    text: /^Relay customer (\(Relay )?\[…\]\)?$/,
    why: "Somebody without a name, in QuickBooks. Relay looks for them there by this name again.",
  },
  {
    file: "QuickBooks products",
    text: "rental:",
    why: "The name of the entry in the code, printed by wording/render.mjs. The product itself has the store's word.",
  },
];
