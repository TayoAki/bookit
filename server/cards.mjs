import { answered, brand, refused, valid } from "./commercial.mjs";
import {
  need,
  needStaff,
  one,
  tx,
  session,
  guard,
  failure,
  audit,
  hash,
  token,
  pool,
  atHome,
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
import { square } from "./square-pay.mjs";
import { accountReady, gateway, stripe, verified } from "./stripe.mjs";
import { bookQuoted, onPaid } from "./booking.mjs";
import {
  HOLD_DAYS,
  holdMayLapse,
  active,
  awaited,
  billRows,
  cover,
  currencyAmount,
  firstDue,
  fullDay,
  missingCharge,
  spanText,
  total,
  noteOver,
  unwaive,
  waive,
} from "../app/lib.js";
import {
  cardsBy,
  cardsFor,
  cardsNow,
  cardsOf,
  isTest,
  setCards,
} from "../app/cards.js";
import { emailSetup } from "../app/emails.js";
import { codeGone, codeNote } from "../app/ops.js";
import { answersOf } from "../app/questions.js";
import { quoteState, waiting } from "../app/quotes.js";
import { reach, sentOf } from "../app/sums.js";
import { askToLook, givenUp, looked, note, toLook } from "../app/refunds.js";
import { words } from "../app/words.js";
// The two companies that take cards, with the same methods (stripe.mjs). What happened already is
// asked of the one it happened at, and only what is new goes to the one the store uses now. They
// are looked up when they are needed: square-pay.mjs and what it needs import this file too.
const companies = {
    get stripe() {
      return stripe;
    },
    get square() {
      return square;
    },
  },
  companyOf = (id) => companies[cardsOf(id)],
  inUse = (w) => companies[cardsNow(w.prefs)],
  NO_CARDS =
    "This store cannot take card payments right now. Contact the store.";
async function save(c, w, o, action, actor) {
  w.data.rev++;
  await saveStore(c, w);
  await c.query("update spaces set prefs=$1 where id=$2", [w.prefs, w.id]);
  await audit(c, w.id, actor, action + (o ? " #" + o.id : ""));
}
// Neither company is ever asked while a store is locked: it can take its time, and everybody
// else at the store, and soon at every store, would wait with it. So whatever needs an answer
// looks at the order, asks, and then writes down the answer on the order as it is by then.
export const change = (space, id, fn) =>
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
// `pi` is the payment that a refund was taken from. Returns whether an email goes out.
async function tell(c, w, o, kind, amount, { reason, again, pi } = {}) {
  const what =
      {
        kept: "Security deposit kept",
        released: "Security deposit released",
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
      (cardsOf(pi) === "square"
        ? "It can take up to 14 business days until the money is back on your card."
        : "Card refunds usually take a few business days to arrive."),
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
    cardsBy(pi) +
      " could not refund " +
      money(w, amount) +
      " for booking #" +
      o.id +
      `. The ${words(w.data.settings).person} has not been refunded; the amount is back on the order and can be refunded again. Until that is settled the order stands under “Needs attention” on Overview.`,
  );
}
// The deposit hold is gone: it lapsed, or was canceled outside Relay.
async function lapse(c, w, o) {
  const by = cardsBy(o.authorization),
    amount = o.heldNow ?? o.deposit;
  letGo(o);
  o.holdLapsed = clock(w).today;
  await notifyOwners(
    c,
    w,
    "Deposit hold expired · booking #" + o.id,
    by +
      " released the " +
      money(w, amount) +
      " security-deposit hold for booking #" +
      o.id +
      " (" +
      spanText(o) +
      `). The ${words(w.data.settings).whose("person")} card is no longer held. Authorize the deposit again from the order if you still need it.`,
  );
}
// This much of the deposit on hold was taken; the rest of the hold is gone.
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
  delete o.heldNow;
  o.held = false;
}
// Apply a card page that has ended to its order. Shared by the webhook and by the
// owner's "Check payment status", so a missed webhook can always be recovered. Returns
// "paid", "held", "lapsed" or "expired", or "" when it is not this order's open link.
// When catching up rather than handling a fresh webhook, `intent` is what the company says about
// a hold now: it may have lapsed, or been kept, in the meantime.
async function settle(c, w, o, session, state, intent) {
  const pending = o.checkout,
    by = cardsBy(session.id);
  if (pending?.id !== session.id || !["complete", "expired"].includes(state))
    return "";
  delete o.checkout;
  if (state === "expired") return "expired";
  delete o.cardKey;
  need(
    session.currency === (w.data.settings.currency || "USD").toLowerCase() &&
      session.amount_total === pending.amount &&
      session.payment_intent,
    `${by}'s payment does not match this order. Check the ${by} dashboard.`,
    409,
  );
  if (!pending.hold) {
    need(
      session.payment_status === "paid",
      by + " has not confirmed this payment yet. Check again shortly.",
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
    `${by} shows this deposit as ${intent?.status}. Check the ${by} dashboard.`,
    409,
  );
  o.held = true;
  delete o.holdAsked;
  o.heldAt = clock(w, intent ? intent.created * 1000 : Date.now()).today;
  delete o.holdLapsed;
  return "held";
}
// Asks what became of the order's payment link, and applies it.
export async function refresh(w, o, action, actor, signal) {
  const { id, hold } = o.checkout,
    { state, session, intent } = await answered(
      companyOf(id).look(w, id, hold, signal),
    );
  if (state === "open") return "open";
  return change(w.id, o.id, async (c, w, o) => {
    const outcome = o && (await settle(c, w, o, session, state, intent));
    if (outcome) await save(c, w, o, action, actor);
    // Its webhook was here first.
    return outcome || (state === "expired" ? state : hold ? "held" : "paid");
  });
}
// Closes the order's payment link, so that nobody can pay with it any more. Returns
// "closed", or what became of it when it was used a moment ago.
export async function close(w, o, action, actor) {
  const { id } = o.checkout;
  try {
    await answered(companyOf(id).end(w, id));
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
// Whether the order's open payment link asks for more than is due, because other money came or a
// refund failed since.
export const asksTooMuch = (o) =>
  !!o.checkout && !o.checkout.hold && o.checkout.amount > total(o) - o.paid;
// Then nobody may pay with it any more.
const closeIt = ({ w, o }, by) =>
  close(w, o, "expire", by).catch((e) =>
    console.error("Payment link left open", e.code || e.type || e.message),
  );
// Makes a page to pay by card on or, with `hold`, to let a security deposit be held, at the
// company this store uses. It only makes the page: offerLink puts it on the order. `ends` is in
// seconds, and the same `key` gives the same page. `page` is where the customer comes back to,
// and `base` the address they pay from: Relay's or the store's own.
export async function openPage(w, o, v) {
  const company = inUse(w),
    our = words(w.data.settings);
  need(company, NO_CARDS, 409);
  return company.page(w, o, {
    ...v,
    name:
      (v.hold
        ? "Security deposit"
        : o.paid || v.amount === total(o)
          ? `${our.Booking} payment`
          : "Booking deposit") +
      " #" +
      o.id,
  });
}
// Keeps such a page on the order as its open payment link and emails it, unless the customer
// is on a page that can pay. It ends after a while, so the button for a deposit opens the
// page that makes a new one whenever it is needed. `due` holds the email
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
const NO_LINK = "This payment link is not valid. Ask the store for a new one.";
const linkedOrder = (w, b) => {
  const o = w?.data.orders.find((v) => v.id === Number(b.id));
  need(o?.payKeys?.includes(hash(String(b.key))), NO_LINK, 404);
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
    options: valid(w) && cardsNow(w.prefs) ? payOptions(w, o) : [],
    hold: (valid(w) && cardsNow(w.prefs) && depositAsked(w, o)) || undefined,
    ...cardsFor(w.prefs),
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
    b.op === "connect" ||
      cardsNow(w.prefs) ||
      // What is under way goes on after an owner stopped taking cards.
      ((ending || b.op === "capture") && (w.prefs.account || w.prefs.square)),
    online
      ? NO_CARDS
      : "Your store takes no cards right now. Turn that on under Connections.",
    409,
  );
  return { s, w, o };
}
// An order as the owner's page shows it. While there is no answer about its money, only what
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
// The owner's account at Stripe: made once, and then finished or changed on Stripe's own pages.
async function connect(req, b) {
  const { s, w } = await begin(req, b, (c) => opened(c, req, b)),
    api = gateway(),
    back = process.env.RELAY_ORIGIN + "/?connected=cards#Connections";
  let id = w.prefs.account;
  if (!id) {
    ({ id } = await answered(
      api.accounts.create(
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
  const ready = await answered(accountReady(id)),
    result = ready
      ? { message: "Stripe account ready" }
      : {
          url: (
            await answered(
              api.accountLinks.create({
                account: id,
                return_url: back,
                refresh_url: back,
                type: "account_onboarding",
              }),
            )
          ).url,
        };
  await change(w.id, null, async (c, w) => {
    setCards(w.prefs, { stripe: ready });
    await save(c, w, null, "Checked Stripe connection", s.email);
  });
  return Response.json(result);
}
// Whether a request is still as the tab it was sent from says: nothing booked, nothing paid
// and no quote yet. The email about it can be what it was paid or accepted from.
// `sent` is how it stands now, for that tab alone: what "Request received" shows (sums.js). `o` is
// the order, if it is that tab's.
function stillWaits(w, b) {
  const o = w?.data.orders.find((v) => v.id === Number(b.id));
  if (!o?.tabKey || o.tabKey !== hash(String(b.key)))
    return { said: { waiting: false } };
  return {
    o,
    said: {
      waiting:
        waiting(o, clock(w).today) ||
        (o.status === "Requested" && !o.paid && !(o.until <= Date.now())),
      sent: sentOf(o),
    },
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
// Makes a payment link and puts it on the order. If that changed while the link was made,
// nobody ever sees it. `from` is the address the customer is on, as it leads back there.
async function offer(w, o, b, actor, from = process.env.RELAY_ORIGIN) {
  const online = b.op === "online",
    { amount, hold } = b,
    ends = Math.floor(Date.now() / 1000) + 1860,
    session = await answered(
      openPage(w, o, {
        amount,
        hold,
        ends,
        // A link whose answer got lost is known to nobody, so every try is a new one.
        key: token(),
        page: b.link || hold ? "/balance" : "/",
        base: from,
      }),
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
  await companyOf(session.id)
    .end(w, session.id)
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
    const { id, amount, hold, url } = o.checkout,
      as = [`Checked ${cardsBy(id)} payment`, "Store"];
    // Reuse the open link; if it finished without us hearing, apply that first.
    let outcome = await refresh(w, o, ...as);
    if (outcome === "open") {
      if (
        amount === b.amount &&
        !!hold === b.hold &&
        companyOf(id) === inUse(w) &&
        (await answered(inUse(w).usable(w, id)))
      )
        return Response.json({ url });
      // They chose the other one, or the store takes cards another way since: close that
      // page so only one can be paid.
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
// Asks what happened to the link instead of trusting that a webhook came.
async function checkLink(req, b) {
  const { s, w, o } = await begin(req, b, (c) => current(c, req, b));
  if (o.awaiting) {
    const { awaiting } = o,
      v = await answered(companyOf(awaiting.pi).found(w, awaiting));
    need(v, stillWaiting(w, o), 409);
    return told(w, awaiting.pi, await record(w, o, awaiting, v, s.email));
  }
  need(o.checkout, "No payment link is open.", 409);
  let outcome;
  try {
    outcome = await refresh(w, o, b.op, s.email);
    if (outcome === "open" && b.op === "expire")
      outcome = await close(w, o, b.op, s.email);
  } catch (e) {
    if (b.op !== "expire" || !shut(e)) throw e;
    return await giveUp(w, o, b.op, s.email, e);
  }
  const our = words(w.data.settings),
    by = cardsBy(o.checkout.id);
  return Response.json({
    message: {
      open: `Still waiting for the ${our.person} to pay.`,
      paid: `The ${our.person} paid.`,
      held: `The ${our.person} authorized the deposit.`,
      kept: `The ${our.person} authorized the deposit, and it was already kept in ${by}. It is on the order now.`,
      lapsed: `The ${our.person} authorized the deposit, but the hold has since expired.`,
      expired: "The payment link expired.",
    }[outcome],
  });
}

// The company does not let Relay look: the store closed its account there, took Relay off it or
// ended its key. A key of Relay's own at Stripe that is wrong (401) is another matter.
const shut = (e) => [403, 404].includes(e.statusCode),
  refusedBy = (name) =>
    `${name} refused this. Look at the payment in your ${name} dashboard.`;
// Then the owner can still take a payment link or a deposit hold off the order, which nobody
// could change otherwise. A hold at Square is still there then, so the order says so, and the
// worker lets go of it when a key works (lookAtMoney in square-news.mjs).
async function giveUp(w, o, op, actor, e) {
  const { checkout, authorization } = o,
    by = cardsBy(op === "release" ? authorization : checkout.id),
    amount = o.heldNow ?? o.deposit,
    held =
      op === "release" &&
      cardsOf(authorization) === "square" &&
      !isTest(authorization) &&
      // Square does not know it at all.
      e.kind !== "gone";
  await change(w.id, o.id, async (c, w, o) => {
    if (op === "release" && o?.authorization === authorization) {
      letGo(o);
      if (held)
        askToLook(o, clock(w).today, {
          about: "hold",
          pi: authorization,
          amount,
        });
    } else if (op === "expire" && o?.checkout?.id === checkout.id) {
      const { id, amount, hold } = checkout;
      delete o.checkout;
      // Square only refuses this while somebody's try to pay there has no answer.
      if (cardsOf(id) === "square")
        askToLook(o, clock(w).today, {
          about: "page",
          pi: id,
          amount,
          ...(hold && { hold }),
        });
    } else return;
    await save(c, w, o, op, actor);
  });
  return Response.json({
    message: held
      ? `Square did not let Relay in, so ${money(w, amount)} is still held on the ${words(w.data.settings).whose("person")} card. ${e.kind === "off" ? e.say : "If the key was replaced at Square, paste the new one under Connections."} Relay releases it as soon as it can.`
      : `${by} does not let Relay look at this payment any more. It is off the order now. Look in your ${by} dashboard what became of it.`,
  });
}
// What became of a hold at Square that giveUp() took off its order. `hold` has ended by now.
export const holdGone = ({ space, order, hold }) =>
  change(space, order, async (c, w, o) => {
    const note = o && toLook(o).find((v) => v.pi === hold.id);
    if (!note) return;
    if (hold.status === "succeeded") {
      // Somebody kept it in Square after that. With another hold on the order they have to say
      // themselves what it was for.
      if (o.authorization) return;
      o.authorization = hold.id;
      await decided(c, w, o, hold);
    } else await tell(c, w, o, "released", note.amount);
    looked(o, clock(w).today, hold.id);
    await save(c, w, o, "Deposit hold ended", "Square");
  });

// ---- Refunds and deposits on hold
// These move money, and the answer can get lost. So before Relay asks, the order says
// what it asks for (`awaiting`), and keeps saying so until the answer is known: at once, from
// a webhook, at the next press or from the worker. Until then nothing else happens to
// the money of that order. Both companies do the same `id` only once.
const stillWaiting = (w, o) =>
  `Relay asked ${cardsBy(o.awaiting.pi)} to ` +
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
// The company did not do what the store asked for, or nobody can know (`unsure`). That stands on the
// order, for Overview: whoever pressed may have read it on the screen and gone home, and a
// customer waits for their money all the same. `ask` keeps what a refund would carry that Relay
// gives up on without a trace, so that it is known if it comes to light later (givenUp).
const undone = (w, o, { op, pi, amount, at }, { unsure, ask } = {}) =>
  note(o, clock(w).today, {
    op,
    pi,
    ...(amount ? { amount } : {}),
    ...(unsure ? { unsure } : {}),
    ...(ask ? { ask, since: at } : {}),
  });
// A refund that was made goes on the order, once, whoever hears of it first. Of one that was
// not made the owners hear, unless they pressed the button just now. `ask` is the `id` it was
// asked for with, or as much of it as fits: Square's news has the first 32 letters.
async function refunded(c, w, o, refund, ask, actor) {
  const { id, status, amount, payment_intent } = refund,
    asked = !!ask && !!o.awaiting?.id.startsWith(ask) && o.awaiting,
    known = o.payments.find((p) => p.refund === id);
  if (asked) delete o.awaiting;
  // Found at last: nobody has to look for it any more.
  for (const v of o.undone || [])
    if (v.ask && ask?.startsWith(v.ask)) delete v.ask;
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
    if (asked && ["Stripe", "Square"].includes(actor))
      await notDone(c, w, o, asked);
    return "declined";
  }
  const pi = payment_intent?.id || payment_intent,
    p =
      o.payments.find((p) => p.pi === pi && p.remaining >= amount) ||
      sourcePayment(o, pi),
    pending = status !== "succeeded";
  if (p) {
    // Nobody knew of this refund for a while, and the store gave its money back by hand. What went
    // back to the card since then came out of the same payment, so that cash was of other money.
    let short = amount - p.remaining;
    for (const row of o.payments.toReversed()) {
      const n = Math.min(row.card || 0, Math.max(0, short));
      if (!n) continue;
      if (!(row.card -= n)) delete row.card;
      p.remaining += n;
      o.cardPaid += n;
      short -= n;
    }
    p.remaining = Math.max(0, p.remaining - amount);
  }
  refundRow(w, o, { id, pi, amount, deposit: p?.deposit, pending });
  if (asked?.waive) waive(o, o.payments.at(-1));
  if (asked?.owed) o.payments.at(-1).owed = true;
  if (!pending)
    await tell(c, w, o, "refund", amount, { again: asked?.owed, pi });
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
    const amount = o.heldNow ?? o.deposit;
    letGo(o);
    await tell(c, w, o, "released", amount);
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
    await save(
      c,
      w,
      o,
      asked?.op || `Checked ${cardsBy(intent.id)} payment`,
      actor,
    );
    return outcome;
  });
function told(w, pi, outcome) {
  need(outcome !== "declined", "Refund declined.", 409);
  return Response.json({
    message: {
      pending: `${cardsBy(pi)} has not finished this refund yet. It counts on the order already. Relay emails the ${words(w.data.settings).person} when it goes through, and you if it fails.`,
      lapsed: "The deposit hold had already expired.",
    }[outcome],
  });
}
const notDone = (c, w, o, asked, unknown) =>
  notifyOwners(
    c,
    w,
    (unknown
      ? "Look at a payment in " + cardsBy(asked.pi)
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
      `, and ${cardsBy(asked.pi)} did not answer then. ` +
      (unknown
        ? `Now it does not let Relay look at this payment any more, so Relay does not know whether that worked. Look in your ${cardsBy(asked.pi)} dashboard before you do it again.`
        : "Now it is certain that it did not happen. Do it again from the order if you still want to.") +
      " Until that is settled the order stands under “Needs attention” on Overview.",
  );
// Square may have made a refund after all that Relay gave up on without a trace, and would then
// give the money back twice. So before a new refund of the same payment is asked for, Relay looks
// for those. `asked` is on the order already, and nothing was sent for it. Returns the error if
// Square lets nobody look.
async function lookBack(w, o, asked, actor) {
  const { pi } = asked,
    freed = (fn) =>
      change(w.id, o.id, async (c, w, o) => {
        if (o?.awaiting?.id !== asked.id) return;
        await fn(c, w, o);
      });
  for (const earlier of givenUp(o, clock(w).today)) {
    if (earlier.pi !== pi) continue;
    let there;
    try {
      there = await answered(companyOf(pi).found(w, earlier));
    } catch (e) {
      if (refused(e)) return e;
      await freed(async (c, w, o) => {
        delete o.awaiting;
        w.data.rev++;
        await saveStore(c, w);
      });
      throw e;
    }
    if (!there) continue;
    let outcome;
    await freed(async (c, w, o) => {
      outcome = await refunded(c, w, o, there.refund, earlier.id, actor);
      // One that failed was no refund, and the new one goes on.
      if (outcome !== "declined") delete o.awaiting;
      await save(c, w, o, "refund", actor);
    });
    need(
      outcome === "declined",
      `${cardsBy(pi)} did the earlier refund after all. It is on the order now. Look at what is left before you refund again.`,
      409,
    );
  }
}
// Square can hold less than the whole deposit: an amount that was lowered, and then not kept.
// The order knows it, and nobody keeps more than there is.
async function stillHeld(w, o, { op, amount }, { held, partial }) {
  if (held === undefined) return;
  const pi = o.authorization;
  if (held !== (o.heldNow ?? o.deposit))
    await change(w.id, o.id, async (c, w, o) => {
      if (o?.authorization !== pi) return;
      if (held === o.deposit) delete o.heldNow;
      else o.heldNow = held;
      await saveStore(c, w);
    });
  if (op !== "capture") return;
  need(
    amount <= held,
    `Only ${currencyAmount(held, w.data.settings.currency || "USD", true)} of this deposit is still held. You can keep up to that much.`,
    409,
  );
  need(
    amount === held || partial !== false,
    `${cardsBy(pi)} cannot keep part of this hold. Keep all of it, and refund the rest from the order.`,
    409,
  );
}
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
    companyOf(p.pi).ready();
    return { ...v, asked: await mark(c, w, o, b, p.pi) };
  });
  // What is known without asking: that the company will say no. And whether it was asked before.
  let no, repeated;
  if (asked) no = await lookBack(w, o, asked, s.email);
  else if (o.awaiting) {
    // Pressed again. What became of the last time comes first.
    asked = o.awaiting;
    const again =
        op === asked.op &&
        (op === "release" || amount === asked.amount) &&
        (op !== "refund" || b.pi === asked.pi),
      by = cardsBy(asked.pi),
      v = await answered(companyOf(asked.pi).found(w, asked));
    repeated = true;
    if (v) {
      const outcome = await record(
        w,
        o,
        asked,
        v,
        // One who pressed something else hears of it by email.
        again ? s.email : by,
      );
      need(
        again,
        by +
          " answered about what you did before that. Refresh this order first.",
        409,
      );
      return told(w, asked.pi, outcome);
    }
    need(again, stillWaiting(w, o), 409);
    // Unless the worker gave up on it a moment ago.
    await change(w.id, o.id, async (c, w, o) => {
      need(o?.awaiting?.id === asked.id, refreshOrder, 409);
      o.awaiting.at = Date.now();
      await saveStore(c, w);
    });
  } else {
    const pi = o.authorization,
      by = cardsBy(pi);
    let intent;
    try {
      intent = await answered(companyOf(pi).hold(w, pi));
    } catch (e) {
      if (op !== "release" || !shut(e)) throw e;
      return await giveUp(w, o, op, s.email, e);
    }
    if (["succeeded", "canceled"].includes(intent.status)) {
      const outcome = await record(w, o, null, { intent }, s.email);
      if (outcome !== "kept") return told(w, pi, outcome);
      return Response.json({
        message:
          `This deposit was already kept in ${by}: ` +
          money(w, intent.amount_received) +
          ". It is on the order now.",
      });
    }
    need(
      intent.status === "requires_capture",
      `${by} shows this deposit as ${intent.status}. Check the ${by} dashboard.`,
      409,
    );
    await stillHeld(w, o, b, intent);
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
  const by = cardsBy(asked.pi);
  let v;
  try {
    if (no) throw no;
    v = await companyOf(asked.pi).ask(w, o, asked);
  } catch (e) {
    console.error(by, op, e.code || e.type || e.message);
    need(
      refused(e),
      `${by} did not answer. Relay asked it to ` +
        awaited({ awaiting: asked }, (v) => money(w, v)) +
        ` and does not know yet whether that worked. It keeps asking, and puts it on the order or emails you. Do not do it in ${by} as well.`,
      503,
    );
    // That Square lets nobody in now says nothing about what it did the first time.
    need(
      !(repeated && (e.unsent || (e.square && shut(e)))),
      [stillWaiting(w, { awaiting: asked }), e.say].filter(Boolean).join(" "),
      503,
    );
    await change(w.id, o.id, async (c, w, o) => {
      if (o?.awaiting?.id !== asked.id) return;
      delete o.awaiting;
      // One that only has to wait is no fault that somebody has to settle.
      if (!e.later) undone(w, o, asked);
      await save(c, w, o, `${by} refused to ${op}`, s.email);
    });
    need(false, e.say || refusedBy(by), 409);
  }
  return told(w, asked.pi, await record(w, o, asked, v, s.email));
}
// Which company the worker asks about this order, "stripe", "square" or "": it owes an answer, or
// the card page has ended and nobody said how, as when a webhook got lost. That is usually known
// before the email about the request leaves (waits in emails.mjs). Stripe is asked for a day. Of
// a page of Square, which is Relay's own, there is no news, so it is asked until it is known.
export function unsettled({ awaiting, checkout }) {
  if (awaiting) return cardsOf(awaiting.pi);
  const late = Date.now() - checkout?.until,
    by = cardsOf(checkout?.id);
  return late > 0 && (by === "square" || late < 86400000) ? by : "";
}
// Finds out for the worker what became of the orders in `list` ({space, id}). What the company
// does not know of after its `patience` never got there. When it has not let Relay look for an
// hour, nobody will ever know.
export async function askAgain(list, signal) {
  let fault;
  for (const { space, id } of list) {
    if (signal?.aborted) break;
    let by;
    try {
      const w = await one(pool, "select * from spaces where id=$1", space),
        o = w?.data.orders.find((v) => v.id === id),
        asked = o?.awaiting,
        age = Date.now() - asked?.at;
      by = cardsBy(asked ? asked.pi : o?.checkout?.id);
      if (o && !asked && unsettled(o))
        // If this never works, somebody can still press "Check payment status".
        await refresh(w, o, `Checked ${by} payment`, "Relay", signal).catch(
          (e) =>
            console.error(
              "How a card page ended is not known yet",
              space,
              id,
              e.code || e.type || e.message,
            ),
        );
      if (!(age > 60000)) continue;
      const company = companyOf(asked.pi);
      let unknown = false;
      const v = await company.found(w, asked, signal).catch((e) => {
        if (!shut(e) || age < 3600000) throw e;
        unknown = true;
      });
      if (v) await record(w, o, asked, v, by);
      else if (age >= company.patience)
        await change(space, id, async (c, w, o) => {
          // Answered or pressed again meanwhile.
          if (o?.awaiting?.at !== asked.at) return;
          delete o.awaiting;
          undone(w, o, asked, {
            unsure: unknown,
            // Square never says that its list is complete, so it is looked for on (givenUp).
            ask:
              asked.op === "refund" &&
              cardsOf(asked.pi) === "square" &&
              asked.id.slice(0, 32),
          });
          await notDone(c, w, o, asked, unknown);
          await save(c, w, o, `${by} did not ${asked.op}`, by);
        });
    } catch (e) {
      fault = e;
      console.error(
        `No answer from ${by} yet`,
        space,
        id,
        e.code || e.type || e.message,
      );
    }
  }
  if (fault) throw fault;
}
// What the customer's own pages ask for: the pay page (app/balance) what its link is for, and
// "Request received" whether it still stands. They can leave the card page before anybody knows
// whether their try to pay worked. Until then there is {trying: {id, amount, hold}}, and whoever
// asks again with that id as `tried` hears {nothing: true} once it is known that no charge was found.
async function askedFor(b) {
  const now = () =>
    tx(async (c) => {
      const w = await one(c, "select * from spaces where slug=$1", b.slug);
      if (b.op === "waiting") return { w, ...stillWaits(w, b) };
      const o = linkedOrder(w, b);
      return { w, o, said: linked(w, o) };
    });
  let { w, o, said } = await now();
  const { id, amount, hold } = o?.checkout || {},
    trying = id && (await companyOf(id).trying(id)),
    tried = String(b.tried || "");
  // It was only found out now, so the order says something else by now.
  if (trying === "known") ({ o, said } = await now());
  return {
    ...said,
    ...(trying === "unknown" && { trying: { id, amount, hold: !!hold } }),
    ...(o &&
      cardsOf(tried) === "square" &&
      (await square.nothing(w, o, tried)) && { nothing: true }),
  };
}
export async function pay(req) {
  let b;
  try {
    b = await req.json();
    const shop = ["balance", "online", "accept", "waiting"].includes(b.op);
    await guard(req, b, { shop });
    need(!shop || (await atHome(req, { slug: b.slug })), NO_LINK, 404);
    if (b.op === "accept") return await acceptQuote(req, b);
    if (["balance", "waiting"].includes(b.op))
      return Response.json(await askedFor(b));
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
    const by = e.square ? "Square" : "Stripe";
    console.error(by, b.op, e.code || e.type);
    return Response.json(
      { error: b.op === "online" ? NO_CARDS : e.say || refusedBy(by) },
      { status: 409 },
    );
  }
}

// ---- What the two companies tell by themselves
// Puts it on the order, once, whoever hears of it first. Gives the answer for their webhook.
//   by            "Stripe" or "Square"
//   event         the id of the news, if it can come twice
//   space, order  the store's id and the number of the order
//   mine(w)       whether it came from this store's account
//   action        what the activity log says
// and one of
//   refund, ask   {id, status, amount, payment_intent}, and what refunded() calls `ask`
//   hold          an intent that has ended, as hold() gives it (stripe.mjs)
//   page          {session, state} of a card page that has ended
//   failed        a try to pay that did not work: only a line in the log
export async function heard(v) {
  const { by, event, space, order, action, refund, hold, page } = v;
  let tooMuch;
  const apply = () =>
    tx(async (c) => {
      if (
        event &&
        !(await one(
          c,
          "insert into events(id) values($1) on conflict do nothing returning id",
          event,
        ))
      )
        return Response.json({});
      const w = await one(
        c,
        "select * from spaces where id=$1 for update",
        space,
      );
      need(w && (!v.mine || v.mine(w)));
      const o = w.data.orders.find((x) => String(x.id) === String(order));
      need(o);
      if (refund) {
        await sweep(c, w); // refunds that waited for Stripe before they counted at once
        const done = o.payments?.find(
            (p) => p.refund === refund.id && !p.reversed,
          ),
          failed = ["failed", "canceled"].includes(refund.status);
        if (done?.pending && refund.status === "succeeded") {
          delete done.pending;
          await tell(c, w, o, "refund", -done.amount, {
            again: done.owed,
            pi: done.pi,
          });
        } else if (done && failed) {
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
          if (asksTooMuch(o)) tooMuch = { w, o };
        } else if (!done && v.ask) {
          // One Relay asked for and has not heard about yet.
          await refunded(c, w, o, refund, v.ask, by);
        } else return Response.json({});
        if (failed || refund.status === "succeeded")
          looked(o, clock(w).today, refund.id);
      } else if (hold) {
        // A cancel for a hold that nobody at the store let go of means that it lapsed
        // (or it was canceled outside Relay): tell the owner.
        if (o.authorization !== hold.id) return Response.json({});
        await decided(c, w, o, hold);
      } else if (v.failed) {
        await audit(c, w.id, by, "Payment failed #" + o.id);
        return Response.json({});
      } else if (!(await settle(c, w, o, page.session, page.state)))
        return Response.json({});
      await save(c, w, o, action, by);
      return Response.json({});
    });
  try {
    const done = await inTurn(space, apply);
    if (tooMuch) await closeIt(tooMuch, by);
    return done;
  } catch (err) {
    return failure(err);
  }
}
// What Stripe sends to /hooks.
export async function webhook(req) {
  let e;
  try {
    e = await verified(req);
  } catch {
    return wrongSignature();
  }
  const v = e.data.object,
    news = {
      "checkout.session.completed": { page: { session: v, state: "complete" } },
      "checkout.session.expired": { page: { session: v, state: "expired" } },
      "payment_intent.canceled": { hold: v },
      "payment_intent.payment_failed": { failed: true },
      "refund.created": { refund: v },
      "refund.updated": { refund: v },
      "refund.failed": { refund: v },
    };
  if (!Object.hasOwn(news, e.type) || !v.metadata?.business)
    return Response.json({});
  return await heard({
    by: "Stripe",
    event: e.id,
    space: v.metadata.business,
    order: v.metadata.order,
    mine: (w) => e.account && w.prefs.account === e.account,
    action: e.type,
    ask: v.metadata.ask,
    ...news[e.type],
  });
}
// Money for a card page that is not on its order any more: it was taken off before anybody knew
// how it ended, or somebody was charged for it once more (`second`). It goes on the order once,
// whatever became of that, and the owners decide. `page` and `pi` are marked ids (app/cards.js).
export async function lateMoney({ space, order, page, pi, amount, second }) {
  let tooMuch;
  await change(space, order, async (c, w, o) => {
    if (w.data.orders.some((v) => v.payments?.some((p) => p.pi === pi))) return;
    // Square tells of one payment more than once, and not all of them end on an order.
    if (
      !(await one(
        c,
        "insert into events(id) values($1) on conflict do nothing returning id",
        pi,
      ))
    )
      return;
    const paid = money(w, amount) + " was paid by card",
      // What somebody at the store has looked at and settled is not counted once more.
      settled = o?.undone?.some(
        (v) => v.op === "settled" && v.pi === page && v.seen,
      );
    if (o && !settled) {
      ledger(w, o, { amount, pi, remaining: amount });
      noteOver(o);
      looked(o, clock(w).today, page);
      if (asksTooMuch(o)) tooMuch = { w, o };
      await save(c, w, o, "Late card payment", cardsBy(pi));
    }
    if (isTest(pi)) return;
    const by = cardsBy(pi),
      [subject, text] = !o
        ? [
            "Late card payment",
            `${paid} for booking #${order}, which is not in Relay any more. If it is not owed, refund it in ${by}.`,
          ]
        : settled
          ? [
              "Late card payment",
              `${by} says now that ${paid} for booking #${order}. You had looked at that page already, so Relay changed nothing. See that the order has it once.`,
            ]
          : second
            ? [
                "Second card payment",
                `Booking #${order} was paid by card twice: another ${money(w, amount)} came for a page that was paid already. Both are on the order now. Refund what is too much from the order.`,
              ]
            : [
                "Late card payment",
                `${paid} on a page that had been taken off booking #${order}. It is on the order now. If it is not owed, refund it from the order.`,
              ];
    await notifyOwners(c, w, `${subject} · booking #${order}`, text);
  });
  if (tooMuch) await closeIt(tooMuch, cardsBy(pi));
}
const UNTIL_THEN =
  " Until that is settled the order stands under “Needs attention” on Overview.";
// Nobody can tell how a card page ended, so it comes off the order. `why` is "access" when Square
// does not let Relay look, and "sum" when it took another amount (`took`) than the page asked for.
// The owners hear of it once, and only for real money (`test` says that it was none).
export const pageLost = ({
  space,
  order,
  page,
  amount,
  hold,
  took,
  why,
  test,
}) =>
  change(space, order, async (c, w, o) => {
    if (!o) return;
    const open = o.checkout?.id === page;
    if (open) delete o.checkout;
    const told =
      !test &&
      askToLook(o, clock(w).today, {
        about: "page",
        pi: page,
        amount,
        ...(hold && { hold }),
        ...(why === "sum" && { took }),
      });
    if (!open && !told) return;
    if (told)
      await notifyOwners(
        c,
        w,
        "Look at a payment in Square · booking #" + order,
        (why === "sum"
          ? `Square took ${money(w, took)} for booking #${order}, and the card page asked for ${money(w, amount)}. Relay did not put it on the order. Look at it in your Square dashboard, and record it on the order or refund it there.`
          : `Somebody tried to ${hold ? "authorize the deposit of " + money(w, amount) : "pay " + money(w, amount)} for booking #${order}${hold ? "" : " by card"}, and Square did not answer then. Now it does not let Relay look any more, so Relay does not know whether that worked. Paste a new key under Connections and Relay finds out by itself, or look in your Square dashboard.`) +
          UNTIL_THEN,
      );
    await save(c, w, o, "Square did not say how a card page ended", "Square");
  });
// The same of a refund that was on its way when Square stopped to let Relay look. It goes on
// counting as given back.
export const refundLost = ({ space, order, refund, amount }) =>
  change(space, order, async (c, w, o) => {
    if (
      !o ||
      !askToLook(o, clock(w).today, { about: "refund", pi: refund, amount })
    )
      return;
    await notifyOwners(
      c,
      w,
      "Look at a payment in Square · booking #" + order,
      `Square had not finished the refund of ${money(w, amount)} for booking #${order}, and now it does not let Relay look any more. Paste a new key under Connections and Relay finds out by itself, or look in your Square dashboard.` +
        UNTIL_THEN,
    );
    await save(c, w, o, "Square did not say how a refund ended", "Square");
  });
