import {
  active,
  billDays,
  busy,
  closedOn,
  date,
  dayText,
  broken,
  charged,
  deposit,
  depositRule,
  duration,
  full,
  ended,
  left,
  subtotal,
  total,
  restriction,
  inStock,
  rainCheck,
  savable,
  waive,
  waived,
  spared,
  takeOff,
  openRefunds,
  settleBack,
  bookedPrice,
  paidFor,
  tooMuch,
  mostOff,
  missingCharge,
  missingOpen,
  shutAt,
  spanText,
  stamp,
  stillLines,
  stillQty,
  comesBack,
  returnable,
  firstMoneyDay,
  fullDay,
  typed,
  lineText,
  lineTotal,
  cover,
  untaxedFee,
  isDelivery,
  asBooked,
  byHour,
  terms,
} from "./lib.js";
import { papers } from "./papers.js";
import { canGive, crewOf, crewsOf, hasLeg, onDay } from "./stops.js";
import { firstPayment, quoteUntil } from "./quotes.js";
import { limitFull, takeAnyway } from "./limit.js";
import { cash } from "./areas.js";
import { paymentsOf, personKey } from "./figures.js";
import { cleanWords, words } from "./words.js";
import { cardsBy } from "./cards.js";
import { failedRefunds, looked, note, stillOwed } from "./refunds.js";
// A broken rule, worded for whoever pressed the button: status 400 lets it reach them.
// `more` goes to the page with it.
function check(v, msg, more) {
  if (!v) throw Object.assign(Error(msg), { status: 400, more });
}
const clean = (s, n = 140) =>
  String(s ?? "")
    .trim()
    .slice(0, n);
function amount(v, max = 10000000) {
  let n = Number(v || 0);
  check(
    Number.isSafeInteger(n) && n >= 0 && n <= max,
    "Check the amount or quantity.",
  );
  return n;
}
const valid = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && date(0, v) === v;
const next = (a) => 1 + Math.max(0, ...a.map((x) => x.id));
// The store's own date (d.today, set by the caller), so that money taken on the evening of
// the 31st counts for that month and not for the next.
const day = (d) => d.today || date();
export function init(d) {
  for (const k of [
    "coupons",
    "blocks",
    "documents",
    "rules",
    "tasks",
    "kits",
    "groups",
  ])
    d[k] ??= [];
}
// A request that nobody has paid, and the store has not taken.
const waits = (o) => o.status === "Requested" && !o.paid;
// Whether it does not even have a card page open. Until then its customer can still use its
// code for another one, and codeGone() below sees to it that they pay with it once.
const unpaid = (o) => waits(o) && !o.checkout && !o.authorization;
export const uses = (d, code, but) =>
  d.orders.filter(
    (o) =>
      o.id !== but &&
      o.code === code &&
      !["Canceled", "Draft"].includes(o.status),
  );
// Which orders with a code are of the same customer as `r`: those of their record and, where
// the address on it is theirs for sure, of every other record with it. Anybody can type an
// address, so an order with a code from somebody who had not shown it to be theirs has
// `codeBefore`, and is judged by its own record alone: whatever it was told would tell them
// about that address.
function theirs(d, r) {
  const at = (p) => clean(p?.email).toLowerCase(),
    addr = r.codeBefore ? "" : at(d.people.find((p) => p.id === r.c)),
    ids = new Set(
      addr ? d.people.filter((p) => at(p) === addr).map((p) => p.id) : [],
    );
  return (o) => (!!r.c && o.c === r.c) || ids.has(o.c);
}
// The first of these orders that used up a code for the customer of `r`. One that somebody
// else may have sent in with their address does so only once it is paid or taken.
const spentOn = (d, r, orders) => {
  const own = theirs(d, r);
  return orders.find(
    (o) => own(o) && !(o.codeBefore && waits(o) && o.c !== r.c),
  );
};
// What the store reads on such an order when the code works once for each customer and was
// used with the same address on another one, or "". The customer was not told.
export function codeNote(d, o) {
  if (!o.codeBefore || !o.coupon?.once) return "";
  const own = theirs(d, { c: o.c }),
    also = uses(d, o.code, o.id).filter((x) => own(x) && !waits(x));
  return also.length
    ? `${o.code} was also used with this email on order` +
        (also.length > 1 ? "s " : " ") +
        also.map((x) => "#" + x.id).join(", ") +
        `. It works once per ${words(d.settings).person}.`
    : "";
}
// The booking that has used up the code of a request nobody has paid yet, or nothing.
export function codeGone(d, o) {
  const v = o.code && unpaid(o) && d.coupons?.find((v) => v.name === o.code),
    used = v ? uses(d, v.name, o.id).filter((x) => !unpaid(x)) : [];
  return v?.once || (v?.limit && used.length >= v.limit)
    ? spentOn(d, o, used)
    : undefined;
}
// Whether a coupon for collections is for an item, by the collections of today.
const inGroups = (d, v, id) =>
  d.groups.some((g) => v.ids.includes(g.id) && g.ids.includes(id));
// What is taken off an order: for its customer or by hand, and with the coupon `v`. `most` is
// all that anything can be taken off. A charge that came later is no part of it. Both are worked
// out from the full price, but the coupon pays for no more than the discount in percent leaves of
// its items. Otherwise an item that it pays for would make the rest of the order cheaper. One
// from before (without `capped`) did, and an order that was booked with it keeps that.
function cuts(d, r, v, publicOrder) {
  const lines = r.lines.filter((l) => !l.noDiscount),
    extras = r.extras?.filter((l) => !l.after),
    most = subtotal({ ...r, lines, extras }),
    pct = publicOrder ? 0 : amount(r.pct, 10000),
    byHand = !publicOrder && r.fixedMode,
    share = (sum) => Math.round((sum * (pct || r.off || 0)) / 10000),
    eligible = !v
      ? []
      : lines.filter(
          (l) =>
            v.scope === "All products" ||
            (v.scope === "Specific products"
              ? v.ids.includes(l.id)
              : // What it was for when they booked, if the order knows it.
                (v.items?.includes(l.id) ?? inGroups(d, v, l.id))),
        ),
    base = subtotal({ ...r, lines: eligible, fee: 0, extras: [] });
  return {
    most,
    eligible,
    customer: byHand ? Math.min(most, amount(r.fixed)) : share(most),
    coupon: !v
      ? 0
      : Math.min(
          base - (v.capped && !byHand ? share(most) - share(most - base) : 0),
          v.kind === "Percentage"
            ? Math.round((base * v.value) / 10000)
            : v.value,
        ),
  };
}
const off = (cut) => Math.min(cut.most, cut.customer + cut.coupon);
// `was` is the order as it was saved. It keeps what it was booked with: its tax rate, its
// customer's discount, its coupon and the rule of its deposit, whatever the store changed since.
// (Its items keep their prices: asBooked in lib.js.) Without it all of this is today's. `saved`
// is that order also where it gets today's prices: what the store agreed on with this customer
// since, a price that stayed and what came off for good, is on it either way. `capped` is how
// a coupon counts that is new on it (cuts above).
export function priceOrder(d, r, publicOrder, was, saved = was, capped = true) {
  const our = words(d.settings),
    c = d.people.find((c) => c.id === r.c),
    same = was?.c === r.c ? was : null;
  r.off = same?.off ?? c?.discount ?? 0;
  if (saved) {
    // It is about one code and one customer.
    r.codeBefore =
      saved.code === r.code && saved.c === r.c ? saved.codeBefore : undefined;
    const rest = withoutGone(saved, r);
    if (rest !== saved) {
      const { adjust, spared, payments } = rest;
      Object.assign(r, { adjust, spared, payments });
      saved = rest;
    }
    keepTime(saved, r);
  }
  // The coupon stays as the order got it. On a booking it is not used again either, and it is
  // the store that changes the booking. On a draft it still has to be good today.
  const now = r.code ? d.coupons.find((v) => v.name === r.code) : undefined,
    again = !!r.code && same?.code === r.code,
    had = again && same.status !== "Draft",
    v = again ? same.coupon || now : now && { ...now, capped },
    // The holds() below say it beside the code on the page of the store.
    holds = (ok, msg) => check(ok, msg, { coupon: true });
  if (r.code) holds(had ? v : now?.enabled, "Coupon not active.");
  r.coupon =
    v?.scope === "Specific collections"
      ? {
          ...v,
          items: r.lines
            .map((l) => l.id)
            .filter((id) =>
              v.items && same.lines.some((l) => l.id === id)
                ? v.items.includes(id)
                : inGroups(d, v, id),
            ),
        }
      : v;
  const cut = cuts(d, r, r.coupon, publicOrder);
  if (r.code)
    holds(
      !cut.customer || v.stack,
      `This code cannot be combined with ${our.a("person")} discount.`,
    );
  if (r.code && !had) {
    const sum = subtotal(r);
    holds(
      (!now.start || now.start <= r.start) && (!now.end || r.end <= now.end),
      `${now.name} is for dates ` +
        [
          now.start && "from " + dayText(now.start),
          now.end && "until " + dayText(now.end),
        ]
          .filter(Boolean)
          .join(" ") +
        ".",
    );
    holds(
      sum >= now.minimum,
      `${now.name} needs at least ${cash(d.settings, now.minimum)} before tax. This ${our.booking} comes to ` +
        `${cash(d.settings, sum)}, so ${cash(d.settings, now.minimum - sum)} is missing.`,
    );
    const own = theirs(d, r),
      used = uses(d, now.name, r.id).filter((o) => !(unpaid(o) && own(o)));
    holds(!now.limit || used.length < now.limit, "Coupon limit reached.");
    const spent = now.once && spentOn(d, r, used);
    holds(
      !spent,
      !publicOrder
        ? `This ${our.person} already used ${now.name}. It works once for each.`
        : spent?.status === "Requested" && !spent.paid
          ? `Your earlier request has ${now.name}, which works once for each ${our.person}. Pay for that one, or leave the code out here.`
          : `You already used ${now.name}. It works once for each ${our.person}.`,
    );
    holds(cut.eligible.length, "No eligible items for this coupon.");
  }
  r.discount = off(cut);
  r.tax = same?.tax ?? c?.customerTax ?? d.settings.tax;
  // Always written. A delivery that is new on the order gets the answer of today.
  r.feeExempt =
    same && isDelivery(same) && isDelivery(r)
      ? !!same.feeExempt
      : untaxedFee(d.settings, r);
  if (saved) settle(saved, r, Infinity, !same);
  const what = (o) =>
    JSON.stringify([bookedPrice(o), o.lines.map((l) => [l.id, l.qty])]);
  r.secured = depositRule(d.settings, r, d.products, c, same?.secured);
  r.deposit =
    same && what(same) === what(r)
      ? same.deposit || 0
      : deposit(d.settings, r, d.products, c);
}
// A draft as it was saved, with the prices of today: they decide whether it can be sent or
// booked as it is. That its coupon counts another way now (cuts above) is no reason against it.
export function priceAgain(d, o) {
  const cost = () => total(o) + " " + (o.deposit || 0),
    was = cost();
  if (o.code && !o.coupon?.capped) {
    priceOrder(d, o, false, null, null, false);
    if (cost() === was) return;
  }
  priceOrder(d, o);
}
// By the day, what is charged by the hour would cost 24 of them. An order that was booked so
// keeps its price.
export function checkTimes(d, r, was) {
  const l =
    !r.timed &&
    r.lines.find(
      (l) =>
        byHour(l) &&
        !(was && !was.timed && was.lines.some((v) => v.id === l.id)),
    );
  check(
    !l,
    l &&
      `${l.name} is charged by the hour. Set the start and end times of this ${words(d.settings).booking}.`,
    { at: "times" },
  );
}
// The order in a form with the prices it will be saved with: those of `was`, the order as
// it was saved, or today's. `other` is what it would come to with the other ones, where
// that is not the same.
export function priceForm(d, x, saved) {
  const priced = (was) => {
      const lines = x.lines.map((l) => {
          const p = asBooked(
            d.products.find((p) => p.id === l.id),
            was,
          );
          return { ...l, ...terms(p), name: p.name };
        }),
        r = { ...x, lines };
      checkTimes(d, r, was);
      priceOrder(d, r, false, was, saved);
      return r;
    },
    now = priced(x.today ? null : saved);
  let other;
  if (saved)
    try {
      other = priced(x.today ? saved : null);
    } catch {
      // Its coupon is over, for example: the order cannot have today's prices.
    }
  const same =
    !other || (total(other) === total(now) && other.deposit === now.deposit);
  return { now, other: same ? null : other };
}
function issue(d, o, kind) {
  check(
    ["Invoice", "Quote", "Contract"].includes(kind),
    "Choose a document type.",
  );
  // A store whose own contract covers this kind of document signs that one, so this
  // record of the booking carries no terms to sign (d.ownContracts, like
  // automationsDisabled, is set by the caller and never saved).
  const own = d.ownContracts?.includes(
    { Quote: "quote", Contract: "agreement" }[kind],
  );
  const id = next(d.documents);
  d.documents.unshift({
    id,
    kind,
    ...(own ? { own } : {}),
    created: day(d),
    order: structuredClone(o),
    name: d.people.find((c) => c.id === o.c).name,
    billing: ((c) =>
      c?.address
        ? [[c.first, c.last].filter(Boolean).join(" "), c.address, c.country]
            .filter(Boolean)
            .join("\n")
        : "")(d.people.find((c) => c.id === o.c)),
    business: d.settings.name,
    terms: own ? "" : d.settings.terms || "",
    final: false,
  });
}
export function trigger(d, o, event) {
  if (d.automationsDisabled) return;
  for (const r of d.rules.filter((r) => r.enabled && r.event === event)) {
    const person = d.people.find((p) => p.id === o.c);
    const fields = {
      "Order total": total(o) / 100,
      "Order balance due": (total(o) - o.paid) / 100,
      "Customer orders": d.orders.filter(
        (v) => v.c === o.c && !["Draft", "Canceled"].includes(v.status),
      ).length,
      "Number of items": o.lines.reduce((v, l) => v + l.qty, 0),
      Coupon: o.code,
      "Order tags": o.tags,
      "Customer tags": person.tags,
      Product: o.lines.map((l) => l.name).join(", "),
      "Order status": o.status,
      "Payment status":
        o.paid >= total(o) ? "Paid" : o.paid ? "Partially paid" : "Payment due",
    };
    if (
      r.groups?.length &&
      !r.groups.some((g) =>
        g.every((c) => {
          const a = String(fields[c.field] ?? "").toLowerCase(),
            b = c.value.toLowerCase();
          return c.op === "at least"
            ? +a >= +b
            : c.op === "less than"
              ? +a < +b
              : c.op === "contains"
                ? a.includes(b)
                : c.op === "excludes"
                  ? !a.includes(b)
                  : a === b;
        }),
      )
    )
      continue;
    for (const { action, text } of [r, ...(r.more || [])]) {
      if (action === "Tag customer" || action === "Tag order") {
        const obj = action === "Tag customer" ? person : o;
        obj.tags = [
          ...new Set([...(obj.tags || "").split(", "), text].filter(Boolean)),
        ].join(", ");
      } else if (action === "Finalize invoice") {
        // A draft from before the order changed is not the invoice any more.
        let doc = d.documents.find(
          (x) =>
            x.order.id === o.id &&
            x.kind === "Invoice" &&
            !x.final &&
            total(x.order) === total(o),
        );
        if (!doc) {
          issue(d, o, "Invoice");
          doc = d.documents[0];
        }
        doc.final = true;
      } else if (action === "Create task")
        d.tasks.unshift({
          id: next(d.tasks),
          name: r.name,
          order: o.id,
          event,
          created: day(d),
          text,
          done: false,
        });
      else issue(d, o, action.slice(7, 8).toUpperCase() + action.slice(8));
    }
  }
}
// What a draft costs is worked out again when it becomes a booking. Another price than the
// one it was saved with, or that the customer was sent, is never booked without a word.
function priceDraft(d, o) {
  const was = structuredClone(o),
    { quote: q, agreement: a } = o,
    quoted =
      (["sent", "accepted"].includes(q?.status) && !q.outdated) ||
      (a?.kind === "quote" &&
        ["sent", "viewed", "signed"].includes(a.status) &&
        !a.outdated),
    say = (v) =>
      cash(d.settings, total(v)) +
      ((was.deposit || 0) === (o.deposit || 0)
        ? ""
        : " with a security deposit of " + cash(d.settings, v.deposit || 0));
  priceAgain(d, o);
  check(
    total(o) === total(was) && (o.deposit || 0) === (was.deposit || 0),
    "Prices, tax or discounts changed since " +
      (quoted
        ? `the ${words(d.settings).person} was sent this quote`
        : "this draft was saved") +
      ". It says " +
      say(was) +
      " and would now be " +
      say(o) +
      ". Press “Edit order” to choose which of the two it gets, and reserve it there.",
  );
  check(total(o) >= o.paid, "Check paid amount.");
  // What they were told to pay first, whatever the store's rule has become since.
  if (quoted && q) o.upfront = q.now;
}
// Rain checks this customer can still use, from their canceled bookings. Every guest
// checkout makes a record, so they may be under another record of the same person.
export function rainChecks(d, c, today) {
  const key = (id) => personKey(d.people.find((p) => p.id === id) || { id });
  return d.orders.filter((o) => rainCheck(o, today) > 0 && key(o.c) === key(c));
}
// Puts a rain check toward another booking. The money moves with its card payments, so it
// is counted once and can still be refunded to the card from the booking that has it.
function spendCredit(d, o, from) {
  const old = d.orders.find((v) => v.id === from),
    today = day(d);
  check(
    o && ["Draft", "Requested", "Reserved", "Out"].includes(o.status),
    "Choose an open booking.",
  );
  check(
    rainChecks(d, o.c, today).includes(old),
    "This rain check is no longer available.",
  );
  check(
    !old.awaiting,
    `Relay is waiting for ${cardsBy(old.awaiting?.pi)}'s answer about a refund of this rain check. Try again in a few minutes.`,
  );
  const amount = Math.min(rainCheck(old, today), total(o) - o.paid);
  check(amount > 0, "This booking is already paid.");
  let rest = amount;
  o.payments ??= [];
  for (const p of old.payments || []) {
    const part = Math.min(p.remaining || 0, rest);
    if (!p.pi || p.deposit || part <= 0) continue;
    p.remaining -= part;
    rest -= part;
    old.cardPaid -= part;
    o.cardPaid = (o.cardPaid || 0) + part;
    o.payments.push({
      date: today,
      method: "Rain check from #" + old.id,
      amount: part,
      pi: p.pi,
      remaining: part,
    });
  }
  if (rest)
    o.payments.push({
      date: today,
      method: "Rain check from #" + old.id,
      amount: rest,
    });
  old.payments.push({
    date: today,
    method: "Moved to #" + o.id,
    amount: -amount,
  });
  old.paid -= amount;
  o.paid += amount;
  trigger(d, o, "Payment");
}
// Takes `n` pieces out of an item's stock, from the base count first and then from stock
// added later that is not temporary. A negative `n` puts pieces back. Returns how many
// were moved, so the same number can be put back.
function takeStock(p, n, today) {
  if (n <= 0) {
    p.stock -= n;
    return n;
  }
  let rest = n - Math.min(p.stock, n);
  p.stock -= n - rest;
  for (const lot of p.lots || []) {
    if (lot.temporary || lot.start?.slice(0, 10) > today) continue;
    const part = Math.min(lot.qty, rest);
    lot.qty -= part;
    rest -= part;
  }
  p.lots = p.lots?.filter((lot) => lot.qty);
  return n - rest;
}
// Counts a finished rental back in. `rows` says per item how many pieces are missing or
// broken and what to charge for each; items left out all came back. Those pieces leave the
// stock, and go back into it if a later count finds them. A crew member's count
// (`priced` false) sets no charge: that is left for the office to decide. `still` says the
// same way what the customer has yet to bring back: nothing is charged for that, and the
// order stays out with it (l.still) until a later count of the whole order. Returns whether
// anything is.
export function countBack(d, o, rows, priced, still = []) {
  check(Array.isArray(rows) && Array.isArray(still), "Count the items again.");
  const before = o.missing || [],
    later = (l) => amount(still.find((r) => r.id === l.id)?.qty);
  for (const l of o.lines.filter(comesBack)) {
    const row = rows.find((r) => r.id === l.id);
    check(
      amount(row?.qty) + later(l) <= l.qty,
      "Only " + lineText(l) + " went out on this order.",
    );
  }
  const missing = o.lines.filter(comesBack).flatMap((l) => {
    const row = rows.find((r) => r.id === l.id),
      old = before.find((m) => m.id === l.id),
      qty = amount(row?.qty),
      out =
        (old?.out || 0) +
        takeStock(
          d.products.find((p) => p.id === l.id),
          qty - (old?.out || 0),
          day(d),
        );
    return qty
      ? [
          {
            id: l.id,
            name: l.name,
            unit: l.unit || "",
            qty,
            amount: priced ? amount(row.amount) : (old?.amount ?? null),
            out,
          },
        ]
      : [];
  });
  const r = withMissing(o, missing);
  check(
    paidFor(o, r),
    `The ${words(d.settings).person} already paid for these pieces. Refund that first, then change the count.`,
  );
  Object.assign(o, r);
  const part = o.lines.some((l) => comesBack(l) && later(l));
  for (const l of o.lines)
    if (part && comesBack(l)) l.still = later(l);
    else delete l.still;
  if (!part) o.counted = day(d);
  return part;
}
// The store as one item sees it: only the orders that hold it. A store has thousands of
// orders, and asking for each booking would go through all of them every time.
function byItem(d) {
  const held = new Map();
  for (const o of d.orders)
    if (active(o))
      for (const id of new Set(o.lines.map((l) => l.id))) {
        if (!held.has(id)) held.set(id, []);
        held.get(id).push(o);
      }
  return (id) => ({ ...d, orders: held.get(id) || [] });
}
// What orders that still have to go out need and the store will not have for them, as
// {o, line, have}. Setup and cleaning do not count, what is late does. An order that is over
// needs nothing any more. `ids` are the items to look at, all of them without it, and
// `among` the orders.
export function shortages(d, ids, among = d.orders) {
  const items = new Map(d.products.map((p) => [p.id, p])),
    near = byItem(d);
  return among
    .filter((o) => active(o) && o.status !== "Out" && !ended(o, d.now))
    .sort((a, b) => a.start.localeCompare(b.start))
    .flatMap((o) =>
      o.lines
        .filter((l) => (!ids || ids.includes(l.id)) && !l.service)
        .map((line) => ({
          o,
          line,
          have: Math.max(
            0,
            left(
              near(line.id),
              items.get(line.id),
              o.start,
              o.end,
              o.id,
              { ...o, rush: true, late: true },
              d.now,
            ),
          ),
        }))
        .filter((v) => v.have < v.line.qty),
    );
}
// An order for whoever has to look at it: "#135 (Ava Stone, Fri, Apr 17, 2026 to …)". A crew
// is not told who the customers of others are (d.nameless, set by the caller).
export const orderText = (d, o) =>
  "#" +
  o.id +
  " (" +
  [!d.nameless && d.people.find((p) => p.id === o.c)?.name, spanText(o)]
    .filter(Boolean)
    .join(", ") +
  ")";
const shortText = (d, { o, line, have }) => ({
  id: o.id,
  text: `${orderText(d, o)} needs ${lineText(line)}, with ${have} left for it`,
});
// The same on the order itself.
export const shortLine = ({ line, have }) =>
  `It needs ${lineText(line)}, with ${have} left for it on these days.`;
// Less than the bookings need: whoever saves that is asked once more, with the list of them
// (`clash`), and says so with b.anyway. The bookings then show as short of stock. `was` is the
// store before the change: what was short already is not asked about again.
export function askAnyway(was, change, p, b) {
  if (b.anyway) return;
  const d = { ...was, ...change, now: was.now };
  const before = new Map(shortages(was, [p.id]).map((v) => [v.o.id, v.have])),
    list = shortages(d, [p.id])
      .filter((v) => !(before.get(v.o.id) <= v.have))
      .map((v) => shortText(d, v)),
    out = d.orders.flatMap((o) =>
      o.status === "Out"
        ? o.lines
            .filter((l) => l.id === p.id && !l.gone && stillQty(l))
            .map((l) => ({ o, l, qty: stillQty(l) }))
        : [],
    ),
    away = out.reduce((n, v) => n + v.qty, 0),
    [had, has] = [was, d].map((v) =>
      inStock(
        v.products.find((x) => x.id === p.id),
        d.now,
      ),
    );
  if (has < had && has < away)
    for (const { o, l, qty } of out)
      list.push({
        id: o.id,
        text: `${orderText(d, o)} has ${lineText({ ...l, qty })} now`,
      });
  if (list.length)
    throw Object.assign(
      Error(
        `${p.name}: your ${words(d.settings).bookings} need more than you will have.`,
      ),
      { status: 409, more: { clash: list } },
    );
}
// The bookings that a change of the settings or of an item got in the way of: `was` is the
// store before it. Less time between them than setup and cleaning now take, or a pickup or
// return on a day that is closed now.
export function clashes(was, d) {
  const { times, closed, reopen, week } = d.settings,
    differs = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null),
    old = new Map(was.products.map((p) => [p.id, p])),
    ids = new Set(
      d.products
        .filter(
          (p) =>
            !p.service &&
            old.has(p.id) &&
            (differs(p.times, old.get(p.id).times) ||
              (!p.times && differs(times, was.settings.times))),
        )
        .map((p) => p.id),
    ),
    shut = [
      [closed, reopen, week],
      [was.settings.closed, was.settings.reopen, was.settings.week],
    ].map((v) => JSON.stringify(v)),
    coming = d.orders
      .filter((o) => active(o) && !ended(o, d.now))
      .sort((a, b) => a.start.localeCompare(b.start)),
    rows = [];
  if (ids.size) {
    const [then, now] = [byItem(was), byItem(d)],
      fits = (near, o, l) =>
        left(
          near(l.id),
          near(l.id).products.find((p) => p.id === l.id),
          o.start,
          o.end,
          o.id,
          o,
          d.now,
        ) >= l.qty;
    for (const o of coming)
      if (o.status !== "Out" && !o.rush)
        for (const l of o.lines)
          if (ids.has(l.id) && !fits(now, o, l) && fits(then, o, l))
            rows.push({
              id: o.id,
              text: `${orderText(d, o)} has less time than that before or after another one: ${l.name}`,
            });
  }
  if (shut[0] !== shut[1])
    for (const o of coming) {
      const on = [
        [o.status !== "Out" && o.start, o.delivery ? "delivery" : "pickup"],
        [returnable(o) && o.end, o.delivery ? "collection" : "return"],
      ]
        .filter(
          ([v]) => v && closedOn(d.settings, v) && !closedOn(was.settings, v),
        )
        .map(([v, what]) => what + " on " + dayText(v));
      if (on.length)
        rows.push({
          id: o.id,
          text:
            orderText(d, o) + ": " + on.join(", ") + ", when you are closed",
        });
    }
  return rows;
}
// The crews a store sends in, checked. A crew keeps its id through a new name, so the orders
// and sign-ins that point to it stay with it.
export function cleanCrews(raw, old = []) {
  check(Array.isArray(raw), "Refresh and try again.");
  check(raw.length <= 12, "Use up to 12 crews.");
  const seen = new Set(),
    known = new Set(old.map((c) => c.id));
  let first;
  return raw.map((c) => {
    const name = clean(c?.name, 60);
    check(name, "Name each crew.");
    check(
      !seen.has(name.toLowerCase()),
      "Two crews are called " + name + ". Give each its own name.",
    );
    seen.add(name.toLowerCase());
    const chosen = !first && !!c.first;
    first ||= chosen;
    return {
      // delete() says whether it was there, so no two crews get the same one.
      id: known.delete(c.id)
        ? c.id
        : globalThis.crypto.randomUUID().slice(0, 8),
      name,
      ...(chosen ? { first: true } : {}),
    };
  });
}
// Stops of a run as sent by the run sheet: which order, and bringing or fetching.
function stopsOf(list) {
  check(
    Array.isArray(list) &&
      list.length <= 200 &&
      list.every((v) => ["out", "back"].includes(v?.leg)) &&
      new Set(list.map((v) => v.leg + v.id)).size === list.length,
    "Refresh and try again.",
  );
  return list;
}
const crewIs = (d, id) =>
  check(
    id === null || crewsOf(d.settings).some((c) => c.id === id),
    "That crew was removed. Choose another one.",
  );
// Gives stops to crews: all of them, or none when one cannot be given.
function assign(d, jobs) {
  check(stopsOf(jobs).length, "Refresh and try again.");
  for (const { id, leg, crew } of jobs) {
    const o = d.orders.find((o) => o.id === id);
    check(
      o && canGive(o, leg),
      "Order #" +
        Number(id) +
        " is not a delivery any more. Refresh to see the day as it is now.",
    );
    crewIs(d, crew);
    o.crew = { out: null, back: null, ...o.crew, [leg]: crew };
    // Its place in the run it leaves means nothing in the next one.
    if (o.turn) delete o.turn[leg];
  }
}
// Puts one crew's run of a day in the order chosen by hand. An empty list goes back to the
// order Relay suggests.
function sequence(d, { day, run, stops }) {
  check(valid(day), "Refresh and try again.");
  crewIs(d, run);
  stopsOf(stops);
  for (const o of d.orders)
    for (const leg of ["out", "back"])
      if (o.turn?.[leg]?.day === day && o.turn[leg].crew === run)
        delete o.turn[leg];
  let n = 0;
  for (const { id, leg } of stops) {
    const o = d.orders.find((o) => o.id === id);
    // Moved to another day or crew in the meantime: it is not in this run any more.
    if (
      o &&
      hasLeg(o, leg) &&
      onDay(o, leg, day, d.today) &&
      crewOf(d.settings, o, leg) === run
    )
      o.turn = { ...o.turn, [leg]: { day, crew: run, n: n++ } };
  }
}
// Puts a price on a draft that the customer can accept from a link. The caller makes the
// link and sends the email. Asking only for a link leaves a quote that still stands as it is.
function sendQuote(d, o, { message, email }) {
  const our = words(d.settings),
    today = day(d),
    q = o?.quote;
  check(o?.status === "Draft", "This order is not a draft any more.");
  check(
    o.start >= today,
    `This ${our.booking} starts in the past. Change its dates first.`,
  );
  check(
    !["sent", "viewed"].includes(o.agreement?.status),
    "A quote is out for signature. Cancel it first.",
  );
  check(!o.askDelivery, "Set the delivery price first.");
  check(
    email === false || d.people.find((p) => p.id === o.c)?.email,
    `This ${our.person} has no email address. Make a link instead.`,
  );
  const priced = structuredClone(o);
  priceAgain(d, priced);
  check(
    total(priced) === total(o) && (priced.deposit || 0) === (o.deposit || 0),
    "Prices, tax or discounts changed since this draft was saved. Press “Edit order” and “Use today’s prices”, save the draft and send the quote.",
  );
  if (
    email === false &&
    q?.status === "sent" &&
    !q.outdated &&
    q.until >= today &&
    (message === undefined || clean(message, 1000) === q.message)
  )
    return;
  o.quote = {
    status: "sent",
    round: (q?.round || 0) + 1,
    sentAt: today,
    until: quoteUntil(o, today),
    total: total(o),
    deposit: o.deposit || 0,
    // What the customer is told to pay first, whatever the store's rule becomes later.
    now: firstPayment(d.settings, o),
    terms: d.settings.terms || "",
    message: clean(message, 1000),
    ...(email === false ? {} : { emailed: true }),
  };
}
// Something to pay that came up once the order was out: late days, cleaning, fuel. A line like
// the other extra ones, with the day it was added (`after`), so it can be taken back as long
// as nobody paid for it. `b.drop` is the place of the line to take back.
function addCharge(d, o, b) {
  check(
    ["Out", "Returned"].includes(o?.status),
    "Only an order that is out or returned gets a charge this way.",
  );
  if (b.drop === undefined) {
    const name = clean(b.name),
      cents = amount(b.amount);
    check(name, "Say what the charge is for.");
    check(cents, "Enter an amount above zero.");
    settleBack(o);
    // What came off the price before this cannot have been for it (`had`).
    const had = waived(o);
    (o.extras ??= []).push({
      name,
      qty: 1,
      amount: cents,
      after: day(d),
      ...(had && { had }),
    });
    return;
  }
  check(o.extras?.[b.drop]?.after, "This charge is not on the order any more.");
  const r = withoutCharge(o, b.drop);
  check(
    paidFor(o, r),
    `The ${words(d.settings).person} already paid for this. Refund ` +
      cash(d.settings, o.paid - total(r)) +
      " first, and choose that they do not have to pay it again.",
  );
  Object.assign(o, r);
}
// The order with `missing` as what did not come back of it.
export function withMissing(o, missing) {
  // A deposit that was kept stays kept, so it is what lets go of a piece that is found, and
  // then what the customer paid themselves. One that is used up lets go of nothing while some
  // of the pieces are still to pay.
  const more = missingCharge({ missing }) - missingCharge(o),
    had = o.covered || 0,
    open = had < (o.kept || 0) ? 0 : missingOpen(o),
    covered = Math.max(0, had - Math.max(0, -more - open)),
    r = { ...o, missing, covered };
  settle(o, r, spared(o));
  cover(r, Math.max(0, more));
  return r;
}
// The order without the extra line at `i`.
export function withoutCharge(o, i) {
  const r = { ...o, extras: o.extras.filter((_, k) => k !== i) };
  settle(o, r, waived(o) - (o.extras[i].had || 0));
  return r;
}
// The order without the later charges that `r` does not have any more, or not as they were: in
// the form they go the way they do with the button.
function withoutGone(o, r) {
  const rest = [...(r.extras || [])],
    same = (v, l) =>
      ["after", "had", "name", "qty", "amount"].every((k) => v[k] === l[k]);
  for (const l of (o.extras || []).filter((l) => l.after)) {
    const i = rest.findIndex((v) => same(v, l));
    if (i < 0) o = withoutCharge(o, o.extras.indexOf(l));
    else rest.splice(i, 1);
  }
  return o;
}
// Whether `r` is the order `o` with something more on it, and nothing less.
function onlyMore(o, r) {
  const costs = (o, id) =>
      o.lines.reduce((n, l) => n + (l.id === id ? lineTotal(l, o) : 0), 0),
    rest = (o) => subtotal({ ...o, lines: [] }) - Number(o.fee || 0);
  return (
    ["code", "pct", "off", "fixedMode", "fixed", "tax", "feeExempt"].every(
      (k) => (o[k] || 0) === (r[k] || 0),
    ) &&
    Number(r.fee || 0) >= Number(o.fee || 0) &&
    rest(r) >= rest(o) &&
    o.lines.every((l) => costs(r, l.id) >= costs(o, l.id))
  );
}
// The order `o` changes to `r`, and its price may come down by that. What went back to the
// customer before for good (waived in lib.js) can have been for just this, because nothing
// that is paid for changes before a refund. So it counts toward the lower price, down to what
// is paid, and does not come off a second time. What is left of it stays off as before. `most`
// of it can have been for what changes, and what was off pieces that are found goes with them.
//
// Something more on an order can make it cheaper: an item without tax, or one that a coupon from
// before pays for beside a customer's discount (cuts above). No refund was for that. What
// it used up of one all the same is kept in `idle`, and comes off again when the price of the
// rental rises, unless something else on the order cost less in between. It only counts while the
// order is paid for: with more to pay than that, nothing had to be used up. A refund that is
// used up whole was for that after all: Relay asks for just that much before it lets the price
// come down. And with `other` terms than it was booked with, that is what made it cheaper.
function settle(o, r, most = Infinity, other = false) {
  settleBack(o, r);
  const off = waived(o),
    idle = total(o) > o.paid ? 0 : o.idle || 0;
  if (!off && !idle) return;
  const price = full(r),
    more = price - missingCharge(r) - (full(o) - missingCharge(o)),
    covered = r.covered || 0,
    paid = o.paid - tooMuch(o) - (o.kept || 0) + covered,
    gone = Math.max(0, spared(o) - broken(r)),
    left =
      off - Math.max(gone, Math.min(off, most, Math.max(0, full(o) - price))),
    asked = Math.max(covered, price - off + gone, Math.min(paid, price - left)),
    again = Math.max(0, Math.min(idle, more, asked - covered)),
    now = price - asked + again,
    rest =
      more >= 0
        ? idle - again
        : !other && onlyMore(o, r)
          ? idle + (now && off - now)
          : 0;
  r.idle = rest || undefined;
  r.adjust = (r.adjust || 0) + waived(r) - now;
  // What is off the rental changes with the rental only, and is no more than that costs.
  const same = missingCharge(r) === missingCharge(o),
    rental = Math.min((same ? now : off) - spared(o), price - missingCharge(r));
  r.spared = Math.max(0, Math.min(broken(r), now, now - rental));
}
// An order that kept its price at another end is charged for the time it had then (o.stay,
// charged in lib.js). When it changes again to `r`, only as much of that stays as lies between
// the two, so that taking the change back brings the first price back, too. By the day, only
// whole days stay.
function keepTime(o, r) {
  r.stay = undefined;
  if (o.stay?.for) {
    const { for: time, by } = o.stay,
      off = Math.min(
        Math.max(time - duration(r), Math.min(by, 0)),
        Math.max(by, 0),
      ),
      now = r.timed ? off : Math.trunc(off / 1440) * 1440;
    if (now) r.stay = { for: time, by: now };
  } else if (o.stay) {
    // From before, in money: it stays for as long as the end does.
    if (duration(r) === duration(o)) r.stay = o.stay;
    else r.adjust = -waived(o);
  }
}
export function carryPrice(o, r) {
  keepTime(o, r);
  settle(o, r);
}
// What an order would come to with another end: worked out from the prices it was booked at.
// A discount in percent grows and shrinks with the rental, any other stays what it was. With
// `keep` the price stays as it is.
export function withEnd(d, o, end, toTime, keep) {
  const r = { ...o, end, toTime: o.timed ? toTime : "" },
    // With the coupon as it was then.
    coupon = o.code && (o.coupon || d.coupons.find((v) => v.name === o.code));
  keepTime(o, r);
  if (keep && !o.stay?.price) {
    const time = duration(charged(o)),
      by = time - duration(r);
    r.stay = by ? { for: time, by } : undefined;
  }
  const [was, now] = [o, r].map((v) => cuts(d, v, coupon));
  if (off(was) === (o.discount || 0)) r.discount = off(now);
  else {
    // The order is older than what Relay knows of its discount.
    const firm = Math.min(
      o.discount,
      (o.fixedMode ? o.fixed || 0 : 0) +
        (coupon && coupon.kind !== "Percentage" ? coupon.value : 0),
    );
    r.discount = Math.min(
      now.most,
      firm + Math.round(((o.discount - firm) * now.most) / (was.most || 1)),
    );
  }
  // One from before stays in money (keepTime).
  if (keep && o.stay?.price) {
    const by = full(o) - full(r);
    r.stay = { price: true, by };
    r.adjust = by - waived(o);
  }
  settle(o, r);
  return r;
}
// Another end for an order that is out. Only the time it gets on top has to be free. `b.keep`
// leaves the price as it is.
function extend(d, o, b) {
  const our = words(d.settings);
  check(
    o?.status === "Out" && returnable(o),
    "Only an order that is out can get another end.",
  );
  const r = withEnd(d, o, b.end, b.toTime, b.keep);
  check(
    valid(b.end) && duration(r) > 0 && billDays(r) <= 365,
    "Choose an end after the start, 365 days at most.",
  );
  const [was, now] = [o, r].map((v) => stamp(v.end, v.timed && v.toTime));
  check(was !== now, "That is when it ends already.");
  const shut = d.settings.manual && shutAt(d.settings, r.end, r.toTime);
  check(!shut, shut + " Choose another end.");
  if (now > was)
    for (const l of stillLines(o)) {
      const p = d.products.find((p) => p.id === l.id),
        slot = {
          timed: o.timed,
          fromTime: o.toTime,
          toTime: r.toTime,
          delivery: o.delivery,
          onTop: true,
        },
        free = (rush) =>
          left(d, p, o.end, r.end, o.id, { ...slot, rush }) >= l.qty;
      if (free(!!b.rush)) continue;
      const until = busy(d, p, { ...slot, start: o.end, end: r.end }).until,
        others = d.orders
          .filter(
            (v) =>
              v !== o &&
              active(v) &&
              v.status !== "Out" &&
              v.lines.some((x) => x.id === l.id) &&
              ((t) => t.from < until && t.until > was)(busy(d, p, v)),
          )
          .map((v) => orderText(d, v))
          .join(", ");
      check(
        !free(true),
        `${l.name} needs its setup, travel and cleaning time before order ${others}. Choose an earlier end, or tick “Allow less time between ${our.bookings}”.`,
      );
      check(
        false,
        `${lineText(l)} cannot stay out until then: ` +
          (others
            ? "it is booked for order " + others
            : "it is in downtime, or not in your stock") +
          ". Choose an earlier end, or change that first.",
      );
    }
  check(
    paidFor(o, r),
    "With that end this order comes to " +
      cash(d.settings, total(r)) +
      ", and " +
      cash(d.settings, o.paid) +
      " is paid. Refund " +
      cash(d.settings, o.paid - total(r)) +
      " first, or keep the price.",
  );
  // The agreement they signed has the old end.
  if (o.agreement) o.agreement.outdated = true;
  // From here on it is known to be with them, and can be late.
  for (const h of o.handoffs || []) delete h.late;
  Object.assign(o, r);
}
// The day of money that changed hands outside Relay: the one that staff chose, or the store's
// today. A page from before there was a choice sends none.
export function moneyDay(d, v) {
  const today = day(d),
    first = firstMoneyDay(today);
  if (!v) return today;
  check(
    typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v),
    "Check the date.",
  );
  check(v <= today, `The date cannot be after today, ${fullDay(today)}.`);
  check(
    v >= first,
    `Check the year of the date. It cannot be before ${fullDay(first)}.`,
  );
  check(valid(v), "Check the date.");
  return v;
}
// Puts `p`, a row of o.payments, on the day `to`. The list stays in the order it was typed, and
// `entered` keeps the day it was typed on. On no day may more have left the order than had come
// in by then. (What was so before there was a choice of days, by a change of the store's clock,
// is not held against this one.)
export function putOn(d, o, p, to) {
  const say = (cents) => cash(d.settings, cents),
    first = p.entered || p.date;
  p.entered = first;
  let had = 0;
  const least = Math.min(0, ...paymentsOf(o).map((r) => (had += r.amount)));
  p.date = to;
  if (to === first) delete p.entered;
  had = 0;
  let went = false;
  // The reports have a refund that failed as given back until that day.
  const until = o.payments.findLast((r) => r.note === "Refund failed")?.date;
  for (const { i, date, amount } of paymentsOf(o)) {
    const some = had > 0 && say(had);
    check(
      amount >= 0 || had + amount >= least,
      o.payments[i] === p
        ? (some ? "Only " + some : "Nothing") +
            ` was ${went ? "left of what was paid" : "paid"} on this order by ${fullDay(date)}, so ${say(-amount)} cannot have gone back then.` +
            (went && until > date
              ? ` The card refund that failed counted until ${fullDay(until)}. Choose that day or a later one.`
              : "")
        : `${say(-amount)} left this order on ${fullDay(date)}, and ${some ? "only " + some : "nothing"} would have been there by then.`,
    );
    had += amount;
    went ||= amount < 0;
  }
}
export function operate(d, b) {
  const op = b.op,
    o = d.orders.find((o) => o.id === b.id);
  // The other settings are the owner's alone; a manager may choose the words too.
  if (op === "words") {
    check(b.words, "Refresh and try again.");
    d.settings.words = cleanWords(b.words);
    return true;
  }
  if (op === "sendQuote") {
    sendQuote(d, o, b);
    return true;
  }
  if (op === "declineQuote") {
    check(
      o?.status === "Draft" && o.asked,
      "This quote request is not open any more.",
    );
    setStatus(d, o, "Canceled");
    o.declined.message = clean(b.message, 1000);
    return true;
  }
  if (op === "issue") {
    check(o, "Order missing.");
    issue(d, o, b.kind);
    return true;
  }
  if (op === "deposit") {
    check(o?.deposit && o.status !== "Canceled", "No deposit available.");
    o.held = !o.held;
    // How much they left and how. A page from before this sends neither, and means all of it.
    if (o.held) {
      const cents = b.amount === undefined ? o.deposit : amount(b.amount);
      check(
        cents && cents <= o.deposit,
        "Enter an amount up to the deposit of " +
          cash(d.settings, o.deposit) +
          ".",
      );
      o.holding = {
        amount: cents,
        method: clean(b.method),
        date: moneyDay(d, b.date),
      };
    } else delete o.holding;
    // Left another way, or given back: the link of an email does not ask for it any more, and
    // what a card let go of before is settled.
    delete o.holdAsked;
    delete o.holdLapsed;
    return true;
  }
  if (op === "charge") {
    addCharge(d, o, b);
    return true;
  }
  if (op === "extend") {
    extend(d, o, b);
    return true;
  }
  // What was refunded is not owed again after all. With an amount, the store lets go of that
  // much of what is left to pay on an order that nothing else can make cheaper any more.
  if (op === "waive") {
    check(o, "Order missing.");
    if (b.amount !== undefined) {
      check(
        ["Out", "Returned"].includes(o.status),
        "Only the price of an order that is out or returned comes down this way.",
      );
      const cents = amount(b.amount),
        most = mostOff(o);
      check(most, "Nothing is left to pay on this order.");
      check(
        cents && cents <= most,
        "Enter an amount up to what is left to pay, " +
          cash(d.settings, most) +
          ".",
      );
      takeOff(o, cents);
      return true;
    }
    openRefunds(o).forEach((p) => waive(o, p));
    return true;
  }
  // A refund to a card failed, and nothing is to be given back any more: they changed their mind,
  // or it was settled outside Relay. Only the store can know. No money moves, and nobody is told.
  if (op === "noRefund") {
    check(o, "Order missing.");
    check(
      failedRefunds(o).some((v) => v.left && (!b.pi || v.pi === b.pi)),
      "No refund that failed is left to give back on this order.",
    );
    note(o, day(d), { op: "settled", ...(b.pi && { pi: b.pi }) });
    return true;
  }
  // Somebody at the store looked at Square how a card page or a refund ended (toLook in
  // refunds.js). No money moves, and nobody is told.
  if (op === "looked") {
    check(o, "Order missing.");
    check(
      looked(o, day(d), b.pi, true),
      "There is nothing left to look at on this order.",
    );
    return true;
  }
  // Another day for a payment or a refund that was typed in. No money moves, so nobody is told.
  if (op === "paidOn") {
    const p = Number.isInteger(b.i) && o?.payments?.[b.i];
    check(
      p && typed(p),
      "Only a payment or refund that was typed in can get another date.",
    );
    check(b.date, "Choose a date.");
    const to = moneyDay(d, b.date);
    check(to !== p.date, "It has that date already.");
    putOn(d, o, p, to);
    return true;
  }
  if (op === "credit") {
    spendCredit(d, o, b.from);
    return true;
  }
  if (op === "count") {
    check(
      o?.status === "Returned" && returnable(o),
      "Only a returned order can be counted again.",
    );
    countBack(d, o, b.missing, true);
    return true;
  }
  if (op === "assign") {
    assign(d, b.jobs);
    return true;
  }
  if (op === "sequence") {
    sequence(d, b);
    return true;
  }
  if (op === "task") {
    const t = d.tasks.find((v) => v.id === b.id);
    check(t, "Task unavailable.");
    t.done = !t.done;
    return true;
  }
  if (op === "document") {
    const v = d.documents.find((v) => v.id === b.id);
    check(v && !v.final, "Only draft documents can change.");
    if (b.remove) d.documents = d.documents.filter((x) => x !== v);
    else {
      const { now } = papers(d)(v);
      check(
        v.kind !== "Invoice" || now === null,
        "The order was changed after this draft was made. Delete the draft and create the invoice again.",
      );
      v.final = true;
    }
    return true;
  }
  if (!["groups", "kits", "blocks", "coupons", "rules"].includes(op))
    return false;
  const list = d[op],
    old = list.find((v) => v.id === b.id);
  check(!b.id || old, "Record missing.");
  if (b.remove) {
    if (op === "groups")
      check(
        !d.coupons.some(
          (c) => c.scope === "Specific collections" && c.ids.includes(b.id),
        ),
        "Remove this collection from coupons first.",
      );
    list.splice(list.indexOf(old), 1);
    return true;
  }
  let r = { name: clean(b.name), id: old?.id || next(list) };
  check(r.name, "Enter a name.");
  if (op === "blocks") {
    const p = d.products.find((p) => p.id === b.product);
    check(
      p && !p.service && valid(b.start) && valid(b.end) && b.start <= b.end,
      `Choose ${words(d.settings).things} and valid dates.`,
    );
    const qty = amount(b.qty),
      others = list.filter((x) => x !== old),
      have = Math.max(
        0,
        left(
          { ...d, orders: [], holds: [], blocks: others },
          p,
          b.start,
          date(1, b.end),
        ),
      );
    check(qty, "Enter how many are out of use.");
    check(
      qty <= have,
      `You have ${have} × ${p.name} on these days, without other downtime.`,
    );
    // The last day is included. Downtime from before that has no `whole` (freeFrom in lib.js).
    Object.assign(r, {
      start: b.start,
      end: b.end,
      whole: true,
      lines: [{ id: p.id, qty }],
    });
    askAnyway(d, { blocks: [...others, r] }, p, b);
  } else if (op === "rules") {
    check(
      [
        "Reserved",
        "Out",
        "Returned",
        "Canceled",
        "Requested",
        "Payment",
      ].includes(b.event) && typeof b.action === "string",
      "Choose a trigger and action.",
    );
    Object.assign(r, {
      description: clean(b.description),
      groups: (b.groups || []).map((g) =>
        g.map((c) => ({
          field: clean(c.field),
          op: clean(c.op),
          value: clean(c.value),
        })),
      ),
      more: (b.more || []).map((a) => ({
        action: clean(a.action),
        text: clean(a.text, 800),
      })),
      event: b.event,
      action: b.action,
      text: clean(b.text, 800),
      enabled: !!b.enabled,
    });
  } else {
    const ids = Array.from(new Set(b.ids || [])),
      scope = op === "coupons" ? b.scope : "Specific products";
    const source = scope === "Specific collections" ? d.groups : d.products;
    check(
      scope === "All products" ||
        (ids.length && ids.every((id) => source.find((x) => x.id === id))),
      "Choose eligible items.",
    );
    r.ids = scope === "All products" ? [] : ids;
    // How many of each item a bundle holds; bundles saved before this hold one of each.
    if (op === "kits")
      r.counts = Object.fromEntries(
        ids.map((id) => {
          const n = amount(b.counts?.[id] ?? 1, 9999);
          check(n, "A bundle needs at least one of each item in it.");
          return [id, n];
        }),
      );
    if (op === "coupons") {
      r.name = r.name.toUpperCase();
      check(
        !list.some((c) => c !== old && c.name === r.name),
        "Code already exists.",
      );
      check(
        ["All products", "Specific products", "Specific collections"].includes(
          scope,
        ),
        "Choose coupon eligibility.",
      );
      check(
        (!b.start || valid(b.start)) &&
          (!b.end || valid(b.end)) &&
          (!b.start || !b.end || b.end > b.start),
        "Check coupon dates.",
      );
      Object.assign(r, {
        enabled: !!b.enabled,
        scope,
        kind: b.kind,
        value: amount(b.value, b.kind === "Percentage" ? 10000 : 10000000),
        minimum: amount(b.minimum),
        start: b.start || "",
        end: b.end || "",
        once: !!b.once,
        stack: !!b.stack,
        limit: amount(b.limit),
      });
      check(r.value, "Enter a positive discount.");
    }
  }
  if (op === "rules")
    for (let a of [r, ...r.more])
      check(
        [
          "Create task",
          "Create contract",
          "Create invoice",
          "Create quote",
          "Tag order",
          "Tag customer",
          "Finalize invoice",
        ].includes(a.action),
        "Unknown action.",
      );
  if (old) Object.assign(old, r);
  else list.unshift(r);
  return true;
}

// Moves an order to a new status with every check the status buttons make (stock,
// store restrictions, deposits, refunds) and runs the store's automations. Used by the
// API and by accepted quotes. `count` is what a returned order is missing (countBack).
export function setStatus(d, o, status, keep, count) {
  const our = words(d.settings),
    { products, orders } = d;
  check(
    (
      {
        Draft: ["Reserved", "Canceled"],
        Requested: ["Reserved", "Canceled"],
        Reserved: ["Out", "Canceled"],
        Out: ["Returned", "Reserved"],
        // Without anything to bring back, handing it over finished it.
        Returned: returnable(o) ? ["Archived"] : ["Archived", "Reserved"],
        Archived: ["Returned"],
      }[o.status] || []
    ).includes(status),
    "This transition is unavailable.",
  );
  if (status === "Reserved" && ["Out", "Returned"].includes(o.status))
    return takeBack(d, o);
  if (["Canceled", "Archived"].includes(status))
    check(!o.held, "Release the security deposit first.");
  if (o.status === "Draft" && status === "Reserved") {
    if (d.settings.manual)
      check(
        !restriction(d.settings, o.start, o.end, o, day(d)),
        restriction(d.settings, o.start, o.end, o, day(d)),
      );
    check(!o.askDelivery, "Set the delivery price first.");
    const full = limitFull(d, o, new Map(products.map((p) => [p.id, p])), {
      omit: o.id,
      today: day(d),
    });
    check(!full || o.over, full + " Edit the order and " + takeAnyway(full));
    // Somebody else canceled since: it fits after all.
    if (o.over && !full) o.over = false;
    priceDraft(d, o);
  }
  if (status === "Canceled" && o.paid) {
    // Money already taken is refunded first, or the store decides here to keep it (a
    // non-refundable deposit) or to owe it as a rain check for another booking.
    check(
      ["Keep", "Rain check"].includes(keep),
      "Refund the payment first, or choose to keep it or give a rain check.",
    );
    if (keep === "Rain check") {
      check(
        savable(o) > 0,
        "All that is left of this payment is the security deposit you kept. Choose to keep it.",
      );
      const until = new Date(day(d) + "T12:00:00");
      until.setMonth(until.getMonth() + (d.settings.rainMonths || 12));
      o.raincheck = date(0, until.toISOString().slice(0, 10));
    }
    // Either way nobody waits for a refund of it any more.
    if (stillOwed(o)) note(o, day(d), { op: "settled" });
  }
  // The customer is told that the store cannot take it, not that a booking was canceled.
  if (status === "Canceled" && o.status === "Draft" && o.asked)
    o.declined = { at: new Date().toISOString(), message: "" };
  const held = active(o);
  if (status === "Reserved")
    for (let l of o.lines)
      check(
        left(
          d,
          products.find((p) => p.id === l.id),
          o.start,
          o.end,
          o.id,
          // A request already holds its setup and cleaning time.
          held ? { ...o, rush: true } : o,
        ) >= l.qty,
        "Insufficient availability: " + l.name + ".",
      );
  if (status === "Out") {
    // Crews often deliver the evening before, and somebody may only remember to mark it days
    // after the order is over.
    const first = date(-1, o.start);
    check(
      first <= day(d),
      (o.delivery ? "Delivery" : "Pickup") +
        ` can be marked from ${dayText(first)}, the day before the ${our.booking} starts.`,
    );
    // What is with somebody else now can have been with this customer before, once the order is
    // over.
    for (let l of o.lines.filter(
      (l) => !l.service && (l.keep || !ended(o, d.now)),
    )) {
      const away = orders
          .filter((x) => x.status === "Out")
          .flatMap((x) =>
            x.lines
              .filter((v) => v.id === l.id && !v.gone && stillQty(v))
              .map((v) => [x, stillQty(v)]),
          ),
        here = Math.max(
          0,
          inStock(
            products.find((p) => p.id === l.id),
            d.now,
          ) - away.reduce((n, [, qty]) => n + qty, 0),
        );
      check(
        l.qty <= here,
        `${l.name}: this order needs ${l.qty}, and you have ${here} here. ` +
          (away.length
            ? "Still out: " +
              away
                .map(([x, qty]) => qty + " on order " + orderText(d, x))
                .join("; ") +
              ". Count that back in first."
            : "Check the stock first."),
      );
    }
    // What the customer keeps is handed over for good.
    for (const l of o.lines.filter((l) => l.keep && !l.service)) {
      l.took = takeStock(
        products.find((p) => p.id === l.id),
        l.qty,
        day(d),
      );
      l.gone = true;
    }
  }
  // Part of it is back: the order stays out with the rest.
  if (
    status === "Returned" &&
    o.status === "Out" &&
    count &&
    countBack(d, o, count.rows, count.priced, count.still)
  )
    return;
  // All of it is back, without a count.
  if (status === "Returned") for (const l of o.lines) delete l.still;
  if (["Out", "Returned"].includes(status)) {
    o.handoffs ??= [];
    o.handoffs.push({
      at: new Date().toISOString(),
      status,
      ...(status === "Out" && ended(o, d.now) ? { late: true } : {}),
    });
  }
  o.status = status;
  // Kept money carries no tax from this day on, and earlier periods stay as they were filed.
  if (status === "Canceled") o.canceledOn = day(d);
  // Automations for canceled bookings are not for a quote request the store turned down.
  if (!o.declined) trigger(d, o, status);
  // With nothing to bring back, the order is finished once it is handed over.
  if (status === "Out" && !returnable(o)) {
    o.status = "Returned";
    trigger(d, o, "Returned");
  }
}
// Nobody handed it over after all: the order is booked as before, and what its customer would
// have kept is in the store again. Once anything was counted back in, it did go out.
function takeBack(d, o) {
  check(
    !o.missing?.length && !o.lines.some((l) => l.still !== undefined),
    "Part of this order was counted back in, so it did go out.",
  );
  for (const l of o.lines.filter((l) => l.gone)) {
    takeStock(
      d.products.find((p) => p.id === l.id),
      -(l.took ?? l.qty),
      day(d),
    );
    delete l.gone;
    delete l.took;
  }
  // Also the end of an order with nothing to bring back.
  const at = o.handoffs?.findLastIndex((h) => h.status === "Out") ?? -1;
  if (at >= 0) o.handoffs = o.handoffs.slice(0, at);
  o.status = "Reserved";
}
