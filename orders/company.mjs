// Stripe or Square, whichever has a card page, a payment or a refund (the mark of app/cards.js), for
// the random lives of orders-test.mjs: what the customer or that company does by itself, and how
// Relay hears of it. Stripe sends an event. A page of Square is Relay's own, so Relay looks at it
// (bring() in server/square-pay.mjs), and only news of refunds and holds comes from outside.
import { cardsBy, cardsOf } from "../app/cards.js";
import { brings, data, db, hears, tells } from "./store.mjs";
import * as square from "./square.mjs";
const { lateMoney, pageLost } = await import("../server/cards.mjs");
import * as stripe from "./stripe.mjs";

const both = { stripe, square },
  of = (id) => both[cardsOf(id)],
  bySquare = (id) => cardsOf(id) === "square",
  news = (order, refund) =>
    hears({
      order,
      refund: { ...refund },
      ask: refund.ask,
      action: "Refund " + refund.status,
    });
export { bySquare };
export const named = cardsBy;
// What becomes of the next refund that is asked for: a status, or what orders/square.mjs lists.
export const next = (pi, what) => (of(pi).S.next = what);
export function finish({ id, checkout }) {
  if (!bySquare(checkout.id)) return tells(stripe.finish(checkout.id));
  // Nobody can pay on a page whose time is over.
  if (square.S.pages.get(checkout.id).ends * 1000 > Date.now())
    square.finish(checkout.id);
  return brings(id);
}
export function expire({ id, checkout }) {
  if (!bySquare(checkout.id)) return tells(stripe.expire(checkout.id));
  square.S.pages.get(checkout.id).state = "expired";
  return brings(id);
}
export function failRefund(id, refund) {
  if (!bySquare(refund)) return tells(stripe.failRefund(refund));
  const r = square.S.refunds.get(refund);
  r.status = "failed";
  return news(id, r);
}
// Square finished a refund that was on its way.
export function arrives(id, refund) {
  const r = square.S.refunds.get(refund);
  r.status = "succeeded";
  return news(id, r);
}
const made = ({ pi, ask }) => square.refundsOf(pi).find((r) => r.ask === ask);
// A note about a refund that Relay gave up on, and Square made it, or still can: it gives no more
// back than it has. If the store gave the same money back in cash meanwhile, it really is gone
// twice, and the order says so: that is a loss which none of the rules here is about.
export const dark = (o) =>
  o.undone?.find(
    (v) =>
      v.ask &&
      o.paid >= v.amount &&
      (made(v) || square.holds(v.pi) >= v.amount),
  );
export function comesToLight(id, { pi, amount, ask }) {
  const r = made({ pi, ask }) || {
    id: "sq:SHOP/late" + ++square.S.n,
    status: "succeeded",
    amount,
    payment_intent: pi,
    ask,
  };
  square.S.refunds.set(r.id, r);
  return news(id, r);
}
// Square lets nobody look any more while a try to pay on the page has no answer: it comes off.
export const lost = ({ id, checkout: { id: page, amount, hold } }) =>
  pageLost({ space: db.w.id, order: id, page, amount, hold, why: "access" });
// It was paid after all. A hold is let go, as nobody asks for it any more.
export async function late({ id, checkout: { id: page, amount, hold } }) {
  const pi = square.finish(page);
  if (hold) square.S.payments.get(pi).status = "canceled";
  else await lateMoney({ space: db.w.id, order: id, page, pi, amount });
  return { status: 200 };
}
export function lapses(id, pi) {
  Object.assign(square.S.payments.get(pi), { status: "canceled", held: 0 });
  return hears({
    order: id,
    hold: { id: pi, status: "canceled" },
    action: "Deposit hold ended",
  });
}

const rowsOf = () => data().orders.flatMap((o) => o.payments),
  // The refunds of Square that no order has yet.
  unheard = (pi) => {
    const known = new Set(rowsOf().map((p) => p.refund));
    return square
      .refundsOf(pi)
      .filter((r) => r.status !== "failed" && !known.has(r.id));
  };
// What the company still has of a payment, as far as anybody told Relay.
export const holds = (pi) =>
  of(pi).holds(pi) +
  (bySquare(pi) ? unheard(pi).reduce((n, r) => n + r.amount, 0) : 0);

// What holds with two companies, whatever happens. `say` as in rules.mjs.
export function apart(say) {
  const { orders } = data(),
    rows = rowsOf();
  for (const { S } of [stripe, square])
    for (const id of S.strange.splice(0))
      say("company", `${id} was asked of the other company`);
  for (const p of rows)
    // Written out here, as the app's own names are what this is about.
    if (p.pi && p.method !== (p.pi.startsWith("sq:") ? "Square" : "Stripe"))
      say("company", `a payment ${p.pi} says ${p.method}`);
  // Nothing moves at Square that no order knows of, or at least waits for.
  for (const pi of square.S.payments.keys())
    for (const r of unheard(pi))
      if (
        !orders.some(
          (o) =>
            o.awaiting?.id.startsWith(r.ask) ||
            o.undone?.some((v) => v.ask === r.ask),
        )
      )
        say("company", "Square made a refund that no order waits for");
  for (const p of square.S.pages.values())
    if (
      p.payment &&
      !rows.some((v) => v.pi === p.payment) &&
      !orders.some(
        (o) =>
          o.authorization === p.payment ||
          o.checkout?.id === p.id ||
          o.undone?.some((v) => v.pi === p.id),
      ) &&
      square.S.payments.get(p.payment).status !== "canceled"
    )
      say("company", "Square took money that no order knows of");
  // An answer that is on the order needs nobody to look for it.
  for (const o of orders) {
    const open = new Set();
    for (const v of o.undone || [])
      if (v.op === "look") open.add(v.pi);
      else if (v.op === "settled") open.delete(v.pi);
    for (const p of square.S.pages.values())
      if (p.payment && open.has(p.id) && rows.some((v) => v.pi === p.payment))
        say("company", "a note asks to look for a payment that is there");
  }
  if (db.w.prefs.ready && db.w.prefs.square?.on)
    say("company", "both take the cards of this store");
}
