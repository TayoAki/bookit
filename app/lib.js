import { byCard } from "./cards.js";

// The staff's pages go by the clock of the store they are open for: whoever looks after it from
// another time zone sees the same today as the store has. For the browser only: on the server
// one module serves every store at once, and the day comes with the data there (d.today).
let clockZone = "",
  known = {};
export const standIn = (zone) => {
  clockZone = zone || "";
};
function storeNow() {
  const minute = Math.floor(Date.now() / 60000);
  if (known.zone !== clockZone || known.minute !== minute)
    known = { zone: clockZone, minute, now: nowIn(clockZone) };
  return known.now;
}
export function date(n = 0, base) {
  if (!base && clockZone) base = storeNow().slice(0, 10);
  let d = base ? new Date(base + "T12:00:00") : new Date();
  d.setDate(d.getDate() + n);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, 0),
    String(d.getDate()).padStart(2, 0),
  ].join("-");
}
// The date and time where somebody is, as "2026-12-28T15:32".
export const nowIn = (zone, at = Date.now()) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(at)
    .replace(" ", "T");
// "a, b and c".
export const joined = (list) =>
  list.length < 2
    ? list.join("")
    : list.slice(0, -1).join(", ") + " and " + list.at(-1);
// "Sat, Jun 6".
export const dayText = (day) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
// Any other date people read: "Dec 26, 2026", so that nobody has to guess which number is
// the month. `v` is a day or a moment.
export const fullDay = (v) =>
  new Date(
    /^\d{4}-\d\d-\d\d$/.test(v) ? v + "T12:00:00" : v,
  ).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export const fullTime = (v) =>
  fullDay(v) +
  (String(v).length === 10
    ? ""
    : ", " +
      new Date(v)
        .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
        .replace(/\s/g, " "));
export const days = (a, b) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const active = (o) =>
  ["Requested", "Reserved", "Out"].includes(o.status);
// When a booking request that nobody paid runs out by itself (sweep in server/jobs.mjs). One
// that was paid stays, and so does one with a card page or a deposit that is held.
export const lapse = (o) =>
  o.status === "Requested" &&
  o.until &&
  !o.paid &&
  !o.checkout &&
  !o.authorization
    ? o.until
    : Infinity;
// Who may send which change. The server goes by it, and the pages leave out what it would
// refuse. What a crew may do depends on more than the name of the change (app/api/route.js).
const OWNERS = ["settings", "access", "invite", "cancelInvite"],
  CLERKS = [
    "order",
    "customer",
    "status",
    "payment",
    "credit",
    "count",
    "charge",
    "extend",
    "waive",
    "noRefund",
    "looked",
    "paidOn",
    "assign",
    "sequence",
    "distance",
    "sendQuote",
    "declineQuote",
  ];
export const mayDo = (role, op) =>
  role === "Owner" ||
  (role === "Manager" && !OWNERS.includes(op)) ||
  (role === "Clerk" && CLERKS.includes(op));
// The day and time here, written like the store's own that the server goes by (d.now), and
// the same for another moment.
export const nowStamp = (at) =>
  at
    ? new Date(at).toLocaleDateString("sv-SE") +
      "T" +
      new Date(at).toTimeString().slice(0, 5)
    : clockZone
      ? storeNow()
      : date() + "T" + new Date().toTimeString().slice(0, 5);
// Whether the time of an order is over: from the minute it was due or, without a time, from
// the day after. `now` is the store's clock.
export const ended = (o, now = nowStamp()) =>
  o.timed && clock(o.toTime) && now.length > 10
    ? stamp(o.end, o.toTime) <= now
    : o.end < now.slice(0, 10);
// Handed over, and not back in time. A page of the store is only told that it is (`late`):
// the visitor's clock may be another one.
export const isLate = (o, now) =>
  o.status === "Out" && (!!o.late || ended(o, now));
// Booked, and nobody marked it as handed over on the day it was due to go out.
export const notHanded = (o, now = nowStamp()) =>
  o.status === "Reserved" && o.start < now.slice(0, 10);
// How long after it was due something came back, "2 days", or "" when it was in time.
export function lateBy(o, at) {
  const exact = o.timed && clock(o.toTime),
    m = exact
      ? (Date.parse(at + "Z") - Date.parse(stamp(o.end, o.toTime) + "Z")) /
        60000
      : days(o.end, at.slice(0, 10)) * 1440,
    n = (v, word) => v > 0 && v + " " + word + (v === 1 ? "" : "s");
  if (!(m > 0)) return "";
  return [
    n(Math.floor(m / 1440), "day"),
    n(Math.floor((m % 1440) / 60), "hour"),
    m < 1440 && n(m % 60, "minute"),
  ]
    .filter(Boolean)
    .join(" ");
}
// Somebody marked the hand-over when the order was over already (setStatus in ops.js). It may
// well be back, so its customer is not told that it is late.
export const markedLate = (o) =>
  !!o.handoffs?.findLast((h) => h.status === "Out")?.late;
// When an order went out and when it came back, as Relay was told. One that was filed away and
// taken out again came back the first time.
export function handedOver(o) {
  const at = (o.handoffs || []).findLastIndex((h) => h.status === "Out");
  return {
    out: o.handoffs?.[at]?.at,
    back: o.handoffs?.slice(at + 1).find((h) => h.status === "Returned")?.at,
  };
}
// Services never come back, and neither does what the customer keeps, such as balloons.
export const comesBack = (l) => !l.service && !l.keep;
export const returnable = (o) => o.lines.some(comesBack);
// What of a cart or an order customers cannot pick up themselves, by name. The item says so
// (deliveryOnly), as it is today, and never the line: an order that staff saved as a pickup
// stays one.
export const onlyDelivered = (lines, products) =>
  [...products]
    .filter((p) => p.deliveryOnly && lines.some((l) => l.id === p.id))
    .map((p) => p.name);
// "Wedding tent is delivery only", with the first three names of many.
export const deliveryOnlyText = (names) =>
  joined(
    names.length > 3
      ? [...names.slice(0, 3), names.length - 3 + " more"]
      : names,
  ) +
  (names.length > 1 ? " are" : " is") +
  " delivery only";
// How many pieces of a line are with the customer. An order that came back in part stays out
// with what is still missing (l.still).
export const stillQty = (l) => l.still ?? l.qty;
export const stillLines = (o) =>
  o.lines
    .filter((l) => comesBack(l) && stillQty(l))
    .map((l) => ({ ...l, qty: stillQty(l) }));
// What an amount is counted in: "1 foot", "12 feet". Short forms ("ft") stay as they are.
const plurals = { foot: "feet", person: "people", child: "children" };
export const unitText = (n, unit) =>
  n === 1
    ? unit
    : unit.replace(/\S+$/, (word) =>
        plurals[word.toLowerCase()]
          ? plurals[word.toLowerCase()]
          : /^(ft|in|yd|mm|cm|m|km|mi|oz|lb|g|kg|ml|l|hr|min|dozen)$/i.test(
                word,
              )
            ? word
            : /(ss|x|z|ch|sh)$/i.test(word)
              ? word + "es"
              : /s$/i.test(word)
                ? word
                : /[^aeiou]y$/i.test(word)
                  ? word.slice(0, -1) + "ies"
                  : word + "s",
      );
// A line of an order for people: "150 × White chair" or "12 feet × Balloon garland".
export const lineText = (l) =>
  l.qty +
  (l.unit ? " " + unitText(l.qty, l.unit) : "") +
  " × " +
  (l.name ?? "");
const clock = (v) =>
  typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const minute = (t) =>
  clock(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : 0;
export const stamp = (day, time) => day + "T" + (clock(time) ? time : "00:00");
export const duration = (o) =>
  o.timed && (!clock(o.fromTime) || !clock(o.toTime))
    ? NaN
    : days(o.start, o.end) * 1440 +
      (o.timed ? minute(o.toTime) - minute(o.fromTime) : 0);
export const billDays = (o) => Math.ceil(duration(o) / 1440);
export const spanEnd = (o) =>
  o.timed && minute(o.toTime) > 0 ? date(1, o.end) : o.end;
export function inStock(p, at = nowStamp()) {
  return (p.lots || []).reduce(
    (q, l) =>
      q + ((!l.start || l.start <= at) && (!l.end || at < l.end) ? l.qty : 0),
    p.stock,
  );
}
// How long an item is tied up around a rental, in minutes: setup and the drive there
// before it, the drive back and cleaning after it. The store sets the lengths
// (settings.times) and an item can have its own setup and cleaning (product.times).
// Travel counts on delivered orders. A rental booked by day has no clock time to count
// from, so only whole days of these lengths apply to it.
export function around(d, p, o) {
  const store = d.settings?.times || {},
    own = p.times || store,
    travel = o.delivery ? store.travel || 0 : 0,
    whole = (n) => (o.timed ? n : Math.floor(n / 1440) * 1440);
  return {
    before: whole((own.setup || 0) + travel),
    after: whole(travel + (own.clean || 0)),
  };
}
export const shiftStamp = (at, minutes) =>
  minutes
    ? new Date(Date.parse(at + "Z") + minutes * 60000)
        .toISOString()
        .slice(0, 16)
    : at;
// The first day that can be booked while something is late: not today, and not tomorrow, when
// it may not be back by the morning. It moves on for as long as it is out, and later days stay
// free, or a hand-over that nobody marked would close the store.
export const lateFree = (now) => date(2, now.slice(0, 10));
function awayUntil(o, until, now = nowStamp()) {
  const back = isLate(o, now) ? stamp(lateFree(now)) : "";
  return until > back ? until : back;
}
// The stretch an item is unavailable for a rental, setup to cleaning, as stamps.
export function busy(d, p, o, now = d.now) {
  const { before, after } = around(d, p, o);
  return {
    from: shiftStamp(stamp(o.start, o.timed && o.fromTime), -before),
    until: awayUntil(
      o,
      shiftStamp(stamp(o.end, o.timed && o.toTime), after),
      now,
    ),
  };
}
// Whether the refundable deposit still stands beside the bill of an order: until the order is
// over, and for as long as the store has it. What it kept of it is on the bill.
export const depositStands = (o) =>
  o.deposit > 0 &&
  !o.kept &&
  o.status !== "Canceled" &&
  (!!o.held || !["Returned", "Archived"].includes(o.status));
// The lines with which an order keeps `p` from others: what was counted back in, or handed
// over for good, is not with it any more.
export const holding = (o, p) =>
  o.lines.filter((l) => l.id === p.id && !l.gone && stillQty(l));
// The orders that should have brought `p` back by now and still have it.
export const stillOut = (d, p, now = d.now) =>
  d.orders.filter((o) => isLate(o, now) && holding(o, p).some(comesBack));
// The longest setup-to-cleaning stretch of any item on an order, or null without one. A
// late order has none: how long it keeps its items is not up to the settings.
export function blocked(d, o) {
  if (isLate(o, d.now)) return null;
  const spans = o.lines
    .map((l) => d.products.find((p) => p.id === l.id))
    .filter((p) => p && comesBack(p) && holding(o, p).length)
    .map((p) => busy(d, p, o));
  if (!spans.length) return null;
  const from = spans.map((v) => v.from).sort()[0],
    until = spans
      .map((v) => v.until)
      .sort()
      .at(-1);
  return from < stamp(o.start, o.timed && o.fromTime) ||
    until > stamp(o.end, o.timed && o.toTime)
    ? { from, until }
    : null;
}
// "2:30 PM" from "14:30".
// An amount in cents as every page writes it: $49, and $49.50. With `exact` always $49.00, where
// amounts stand below each other. One formatter for each currency, with and without cents:
// lists show thousands of amounts.
const amounts = {};
export const currencyAmount = (v, currency, exact) => {
  const whole = !exact && !(v % 100);
  return (amounts[currency + whole] ??= new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
  })).format(v / 100);
};
// What stands before an amount in that currency: "$", "£" or "CA$".
export const currencySign = (currency) =>
  currencyAmount(0, currency).replace(/[\d\s]/g, "");
export const clockText = (time) =>
  time
    ? new Date("2000-01-01T" + time + "Z")
        .toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "UTC",
        })
        // Some versions put a narrow space before AM, which emails show as a box.
        .replace(/\s/g, " ")
    : "";
// How long a rental is, as people count: "5 hours", "3 days 8 hours", "12 weeks".
export function howLong(o) {
  const all = o.timed ? duration(o) : billDays(o) * 1440;
  return (
    all >= 20160 && !(all % 10080)
      ? [[all / 10080, "week"]]
      : [
          [Math.floor(all / 1440), "day"],
          [Math.floor((all % 1440) / 60), "hour"],
          [all % 60, "minute"],
        ]
  )
    .filter(([n]) => n)
    .map(([n, unit]) => n + " " + unit + (n === 1 ? "" : "s"))
    .join(" ");
}
// A rental period for people: "Sat, Dec 26, 2026, 10:00 AM to 4:00 PM".
export function spanText(o) {
  const day = (v) =>
      new Date(v + "T12:00:00Z").toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }),
    at = (v, time) => day(v) + (o.timed && time ? ", " + clockText(time) : "");
  return (
    at(o.start, o.fromTime) +
    " to " +
    (o.timed && o.start === o.end ? clockText(o.toTime) : at(o.end, o.toTime))
  );
}
// Units of `p` free for a whole rental period. `slot` is the rental being checked (its
// times and whether it is delivered); slot.rush leaves setup, travel and cleaning out of
// the count, and a late return too, for staff who know a tighter turnaround works; with
// slot.late as well, what is late still counts as away. slot.onTop is for time added to a
// rental that is out: nothing has to be set up before it. An item the customer keeps is used
// up from the day it goes out, so it is counted against every later rental too. `now` is the
// store's clock, for what is late.
export function left(d, p, start, end, omit, slot = {}, now = d.now) {
  const wanted = { ...slot, start, end },
    begin = stamp(start, slot.timed && slot.fromTime);
  if (begin >= stamp(end, slot.timed && slot.toTime)) return 0;
  if (p.service) return 9999;
  const span = (o) =>
    p.keep && !o.downtime
      ? {
          from: stamp(o.start, o.timed && o.fromTime),
          until: "9999-12-31T00:00",
        }
      : slot.rush || o.downtime
        ? {
            from: stamp(o.start, o.timed && o.fromTime),
            until: slot.late
              ? awayUntil(o, stamp(o.end, o.timed && o.toTime), now)
              : stamp(o.end, o.timed && o.toTime),
          }
        : busy(d, p, o, now);
  ({ from: start, until: end } = span(wanted));
  if (slot.onTop) start = begin;
  const events = new Map();
  function shift(t, q) {
    if (t < end) {
      const key = t < start ? start : t;
      events.set(key, (events.get(key) || 0) + q);
    }
  }
  for (const r of p.lots || []) {
    if (r.end && r.end <= start) continue;
    shift(r.start || start, -r.qty);
    if (r.end) shift(r.end, r.qty);
  }

  for (const o of [
    ...d.orders,
    ...(d.holds || []).filter((h) => h.until > Date.now()),
    ...(d.blocks || []).map((v) => ({
      ...v,
      end: freeFrom(v),
      id: "block" + v.id,
      status: "Reserved",
      downtime: true,
    })),
  ]) {
    if ((omit != null && o.id === omit) || !active(o)) continue;
    for (const l of holding(o, p)) {
      const { from, until } = span(o);
      if (until <= start || from >= end) continue;
      shift(from, stillQty(l));
      shift(until, -stillQty(l));
    }
  }
  let peak = events.get(start) || 0,
    n = peak;
  for (const [t, v] of [...events].sort(([a], [b]) => a.localeCompare(b)))
    if (t !== start) peak = Math.max(peak, (n += v));
  return p.stock - peak;
}
// The first day an item is back from downtime. Its last day is included (v.whole). What was
// saved before that was so ended on the morning of its last day, and still does.
export const freeFrom = (v) => (v.whole ? date(1, v.end) : v.end);
import { charge } from "./pricing.js";
export const terms = (p) => ({
  plan: p.plan || null,
  rate: p.rate,
  basis: p.basis || "Daily",
  service: !!p.service,
  exempt: !!p.exempt,
  noDiscount: !!p.noDiscount,
  unit: p.unit || "",
  keep: !!p.keep,
});
// What an item of an order is charged by: the terms it was booked with, or today's when it
// is new on the order. `was` is the order as it was saved, if it keeps its prices.
export const asBooked = (p, was) =>
  (was && was.lines.find((l) => l.id === p.id)) || p;
// What a price is for: " / day", or with a unit " / foot" and " / chair / day".
export const period = (p) =>
  (p.unit ? " / " + p.unit : "") +
  {
    Tiered: " · tiered",
    Fixed: p.unit ? "" : " each",
    Hourly: " / hour",
    Weekly: " / week",
    Free: "",
    Daily: " / day",
  }[p.basis || "Daily"];
// Whether days alone cannot tell what `p` costs: it is charged by the hour, or it has a
// price for a part of a day.
export const byHour = (p) =>
  p.basis === "Hourly" ||
  (p.basis === "Tiered" &&
    [...(p.plan?.tiers || []), p.plan?.extra].some(
      (v) => v?.amount && v.unit === "Hours" && v.count % 24,
    ));
// Whether customers choose a start and an end time: the store wants them, or offers
// something that needs them.
export const asksTimes = (d) =>
  !!d.settings.clock || d.products.some((p) => p.visible && byHour(p));
export const units = (l, o) =>
  l.basis === "Hourly"
    ? Math.ceil(duration(o) / 60)
    : l.basis === "Fixed"
      ? 1
      : l.basis === "Weekly"
        ? Math.ceil(billDays(o) / 7)
        : billDays(o);
// An order whose price stayed when its end moved is charged as if it still had the first one:
// o.stay is {for, by}, how many minutes it is charged for and how many more than it lasts
// that is, below zero for fewer (carryPrice in ops.js).
export function charged(o) {
  if (!o.stay?.for) return o;
  const end = shiftStamp(stamp(o.end, o.timed && o.toTime), o.stay.by);
  return {
    ...o,
    end: end.slice(0, 10),
    ...(o.timed && { toTime: end.slice(11) }),
    stay: undefined,
  };
}
export const lineTotal = (l, o) => {
  const r = charged(o);
  return l.plan ? charge(l, r) : units(l, r) * l.rate * l.qty;
};
export const subtotal = (o) =>
  Number(o.fee || 0) +
  (o.extras || []).reduce((s, l) => s + l.qty * l.amount, 0) +
  o.lines.reduce((s, l) => s + lineTotal(l, o), 0);
// What the customer is charged for pieces that did not come back, or came back broken.
// A charge the owner has not decided on yet is null.
export const missingCharge = (o) =>
  (o.missing || []).reduce((n, l) => n + l.qty * (l.amount || 0), 0);
// Money owed on top of the rental, outside discounts and tax: missing pieces, and o.kept, a
// security deposit the owner kept (captured), which was paid the moment it was captured.
// The part of that deposit that pays for missing pieces (o.covered) counts once.
export const broken = (o) => missingCharge(o) - (o.covered || 0);
const added = (o) => (o.kept || 0) + broken(o) - spared(o),
  // Orders from before o.stay was in minutes have the money there, which is in o.adjust too.
  stayed = (o) => (o.stay?.price ? o.stay.by : 0);
// What came off the price for good (waive below): o.adjust, below zero. Only an order from
// before has more in it.
export const waived = (o) => Math.max(0, stayed(o) - (o.adjust || 0));
// What of that came off the missing pieces. Money pays the rental first and them last, so it
// goes back the other way round, and the tax, which they do not carry, stays. Which it was is
// written down when it comes off (o.spared): a piece that is missed later has no part in it.
export const spared = (o) =>
  Math.min(o.spared ?? waived(o), waived(o), broken(o));
// What of the charge for them nobody paid yet: as much as a held deposit is there to pay for.
export const missingDue = (o, paid = o.paid) =>
  Math.max(0, Math.min(broken(o) - spared(o), total(o) - paid));
// The same for the deposit that was kept for them: money that has to go back (tooMuch below)
// paid for none of it.
export const missingOpen = (o) => missingDue(o, o.paid - tooMuch(o));
// Puts a kept deposit toward the charge for missing pieces, as far as that is unpaid and by no
// more than `most`: what was kept just now, or what a count just added.
export function cover(o, most = Infinity) {
  const kept = o.kept || 0;
  o.covered = Math.min(o.covered || 0, kept, missingCharge(o));
  o.covered += Math.max(0, Math.min(most, kept - o.covered, missingOpen(o)));
}
// A row of o.payments that a rain check made, on the booking it left or the one it went to.
export const moved = /^(Rain check from|Moved to) #(\d+)$/;
// Whether staff typed `p` (a row of o.payments) themselves, so that its day is theirs to say:
// not what went by card, what was kept of a deposit or what moved with a rain check.
export const typed = (p) =>
  !p.pi &&
  !p.refund &&
  !p.deposit &&
  !byCard(p) &&
  p.note !== "Refund failed" &&
  !moved.test(p.method);
// The first day that such a row can have. A booking is often typed in long after it was paid,
// but a year like 0202 is a slip.
export const firstMoneyDay = (today) =>
  Number(today.slice(0, 4)) - 10 + "-01-01";
// Whether `p` (a row of o.payments) is a deposit that was kept, or money that went back from
// one: the bill goes up and down with it, and nothing about it is left to say.
const ofDeposit = (o, p) =>
  !!p.pi && o.payments.some((v) => v.deposit && v.pi === p.pi);
// The refunds since the last payment came in of which the store did not say whether the
// customer has to pay that again. One with `waived` came off the price, as far as there was
// anything to take off, one with `owed` is left to pay, and one that failed changed nothing.
export const openRefunds = (o) =>
  (o.payments || []).reduce(
    (list, p) =>
      p.reversed ||
      p.owed ||
      p.waived != null ||
      p.note === "Refund failed" ||
      ofDeposit(o, p)
        ? list
        : p.amount > 0
          ? []
          : [...list, p],
    [],
  );
// What of one is still open: `lowered` is what the price came down by after it.
export const openOf = (p) => -p.amount - (p.lowered || 0);
const wentBack = (o) => openRefunds(o).reduce((n, p) => n + openOf(p), 0);
export const givenBack = (o) =>
  Math.min(wentBack(o), Math.max(0, total(o) - o.paid));
// Goes before anything that leaves more to pay on `o`, also as the changed order `r`. Where
// less is left than went back, the price came down by the rest or too much had been paid: that
// part is settled, and what comes up now is owed like anything else.
export function settleBack(o, r = o) {
  let over = wentBack(o) - givenBack(o);
  if (!over || !r.payments) return;
  const open = openRefunds(o);
  r.payments = o.payments.map((p) => {
    const n = open.includes(p) ? Math.min(over, openOf(p)) : 0;
    over -= n;
    return n ? { ...p, lowered: (p.lowered || 0) + n } : p;
  });
}
// Whether Relay may ask the customer for the balance by itself. A refund leaves the price as
// it was, so what was given back is open again on every screen. But unless the store said
// that it is owed again, it may be a gift, or the store is about to lower the price or to
// cancel: then only the store asks for it.
export const asks = (o) => total(o) - o.paid > givenBack(o);
// The most that can come off the price of an order: what is left to pay, without a deposit
// that was kept.
export const mostOff = (o) =>
  o.status === "Canceled"
    ? 0
    : Math.max(0, total(o) - Math.max(o.paid, o.kept || 0));
// Takes `cents` off the price for good, from missing pieces first, but no more than `most` from
// them. Returns what of it those got.
export function takeOff(o, cents, most = Infinity) {
  const had = spared(o),
    part = Math.min(cents, broken(o) - had, most);
  o.adjust = (o.adjust || 0) - cents;
  o.spared = had + part;
  return part;
}
// The customer does not have to pay again what a refund gave back: the price comes down by it.
// Of what was paid too much, or on an order that is off, nothing is owed again anyway. Only what
// had been paid for missing pieces can have gone back for them. They may still turn up.
// unwaive() is for a refund that failed: a lower price since then stays, if this refund was
// what it took. (o.idle: settle in ops.js.)
export function waive(o, p) {
  if (p.waived != null || p.reversed || ofDeposit(o, p)) return;
  delete p.owed;
  const paid = broken(o) - spared(o) - missingDue(o, o.paid + wentBack(o));
  p.waived = Math.min(openOf(p), mostOff(o));
  if (p.waived) p.spared = takeOff(o, p.waived, paid);
}
export function unwaive(o, p) {
  const back = Math.min(p.waived || 0, waived(o)),
    had = spared(o),
    idle = Math.max(0, (o.idle || 0) - ((p.waived || 0) - back));
  if (o.idle) o.idle = idle;
  if (back) {
    o.adjust += back;
    o.spared = Math.min(waived(o), Math.max(0, had - (p.spared ?? had)));
  }
  delete p.waived;
  delete p.spared;
}
// What came in and was too much right then, because a refund failed after the price came down
// or somebody paid twice (`over` on the row): that has to go back, so it pays for nothing that
// comes up later. Up to the next payment, which counts it in. A deposit that goes back takes
// nothing from it.
export const tooMuch = (o) =>
  Math.max(
    o.paid - total(o),
    (o.payments || []).reduce(
      (n, p) =>
        p.amount > 0
          ? p.over || 0
          : ofDeposit(o, p)
            ? n
            : Math.max(0, n + p.amount),
      0,
    ),
  );
export function noteOver(o) {
  const over = o.paid - total(o);
  if (over > 0) o.payments.at(-1).over = over;
}
// Whether the order `o` may become `r`. What the customer paid for goes back first.
export const paidFor = (o, r) => total(r) >= o.paid - tooMuch(o);
// What is left to pay on a booking, or null where nothing is owed: on a draft and on a
// canceled one.
export const openBalance = (o) =>
  ["Draft", "Canceled"].includes(o.status) ? null : total(o) - o.paid;
// What the store said it kept a security deposit for.
export const keptFor = (o) =>
  (o.payments || [])
    .filter((p) => p.deposit && p.amount > 0 && p.reason)
    .map((p) => p.reason)
    .join("; ");
// What an order comes to, line by line; the lines add up to total(o).
export const addedRows = (o) =>
  [
    ...(o.missing || []).map((m) => ({
      text: "Missing or broken: " + lineText(m),
      amount: m.qty * (m.amount || 0),
    })),
    {
      text: ["Security deposit kept", keptFor(o)].filter(Boolean).join(": "),
      amount: (o.kept || 0) - (o.covered || 0),
    },
  ].filter((r) => r.amount);
export const adjustText = "Price adjustment";
export const billRows = (o) => [
  ...o.lines.map((l) => ({ text: lineText(l), amount: lineTotal(l, o) })),
  ...[
    ...(o.extras || [])
      .filter((l) => !l.section)
      .map((l) => ({
        text: (l.answer || l.qty === 1 ? "" : l.qty + " × ") + l.name,
        amount: l.qty * l.amount,
      })),
    { text: o.feeName || "Delivery", amount: Number(o.fee || 0) },
    { text: "Discount", amount: -(o.discount || 0) },
    { text: adjustText, amount: adjustment(o) },
    { text: "Tax", amount: tax(o) },
  ].filter((r) => r.amount),
  ...addedRows(o),
];
// A tax rate as typed, kept to three decimals: New York City charges 8.875%. Nothing typed is
// no answer: it must not become 0%.
export function percent(v) {
  const n = String(v ?? "").trim() ? Number(v) : NaN;
  if (!(n >= 0 && n <= 100))
    throw Object.assign(Error("Enter a tax rate from 0 to 100."), {
      status: 400,
    });
  return Math.round(n * 1000) / 1000;
}
// The delivery charge of an order. Staff can also give this one line another name, and then
// it is an ordinary charge.
export const isDelivery = (o) =>
  !!Number(o.fee) && /^delivery\b/i.test(o.feeName || "");
// Whether a store leaves that charge out of sales tax. An order keeps the answer it was
// priced with (o.feeExempt); without one its delivery is taxed.
export const untaxedFee = (s, o) => s.taxDelivery === false && isDelivery(o);
// What an order costs without missing pieces and deposits: before tax, and the tax. A charge
// that came up later stands for itself: no discount is off it, and its tax is all of its own.
function priced(o) {
  const later = laterCharges(o),
    gross = subtotal(o) - later,
    net = gross - (o.discount || 0),
    exempt = o.lines.reduce(
      (a, l) => a + (l.exempt ? lineTotal(l, o) : 0),
      o.feeExempt ? Number(o.fee || 0) : 0,
    );
  return [
    net + later,
    Math.round((net * (gross ? 1 - exempt / gross : 0) * o.tax) / 100) +
      Math.round((later * o.tax) / 100),
  ];
}
export const laterCharges = (o) =>
  (o.extras || []).reduce((n, l) => n + (l.after ? l.qty * l.amount : 0), 0);
// What o.adjust changes in those two together. A price that was made smaller than what is off
// it comes to nothing, and never to less.
const adjusted = (o, whole) => Math.max((o.adjust || 0) + spared(o), -whole);
// What the order costs in all without what came off for good, and without a deposit.
export const full = (o) => {
  const [net, tax] = priced(o);
  return net + tax + (o.adjust || 0) + waived(o) + missingCharge(o);
};
export const total = (o) => {
  const [net, tax] = priced(o);
  return net + tax + adjusted(o, net + tax) + added(o);
};
// The tax on an order, as included in total().
export const tax = (o) => {
  const [net, tax] = priced(o),
    adjust = adjusted(o, net + tax);
  return adjust && net + tax
    ? tax + Math.round((adjust * tax) / (net + tax))
    : tax;
};
// What is charged before tax, without missing pieces and a deposit that was kept.
export const sales = (o) => total(o) - added(o) - tax(o);
// What of o.adjust is not tax.
export const adjustment = (o) =>
  o.adjust ? sales(o) - subtotal(o) + (o.discount || 0) - spared(o) : 0;
// What a rain check would be worth: what is paid, without a security deposit the store kept.
export const savable = (o) => Math.max(0, o.paid - (o.kept || 0));
// What the store asked Stripe or Square to do with the money of an order while there is no answer yet
// (server/cards.mjs), or nothing.
export const awaited = ({ awaiting: a }, money) =>
  a &&
  {
    refund: "refund " + money(a.amount),
    capture: "keep " + money(a.amount) + " of the deposit",
    release: "release the deposit",
  }[a.op];
// A canceled booking whose payment became a rain check: what is left of it to use on
// another booking for the same customer, or 0 once it has expired.
export const rainCheck = (o, today = date()) =>
  o.status === "Canceled" && o.raincheck >= today ? savable(o) : 0;
// What became of the money of a canceled booking, for the store.
export function afterCancel(o, money, today) {
  const left = rainCheck(o, today),
    kept = o.paid - left;
  return (
    [
      kept > 0 && "Kept " + money(kept),
      o.raincheck &&
        (left
          ? "Rain check " + money(left) + " until " + fullDay(o.raincheck)
          : savable(o)
            ? "Rain check expired " + fullDay(o.raincheck)
            : o.payments?.some((p) => /^Moved to #/.test(p.method)) &&
              "Rain check used"),
    ]
      .filter(Boolean)
      .join(" · ") || "Nothing paid"
  );
}
// How money changes hands outside Relay.
export const methods = [
  "Cash",
  "Check",
  "Bank transfer",
  "External card terminal",
];
// What a new booking pays to hold its date (the "booking deposit", which counts toward
// the total, unlike the refundable security deposit). Card payments need at least 50
// cents, so a part that would leave less than that on either side becomes the full amount.
export const upfrontModes = [
  "Full amount",
  "Percentage",
  "Fixed amount",
  "Nothing",
];
export function dueNow(s, o) {
  const all = total(o),
    part =
      s.upfront === "Nothing"
        ? 0
        : s.upfront === "Fixed amount"
          ? s.upfrontAmount || 0
          : s.upfront === "Percentage"
            ? Math.max(
                Math.round((all * (s.upfrontAmount || 0)) / 10000),
                s.upfrontMinimum || 0,
              )
            : all;
  return part && (part < 50 || all - part < 50) ? all : part;
}
// What a customer is asked for first: the booking deposit as they were told it (o.upfront)
// or, on a booking the store made, by the store's rule. All that is left once something is
// paid or the rental has begun, because then the rest is due.
export const firstDue = (s, o) => {
  const left = total(o) - o.paid;
  return o.paid || ["Out", "Returned", "Archived"].includes(o.status)
    ? left
    : Math.min(left, o.upfront ?? dueNow(s, o));
};
// Card holds on online card payments last about 7 days (Stripe: "Place a hold on a
// payment method"). A hold placed now may lapse before a rental ending later returns.
export const HOLD_DAYS = 7;
export const holdMayLapse = (o, now = Date.now()) =>
  Date.parse(o.end) + 86400000 - now > HOLD_DAYS * 86400000;
// The rule a security deposit goes by: the customer's own, or the store's. An order keeps the
// one it was booked with (o.secured), and with it what each of its items asked for (`each`).
export function depositRule(s, o, products, customer, was) {
  const own = customer?.depositPolicy && customer.depositPolicy !== "Default",
    rule = was || {
      policy: own ? customer.depositPolicy : s.policy,
      amount: own ? customer.customerAmount : s.amount,
      ...(own && { own: true }),
    };
  return ["No deposit", "Fixed amount", "Percentage"].includes(rule.policy)
    ? rule
    : {
        ...rule,
        each: Object.fromEntries(
          o.lines.map(({ id }) => [
            id,
            rule.each?.[id] ??
              (products.find((p) => p.id === id)?.deposit || 0),
          ]),
        ),
      };
}
// What a deposit goes by: what is let off or charged later says nothing about what has to come
// back.
export const bookedPrice = (o) =>
  total({
    ...o,
    kept: 0,
    adjust: stayed(o),
    extras: o.extras?.filter((l) => !l.after),
  });
export function deposit(s, o, products, customer) {
  // A deposit secures what has to come back.
  if (o.lines.length && o.lines.every((l) => l.keep)) return 0;
  const { policy, amount, own, each } =
    o.secured || depositRule(s, o, products, customer);
  if (policy === "No deposit") return 0;
  if (policy === "Fixed amount") return amount;
  if (policy === "Percentage")
    return Math.round((bookedPrice(o) * amount) / 10000);
  const base = o.lines.reduce((n, l) => n + (each[l.id] || 0) * l.qty, 0);
  return own && policy === "Product deposits"
    ? Math.round((base * amount) / 10000)
    : base;
}
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  opensOn = (s, day) =>
    !s.week || s.week.includes(new Date(day + "T12:00:00").getDay());
// The days of the week a store is open, "Mon to Fri and Sun", or "" when it is on all of them.
export function openDays(s) {
  if (!s.week || s.week.length > 6) return "";
  const runs = [];
  for (const n of [1, 2, 3, 4, 5, 6, 0].filter((n) => s.week.includes(n)))
    if (runs.length && (runs.at(-1).at(-1) + 1) % 7 === n) runs.at(-1).push(n);
    else runs.push([n]);
  return joined(
    runs.flatMap((r) =>
      r.length > 2
        ? NAMES[r[0]] + " to " + NAMES[r.at(-1)]
        : r.map((n) => NAMES[n]),
    ),
  );
}
// A store is closed from one day until it opens again. A single date from before says nothing.
const closes = (s) => !!s.closed && s.closed < s.reopen;
// A closure that is not over yet, in words, or "". The store opens again on a day of the week
// it is open.
export function closure(s, today = date()) {
  if (!closes(s) || s.reopen <= today) return "";
  let back = s.reopen;
  for (let n = 0; n < 7 && !opensOn(s, back); n++) back = date(1, back);
  return (
    "Closed from " + dayText(s.closed) + ", open again on " + dayText(back)
  );
}
// Why a store does not take these dates, or "". `now` is its own date where the server asks:
// in the evening in America it is already tomorrow on the server's clock. With the time too
// (nowIn), today's hours that are over cannot be booked.
export function restriction(s, start, end, slot = {}, now = date()) {
  const r = { ...slot, start, end },
    [today, time = ""] = now.split("T");
  if (!start || !end || !(duration(r) > 0)) return "Choose valid dates.";
  const over = !!s.closes && time >= s.closes,
    first = date(Math.max(s.lead || 0, over ? 1 : 0), today);
  if (start < first)
    return "The first day you can book is " + dayText(first) + ".";
  if (billDays(r) < (s.minimum || 1))
    return "Choose at least " + s.minimum + " days.";
  if (
    slot.timed &&
    s.opens &&
    s.closes &&
    [slot.fromTime, slot.toTime].some((v) => v < s.opens || v > s.closes)
  )
    return `Choose times between ${clockText(s.opens)} and ${clockText(s.closes)}.`;
  const closed = closure(s, today);
  if (closed && start < s.reopen && end >= s.closed) return closed + ".";
  const shut = [start, end].find((day) => !opensOn(s, day));
  if (shut) return `Closed on ${dayText(shut)}. Open ${openDays(s)}.`;
  // Last, so that its time is the only thing left to change.
  if (slot.timed && start + "T" + slot.fromTime < now)
    return `It is already ${clockText(time)} at the store. Choose a later time.`;
  return "";
}
// Whether nobody is there that day: it is in the store's closure, or a day it never opens.
export const closedOn = (s, day) =>
  (closes(s) && day >= s.closed && day < s.reopen) || !opensOn(s, day);
// Why nobody is there to take something back then, in words for the store, or "".
export const shutAt = (s, day, time) =>
  closedOn(s, day)
    ? `You are closed on ${dayText(day)}.`
    : time && s.opens && s.closes && (time < s.opens || time > s.closes)
      ? `You are open from ${clockText(s.opens)} to ${clockText(s.closes)}.`
      : "";
// The next start that day, in steps of 15 minutes, from which `p` is free for as long as
// `r` lasts, or "" when there is none. `open`, the store's date and time, keeps to its days
// and hours.
export function freeAt(d, p, r, open) {
  if (!r.timed || p.keep || !r.start || !(duration(r) > 0)) return "";
  // Buffers reach 30 days at most, so older and later orders cannot matter.
  const near = date(-31, r.start),
    far = date(31, r.end),
    small = {
      ...d,
      orders: d.orders.filter(
        (o) =>
          active(o) &&
          (o.end >= near || o.status === "Out") &&
          o.start <= far &&
          o.lines.some((l) => l.id === p.id),
      ),
    };
  for (
    let m = (Math.floor(minute(r.fromTime) / 15) + 1) * 15;
    m < 1440;
    m += 15
  ) {
    const from = shiftStamp(stamp(r.start), m),
      to = shiftStamp(from, duration(r)),
      slot = {
        ...r,
        start: from.slice(0, 10),
        end: to.slice(0, 10),
        fromTime: from.slice(11),
        toTime: to.slice(11),
      };
    if (open && restriction(d.settings, slot.start, slot.end, slot, open))
      continue;
    if (left(small, p, slot.start, slot.end, r.id, slot, d.now || open) > 0)
      return slot.fromTime;
  }
  return "";
}
// The color of a store that never chose one, the same as --accent in style.css.
export const ACCENT = "#34215d";
// A store's own colour, darkened only as far as needed for white text on it, and the
// colour on white and on the grounds of the pages (--page in style.css), to be readable (a
// contrast of 4.5 to 1, WCAG AA). `ground` is another ground it has to be read on.
export function readable(hex, ground = [0xf3, 0xf4, 0xf6]) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return ACCENT;
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = (color) =>
    color
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const page = light(ground);
  while ((page + 0.05) / (light(rgb) + 0.05) < 4.5)
    rgb = rgb.map((v) => Math.floor(v * 0.95));
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}
// ---- The store page: the line under the name of an item, and the headings items stand under
import { words } from "./words.js";
// How long that line may be, `brief` of an item.
export const BRIEF = 80;
export const tidy = (text) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
// The heading is the category of an item. Two that differ only in capitals and spaces are one.
export const headingKey = (category) => tidy(category).toLowerCase();
// Whether a category is the heading it was, written another way.
export const respelled = (was, now) =>
  was !== now && headingKey(was) === headingKey(now);
// What Relay keeps as the category of an item nobody sorted. Announcements find items by the
// text of their category, so it stays, but it says nothing to a visitor (`unsortedName`).
export const UNSORTED = "Equipment";
export const isUnsorted = (category) =>
  ["", headingKey(UNSORTED)].includes(headingKey(category));
export const unsortedName = (s) => `Other ${words(s).things}`;
// The headings of these items, each in the spelling that comes first.
export function headingsOf(products) {
  const found = new Map();
  for (const { category } of products)
    if (!isUnsorted(category) && !found.has(headingKey(category)))
      found.set(headingKey(category), tidy(category));
  return [...found.values()];
}
// The category to save for what somebody typed: one that is there already keeps its spelling.
// Who writes the heading of the item they have open (`was`) another way means just that.
export function categoryFor(products, typed, was) {
  const text = tidy(typed),
    key = headingKey(text);
  if (text && typed === was?.category) return typed;
  if (isUnsorted(text)) return UNSORTED;
  if (headingKey(was?.category) === key) return text;
  const same = products.filter((p) => headingKey(p.category) === key);
  return (same.find((p) => p.category === text) || same[0])?.category || text;
}
// What the settings keep of `sections`: only headings that these items have.
export function cleanSections(v, products) {
  const names = new Map(headingsOf(products).map((k) => [headingKey(k), k])),
    asked = Array.isArray(v?.order) ? v.order.map(headingKey) : [];
  return {
    hide: !!v?.hide,
    order: [...new Set(asked)]
      .filter((k) => names.has(k))
      .map((k) => names.get(k)),
  };
}
// The store page from top to bottom: [{name, items}]. Inside a heading the items are sorted
// as the owner chose, and the variations of one stand together, where the first of them is.
// The headings the owner put in order come first, then the others as they turn up, and last
// what nobody sorted. A store with one heading, or none, gets one section and shows no name.
export function sectionsOf(products, s) {
  const { hide, order = [] } = s.sections || {},
    sort = {
      Name: (a, b) => a.name.localeCompare(b.name),
      Newest: (a, b) => b.id - a.id,
      "Price ascending": (a, b) => a.rate - b.rate,
      "Price descending": (a, b) => b.rate - a.rate,
    }[s.sort],
    families = new Map(),
    found = new Map();
  for (const p of sort ? [...products].sort(sort) : products) {
    const key = p.family || p.id;
    if (families.has(key)) families.get(key).push(p);
    else families.set(key, [p]);
  }
  for (const items of families.values()) {
    const { category } = items[0],
      last = isUnsorted(category),
      key = hide || last ? "" : headingKey(category);
    if (!found.has(key))
      found.set(key, {
        name: hide ? "" : last ? unsortedName(s) : tidy(category),
        items: [],
      });
    found.get(key).items.push(...items);
  }
  const wanted = order.map(headingKey),
    place = (key) =>
      !key
        ? Infinity
        : wanted.includes(key)
          ? wanted.indexOf(key)
          : wanted.length;
  return [...found]
    .sort(([a], [b]) => (place(a) === place(b) ? 0 : place(a) - place(b)))
    .map(([, section]) => section);
}
