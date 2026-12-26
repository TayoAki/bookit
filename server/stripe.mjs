// Card payments at Stripe, on the store's own account there. The rules about orders and money are
// in cards.mjs. It asks one of two companies, which have the same methods: `stripe` here and
// `square` in square-pay.mjs. Neither of them writes to an order, and neither locks a store.
//
//   name, patience       `patience`: after how many ms without a trace a request counts as not done
//   ready()              refuses if this server is not set up for it
//   page(w, o, v)        a page to pay on, {id, url, expires_at}; the same v.key gives the same page.
//                        v: {name, amount, hold, ends, key, page, base}, see openPage() in cards.mjs
//   look(w, id, hold)    {state, session, intent}: `state` is open, complete or expired, and
//                        `intent` comes with a hold that is complete
//   end(w, id)           nobody can pay on that page any more; a clear no if somebody did
//   usable(w, id)        whether an open page still fits how the store is connected
//   trying(id)           "unknown" while nobody knows how the last press of Pay there ended, and
//                        "known" if that was only found out now
//   hold(w, pi)          {id, status, amount_received, created}; Square also gives `held`, the cents
//                        that are still held, and `partial`, false if a part cannot be kept
//   ask(w, o, asked)     does what mark() in cards.mjs wrote down, {refund} or {intent}
//   found(w, asked)      what became of that, or nothing without a trace
//
// The `statusCode` of an error says what is known: 403 and 404, no access; any other from 400 to
// 499, a clear no; 409, 429 or none, nobody knows. `say` is a sentence for the owner, `unsent`
// that nothing was sent this time, and `later` that it only has to wait.
import Stripe from "stripe";
import { local, need } from "./db.mjs";
import { letter } from "./hooks.mjs";

export const stripeReady = () =>
  !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
export function gateway() {
  const key = process.env.STRIPE_SECRET_KEY;
  need(
    stripeReady(),
    "Configure Stripe Connect and the webhook secret first.",
    503,
  );
  return new Stripe(key, {
    timeout: 5500,
    maxNetworkRetries: 1,
    ...(local() && key === "sk_test_relay_fixture"
      ? { host: "127.0.0.1", port: 3190, protocol: "http" }
      : {}),
  });
}
// Without an account a call would be for Relay itself: the money would go there.
function connected(w) {
  if (!w.prefs.account)
    throw Object.assign(Error("This store has no Stripe account"), {
      statusCode: 403,
    });
  return { stripeAccount: w.prefs.account };
}
export const stripe = {
  name: "Stripe",
  patience: 300000,
  ready: () => void gateway(),
  async page(w, o, { name, amount, hold, ends, key, page, base }) {
    const back = base + page + "?store=" + w.slug,
      metadata = { business: w.id, order: String(o.id) };
    return gateway().checkout.sessions.create(
      {
        mode: "payment",
        allowed_payment_method_types: ["card"],
        metadata,
        payment_intent_data: {
          metadata,
          capture_method: hold ? "manual" : "automatic",
        },
        expires_at: ends,
        // The tab it was opened in can have another booking of theirs open.
        success_url: `${back}&card=${hold ? "held" : "received"}&booking=${o.id}`,
        cancel_url: `${back}&card=canceled&booking=${o.id}`,
        line_items: [
          {
            price_data: {
              currency: (w.data.settings.currency || "USD").toLowerCase(),
              unit_amount: amount,
              product_data: { name },
            },
            quantity: 1,
          },
        ],
      },
      { ...connected(w), idempotencyKey: key },
    );
  },
  async look(w, id, hold) {
    const api = gateway(),
      session = await api.checkout.sessions.retrieve(id, {}, connected(w)),
      state = session.status;
    return {
      state,
      session,
      intent:
        hold &&
        state === "complete" &&
        (await api.paymentIntents.retrieve(
          session.payment_intent,
          {},
          connected(w),
        )),
    };
  },
  end: async (w, id) =>
    gateway().checkout.sessions.expire(id, {}, connected(w)),
  usable: async () => true,
  // Stripe keeps them on its own page until it knows.
  trying: async () => "",
  hold: async (w, pi) =>
    gateway().paymentIntents.retrieve(pi, {}, connected(w)),
  // Stripe does the same `id` only once.
  async ask(w, o, { op, id, pi, amount }) {
    const api = gateway(),
      opts = { ...connected(w), idempotencyKey: id };
    if (op === "refund") {
      const refund = await api.refunds.create(
        {
          payment_intent: pi,
          amount,
          metadata: { business: w.id, order: String(o.id), ask: id },
        },
        opts,
      );
      if (!refund.id) throw Error("Unreadable answer");
      return { refund };
    }
    if (op === "release") {
      await api.paymentIntents.cancel(pi, {}, opts);
      return { intent: { id: pi, status: "canceled" } };
    }
    const { status } = await api.paymentIntents.capture(
      pi,
      { amount_to_capture: amount },
      opts,
    );
    if (status !== "succeeded") throw Error("Capture is " + status);
    return { intent: { id: pi, status, amount_received: amount } };
  },
  async found(w, { op, id, pi }) {
    const api = gateway();
    if (op === "refund") {
      const { data } = await api.refunds.list(
          { payment_intent: pi, limit: 100 },
          connected(w),
        ),
        refund = data.find((r) => r.metadata?.ask === id);
      return refund && { refund };
    }
    const intent = await api.paymentIntents.retrieve(pi, {}, connected(w));
    return ["succeeded", "canceled"].includes(intent.status) && { intent };
  },
};
// The event that Stripe sent, or an error if it was somebody else.
export const verified = async (req) =>
  gateway().webhooks.constructEvent(
    await letter(req),
    req.headers.get("stripe-signature"),
    process.env.STRIPE_WEBHOOK_SECRET,
  );
// Whether a store's account may take cards and gets its money.
export async function accountReady(account) {
  const v = await gateway().accounts.retrieve(account);
  return !!(v.charges_enabled && v.payouts_enabled);
}
