import { answered, brand, refused, valid } from "./commercial.mjs";
import Stripe from "stripe";
import {
  need,
  needStaff,
  one,
  tx,
  session,
  guard,
  failure,
  audit,
  local,
  hash,
  token,
  pool,
} from "./db.mjs";
import {
  balanceEmail,
  ledger,
  notifyOwners,
  refundRow,
  sweep,
} from "./jobs.mjs";
import {
  afterPaying,
  clock,
  facts,
  longDay,
  money,
  nextStep,
  online,
  owed,
  payButton,
  payLink,
  payTo,
  send,
  storeLink,
} from "./letters.mjs";
import { signing } from "./sign.mjs";
import { wrongSignature } from "./hooks.mjs";
import { saveStore } from "./lists.mjs";
import { idOf, inTurn } from "./shelf.mjs";
import { bookQuoted, onPaid } from "./booking.mjs";
import {
  HOLD_DAYS,
  holdMayLapse,
  active,
  awaited,
  billRows,
  cover,
  firstDue,
  fullDay,
  missingCharge,
  spanText,
  total,
  noteOver,
  unwaive,
  waive,
} from "../app/lib.js";
import { emailSetup } from "../app/emails.js";
import { codeGone, codeNote } from "../app/ops.js";
import { answersOf } from "../app/questions.js";
import { quoteState, waiting } from "../app/quotes.js";
import { reach, sentOf } from "../app/sums.js";
import { note } from "../app/refunds.js";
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
  await saveStore(c, w);
  await c.query("update spaces set prefs=$1 where id=$2", [w.prefs, w.id]);
  await audit(c, w.id, actor, action + (o ? " #" + o.id : ""));
}
const connected = (w) => ({ stripeAccount: w.prefs.account });
// Stripe is never asked while a store is locked: it can take its time, and everybody else at
// the store, and soon at every store, would wait with it. So whatever needs Stripe looks at
// the order, asks, and then writes down the answer on the order as it is by then.
const change = (space, id, fn) =>
  inTurn(space, () =>
    tx(async (c) => {
      const w = await one(
        c,
        "select * from spaces where id=$1 for update",
        space,
      );
      need(w, "This store is gone.", 404);
      return fn(
        c,
        w,
        w.data.orders.find((v) => v.id === id),
      );
    }),
  );
// `reason` is what a deposit was kept for, and `again` that a refund is left to pay again.
// Returns whether an email goes out.
async function tell(c, w, o, kind, amount, { reason, again } = {}) {
  const what =
      {
        kept: "Security deposit kept",
        paid: "Payment received",
        refund: "Refund issued",
      }[kind] +
      ": " +
      money(w, amount),
    rest = kind === "kept" && o.deposit - amount,
    // Whoever paid may still have the agreement to sign.
    { sign, button } = kind === "paid" ? nextStep(w, o) : {};
  return send(c, w, kind, {
    o,
    values: { update: what },
    lines: [
      what,
      reason && "What for: " + reason,
      rest > 0 &&
        "The other " +
          money(w, rest) +
          " is let go. Your card is not charged for it.",
      (kind === "paid" || again) && owed(w, o),
      sign,
    ],
    button: again ? payButton(w, o) : sign && button,
    after:
      kind === "refund" &&
      "Card refunds usually take a few business days to arrive.",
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
      `. The ${words(w.data.settings).person} has not been refunded; the amount is back on the order and can be refunded again. Until that is settled the order stands under “Needs attention” on Overview.`,
  );
}
// The deposit hold is gone at Stripe: it lapsed, or was canceled outside Relay.
async function lapse(c, w, o) {
  letGo(o);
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
      spanText(o) +
      `). The ${words(w.data.settings).whose("person")} card is no longer held. Authorize the deposit again from the order if you still need it.`,
  );
}
// Stripe took this much of the deposit on hold; the rest of the hold is gone.
async function keepDeposit(c, w, o, amount, reason) {
  o.kept = (o.kept || 0) + amount;
  ledger(w, o, {
    amount,
    pi: o.authorization,
    remaining: amount,
    deposit: true,
    ...(reason ? { reason } : {}),
  });
  // It pays for missing or broken pieces first, if any were charged.
  cover(o, amount);
  noteOver(o);
  await tell(c, w, o, "kept", amount, { reason });
  letGo(o);
}
function letGo(o) {
  delete o.authorization;
  o.held = false;
}
// Apply a finished Checkout Session to its order. Shared by the webhook and by the
// owner's "Check payment status", so a missed webhook can always be recovered. Returns
// "paid", "held", "lapsed" or "expired", or "" when it is not this order's open link.
// When catching up rather than handling a fresh webhook, `intent` is what Stripe says about
// a hold now: it may have lapsed, or been kept, in the meantime.
async function settle(c, w, o, session, state, intent) {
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
    noteOver(o);
    // The email about a payment for a request says what becomes of the booking (onPaid).
    const told =
        o.status !== "Requested" && (await tell(c, w, o, "paid", amount)),
      problem = await onPaid(c, w, o, amount, told);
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
          spanText(o) +
          "), but Relay could not reserve it: " +
          problem +
          " Open the order to confirm it or refund the payment.",
      );
    else
      await notifyOwners(
        c,
        w,
        "Payment received · booking #" + o.id,
        money(w, pending.amount) +
          " paid by card" +
          (total(o) > o.paid
            ? ", " + money(w, total(o) - o.paid) + " still due."
            : o.paid > total(o)
              ? ". That is " +
                money(w, o.paid - total(o)) +
                " too much. Refund it from the order."
              : ". The booking is paid in full.") +
          (o.status === "Requested"
            ? " It is waiting for you to reserve it."
            : "") +
          "\n\n" +
          [facts(w, o), codeNote(w.data, o)].filter(Boolean).join("\n\n"),
      );
    return "paid";
  }
  o.authorization = session.payment_intent;
  if (intent?.status === "canceled") {
    await lapse(c, w, o);
    return "lapsed";
  }
  if (intent?.status === "succeeded") {
    await keepDeposit(c, w, o, intent.amount_received);
    return "kept";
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
// Asks Stripe what became of the order's payment link, and applies it.
async function refresh(w, o, action, actor) {
  const { id, hold } = o.checkout,
    stripe = gateway(),
    session = await answered(
      stripe.checkout.sessions.retrieve(id, {}, connected(w)),
    ),
    state = session.status;
  if (state === "open") return "open";
  const intent =
    hold &&
    state === "complete" &&
    (await answered(
      stripe.paymentIntents.retrieve(session.payment_intent, {}, connected(w)),
    ));
  return change(w.id, o.id, async (c, w, o) => {
    const outcome = o && (await settle(c, w, o, session, state, intent));
    if (outcome) await save(c, w, o, action, actor);
    // Stripe's webhook was here first.
    return outcome || (state === "expired" ? state : hold ? "held" : "paid");
  });
}
// Closes the order's payment link, so that nobody can pay with it any more. Returns
// "closed", or what became of it when it was used a moment ago.
async function close(w, o, action, actor) {
  const { id } = o.checkout;
  try {
    await answered(gateway().checkout.sessions.expire(id, {}, connected(w)));
  } catch (e) {
    const outcome = refused(e) && (await refresh(w, o, action, actor));
    if (outcome && outcome !== "open") return outcome;
    throw e;
  }
  await change(w.id, o.id, async (c, w, o) => {
    if (o?.checkout?.id !== id) return;
    delete o.checkout;
    await save(c, w, o, action, actor);
  });
  return "closed";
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
// deposit opens the page that makes a new one whenever it is needed. `due` holds the email
// back until then.
export async function offerLink(
  c,
  w,
  o,
  session,
  amount,
  hold,
  { quiet = false, lines, button, after, due } = {},
) {
  o.checkout = {
    id: session.id,
    url: session.url,
    amount,
    hold,
    ...(session.expires_at && { until: session.expires_at * 1000 }),
  };
  if (quiet) return;
  await send(c, w, hold ? "hold" : "link", {
    o,
    lines: lines || [
      hold
        ? "Security deposit: " +
          money(w, amount) +
          ". It is held on your card, not charged."
        : "To pay now: " + money(w, amount),
    ],
    button:
      button ||
      (hold
        ? payTo(w, o, "Authorize the deposit")
        : { label: "Pay by card", url: session.url }),
    after,
    due,
  });
}
// The security deposit the store asked this customer to authorize, while that is still to do.
const depositAsked = (w, o) =>
  o.holdAsked &&
  !o.held &&
  !o.kept &&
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
// An item of an order as the page of a link shows it, with the first of its photos.
function pictured(w, { id, name, qty, unit }) {
  const { photos, photo, art } = w.data.products.find((p) => p.id === id) || {};
  return {
    ...{ id, name, qty, unit, art },
    // An older item has its picture inside its own record.
    ...(photos?.length ? { photos: [{ id: photos[0].id }] } : { photo }),
  };
}
// What the page of a payment link shows: a booking with what is left to pay, or a quote to
// accept.
function linked(w, o) {
  const s = w.data.settings,
    draft = o.status === "Draft",
    q = draft && o.quote,
    state = q && (valid(w) ? quoteState(o, clock(w).today) : "closed"),
    // A draft the store is working on, or gave up on, is not the customer's to read.
    shows =
      !draft || (["open", "ended", "accepted"].includes(state) && !q.outdated),
    { theme, font, accent, logo } = brand(w),
    { until } = sentOf(o);
  return {
    store: s.name,
    email: s.email,
    currency: s.currency || "USD",
    words: s.words,
    // The page is the store's own: its colors, how to reach it and the way to its list.
    look: { theme, font, accent: accent || s.brand, logo },
    // Its number stands in what its owner wrote about reaching them, not in the settings.
    reach: reach({ ...s, siteDesign: brand(w) }),
    shop: online(w) ? storeLink(w) : "",
    zone: w.prefs.zone || "America/New_York",
    id: o.id,
    status: o.status,
    ...(shows
      ? {
          start: o.start,
          end: o.end,
          fromTime: o.fromTime,
          toTime: o.toTime,
          timed: o.timed,
          delivery: !!o.delivery,
        }
      : {}),
    // Line by line, and what the page shows beside the first of them: the items.
    rows: shows ? billRows(o) : [],
    items: shows ? o.lines.map((l) => pictured(w, l)) : [],
    // A request that is not paid runs out then. Whether a payment reserves it by itself.
    until,
    confirms: !!s.autoReserve,
    // The security deposit that is still to come, apart from the total.
    deposit:
      (active(o) && !o.held && !o.authorization && !o.kept && o.deposit) || 0,
    total: draft ? q?.total || 0 : total(o),
    paid: o.paid,
    options: valid(w) && w.prefs.ready ? payOptions(w, o) : [],
    hold: (valid(w) && w.prefs.ready && depositAsked(w, o)) || undefined,
    // Whether no email comes after a payment here.
    unmailed:
      !emailSetup(w, "paid").on ||
      !w.data.people.find((p) => p.id === o.c)?.email ||
      undefined,
    // Whether their card is still held: they may come back to this page later.
    held: !!o.authorization,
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
async function acceptQuote(req, b) {
  return await begin(req, b, async (c) => {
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
    const our = words(w.data.settings),
      problem = await bookQuoted(
        c,
        w,
        o,
        { quoted: { total: q.total, deposit: q.deposit || 0 } },
        { button: payButton(w, o) },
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
// Starts with the store of this request, as the first of its steps.
const begin = async (req, b, fn) =>
  inTurn(b.slug ? await idOf(b.slug) : b.space, () => tx(fn), req.signal);
const refreshOrder = "Refresh this order.",
  amountChanged = "The amount due changed. Refresh this page.";
// Who may do this, and the store as it is now, locked.
async function opened(c, req, b) {
  const online = b.op === "online",
    s = online ? { email: "Store" } : await session(c, req);
  needStaff(s);
  need(online || (s.space === b.space && s.kind === "Owner"));
  const w = online
      ? await one(c, "select * from spaces where slug=$1 for update", b.slug)
      : await one(c, "select * from spaces where id=$1 for update", s.space),
    ending = ["expire", "sync", "refund", "release"].includes(b.op);
  need(w && (valid(w) || (!w.suspended && ending)));
  if (online && !b.link)
    need(w.config.published !== false, "Store offline", 404);
  await sweep(c, w);
  const o = w.data.orders.find((v) => v.id === b.id);
  need(
    b.op === "connect" || w.prefs.ready || (ending && w.prefs.account),
    "Connect Stripe first.",
    409,
  );
  return { s, w, o };
}
// An order as the owner's page shows it. While Stripe owes an answer about it, only what
// gets that answer goes on, from whatever page.
async function current(c, req, b) {
  const v = await opened(c, req, b),
    { w, o } = v;
  if (o?.awaiting) {
    need(
      ["sync", "refund", "capture", "release"].includes(b.op),
      stillWaiting(w, o),
      409,
    );
    return v;
  }
  need(!o || w.data.rev === b.rev, refreshOrder, 409, { changed: true });
  need(
    o &&
      // A canceled booking may still hold a kept payment or a rain check to refund, and a draft
      // the money of a refund that failed after it was one again.
      (b.op === "refund" || !["Canceled", "Draft"].includes(o.status)),
    refreshOrder,
    409,
  );
  return v;
}
async function connect(req, b) {
  const { s, w } = await begin(req, b, (c) => opened(c, req, b)),
    stripe = gateway(),
    origin = process.env.RELAY_ORIGIN;
  let id = w.prefs.account;
  if (!id) {
    ({ id } = await answered(
      stripe.accounts.create(
        {
          type: "express",
          email: s.email,
          capabilities: {
            card_payments: { requested: true },
            transfers: { requested: true },
          },
        },
        // Stripe refuses a key that comes back with another owner's address.
        { idempotencyKey: hash(w.id + "/" + s.email) },
      ),
    ));
    // Two presses at once get the same account from Stripe.
    id = await change(w.id, null, async (c, w) => {
      w.prefs.account ??= id;
      await c.query("update spaces set prefs=$1 where id=$2", [w.prefs, w.id]);
      return w.prefs.account;
    });
  }
  const account = await answered(stripe.accounts.retrieve(id)),
    ready = account.charges_enabled && account.payouts_enabled,
    result = ready
      ? { message: "Stripe account ready" }
      : {
          url: (
            await answered(
              stripe.accountLinks.create({
                account: account.id,
                return_url: origin + "/#Settings",
                refresh_url: origin + "/#Settings",
                type: "account_onboarding",
              }),
            )
          ).url,
        };
  await change(w.id, null, async (c, w) => {
    w.prefs.ready = ready;
    await save(c, w, null, "Checked Stripe connection", s.email);
  });
  return Response.json(result);
}
// Whether a request is still as the tab it was sent from says: nothing booked, nothing paid
// and no quote yet. The email about it can be what it was paid or accepted from.
// `sent` is how it stands now, for that tab alone: what "Request received" shows (sums.js).
function stillWaits(w, b) {
  const o = w?.data.orders.find((v) => v.id === Number(b.id));
  if (!o?.tabKey || o.tabKey !== hash(String(b.key))) return { waiting: false };
  return {
    waiting:
      waiting(o, clock(w).today) ||
      (o.status === "Requested" && !o.paid && !(o.until <= Date.now())),
    sent: sentOf(o),
  };
}
// What a customer may do with their card: the deposit the store asked for, or an amount for
// the booking.
const mayPay = (w, o, { amount, hold }) =>
  hold ? depositAsked(w, o) === amount : payOptions(w, o).includes(amount);
// Whether this can still be asked for with a payment link.
const fits = (w, o, { amount, hold, online }) =>
  o &&
  !o.checkout &&
  !o.awaiting &&
  !["Canceled", "Draft"].includes(o.status) &&
  Number.isSafeInteger(amount) &&
  amount >= 50 &&
  (online
    ? mayPay(w, o, { amount, hold })
    : hold
      ? !o.authorization && !o.held && amount === o.deposit
      : amount <= total(o) - o.paid);
// Makes a payment link and puts it on the order. If that changed while Stripe made it,
// nobody ever sees the link. `from` is the address the customer is on, as it leads back there.
async function offer(w, o, b, actor, from = process.env.RELAY_ORIGIN) {
  const online = b.op === "online",
    { amount, hold } = b,
    ends = Math.floor(Date.now() / 1000) + 1860,
    session = await answered(
      checkoutSession(
        w,
        o,
        amount,
        hold,
        ends,
        // A link whose answer got lost is known to nobody, so every try is a new one.
        { ...connected(w), idempotencyKey: token() },
        b.link || hold ? "/balance" : "/",
        from,
      ),
    ),
    now = await change(w.id, o.id, async (c, w, o) => {
      if (fits(w, o, { amount, hold, online })) {
        if (hold) o.holdAsked = clock(w).today;
        await offerLink(c, w, o, session, amount, hold, {
          // Who pays in the store has the link of the email about their request, if the
          // store sends that one. If not, they get one here that lasts, should they leave
          // the card page without paying.
          quiet: b.link || (online && emailSetup(w, "requested").on),
          ...(online && {
            lines: [owed(w, o)],
            button: payButton(w, o),
            due: afterPaying(o, ends * 1000 + 60000),
          }),
          after:
            !hold &&
            !online &&
            "The button works for 30 minutes. After that, pay here: " +
              payLink(w, o),
        });
        await save(c, w, o, hold ? "hold" : "charge", actor);
      }
      return { ...o?.checkout };
    });
  if (now.id === session.id) return session.url;
  await gateway()
    .checkout.sessions.expire(session.id, {}, connected(w))
    .catch((e) => console.error("Unused payment link", e.code || e.type));
  // Two taps at once: both get the link of the first.
  need(
    online && now.amount === amount && !!now.hold === hold,
    online ? amountChanged : refreshOrder,
    409,
  );
  return now.url;
}
// The customer pays, from the store's page or from a link they were sent.
async function payOnline(req, b) {
  b.hold = !!(b.link && b.hold);
  const look = async (c) => {
    const { w, o } = await opened(c, req, b);
    if (b.link) {
      linkedOrder(w, b);
      need(mayPay(w, o, b) || o.checkout, amountChanged, 409);
    } else
      need(
        o?.status === "Requested" &&
          o.cardKey &&
          o.cardKey === hash(String(b.key)) &&
          !o.paid &&
          mayPay(w, o, b),
        "This request cannot be paid here any more. It may be paid already, or its time ran out. Look for our emails about it.",
      );
    need(
      !o.awaiting,
      "The payments of this booking are being updated. Try again in a few minutes.",
      409,
    );
    const other = !b.hold && codeGone(w.data, o),
      { settings: s } = w.data;
    if (other)
      need(
        false,
        `Your ${words(s).booking} #${other.id} already has the code ${o.code}, which works once. Write to ${s.email || s.name} to go on with this one.`,
        409,
      );
    return { w, o };
  };
  let { w, o } = await begin(req, b, look);
  if (o.checkout) {
    const { amount, hold, url } = o.checkout,
      as = ["Checked Stripe payment", "Store"];
    // Reuse the open link; if it finished without us hearing, apply that first.
    let outcome = await refresh(w, o, ...as);
    if (outcome === "open") {
      if (amount === b.amount && !!hold === b.hold)
        return Response.json({ url });
      // They chose the other one: close that checkout so only one can be paid.
      outcome = await close(w, o, ...as);
    }
    // What they came to do is done. Of the other one, only what is left counts.
    if (outcome === (b.hold ? "held" : "paid"))
      return Response.json({
        message: b.hold
          ? "Your security deposit is held. Thank you."
          : "Payment received. Thank you.",
      });
    ({ w, o } = await begin(req, b, look));
  }
  return Response.json({
    url: await offer(w, o, b, "Store", req.headers.get("origin")),
  });
}
async function ownerLink(req, b) {
  const hold = (b.hold = b.op === "hold"),
    { s, w, o } = await begin(req, b, (c) => current(c, req, b));
  need(
    fits(w, o, { amount: b.amount, hold }),
    "Check the outstanding amount or existing hold.",
    409,
  );
  const our = words(w.data.settings),
    result = { url: await offer(w, o, b, s.email) };
  if (hold && holdMayLapse(o))
    result.message =
      "Card holds expire about " +
      HOLD_DAYS +
      ` days after the ${our.person} authorizes them. This ${our.booking} ends on ` +
      fullDay(o.end) +
      ", so the hold may lapse before the return. Relay emails you if it does.";
  return Response.json(result);
}
// Asks Stripe what happened to the link instead of trusting that a webhook came.
async function checkLink(req, b) {
  const { s, w, o } = await begin(req, b, (c) => current(c, req, b));
  if (o.awaiting) {
    const v = await answered(found(w, o.awaiting));
    need(v, stillWaiting(w, o), 409);
    return told(w, await record(w, o, o.awaiting, v, s.email));
  }
  need(o.checkout, "No payment link is open.", 409);
  let outcome;
  try {
    outcome = await refresh(w, o, b.op, s.email);
    if (outcome === "open" && b.op === "expire")
      outcome = await close(w, o, b.op, s.email);
  } catch (e) {
    if (b.op !== "expire" || !shut(e)) throw e;
    return await giveUp(w, o, b.op, s.email);
  }
  const our = words(w.data.settings);
  return Response.json({
    message: {
      open: `Still waiting for the ${our.person} to pay.`,
      paid: `The ${our.person} paid.`,
      held: `The ${our.person} authorized the deposit.`,
      kept: `The ${our.person} authorized the deposit, and it was already kept in Stripe. It is on the order now.`,
      lapsed: `The ${our.person} authorized the deposit, but the hold has since expired.`,
      expired: "The payment link expired.",
    }[outcome],
  });
}

// Stripe does not let Relay look: the store closed its account there, or took Relay off it.
// A key of Relay's own that is wrong (401) is another matter.
const shut = (e) => [403, 404].includes(e.statusCode),
  REFUSED =
    "Stripe refused this. Look at the payment in your Stripe dashboard.";
// Then the owner can still take a payment link or a deposit hold off the order, which nobody
// could change otherwise.
async function giveUp(w, o, op, actor) {
  const { checkout, authorization } = o;
  await change(w.id, o.id, async (c, w, o) => {
    if (op === "release" && o?.authorization === authorization) letGo(o);
    else if (op === "expire" && o?.checkout?.id === checkout.id)
      delete o.checkout;
    else return;
    await save(c, w, o, op, actor);
  });
  return Response.json({
    message:
      "Stripe does not let Relay look at this payment any more. It is off the order now. Look in your Stripe dashboard what became of it.",
  });
}

// ---- Refunds and deposits on hold
// These move money, and Stripe's answer can get lost. So before Relay asks, the order says
// what it asks for (`awaiting`), and keeps saying so until the answer is known: at once, from
// Stripe's webhook, at the next press or from the worker. Until then nothing else happens to
// the money of that order. Stripe does the same `id` only once.
const stillWaiting = (w, o) =>
  "Relay asked Stripe to " +
  awaited(o, (v) => money(w, v)) +
  " and has no answer yet. Try again in a few minutes.";
async function mark(c, w, o, { op, amount, reason, owed }, pi) {
  const id = token();
  o.awaiting = {
    op,
    id,
    at: Date.now(),
    pi,
    amount,
    ...(op === "capture" ? { reason } : {}),
    // Whether the customer has to pay again what they get back, if the store said so.
    ...(op === "refund" && owed === false ? { waive: true } : {}),
    ...(op === "refund" && owed === true ? { owed: true } : {}),
  };
  w.data.rev++;
  await saveStore(c, w);
  return o.awaiting;
}
async function ask(w, o, { op, id, pi, amount }) {
  const stripe = gateway(),
    opts = { ...connected(w), idempotencyKey: id };
  if (op === "refund") {
    const refund = await stripe.refunds.create(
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
    await stripe.paymentIntents.cancel(pi, {}, opts);
    return { intent: { id: pi, status: "canceled" } };
  }
  const { status } = await stripe.paymentIntents.capture(
    pi,
    { amount_to_capture: amount },
    opts,
  );
  if (status !== "succeeded") throw Error("Capture is " + status);
  return { intent: { id: pi, status, amount_received: amount } };
}
// What Stripe did of what Relay asked for, or nothing if it did not.
async function found(w, { op, id, pi }) {
  const stripe = gateway();
  if (op === "refund") {
    const { data } = await stripe.refunds.list(
        { payment_intent: pi, limit: 100 },
        connected(w),
      ),
      refund = data.find((r) => r.metadata?.ask === id);
    return refund && { refund };
  }
  const intent = await stripe.paymentIntents.retrieve(pi, {}, connected(w));
  return ["succeeded", "canceled"].includes(intent.status) && { intent };
}
// Stripe did not do what the store asked for, or nobody can know (`unsure`). That stands on the
// order, for Overview: whoever pressed may have read it on the screen and gone home, and a
// customer waits for their money all the same.
const undone = (w, o, { op, pi, amount }, unsure) =>
  note(o, clock(w).today, {
    op,
    pi,
    ...(amount ? { amount } : {}),
    ...(unsure ? { unsure } : {}),
  });
// A refund that Stripe made goes on the order, once, whoever hears of it first. Of one that it
// did not make the owners hear, unless they pressed the button just now.
async function refunded(c, w, o, refund, ask, actor) {
  const { id, status, amount, payment_intent } = refund,
    asked = o.awaiting?.id === ask && o.awaiting,
    known = o.payments.find((p) => p.refund === id);
  if (asked) delete o.awaiting;
  if (known)
    return known.reversed ? "declined" : known.pending ? "pending" : "refunded";
  const failed = !["succeeded", "pending", "requires_action"].includes(status);
  if (failed)
    await c.query("insert into events(id) values($1) on conflict do nothing", [
      id,
    ]);
  // Older news of a refund can come after the news that it failed.
  if (failed || (await one(c, "select 1 from events where id=$1", id))) {
    if (asked) undone(w, o, asked);
    if (asked && actor === "Stripe") await notDone(c, w, o, asked);
    return "declined";
  }
  const pi = payment_intent?.id || payment_intent,
    p =
      o.payments.find((p) => p.pi === pi && p.remaining >= amount) ||
      sourcePayment(o, pi),
    pending = status !== "succeeded";
  if (p) p.remaining = Math.max(0, p.remaining - amount);
  refundRow(w, o, { id, pi, amount, deposit: p?.deposit, pending });
  if (asked?.waive) waive(o, o.payments.at(-1));
  if (asked?.owed) o.payments.at(-1).owed = true;
  if (!pending) await tell(c, w, o, "refund", amount, { again: asked?.owed });
  return pending ? "pending" : "refunded";
}
// So does what became of a hold. One that Relay did not let go of has lapsed. What was asked
// for since then about another payment still waits for its own answer.
async function decided(c, w, o, intent, asked) {
  const about = [asked, o.awaiting].filter(
    (a) => a && a.op !== "refund" && a.pi === intent.id,
  );
  if (about.includes(o.awaiting)) delete o.awaiting;
  if (o.authorization !== intent.id) return "";
  if (intent.status === "succeeded") {
    await keepDeposit(
      c,
      w,
      o,
      intent.amount_received,
      about.find((a) => a.op === "capture")?.reason,
    );
    return "kept";
  }
  if (about.some((a) => a.op === "release")) {
    letGo(o);
    return "released";
  }
  await lapse(c, w, o);
  return "lapsed";
}
const record = (w, o, asked, { refund, intent }, actor) =>
  change(w.id, o.id, async (c, w, o) => {
    if (!o) return "";
    const outcome = refund
      ? await refunded(c, w, o, refund, asked.id, actor)
      : await decided(c, w, o, intent, asked);
    await save(c, w, o, asked?.op || "Checked Stripe payment", actor);
    return outcome;
  });
function told(w, outcome) {
  need(outcome !== "declined", "Refund declined.", 409);
  return Response.json({
    message: {
      pending: `Stripe has not finished this refund yet. It counts on the order already. Relay emails the ${words(w.data.settings).person} when it goes through, and you if it fails.`,
      lapsed: "The deposit hold had already expired.",
    }[outcome],
  });
}
const notDone = (c, w, o, asked, unknown) =>
  notifyOwners(
    c,
    w,
    (unknown
      ? "Look at a payment in Stripe"
      : {
          refund: "Refund did not go out",
          capture: "Deposit was not kept",
          release: "Deposit was not released",
        }[asked.op]) +
      " · booking #" +
      o.id,
    "You asked to " +
      awaited({ awaiting: asked }, (v) => money(w, v)) +
      " for booking #" +
      o.id +
      ", and Stripe did not answer then. " +
      (unknown
        ? "Now it does not let Relay look at this payment any more, so Relay does not know whether that worked. Look in your Stripe dashboard before you do it again."
        : "Now it is certain that it did not happen. Do it again from the order if you still want to.") +
      " Until that is settled the order stands under “Needs attention” on Overview.",
  );
async function moveMoney(req, b) {
  const { op, amount } = b,
    whole = Number.isSafeInteger(amount) && amount > 0;
  b.reason = String(b.reason || "")
    .trim()
    .slice(0, 150);
  let { s, w, o, asked } = await begin(req, b, async (c) => {
    const v = await current(c, req, b),
      { w, o } = v;
    if (o.awaiting) return v;
    if (op !== "refund") {
      need(o.authorization, "No deposit is on hold.", 409);
      need(op !== "capture" || (whole && amount <= o.deposit));
      need(
        op !== "capture" || b.reason,
        `Say what you keep the deposit for. The ${words(w.data.settings).person} reads it.`,
        400,
      );
      // A kept deposit can pay for missing pieces, and an open link still asks for the
      // amount from before that.
      need(
        op !== "capture" || !o.checkout,
        "A payment link is open. Cancel it first, then keep the deposit.",
        409,
      );
      return v;
    }
    const p = o.payments?.find((p) => p.pi === b.pi && p.remaining > 0);
    need(p && whole && amount <= p.remaining, "Invalid refund.", 400);
    gateway();
    return { ...v, asked: await mark(c, w, o, b, p.pi) };
  });
  if (!asked && o.awaiting) {
    // Pressed again. What became of the last time comes first.
    asked = o.awaiting;
    const again =
        op === asked.op &&
        (op === "release" || amount === asked.amount) &&
        (op !== "refund" || b.pi === asked.pi),
      v = await answered(found(w, asked));
    if (v) {
      const outcome = await record(
        w,
        o,
        asked,
        v,
        // One who pressed something else hears of it by email.
        again ? s.email : "Stripe",
      );
      need(
        again,
        "Stripe answered about what you did before that. Refresh this order first.",
        409,
      );
      return told(w, outcome);
    }
    need(again, stillWaiting(w, o), 409);
    // Unless the worker gave up on it a moment ago.
    await change(w.id, o.id, async (c, w, o) => {
      need(o?.awaiting?.id === asked.id, refreshOrder, 409);
      o.awaiting.at = Date.now();
      await saveStore(c, w);
    });
  } else if (!asked) {
    const pi = o.authorization;
    let intent;
    try {
      intent = await answered(
        gateway().paymentIntents.retrieve(pi, {}, connected(w)),
      );
    } catch (e) {
      if (op !== "release" || !shut(e)) throw e;
      return await giveUp(w, o, op, s.email);
    }
    if (["succeeded", "canceled"].includes(intent.status)) {
      const outcome = await record(w, o, null, { intent }, s.email);
      if (outcome !== "kept") return told(w, outcome);
      return Response.json({
        message:
          "This deposit was already kept in Stripe: " +
          money(w, intent.amount_received) +
          ". It is on the order now.",
      });
    }
    need(
      intent.status === "requires_capture",
      "Stripe shows this deposit as " +
        intent.status +
        ". Check the Stripe dashboard.",
      409,
    );
    asked = await change(w.id, o.id, (c, w, o) => {
      need(
        o?.authorization === pi &&
          !o.awaiting &&
          (op !== "capture" || (!o.checkout && amount <= o.deposit)),
        refreshOrder,
        409,
      );
      return mark(c, w, o, b, pi);
    });
  }
  let v;
  try {
    v = await ask(w, o, asked);
  } catch (e) {
    console.error("Stripe", op, e.code || e.type || e.message);
    need(
      refused(e),
      "Stripe did not answer. Relay asked it to " +
        awaited({ awaiting: asked }, (v) => money(w, v)) +
        " and does not know yet whether that worked. It keeps asking, and puts it on the order or emails you. Do not do it in Stripe as well.",
      503,
    );
    await change(w.id, o.id, async (c, w, o) => {
      if (o?.awaiting?.id !== asked.id) return;
      delete o.awaiting;
      undone(w, o, asked);
      await save(c, w, o, "Stripe refused to " + op, s.email);
    });
    need(false, REFUSED, 409);
  }
  return told(w, await record(w, o, asked, v, s.email));
}
// Whether the worker asks Stripe about this order: it owes an answer, or the card page has
// ended and Stripe did not say how, as when its webhook got lost. That is asked for a day, and
// usually known before the email about the request leaves (waits in emails.mjs).
export function unsettled({ awaiting, checkout }) {
  const late = Date.now() - checkout?.until;
  return !!awaiting || (late > 0 && late < 86400000);
}
// Finds out for the worker what became of the orders in `list` ({space, id}). What Stripe
// does not know of after five minutes never got there. When it has not let Relay look for an
// hour, nobody will ever know.
export async function askAgain(list, signal) {
  let fault;
  for (const { space, id } of list) {
    if (signal?.aborted) break;
    try {
      const w = await one(pool, "select * from spaces where id=$1", space),
        o = w?.data.orders.find((v) => v.id === id),
        asked = o?.awaiting,
        age = Date.now() - asked?.at;
      if (o && !asked && unsettled(o))
        // If this never works, somebody can still press "Check payment status".
        await refresh(w, o, "Checked Stripe payment", "Relay").catch((e) =>
          console.error(
            "How a card page ended is not known yet",
            space,
            id,
            e.code || e.type || e.message,
          ),
        );
      if (!(age > 60000)) continue;
      let unknown = false;
      const v = await found(w, asked).catch((e) => {
        if (!shut(e) || age < 3600000) throw e;
        unknown = true;
      });
      if (v) await record(w, o, asked, v, "Stripe");
      else if (age >= 300000)
        await change(space, id, async (c, w, o) => {
          // Answered or pressed again meanwhile.
          if (o?.awaiting?.at !== asked.at) return;
          delete o.awaiting;
          undone(w, o, asked, unknown);
          await notDone(c, w, o, asked, unknown);
          await save(c, w, o, "Stripe did not " + asked.op, "Stripe");
        });
    } catch (e) {
      fault = e;
      console.error(
        "No answer from Stripe yet",
        space,
        id,
        e.code || e.type || e.message,
      );
    }
  }
  if (fault) throw fault;
}
export async function pay(req) {
  let b;
  try {
    b = await req.json();
    await guard(req, b, {
      shop: ["balance", "online", "accept", "waiting"].includes(b.op),
    });
    if (b.op === "accept") return await acceptQuote(req, b);
    // The pay page (app/balance) asks what its link is for.
    if (b.op === "balance")
      return await tx(async (c) => {
        const w = await one(c, "select * from spaces where slug=$1", b.slug);
        return Response.json(linked(w, linkedOrder(w, b)));
      });
    if (b.op === "waiting")
      return await tx(async (c) => {
        const w = await one(c, "select * from spaces where slug=$1", b.slug);
        return Response.json(stillWaits(w, b));
      });
    if (b.op === "connect") return await connect(req, b);
    if (b.op === "online") return await payOnline(req, b);
    if (["charge", "hold"].includes(b.op)) return await ownerLink(req, b);
    if (["sync", "expire"].includes(b.op)) return await checkLink(req, b);
    if (["refund", "capture", "release"].includes(b.op))
      return await moveMoney(req, b);
    need(b.op === "remind");
    return await begin(req, b, async (c) => {
      const { s, w, o } = await current(c, req, b),
        email = w.data.people.find((p) => p.id === o.c)?.email;
      need(total(o) - o.paid >= 50, "Nothing is due on this order.", 409);
      const link = await balanceEmail(c, w, o, { force: true });
      await save(c, w, o, b.op, s.email);
      return Response.json({
        link,
        message: email
          ? "Emailed to " + email + ". You can also copy the link and text it:"
          : `This ${words(w.data.settings).person} has no email address. Copy the link and send it:`,
      });
    });
  } catch (e) {
    if (!shut(e) || b.op === "connect") return failure(e);
    console.error("Stripe", b.op, e.code || e.type);
    return Response.json(
      {
        error:
          b.op === "online"
            ? "This store cannot take card payments right now. Contact the store."
            : REFUSED,
      },
      { status: 409 },
    );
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
      "refund.created",
      "refund.updated",
      "refund.failed",
      "payment_intent.payment_failed",
    ].includes(e.type) ||
    !v.metadata?.business
  )
    return Response.json({});
  let tooMuch;
  const apply = () =>
    tx(async (c) => {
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
      if (e.type.startsWith("refund.")) {
        await sweep(c, w); // refunds that waited for Stripe before they counted at once
        const done = o.payments?.find((p) => p.refund === v.id && !p.reversed);
        if (done?.pending && v.status === "succeeded") {
          delete done.pending;
          await tell(c, w, o, "refund", -done.amount, { again: done.owed });
        } else if (done && ["failed", "canceled"].includes(v.status)) {
          // One that succeeded can still fail later. Either way, put the money back.
          delete done.pending;
          unwaive(o, done);
          done.reversed = true;
          ledger(w, o, {
            amount: -done.amount,
            pi: done.pi,
            remaining: 0,
            note: "Refund failed",
          });
          if (sourcePayment(o, done.pi)?.deposit) {
            o.kept -= done.amount;
            // What it had paid of missing pieces is paid again, and what was missed since, as
            // far as nobody else did. Refunds from before do not say what was missing then.
            const { uncovered = -done.amount, missing = Infinity } = done;
            cover(o, uncovered + Math.max(0, missingCharge(o) - missing));
          }
          noteOver(o);
          await refundFailed(c, w, o, done.pi, -done.amount);
          // An open link asks for what the refund had taken off.
          if (o.checkout?.amount > total(o) - o.paid && !o.checkout.hold)
            tooMuch = { w, o };
        } else if (!done && v.metadata.ask) {
          // One Relay asked for and has not heard about yet.
          await refunded(c, w, o, v, v.metadata.ask, "Stripe");
        } else return Response.json({});
      } else if (e.type === "payment_intent.canceled") {
        // A cancel for a hold that nobody at the store let go of means Stripe let it lapse
        // (or it was canceled outside Relay): tell the owner.
        if (o.authorization !== v.id) return Response.json({});
        await decided(c, w, o, v);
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
  try {
    const done = await inTurn(v.metadata.business, apply);
    if (tooMuch)
      await close(tooMuch.w, tooMuch.o, "expire", "Stripe").catch((e) =>
        console.error("Payment link left open", e.code || e.type || e.message),
      );
    return done;
  } catch (err) {
    return failure(err);
  }
}
