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
import { notice, sweep } from "./jobs.mjs";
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
async function record(c, w, o, pi, amount) {
  o.paid += amount;
  o.cardPaid = (o.cardPaid || 0) + amount;
  (o.payments ??= []).push({
    amount,
    date: new Date().toISOString().slice(0, 10),
    method: "Stripe",
    pi,
    remaining: Math.max(0, amount),
  });
  await notice(
    c,
    w,
    o,
    (amount > 0 ? "Payment received" : "Refund issued") +
      " · " +
      (w.data.settings.currency || "USD") +
      " " +
      (Math.abs(amount) / 100).toFixed(2),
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
              ["expire", "refund", "release"].includes(b.op))),
      );
      if (online) need(w.config.published !== false, "Store offline",404);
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
        if (o.checkout && !o.checkout.hold)
          return Response.json({ url: o.checkout.url });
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
        const session = await stripe.checkout.sessions.create(
          {
            mode: "payment",
            allowed_payment_method_types: ["card"],
            metadata,
            payment_intent_data: {
              metadata,
              capture_method: hold ? "manual" : "automatic",
            },
            expires_at: Math.floor(Date.now() / 1000) + 1860,
            success_url: origin + "/?store=" + w.slug + "&card=received",
            cancel_url: origin + "/?store=" + w.slug + "&card=canceled",
            line_items: [
              {
                price_data: {
                  currency: (w.data.settings.currency || "USD").toLowerCase(),
                  unit_amount: amount,
                  product_data: {
                    name:
                      (hold ? "Security deposit" : "Rental payment") +
                      " #" +
                      o.id,
                  },
                },
                quantity: 1,
              },
            ],
          },
          opts,
        );
        o.checkout = { id: session.id, url: session.url, amount, hold };
        result.url = session.url;
        const to = w.data.people.find((p) => p.id === o.c)?.email;
        await mail(
          c,
          w.id,
          to,
          "Payment link · " + w.data.settings.name,
          "Order #" + o.id + "\n" + session.url,
        );
      } else if (b.op === "expire") {
        need(o.checkout);
        await stripe.checkout.sessions.expire(o.checkout.id, {}, opts);
        delete o.checkout;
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
          ["succeeded", "pending"].includes(refund.status),
          "Refund declined.",
          409,
        );
        p.remaining -= amount;
        if (refund.status === "succeeded") await record(c, w, o, p.pi, -amount);
        else (o.pendingRefunds ??= {})[refund.id] = { amount, pi: p.pi };
      } else if (["capture", "release"].includes(b.op)) {
        need(o.authorization);
        const pi = o.authorization;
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
          o.capturedDeposit = amount;
        } else await stripe.paymentIntents.cancel(pi, {}, opts);
        delete o.authorization;
        o.held = false;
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
      if (e.type === "refund.updated") {
        const pending = o.pendingRefunds?.[v.id];
        if (!pending || v.status === "pending") return Response.json({});
        if (v.status === "succeeded")
          await record(c, w, o, pending.pi, -pending.amount);
        else
          o.payments.find(
            (p) => p.pi === pending.pi && p.amount > 0,
          ).remaining += pending.amount;
        delete o.pendingRefunds[v.id];
      } else if (e.type === "payment_intent.canceled") {
        if (o.authorization !== v.id) return Response.json({});
        delete o.authorization;
        o.held = false;
      } else if (e.type === "payment_intent.payment_failed") {
        await audit(c, w.id, "Stripe", "Payment failed #" + o.id);
        return Response.json({});
      } else {
        const pending = o.checkout;
        if (pending?.id !== v.id) return Response.json({});
        if (e.type === "checkout.session.completed") {
          delete o.cardKey;
          need(
            v.currency === (w.data.settings.currency || "USD").toLowerCase() &&
              v.amount_total === pending.amount &&
              v.payment_intent,
          );
          if (pending.hold) {
            o.authorization = v.payment_intent;
            o.held = true;
          } else {
            need(v.payment_status === "paid");
            await record(c, w, o, v.payment_intent, pending.amount);
          }
        }
        delete o.checkout;
      }
      await save(c, w, o, e.type, "Stripe");
      return Response.json({});
    });
  } catch (err) {
    return failure(err);
  }
}
