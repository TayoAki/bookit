// Stripe in memory, for store.mjs. `S` is what it holds. What the customer or Stripe does by
// itself goes through the functions below, which return the event that Stripe sends.
export const S = {
  sessions: new Map(),
  intents: new Map(),
  refunds: new Map(),
  n: 0,
  events: 0,
  // What becomes of the next refund, if it does not succeed.
  next: "",
  // The ids of Square that Stripe was asked about.
  strange: [],
};
const id = (kind) => kind + "_" + ++S.n;
class StripeError extends Error {
  constructor(message, code) {
    super(message);
    this.statusCode = code;
  }
}
const known = (k) => {
    if (String(k).startsWith("sq:")) S.strange.push(k);
    return k;
  },
  get = (map, k) => {
    known(k);
    if (!map.has(k)) throw new StripeError("No such " + k, 404);
    return structuredClone(map.get(k));
  },
  // What is `wanted` of it now, changed by `more`.
  turn = (map, k, wanted, more) => {
    const v = map.get(known(k));
    if (v.status !== wanted) throw new StripeError("It is " + v.status, 400);
    return structuredClone(Object.assign(v, more));
  },
  refundsOf = (pi) =>
    [...S.refunds.values()].filter((r) => r.payment_intent === pi);
// What Stripe still has of a payment.
export const holds = (pi) =>
  S.intents.get(pi).amount_received -
  refundsOf(pi)
    .filter((r) => r.status !== "failed")
    .reduce((n, r) => n + r.amount, 0);
export default class Stripe {
  static errors = { StripeError };
  webhooks = { constructEvent: (text) => JSON.parse(text) };
  accounts = {
    retrieve: async (id) => ({
      id,
      charges_enabled: true,
      payouts_enabled: true,
    }),
  };
  checkout = {
    sessions: {
      create: async (b) => {
        const { currency, unit_amount } = b.line_items[0].price_data,
          v = {
            id: id("cs"),
            url: "https://stripe.example/" + S.n,
            status: "open",
            payment_status: "unpaid",
            payment_intent: null,
            currency,
            amount_total: unit_amount,
            expires_at: b.expires_at,
            metadata: b.metadata,
            hold: b.payment_intent_data.capture_method === "manual",
          };
        S.sessions.set(v.id, v);
        return structuredClone(v);
      },
      retrieve: async (k) => get(S.sessions, k),
      expire: async (k) => turn(S.sessions, k, "open", { status: "expired" }),
    },
  };
  paymentIntents = {
    retrieve: async (k) => get(S.intents, k),
    cancel: async (k) =>
      turn(S.intents, k, "requires_capture", { status: "canceled" }),
    capture: async (k, { amount_to_capture }) =>
      turn(S.intents, k, "requires_capture", {
        status: "succeeded",
        amount_received: amount_to_capture,
      }),
  };
  refunds = {
    create: async ({ amount, payment_intent, metadata }) => {
      if (amount > holds(known(payment_intent)))
        throw new StripeError("Refund is more than was paid", 400);
      const v = {
        id: id("re"),
        status: S.next || "succeeded",
        amount,
        payment_intent,
        metadata,
      };
      S.next = "";
      S.refunds.set(v.id, v);
      return structuredClone(v);
    },
    list: async (b) => ({
      data: structuredClone(refundsOf(known(b.payment_intent))),
    }),
  };
}
const event = (type, object) => ({
  id: "evt_" + ++S.events,
  type,
  account: "acct_1",
  data: { object: structuredClone(object) },
});
// The customer pays on the open page, or lets their card be held.
export function finish(k) {
  const v = S.sessions.get(k),
    pi = {
      id: id("pi"),
      amount: v.amount_total,
      amount_received: v.hold ? 0 : v.amount_total,
      created: Math.floor(Date.now() / 1000),
      status: v.hold ? "requires_capture" : "succeeded",
      metadata: v.metadata,
    };
  S.intents.set(pi.id, pi);
  Object.assign(v, {
    status: "complete",
    payment_status: v.hold ? "unpaid" : "paid",
    payment_intent: pi.id,
  });
  return event("checkout.session.completed", v);
}
export function expire(k) {
  const v = S.sessions.get(k);
  v.status = "expired";
  return event("checkout.session.expired", v);
}
export function failRefund(k) {
  const v = S.refunds.get(k);
  v.status = "failed";
  return event("refund.failed", v);
}
