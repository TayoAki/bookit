export function date(n = 0, base) {
  let d = base ? new Date(base + "T12:00:00") : new Date();
  d.setDate(d.getDate() + n);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, 0),
    String(d.getDate()).padStart(2, 0),
  ].join("-");
}
// "Sat, Jun 6".
export const dayText = (day) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
export const days = (a, b) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const active = (o) =>
  ["Requested", "Reserved", "Out"].includes(o.status);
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
// Handed over, and not back although its last day is over. `today` is the store's.
export const isLate = (o, today = date()) =>
  o.status === "Out" && o.end < today;
// Services never come back, and neither does what the customer keeps, such as balloons.
export const comesBack = (l) => !l.service && !l.keep;
export const returnable = (o) => o.lines.some(comesBack);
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
export function inStock(
  p,
  at = date() + "T" + new Date().toTimeString().slice(0, 5),
) {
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
// The stretch an item is unavailable for a rental, setup to cleaning, as stamps. What
// did not come back on time is not in the store today either, so it counts as away until
// the day is over, and tomorrow again if it is still out then.
export function busy(d, p, o, today = d.today) {
  const { before, after } = around(d, p, o),
    until = shiftStamp(stamp(o.end, o.timed && o.toTime), after),
    tomorrow = isLate(o, today) ? stamp(date(1, today || date())) : "";
  return {
    from: shiftStamp(stamp(o.start, o.timed && o.fromTime), -before),
    until: until > tomorrow ? until : tomorrow,
  };
}
// The orders that should have brought `p` back before today and still have it.
export const stillOut = (d, p, today = d.today) =>
  d.orders.filter(
    (o) =>
      isLate(o, today) &&
      o.lines.some((l) => l.id === p.id && comesBack(l) && !l.gone),
  );
// The longest setup-to-cleaning stretch of any item on an order, or null without one. A
// late order has none: how long it keeps its items is not up to the settings.
export function blocked(d, o) {
  if (isLate(o, d.today)) return null;
  const spans = o.lines
    .map((l) => d.products.find((p) => p.id === l.id))
    .filter((p) => p && comesBack(p))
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
// An amount in cents as every page writes it: $49, and $49.50. One formatter for each
// currency, with and without cents: lists show thousands of amounts.
const amounts = {};
export const currencyAmount = (v, currency) =>
  (amounts[currency + !(v % 100)] ??= new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: v % 100 ? 2 : 0,
  })).format(v / 100);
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
// the count, and a late return too, for staff who know a tighter turnaround works. An item
// the customer keeps is used up from the day it goes out, so it is counted against every
// later rental too. `today` is the store's, also for what is late.
export function left(d, p, start, end, omit, slot = {}, today = d.today) {
  const wanted = { ...slot, start, end };
  if (
    stamp(start, slot.timed && slot.fromTime) >=
    stamp(end, slot.timed && slot.toTime)
  )
    return 0;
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
            until: stamp(o.end, o.timed && o.toTime),
          }
        : busy(d, p, o, today);
  ({ from: start, until: end } = span(wanted));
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
      id: "block" + v.id,
      status: "Reserved",
      downtime: true,
    })),
  ]) {
    if ((omit != null && o.id === omit) || !active(o)) continue;
    for (const l of o.lines)
      // What was handed over for good (l.gone) has already left the stock.
      if (l.id === p.id && !l.gone) {
        const { from, until } = span(o);
        if (until <= start || from >= end) continue;
        shift(from, l.qty);
        shift(until, -l.qty);
      }
  }
  let peak = events.get(start) || 0,
    n = peak;
  for (const [t, v] of [...events].sort(([a], [b]) => a.localeCompare(b)))
    if (t !== start) peak = Math.max(peak, (n += v));
  return p.stock - peak;
}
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
// What a price is for: " / day", or with a unit " / foot" and " / chair / day".
export const period = (p) =>
  (p.unit ? " / " + p.unit : "") +
  {
    Tiered: " · tiered",
    Fixed: p.unit ? "" : p.keep ? " each" : " / order",
    Hourly: " / hour",
    Weekly: " / week",
    Free: "",
    Daily: " / day",
  }[p.basis || "Daily"];
export const units = (l, o) =>
  l.basis === "Hourly"
    ? Math.ceil(duration(o) / 60)
    : l.basis === "Fixed"
      ? 1
      : l.basis === "Weekly"
        ? Math.ceil(billDays(o) / 7)
        : billDays(o);
export const lineTotal = (l, o) =>
  l.plan ? charge(l, o) : units(l, o) * l.rate * l.qty;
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
const added = (o) => (o.kept || 0) + missingCharge(o) - (o.covered || 0);
// What of that charge nobody paid yet: as much as a held deposit is there to pay for.
export const missingDue = (o) =>
  Math.max(0, Math.min(missingCharge(o) - (o.covered || 0), total(o) - o.paid));
// Puts a kept deposit toward the charge for missing pieces, as far as that is unpaid.
// Called whenever either of them changes.
export function cover(o) {
  const most = Math.min(o.kept || 0, missingCharge(o));
  o.covered = Math.min(o.covered || 0, most);
  o.covered += Math.max(0, Math.min(total(o) - o.paid, most - o.covered));
}
// What the store gave back since the last payment came in. A refund that failed later
// changed nothing.
export const givenBack = (o) =>
  (o.payments || []).reduce(
    (n, p) =>
      p.reversed || p.note === "Refund failed"
        ? n
        : p.amount > 0
          ? 0
          : n - p.amount,
    0,
  );
// Whether Relay may ask the customer for the balance by itself. A refund leaves the price as
// it was, so what was given back is open again on every screen. But it may be a gift, or the
// store is about to lower the price or to cancel: then only the store asks for it.
export const asks = (o) => total(o) - o.paid > givenBack(o);
// What is left to pay on a booking, or null where nothing is owed: on a draft and on a
// canceled one.
export const openBalance = (o) =>
  ["Draft", "Canceled"].includes(o.status) ? null : total(o) - o.paid;
// What an order comes to, line by line; the lines add up to total(o).
export const addedRows = (o) =>
  [
    ...(o.missing || []).map((m) => ({
      text: "Missing or broken: " + lineText(m),
      amount: m.qty * (m.amount || 0),
    })),
    {
      text: "Security deposit kept",
      amount: (o.kept || 0) - (o.covered || 0),
    },
  ].filter((r) => r.amount);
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
export const total = (o) => {
  const gross = subtotal(o),
    net = gross - (o.discount || 0),
    exempt = o.lines.reduce(
      (a, l) => a + (l.exempt ? lineTotal(l, o) : 0),
      o.feeExempt ? Number(o.fee || 0) : 0,
    );
  return (
    net +
    Math.round((net * (gross ? 1 - exempt / gross : 0) * o.tax) / 100) +
    added(o)
  );
};
// The tax on an order, as included in total().
export const tax = (o) => total(o) - added(o) - subtotal(o) + (o.discount || 0);
// What a rain check would be worth: what is paid, without a security deposit the store kept.
export const savable = (o) => Math.max(0, o.paid - (o.kept || 0));
// What the store asked Stripe to do with the money of an order while there is no answer yet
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
          ? "Rain check " + money(left) + " until " + o.raincheck
          : savable(o)
            ? "Rain check expired " + o.raincheck
            : o.payments?.some((p) => /^Moved to #/.test(p.method)) &&
              "Rain check used"),
    ]
      .filter(Boolean)
      .join(" · ") || "Nothing paid"
  );
}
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
export const firstDue = (s, o) =>
  o.paid || ["Out", "Returned", "Archived"].includes(o.status)
    ? total(o) - o.paid
    : (o.upfront ?? dueNow(s, o));
// Card holds on online card payments last about 7 days (Stripe: "Place a hold on a
// payment method"). A hold placed now may lapse before a rental ending later returns.
export const HOLD_DAYS = 7;
export const holdMayLapse = (o, now = Date.now()) =>
  Date.parse(o.end) + 86400000 - now > HOLD_DAYS * 86400000;
export function deposit(s, o, products, customer) {
  // A deposit secures what has to come back.
  if (o.lines.length && o.lines.every((l) => l.keep)) return 0;
  const custom =
    customer?.depositPolicy && customer.depositPolicy !== "Default";
  if (custom)
    s = {
      ...s,
      policy: customer.depositPolicy,
      amount: customer.customerAmount,
    };
  if (s.policy === "No deposit") return 0;
  if (s.policy === "Fixed amount") return s.amount;
  if (s.policy === "Percentage")
    return Math.round((total({ ...o, kept: 0 }) * s.amount) / 10000);
  const base = o.lines.reduce(
    (n, l) => n + (products.find((p) => p.id === l.id)?.deposit || 0) * l.qty,
    0,
  );
  return custom && s.policy === "Product deposits"
    ? Math.round((base * s.amount) / 10000)
    : base;
}
// `today` is the store's own date where the server asks: in the evening in America it is
// already tomorrow on the server's clock.
export function restriction(s, start, end, slot = {}, today = date()) {
  const r = { ...slot, start, end };
  if (!start || !end || !(duration(r) > 0)) return "Choose valid dates.";
  const first = date(s.lead || 0, today);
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
  if (s.away && start < s.reopen && spanEnd(r) > s.closed)
    return "Closed on these dates.";
  if (
    s.week &&
    [start, end].some(
      (a) => !s.week.includes(new Date(a + "T12:00:00").getDay()),
    )
  )
    return "Choose an open pickup and return day.";
  return "";
}
// The next start that day, in steps of 15 minutes, from which `p` is free for as long as
// `r` lasts, or "" when there is none. `open` keeps to the store's days and hours.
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
    if (open && restriction(d.settings, slot.start, slot.end, slot)) continue;
    if (left(small, p, slot.start, slot.end, r.id, slot, d.today) > 0)
      return slot.fromTime;
  }
  return "";
}
// A store's own colour, darkened only as far as needed for white text on it, and the
// colour on white and on the grey of the page (--page in style.css), to be readable (a
// contrast of 4.5 to 1, WCAG AA).
export function readable(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return "#1d4fd7";
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = (color) =>
    color
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const page = light([0xf3, 0xf5, 0xf9]);
  while ((page + 0.05) / (light(rgb) + 0.05) < 4.5)
    rgb = rgb.map((v) => Math.floor(v * 0.95));
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}
