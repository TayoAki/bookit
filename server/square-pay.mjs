// Card payments at Square, with the methods that stripe.mjs explains, on pages of Relay's own
// (the table square_pages, server/card-page.mjs and app/pay/card).
import { need } from "./db.mjs";

const notYet = () => need(false, "Square is not set up on this server.", 503);
export const square = {
  name: "Square",
  // Its lists can be some minutes behind.
  patience: 900000,
  ready: () => {},
  page: async (w, o, v) => notYet(w, o, v),
  look: async (w, id, hold) => notYet(w, id, hold),
  end: async (w, id) => notYet(w, id),
  usable: async (w, id) => notYet(w, id),
  hold: async (w, pi) => notYet(w, pi),
  ask: async (w, o, asked) => notYet(w, o, asked),
  found: async (w, asked) => notYet(w, asked),
};
// The row of a card page, or nothing.
export async function pageOf(id) {
  return void id;
}
// One press of Pay takes the page for itself. Gives the row, or nothing if somebody else has it.
export async function begin(c, id) {
  return void [c, id];
}
// Sends the payment: {state, error}.
export async function attempt(row, token, signal) {
  return notYet(row, token, signal);
}
// The one door for a payment of a page, whoever hears of it: the press, Square's list or its news.
export async function landed(row, payment) {
  return notYet(row, payment);
}
// Puts what became of a page on its order.
export async function bring(row) {
  return notYet(row);
}
// Finds out what became of a try to pay that had no answer.
export async function settleUnknown(id, signal) {
  return notYet(id, signal);
}
// The payments of a page as Square's list has them, the oldest first.
export async function byReference(row, signal) {
  return notYet(row, signal);
}
// The pages of a store of which nobody knows yet whether the order has the money.
export async function unended(c, space) {
  return void [c, space] || [];
}
// Nobody can pay on any page of this store any more.
export async function endAll(c, space) {
  return void [c, space];
}
// Looks once more for payments on pages of the last day that ended without certainty.
export async function lookAgain(space, signal) {
  return void [space, signal];
}
