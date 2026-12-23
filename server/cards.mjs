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
  local,
  hash,
} from "./db.mjs";
import {
  balanceEmail,
  ledger,
  notifyOwners,
  refundRow,
  sweep,
} from "./jobs.mjs";
import {
  clock,
  facts,
  longDay,
  money,
  owed,
  payButton,
  payLink,
  payTo,
  send,
} from "./letters.mjs";
import { signing } from "./sign.mjs";
import { wrongSignature } from "./hooks.mjs";
import { bookQuoted, onPaid, reserve } from "./booking.mjs";
import {
  HOLD_DAYS,
  holdMayLapse,
  active,
  billRows,
  cover,
  firstDue,
  total,
} from "../app/lib.js";
import { emailSetup } from "../app/emails.js";
import { answersOf } from "../app/questions.js";
import { quoteState } from "../app/quotes.js";
import { words } from "../app/words.js";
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
const connected = (w) => ({ stripeAccount: w.prefs.account });
async function tell(c, w, o, kind, amount) {
  const what =
    {
      kept: "Security deposit kept",
      paid: "Payment received",
      refund: "Refund issued",
    }[kind] +
    ": " +
    money(w, amount);
  await send(c, w, kind, {
    o,
    values: { update: what },
    lines: [what, kind === "paid" && owed(w, o)],
  });
}
// The card payment that a refund was taken from.
const sourcePayment = (o, pi) =>
  o.payments?.find((p) => p.pi === pi && p.amount > 0 && !p.note);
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
      `. The ${words(w.data.settings).person} has not been refunded; the amount is back on the order and can be refunded again.`,
  );
}
// The deposit hold is gone at Stripe: it lapsed, or was canceled outside Relay.
async function lapse(c, w, o) {
  delete o.authorization;
  o.held = false;
  o.holdLapsed = clock(w).today;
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
      `). The ${words(w.data.settings).whose("person")} card is no longer held. Authorize the deposit again from the order if you still need it.`,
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
    const { amount } = pending;
    ledger(w, o, { amount, pi: session.payment_intent, remaining: amount });
    await tell(c, w, o, "paid", amount);
    await onPaid(c, w, o);
    let problem;
    // The payment holds the date, if the store reserves on payment (Settings).
    if (o.status === "Requested" && w.data.settings.autoReserve) {
      problem = await reserve(c, w, o);
      if (problem)
        await notifyOwners(
          c,
          w,
          "Paid, not reserved · booking #" + o.id,
          `The ${words(w.data.settings).person} paid ` +
            money(w, pending.amount) +
            " for booking #" +
            o.id +
            " (" +
            o.start +
            " – " +
            o.end +
            "), but Relay could not reserve it: " +
            problem +
            " Open the order to confirm it or refund the payment.",
        );
    }
    if (!problem)
      await notifyOwners(
        c,
        w,
        "Payment received · booking #" + o.id,
        money(w, pending.amount) +
          " paid by card" +
          (total(o) > o.paid
            ? ", " + money(w, total(o) - o.paid) + " still due."
            : ". The booking is paid in full.") +
          (o.status === "Requested"
            ? " It is waiting for you to reserve it."
            : "") +
          "\n\n" +
          facts(w, o),
      );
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
  delete o.holdAsked;
  o.heldAt = clock(w, intent ? intent.created * 1000 : Date.now()).today;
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
// `page` is where the customer comes back to, and `base` the address they pay from: Relay's
// or the store's own.
export function checkoutSession(
  w,
  o,
  amount,
  hold,
  expiresAt,
  opts,
  page = "/",
  base = process.env.RELAY_ORIGIN,
) {
  const our = words(w.data.settings),
    back = base + page + "?store=" + w.slug,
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
      success_url: back + (hold ? "&card=held" : "&card=received"),
      cancel_url: back + "&card=canceled",
      line_items: [
        {
          price_data: {
            currency: (w.data.settings.currency || "USD").toLowerCase(),
            unit_amount: amount,
            product_data: {
              name:
                (hold
                  ? "Security deposit"
                  : o.paid || amount === total(o)
                    ? `${our.Booking} payment`
                    : "Booking deposit") +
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
}
// Keeps a checkout session on the order as its open payment link and emails it, unless
// the customer is on a page that can pay. Stripe ends a session, so the button for a
// deposit opens the page that makes a new one whenever it is needed.
export async function offerLink(
  c,
  w,
  o,
  session,
  amount,
  hold,
  { quiet = false, lines, after } = {},
) {
  o.checkout = { id: session.id, url: session.url, amount, hold };
  if (quiet) return;
  await send(c, w, "link", {
    o,
    lines: lines || [
      hold
        ? "Security deposit: " +
          money(w, amount) +
          ". It is held on your card, not charged."
        : "To pay now: " + money(w, amount),
    ],
    button: hold
      ? payTo(w, o, "Authorize the deposit")
      : { label: "Pay by card", url: session.url },
    after,
  });
}
// The security deposit the store asked this customer to authorize, while that is still to do.
const depositAsked = (w, o) =>
  o.holdAsked &&
  !o.held &&
  !o.authorization &&
  active(o) &&
  o.deposit >= 50 &&
  o.deposit;
// What a pay link may charge: the whole balance or, before anything is paid, just the
// booking deposit. A booking that is closed or paid has nothing to charge.
function payOptions(w, o) {
  const balance = total(o) - o.paid,
    first = firstDue(w.data.settings, o);
  if (["Draft", "Canceled"].includes(o.status) || balance < 50) return [];
  return [...new Set([first, balance])].filter((v) => v >= 50 && v <= balance);
}
const linkedOrder = (w, b) => {
  const o = w?.data.orders.find((v) => v.id === Number(b.id));
  need(
    o?.payKeys?.includes(hash(String(b.key))),
    "This payment link is not valid. Ask the store for a new one.",
    404,
  );
  return o;
};
// What the page of a payment link shows: a booking with what is left to pay, or a quote to
// accept.
function linked(w, o) {
  const s = w.data.settings,
    draft = o.status === "Draft",
    q = draft && o.quote,
    state = q && (valid(w) ? quoteState(o, clock(w).today) : "closed"),
    // A draft the store is working on, or gave up on, is not the customer's to read.
    shows =
      !draft || (["open", "ended", "accepted"].includes(state) && !q.outdated);
  return {
    store: s.name,
    email: s.email,
    currency: s.currency || "USD",
    words: s.words,
    id: o.id,
    status: o.status,
    ...(shows
      ? {
          start: o.start,
          end: o.end,
          fromTime: o.fromTime,
          toTime: o.toTime,
          timed: o.timed,
        }
      : {}),
    rows: shows ? billRows(o) : [],
    total: draft ? q?.total || 0 : total(o),
    paid: o.paid,
    options: valid(w) && w.prefs.ready ? payOptions(w, o) : [],
    hold: (valid(w) && w.prefs.ready && depositAsked(w, o)) || undefined,
    // The rental agreement can be signed from the same page (agreements.mjs).
    sign:
      valid(w) &&
      !!w.prefs.agreements &&
      signing() &&
      active(o) &&
      o.agreement?.status !== "signed",
    quote: q
      ? {
          state,
          until: q.until,
          round: q.round,
          total: q.total,
          ...(state === "open"
            ? {
                deposit: q.deposit,
                now: q.now,
                terms: q.terms,
                message: q.message,
                // What they asked for in words, such as the colours: they accept that too.
                answers: answersOf(o, s)
                  .filter((a) => a.text)
                  .map((a) => ({ text: a.ask, answer: a.text })),
              }
            : {}),
        }
      : undefined,
  };
}
// The customer accepts a quote Relay emailed. A second tap, or a draft the store reserved
// by hand meanwhile, gets the page as it is now. When the booking cannot be reserved the
// draft stays as it was with the acceptance on record, and the store takes it from there.
async function acceptQuote(b) {
  return await tx(async (c) => {
    const w = await one(
        c,
        "select * from spaces where slug=$1 for update",
        b.slug,
      ),
      o = linkedOrder(w, b),
      q = o.quote;
    if (o.status !== "Draft" || q?.status === "accepted")
      return Response.json(linked(w, o));
    need(
      valid(w),
      "This store is not taking bookings here right now. Contact the store.",
      409,
    );
    const state = q ? quoteState(o, clock(w).today) : "closed";
    need(state !== "closed", "This quote is not open any more.", 409);
    need(
      state !== "ended",
      "This quote ended on " +
        longDay(q.until) +
        ". Ask the store for a new one.",
      409,
    );
    need(
      state === "open" && q.round === b.round && q.total === b.total,
      "This quote changed. Refresh to see the new one.",
      409,
    );
    const name = String(b.name || "").trim();
    need(name.length >= 2 && name.length <= 100, "Type your full name.", 400);
    need(b.accepted === true, "Tick the box to accept the quote.", 400);
    const now = q.now,
      our = words(w.data.settings),
      problem = await bookQuoted(
        c,
        w,
        o,
        { quoted: { total: q.total, deposit: q.deposit || 0 } },
        {
          lines: [
            now && now < q.total && !o.paid
              ? "Booking deposit due now: " +
                money(w, now) +
                " of " +
                money(w, q.total) +
                `. The rest is due before the ${our.booking}.`
              : owed(w, o),
          ],
          button: payButton(w, o),
        },
      );
    Object.assign(o.quote, {
      status: "accepted",
      name,
      at: new Date().toISOString(),
      problem,
    });
    if (problem) await send(c, w, "accepted", { o });
    await notifyOwners(
      c,
      w,
      "Quote accepted · booking #" + o.id,
      [
        name + " accepted the quote for booking #" + o.id + ".",
        problem
          ? "The booking could not be reserved: " +
            problem +
            ` The ${our.person} was told that you will contact them.`
          : "The booking is now reserved.",
        "",
        facts(w, o),
        "Total " + money(w, q.total),
        "",
        "Open it in Relay: " + process.env.RELAY_ORIGIN + "/#Orders",
      ].join("\n"),
    );
    await save(c, w, o, "Quote accepted", "Store");
    return Response.json(linked(w, o));
  });
}
export async function pay(req) {
  try {
    const b = await req.json();
    await guard(req, b, {
      shop: ["balance", "online", "accept"].includes(b.op),
    });
    if (b.op === "accept") return await acceptQuote(b);
    // The pay page (app/balance) asks what its link is for.
    if (b.op === "balance")
      return await tx(async (c) => {
        const w = await one(c, "select * from spaces where slug=$1", b.slug);
        return Response.json(linked(w, linkedOrder(w, b)));
      });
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
      if (online && !b.link)
        need(w.config.published !== false, "Store offline", 404);
      await sweep(c, w);
      const stripe = gateway(),
        origin = process.env.RELAY_ORIGIN,
        our = words(w.data.settings);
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
        // The deposit the store asked for, or money for the booking.
        const hold = !!(b.link && b.hold),
          open = () =>
            hold
              ? depositAsked(w, o) === b.amount
              : payOptions(w, o).includes(b.amount);
        if (b.link) {
          linkedOrder(w, b);
          need(
            open() || o.checkout,
            "The amount due changed. Refresh this page.",
            409,
          );
        } else
          need(
            o?.status === "Requested" &&
              o.cardKey &&
              o.cardKey === hash(String(b.key)) &&
              !o.paid &&
              payOptions(w, o).includes(b.amount),
          );
        if (o.checkout) {
          // Reuse the open link; if it finished without us hearing, apply that first.
          const outcome = await refresh(c, w, o, stripe);
          if (outcome === "open") {
            if (o.checkout.amount === b.amount && !!o.checkout.hold === hold)
              return Response.json({ url: o.checkout.url });
            // They chose the other amount: close that checkout so only one can be paid.
            await stripe.checkout.sessions.expire(
              o.checkout.id,
              {},
              connected(w),
            );
            delete o.checkout;
          }
          // What they came to do is done. Of the other one, only what is left counts.
          if (outcome === (hold ? "held" : "paid")) {
            await save(c, w, o, "Checked Stripe payment", "Store");
            return Response.json({
              message: hold
                ? "Your security deposit is held. Thank you."
                : "Payment received. Thank you.",
            });
          }
          need(open(), "The amount due changed. Refresh this page.", 409);
        }
        b.op = hold ? "hold" : "charge";
        b.rev = w.data.rev;
      }
      need(
        o &&
          w.data.rev === b.rev &&
          // A canceled booking may still hold a kept payment or a rain check to refund.
          (b.op === "refund"
            ? o.status !== "Draft"
            : !["Canceled", "Draft"].includes(o.status)),
        "Refresh this order.",
        409,
      );
      const amount = b.amount;
      // The address the customer is on. The same payment asked for from another one is
      // another session, as it leads back there.
      const from = online
        ? req.headers.get("origin")
        : process.env.RELAY_ORIGIN;
      const opts = {
        stripeAccount: w.prefs.account,
        idempotencyKey: hash(
          [w.id, o.id, b.op, b.rev, amount, b.pi]
            .concat(from === process.env.RELAY_ORIGIN ? [] : from)
            .join("/"),
        ),
      };
      const metadata = { business: w.id, order: String(o.id) };
      if (b.op === "remind") {
        const email = w.data.people.find((p) => p.id === o.c)?.email;
        need(total(o) - o.paid >= 50, "Nothing is due on this order.", 409);
        result.link = await balanceEmail(c, w, o, { force: true });
        result.message = email
          ? "Emailed to " + email + ". You can also copy the link and text it:"
          : `This ${our.person} has no email address. Copy the link and send it:`;
      } else if (["charge", "hold"].includes(b.op)) {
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
          b.link || hold ? "/balance" : "/",
          from,
        );
        if (hold) o.holdAsked = clock(w).today;
        await offerLink(c, w, o, session, amount, hold, {
          // Who pays in the store has the link of the email about their request, if the
          // store sends that one.
          quiet: b.link || (online && emailSetup(w, "requested").on),
          after:
            !hold &&
            !online &&
            "The button works for 30 minutes. After that, pay here: " +
              payLink(w, o),
        });
        result.url = session.url;
        if (hold && holdMayLapse(o))
          result.message =
            "Card holds expire about " +
            HOLD_DAYS +
            ` days after the ${our.person} authorizes them. This ${our.booking} ends on ` +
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
            open: `Still waiting for the ${our.person} to pay.`,
            paid: `The ${our.person} paid.`,
            held: `The ${our.person} authorized the deposit.`,
            lapsed: `The ${our.person} authorized the deposit, but the hold has since expired.`,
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
        const pending = refund.status !== "succeeded";
        refundRow(w, o, {
          id: refund.id,
          pi: p.pi,
          amount,
          deposit: p.deposit,
          pending,
        });
        if (pending)
          result.message = `Stripe has not finished this refund yet. It counts on the order already. Relay emails the ${words(w.data.settings).person} when it goes through, and you if it fails.`;
        else await tell(c, w, o, "refund", amount);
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
            // A kept deposit can pay for missing pieces, and an open link still asks for
            // the amount from before that.
            need(
              !o.checkout,
              "A payment link is open. Cancel it first, then keep the deposit.",
              409,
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
            ledger(w, o, { amount, pi, remaining: amount, deposit: true });
            await tell(c, w, o, "kept", amount);
            // It pays for missing or broken pieces first, if any were charged.
            cover(o);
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
    return wrongSignature();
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
        await sweep(c, w); // refunds that waited for Stripe before they counted at once
        const done = o.payments?.find((p) => p.refund === v.id && !p.reversed);
        if (done?.pending && v.status === "succeeded") {
          delete done.pending;
          await tell(c, w, o, "refund", -done.amount);
        } else if (done && ["failed", "canceled"].includes(v.status)) {
          // One that succeeded can still fail later. Either way, put the money back.
          delete done.pending;
          done.reversed = true;
          ledger(w, o, {
            amount: -done.amount,
            pi: done.pi,
            remaining: 0,
            note: "Refund failed",
          });
          if (sourcePayment(o, done.pi)?.deposit) {
            o.kept -= done.amount;
            cover(o);
          }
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
