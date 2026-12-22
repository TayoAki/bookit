import { valid } from "./commercial.mjs";
import Stripe from "stripe";
import {
  need,
  one,
  tx,
  session,
  guard,
  failure,
  audit,
  mail,
  local,
  hash,
} from "./db.mjs";
import { notice, notifyOwners, sweep } from "./jobs.mjs";
import { HOLD_DAYS, holdMayLapse } from "../app/lib.js";
export function gateway() {
  const key = process.env.STRIPE_SECRET_KEY;
  need(
    key && process.env.STRIPE_WEBHOOK_SECRET,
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
async function save(c, w, o, action, actor) {
  w.data.rev++;
  await c.query("update spaces set data=$1,prefs=$2 where id=$3", [
    w.data,
    w.prefs,
    w.id,
  ]);
  await audit(c, w.id, actor, action + (o ? " #" + o.id : ""));
}
const today = () => new Date().toISOString().slice(0, 10);
const money = (w, amount) =>
  (w.data.settings.currency || "USD") +
  " " +
  (Math.abs(amount) / 100).toFixed(2);
const connected = (w) => ({ stripeAccount: w.prefs.account });
// Every Stripe money movement on an order goes through this ledger.
function ledger(o, entry) {
  o.paid += entry.amount;
  o.cardPaid = (o.cardPaid || 0) + entry.amount;
  (o.payments ??= []).push({ date: today(), method: "Stripe", ...entry });
}
async function record(c, w, o, pi, amount, extra = {}, label) {
  ledger(o, { amount, pi, remaining: Math.max(0, amount), ...extra });
  await notice(
    c,
    w,
    o,
    (label || (amount > 0 ? "Payment received" : "Refund issued")) +
      " · " +
      money(w, amount),
  );
}
// The card payment that a refund was taken from.
const sourcePayment = (o, pi) =>
  o.payments?.find((p) => p.pi === pi && p.amount > 0 && !p.note);
async function refunded(c, w, o, pi, amount, refund, deposit) {
  await record(c, w, o, pi, -amount, { refund });
  if (deposit) o.kept -= amount;
}
async function refundFailed(c, w, o, pi, amount) {
  const p = sourcePayment(o, pi);
  if (p) p.remaining += amount;
  await notifyOwners(
    c,
    w,
    "Refund failed · booking #" + o.id,
    "Stripe could not refund " +
      money(w, amount) +
      " for booking #" +
      o.id +
      ". The customer has not been refunded; the amount is back on the order and can be refunded again.",
  );
}
// The deposit hold is gone at Stripe: it lapsed, or was canceled outside Relay.
async function lapse(c, w, o) {
  delete o.authorization;
  o.held = false;
  o.holdLapsed = today();
  await notifyOwners(
    c,
    w,
    "Deposit hold expired · booking #" + o.id,
    "Stripe released the " +
      money(w, o.deposit) +
      " security-deposit hold for booking #" +
      o.id +
      " (" +
      o.start +
      " – " +
      o.end +
      "). The customer's card is no longer held. Authorize the deposit again from the order if you still need it.",
  );
}
// Apply a finished Checkout Session to its order. Shared by the webhook and by the
// owner's "Check payment status", so a missed webhook can always be recovered. Returns
// "paid", "held", "lapsed" or "expired", or "" when it is not this order's open link.
// With a Stripe client (catching up rather than handling a fresh webhook), a hold is
// checked against its PaymentIntent, which may have lapsed in the meantime.
async function settle(c, w, o, session, state, stripe) {
  const pending = o.checkout;
  if (pending?.id !== session.id || !["complete", "expired"].includes(state))
    return "";
  delete o.checkout;
  if (state === "expired") return "expired";
  delete o.cardKey;
  need(
    session.currency === (w.data.settings.currency || "USD").toLowerCase() &&
      session.amount_total === pending.amount &&
      session.payment_intent,
    "Stripe's payment does not match this order. Check the Stripe dashboard.",
    409,
  );
  if (!pending.hold) {
    need(
      session.payment_status === "paid",
      "Stripe has not confirmed this payment yet. Check again shortly.",
      409,
    );
    await record(c, w, o, session.payment_intent, pending.amount);
    return "paid";
  }
  o.authorization = session.payment_intent;
  const intent =
    stripe &&
    (await stripe.paymentIntents.retrieve(o.authorization, {}, connected(w)));
  if (intent?.status === "canceled") {
    await lapse(c, w, o);
    return "lapsed";
  }
  need(
    !intent || intent.status === "requires_capture",
    "Stripe shows this deposit as " +
      intent?.status +
      ". Check the Stripe dashboard.",
    409,
  );
  o.held = true;
  o.heldAt = intent
    ? new Date(intent.created * 1000).toISOString().slice(0, 10)
    : today();
  delete o.holdLapsed;
  return "held";
}
// Ask Stripe what became of the order's payment link, and apply it.
async function refresh(c, w, o, stripe) {
  const session = await stripe.checkout.sessions.retrieve(
    o.checkout.id,
    {},
    connected(w),
  );
  return session.status === "open"
    ? "open"
    : settle(c, w, o, session, session.status, stripe);
}
// Creates a Stripe Checkout session on the business's connected account for a payment or,
// with `hold`, a security-deposit hold. Only talks to Stripe: offerLink records it.
export function checkoutSession(w, o, amount, hold, expiresAt, opts) {
  const origin = process.env.RELAY_ORIGIN,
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
      expires_at: expiresAt,
      success_url: origin + "/?store=" + w.slug + "&card=received",
      cancel_url: origin + "/?store=" + w.slug + "&card=canceled",
      line_items: [
        {
          price_data: {
            currency: (w.data.settings.currency || "USD").toLowerCase(),
            unit_amount: amount,
            product_data: {
              name:
                (hold ? "Security deposit" : "Rental payment") + " #" + o.id,
            },
          },
          quantity: 1,
        },
      ],
    },
    opts,
  );
}
// Keeps a checkout session on the order as its open payment link and emails it.
export async function offerLink(c, w, o, session, amount, hold, body) {
  o.checkout = { id: session.id, url: session.url, amount, hold };
  await mail(
    c,
    w.id,
    w.data.people.find((p) => p.id === o.c)?.email,
    "Payment link · " + w.data.settings.name,
    body || "Order #" + o.id + "\n" + session.url,
  );
}
export async function pay(req, total) {
  try {
    const b = await req.json();
    await guard(req, b);
    return await tx(async (c) => {
      const online = b.op === "online";
      const s = online ? { email: "Store" } : await session(c, req);
      need(online || (s && s.space === b.space && s.kind === "Owner"));
      const w = online
        ? await one(c, "select * from spaces where slug=$1 for update", b.slug)
        : await one(c, "select * from spaces where id=$1 for update", s.space);
      need(
        w &&
          (valid(w) ||
            (!w.suspended &&
              !online &&
              ["expire", "sync", "refund", "release"].includes(b.op))),
      );
      if (online) need(w.config.published !== false, "Store offline", 404);
      await sweep(c, w);
      const stripe = gateway(),
        origin = process.env.RELAY_ORIGIN;
      let result = {};
      if (b.op === "connect") {
        if (!w.prefs.account)
          w.prefs.account = (
            await stripe.accounts.create(
              {
                type: "express",
                email: s.email,
                capabilities: {
                  card_payments: { requested: true },
                  transfers: { requested: true },
                },
              },
              { idempotencyKey: w.id },
            )
          ).id;
        const account = await stripe.accounts.retrieve(w.prefs.account);
        w.prefs.ready = account.charges_enabled && account.payouts_enabled;
        if (!w.prefs.ready)
          result.url = (
            await stripe.accountLinks.create({
              account: account.id,
              return_url: origin + "/#Settings",
              refresh_url: origin + "/#Settings",
              type: "account_onboarding",
            })
          ).url;
        else result.message = "Stripe account ready";
        await save(c, w, null, "Checked Stripe connection", s.email);
        return Response.json(result);
      }
      need(w.prefs.ready, "Connect Stripe first.", 409);
      const o = w.data.orders.find((v) => v.id === b.id);
      if (online) {
        need(
          o?.status === "Requested" &&
            o.cardKey &&
            o.cardKey === hash(String(b.key)) &&
            !o.paid &&
            total(o) === b.amount,
        );
        if (o.checkout && !o.checkout.hold) {
          // Reuse the open link; if it finished without us hearing, apply that first.
          const outcome = await refresh(c, w, o, stripe);
          if (outcome === "open") return Response.json({ url: o.checkout.url });
          if (outcome === "paid") {
            await save(c, w, o, "Checked Stripe payment", "Store");
            return Response.json({ message: "Payment received. Thank you." });
          }
        }
        b.op = "charge";
        b.rev = w.data.rev;
      }
      need(
        o && w.data.rev === b.rev && !["Canceled", "Draft"].includes(o.status),
        "Refresh this order.",
        409,
      );
      const amount = b.amount;
      const opts = {
        stripeAccount: w.prefs.account,
        idempotencyKey: hash([w.id, o.id, b.op, b.rev, amount, b.pi].join("/")),
      };
      const metadata = { business: w.id, order: String(o.id) };
      if (["charge", "hold"].includes(b.op)) {
        const hold = b.op === "hold";
        need(
          !o.checkout &&
            Number.isSafeInteger(amount) &&
            amount >= 50 &&
            (hold
              ? !o.authorization && !o.held && amount === o.deposit
              : amount <= total(o) - o.paid),
          "Check the outstanding amount or existing hold.",
          409,
        );
        const session = await checkoutSession(
          w,
          o,
          amount,
          hold,
          Math.floor(Date.now() / 1000) + 1860,
          opts,
        );
        await offerLink(c, w, o, session, amount, hold);
        result.url = session.url;
        if (hold && holdMayLapse(o))
          result.message =
            "Card holds expire about " +
            HOLD_DAYS +
            " days after the customer authorizes them. This rental ends on " +
            o.end +
            ", so the hold may lapse before the return. Relay emails you if it does.";
      } else if (["sync", "expire"].includes(b.op)) {
        // Ask Stripe what happened to the link instead of trusting that a webhook came.
        need(o.checkout, "No payment link is open.", 409);
        const outcome = await refresh(c, w, o, stripe);
        if (outcome === "open" && b.op === "expire") {
          await stripe.checkout.sessions.expire(o.checkout.id, {}, opts);
          delete o.checkout;
        } else
          result.message = {
            open: "Still waiting for the customer to pay.",
            paid: "The customer paid.",
            held: "The customer authorized the deposit.",
            lapsed:
              "The customer authorized the deposit, but the hold has since expired.",
            expired: "The payment link expired.",
          }[outcome];
      } else if (b.op === "refund") {
        const p = o.payments.find((p) => p.pi === b.pi && p.remaining > 0);
        need(
          p &&
            Number.isSafeInteger(amount) &&
            amount > 0 &&
            amount <= p.remaining,
          "Invalid refund.",
          400,
        );
        const refund = await stripe.refunds.create(
          { payment_intent: p.pi, amount, metadata },
          opts,
        );
        need(
          ["succeeded", "pending", "requires_action"].includes(refund.status),
          "Refund declined.",
          409,
        );
        p.remaining -= amount;
        if (refund.status === "succeeded")
          await refunded(c, w, o, p.pi, amount, refund.id, p.deposit);
        else
          (o.pendingRefunds ??= {})[refund.id] = {
            amount,
            pi: p.pi,
            deposit: !!p.deposit,
          };
      } else if (["capture", "release"].includes(b.op)) {
        need(o.authorization, "No deposit is on hold.", 409);
        const pi = o.authorization;
        const intent = await stripe.paymentIntents.retrieve(
          pi,
          {},
          connected(w),
        );
        if (intent.status === "canceled") {
          await lapse(c, w, o);
          result.message = "The deposit hold had already expired.";
        } else {
          need(
            intent.status === "requires_capture",
            "Stripe shows this deposit as " +
              intent.status +
              ". Check the Stripe dashboard.",
            409,
          );
          if (b.op === "capture") {
            need(
              Number.isSafeInteger(amount) && amount > 0 && amount <= o.deposit,
            );
            const captured = await stripe.paymentIntents.capture(
              pi,
              { amount_to_capture: amount },
              opts,
            );
            need(
              captured.status === "succeeded",
              "Check the Stripe dashboard.",
              409,
            );
            o.kept = (o.kept || 0) + amount;
            await record(
              c,
              w,
              o,
              pi,
              amount,
              { deposit: true },
              "Security deposit kept",
            );
          } else await stripe.paymentIntents.cancel(pi, {}, opts);
          delete o.authorization;
          o.held = false;
        }
      } else need(false);
      await save(c, w, o, b.op, s.email);
      return Response.json(result);
    });
  } catch (e) {
    return failure(e);
  }
}
export async function webhook(req) {
  let e;
  try {
    e = gateway().webhooks.constructEvent(
      await req.text(),
      req.headers.get("stripe-signature"),
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  const v = e.data.object;
  if (
    ![
      "checkout.session.completed",
      "checkout.session.expired",
      "payment_intent.canceled",
      "refund.updated",
      "refund.failed",
      "payment_intent.payment_failed",
    ].includes(e.type) ||
    !v.metadata?.business
  )
    return Response.json({});
  try {
    return await tx(async (c) => {
      if (
        !(await one(
          c,
          "insert into events(id) values($1) on conflict do nothing returning id",
          e.id,
        ))
      )
        return Response.json({});
      const w = await one(
        c,
        "select * from spaces where id=$1 for update",
        v.metadata.business,
      );
      need(e.account && w?.prefs.account === e.account);
      const o = w.data.orders.find((x) => String(x.id) === v.metadata.order);
      need(o);
      if (["refund.updated", "refund.failed"].includes(e.type)) {
        const pending = o.pendingRefunds?.[v.id];
        if (pending) {
          if (["pending", "requires_action"].includes(v.status))
            return Response.json({});
          if (v.status === "succeeded")
            await refunded(
              c,
              w,
              o,
              pending.pi,
              pending.amount,
              v.id,
              pending.deposit,
            );
          else await refundFailed(c, w, o, pending.pi, pending.amount);
          delete o.pendingRefunds[v.id];
        } else if (["failed", "canceled"].includes(v.status)) {
          // A refund recorded as succeeded can still fail later: put the money back.
          const done = o.payments?.find(
            (p) => p.refund === v.id && !p.reversed,
          );
          if (!done) return Response.json({});
          done.reversed = true;
          ledger(o, {
            amount: -done.amount,
            pi: done.pi,
            remaining: 0,
            note: "Refund failed",
          });
          if (sourcePayment(o, done.pi)?.deposit) o.kept -= done.amount;
          await refundFailed(c, w, o, done.pi, -done.amount);
        } else return Response.json({});
      } else if (e.type === "payment_intent.canceled") {
        // Releases clear the authorization first, so a cancel for a live hold means
        // Stripe let it lapse (or it was canceled outside Relay): tell the owner.
        if (o.authorization !== v.id) return Response.json({});
        await lapse(c, w, o);
      } else if (e.type === "payment_intent.payment_failed") {
        await audit(c, w.id, "Stripe", "Payment failed #" + o.id);
        return Response.json({});
      } else {
        const state =
          e.type === "checkout.session.completed" ? "complete" : "expired";
        if (!(await settle(c, w, o, v, state))) return Response.json({});
      }
      await save(c, w, o, e.type, "Stripe");
      return Response.json({});
    });
  } catch (err) {
    return failure(err);
  }
}
