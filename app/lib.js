export function date(n = 0, base) {
  let d = base ? new Date(base + "T12:00:00") : new Date();
  d.setDate(d.getDate() + n);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, 0),
    String(d.getDate()).padStart(2, 0),
  ].join("-");
}
export const days = (a, b) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const active = (o) =>
  ["Requested", "Reserved", "Out"].includes(o.status);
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
export function left(d, p, start, end, omit, slot = {}) {
  start = stamp(start, slot.timed && slot.fromTime);
  end = stamp(end, slot.timed && slot.toTime);
  if (start >= end) return 0;

  if (p.service) return 9999;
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
    })),
  ]) {
    const a = stamp(o.start, o.timed && o.fromTime),
      b = stamp(o.end, o.timed && o.toTime);
    if ((omit != null && o.id === omit) || !active(o) || b <= start || a >= end)
      continue;
    for (const l of o.lines)
      if (l.id === p.id) {
        shift(a, l.qty);
        shift(b, -l.qty);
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
});
export const period = (p) =>
  ({
    Tiered: " · tiered",
    Fixed: " / order",
    Hourly: " / hour",
    Weekly: " / week",
    Free: "",
    Daily: " / day",
  })[p.basis || "Daily"];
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
// o.kept is a security deposit the owner kept (captured): money owed on top of the
// rental, outside discounts and tax, so capturing it never changes the balance due.
export const total = (o) => {
  const gross = subtotal(o),
    net = gross - (o.discount || 0),
    exempt = o.lines.reduce((a, l) => a + (l.exempt ? lineTotal(l, o) : 0), 0);
  return (
    net +
    Math.round((net * (gross ? 1 - exempt / gross : 0) * o.tax) / 100) +
    (o.kept || 0)
  );
};
// The tax on an order, as included in total().
export const tax = (o) =>
  total(o) - (o.kept || 0) - subtotal(o) + (o.discount || 0);
// Card holds on online card payments last about 7 days (Stripe: "Place a hold on a
// payment method"). A hold placed now may lapse before a rental ending later returns.
export const HOLD_DAYS = 7;
export const holdMayLapse = (o, now = Date.now()) =>
  Date.parse(o.end) + 86400000 - now > HOLD_DAYS * 86400000;
export function deposit(s, o, products, customer) {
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
export function restriction(s, start, end, slot = {}) {
  const r = { ...slot, start, end };
  if (!start || !end || !(duration(r) > 0))
    return "Choose a valid rental period.";
  if (billDays(r) < (s.minimum || 1) || start < date(s.lead || 0))
    return "Check minimum days and advance notice.";
  if (
    slot.timed &&
    s.opens &&
    s.closes &&
    [slot.fromTime, slot.toTime].some((v) => v < s.opens || v > s.closes)
  )
    return "Choose pickup and return during business hours.";
  if (s.away && start < s.reopen && spanEnd(r) > s.closed)
    return "Closed for the selected rental period.";
  if (
    s.week &&
    [start, end].some(
      (a) => !s.week.includes(new Date(a + "T12:00:00").getDay()),
    )
  )
    return "Choose an open pickup and return day.";
  return "";
}
