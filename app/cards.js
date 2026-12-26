// The two companies that take a store's cards. The only file that knows their marks on the ids of
// an order and the keys in a store's `prefs`:
//   ready    Stripe takes this store's cards. An older release goes by it alone, and would send
//            the money of a store with Square to Relay's own account at Stripe if it were true.
//   account  the store's account at Stripe; never removed
//   cards    what the owner chose: "stripe", "square" or "none"
//   square   {well: Square could take cards, on: and it is the one that does}
//
// What is Square's begins with "sq:", and "sq:test-" where no real money moved. The rest is
// Stripe's: it was there first.
//   sq:<id of square_pages>            a card page
//   sq:<business there>/<id there>     a payment, a hold or a refund
const names = { stripe: "Stripe", square: "Square" };
export const cardsOf = (id) =>
  String(id || "").startsWith("sq:") ? "square" : "stripe";
export const isTest = (id) => String(id || "").startsWith("sq:test-");
// The name for what happened already goes by the id of that thing, the name for what happens next
// by who takes the cards now.
export const cardsBy = (id) => names[cardsOf(id)];
export const cardName = (by) => names[by] || names.stripe;
// How a payment by card stands on the order (`method` of its row in o.payments).
export const methodOf = (pi) => (isTest(pi) ? "Square test" : cardsBy(pi));
export const byCard = (p) =>
  ["Stripe", "Square", "Square test"].includes(p.method);

// Who takes this store's cards now: "stripe", "square" or "".
export const cardsNow = (prefs) =>
  prefs?.ready ? "stripe" : prefs?.square?.on ? "square" : "";
// What a page is told of it. Nothing for Stripe: that is what a page expects.
export const cardsFor = (prefs) =>
  cardsNow(prefs) === "square" ? { by: "square" } : {};
// What the owner chose, "" if nothing yet. A store from before there was a choice has only `ready`.
export const cardsChosen = (prefs) =>
  prefs?.ready ? "stripe" : prefs?.cards || "";
// Square was chosen and cannot take cards at the moment: a fault, not a decision.
export const cardsBroken = (prefs) =>
  !cardsNow(prefs) && prefs?.cards === "square";
// The only place that writes them. `choice` comes from an owner's press alone ("" forgets it);
// `square` and `stripe` say whether that company could take cards. So a fault turns cards off
// and leaves the choice, and they come back by themselves. Without a choice the first company
// that can is taken.
export function setCards(
  prefs,
  { choice = cardsChosen(prefs), square, stripe = !!prefs.ready } = {},
) {
  if (square !== undefined) prefs.square = { on: false, well: square };
  const well = !!prefs.square?.well;
  choice ||= stripe ? "stripe" : well ? "square" : "";
  if (choice) prefs.cards = choice;
  else delete prefs.cards;
  prefs.ready = choice === "stripe" && !!stripe;
  if (prefs.square) prefs.square.on = choice === "square" && well;
}
