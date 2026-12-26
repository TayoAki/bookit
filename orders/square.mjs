// Square in memory, in place of server/square-pay.mjs (imports.mjs): the methods that
// server/stripe.mjs explains, with the marks of app/cards.js. `S` is what it holds. What the
// customer or Square does by itself goes through the functions below, and what Square then tells
// goes through heard() in server/cards.mjs.
export const S = {
  pages: new Map(),
  payments: new Map(),
  refunds: new Map(),
  n: 0,
  // How the business there is connected: "SHOP", or "test-SHOP" with a key to try things with.
  merchant: "SHOP",
  // What becomes of the next thing that is asked for: "lost" (done, and the answer never comes),
  // "never" (neither done nor answered), "no", "later", or for a refund "pending" (it is on its
  // way) or "failed".
  next: "",
  // The ids of Stripe that Square was asked about.
  strange: [],
  // Square answers nothing at all ("quiet"), or lets nobody in ("key").
  shut: "",
};
export const reset = () => {
  for (const map of [S.pages, S.payments, S.refunds]) map.clear();
  Object.assign(S, {
    n: 0,
    merchant: "SHOP",
    next: "",
    strange: [],
    shut: "",
  });
};
const fault = (kind, statusCode, more) =>
    Object.assign(Error("Square: " + kind), {
      square: true,
      kind,
      statusCode,
      ...more,
    }),
  id = (kind) => `sq:${S.merchant}/${kind}${++S.n}`,
  // What every call can meet.
  door = () => {
    if (S.shut === "quiet") throw fault("quiet");
    if (S.shut === "key")
      throw fault("key", 403, { unsent: true, say: "Paste a new key." });
  },
  get = (map, k) => {
    if (!String(k).startsWith("sq:")) S.strange.push(k);
    if (!map.has(k)) throw fault("gone", 404);
    return map.get(k);
  },
  intentOf = ({ id, status, held, taken, created, partial }) => ({
    id,
    status,
    created,
    amount_received: taken,
    ...(status === "requires_capture" && { held, partial }),
  });
export const refundsOf = (pi) =>
  [...S.refunds.values()].filter((r) => r.payment_intent === pi);
// What Square still has of a payment.
export const holds = (pi) =>
  S.payments.get(pi).taken -
  refundsOf(pi)
    .filter((r) => r.status !== "failed")
    .reduce((n, r) => n + r.amount, 0);
// Does it now, unless `next` says otherwise.
function doing(fn) {
  door();
  const { next } = S;
  S.next = "";
  if (next === "never") throw fault("quiet");
  if (next === "no") throw fault("refused", 400);
  if (next === "later")
    throw fault("refused", 400, { later: true, say: "Try again later." });
  const v = fn(next);
  if (next === "lost") throw fault("quiet");
  return v;
}
export const square = {
  name: "Square",
  patience: 900000,
  ready() {},
  async page(w, o, v) {
    const old = [...S.pages.values()].find((p) => p.key === v.key),
      p = old || {
        id: "sq:page" + ++S.n,
        ...v,
        currency: w.data.settings.currency.toLowerCase(),
        state: "open",
      };
    S.pages.set(p.id, p);
    return { id: p.id, url: v.base + "/pay/card#" + p.id, expires_at: v.ends };
  },
  async look(w, k, hold) {
    const p = get(S.pages, k);
    // An attempt without an answer keeps the page as it is.
    if (p.state === "open" && p.ends * 1000 < Date.now()) p.state = "expired";
    return {
      state: p.state === "asking" ? "open" : p.state,
      session: {
        id: k,
        currency: p.currency,
        amount_total: p.took ?? p.amount,
        payment_status: "paid",
        payment_intent: p.payment,
      },
      intent:
        hold && p.state === "complete" && intentOf(S.payments.get(p.payment)),
    };
  },
  async end(w, k) {
    const p = get(S.pages, k);
    if (p.state === "asking") {
      door();
      throw fault("quiet");
    }
    if (p.state === "complete") throw fault("refused", 400);
    p.state = "expired";
  },
  usable: async (w, k) => get(S.pages, k).merchant !== "another",
  async hold(w, pi) {
    door();
    return intentOf(get(S.payments, pi));
  },
  ask: async (w, o, { op, id: ask, pi, amount }) =>
    doing((next) => {
      const v = get(S.payments, pi);
      if (op === "refund") {
        const made = refundsOf(pi).find((r) => r.ask === ask.slice(0, 32));
        if (!made && amount > holds(pi)) throw fault("refused", 400);
        const refund = made || {
          id: id("r"),
          status: ["pending", "failed"].includes(next) ? next : "succeeded",
          amount,
          payment_intent: pi,
          ask: ask.slice(0, 32),
        };
        S.refunds.set(refund.id, refund);
        return { refund: structuredClone(refund) };
      }
      if (v.status !== "requires_capture") throw fault("refused", 400);
      if (op === "release") v.status = "canceled";
      else Object.assign(v, { status: "succeeded", taken: amount });
      return { intent: intentOf(v) };
    }),
  async found(w, { op, id: ask, pi }) {
    door();
    if (op === "refund") {
      const refund = refundsOf(pi).find((r) => r.ask === ask.slice(0, 32));
      return refund && { refund: structuredClone(refund) };
    }
    const intent = intentOf(get(S.payments, pi));
    return ["succeeded", "canceled"].includes(intent.status) && { intent };
  },
};
// The customer pays on the open page, or lets their card be held.
export function finish(k) {
  const p = S.pages.get(k),
    pi = id("p");
  S.payments.set(pi, {
    id: pi,
    status: p.hold ? "requires_capture" : "succeeded",
    held: p.hold ? p.amount : 0,
    taken: p.hold ? 0 : p.amount,
    created: Math.floor(Date.now() / 1000),
  });
  Object.assign(p, { state: "complete", payment: pi });
  return pi;
}
// The rest of what server/square-pay.mjs gives to others, who are not part of this.
const none = async () => {};
export {
  none as pageOf,
  none as begin,
  none as endPage,
  none as attempt,
  none as landed,
  none as bring,
  none as settleUnknown,
  none as byReference,
  none as unended,
  none as endAll,
  none as lookAgain,
};
