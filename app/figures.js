// What bookings add up to: what a customer is worth, and how a total and each payment split
// into taxable sales, sales without tax and tax. Screens, exports, emails and bookkeeping all
// take their figures from here, so they agree. Everything is in whole cents, and the parts
// always add up to total(o) and o.paid.
import {
  billDays,
  date,
  isDelivery,
  laterCharges,
  lineTotal,
  missingCharge,
  rainCheck,
  sales,
  spared,
  subtotal,
  tax,
  total,
} from "./lib.js";
import { postal, postalIn } from "./areas.js";
export { isDelivery };
// A booking that took place or will. A request, a draft and a canceled one are not.
export const counted = (o) =>
  ["Reserved", "Out", "Returned", "Archived"].includes(o.status);
const add = (list, of) => list.reduce((n, v) => n + of(v), 0);

// Splits whole cents in proportion to the weights. The cents left over by rounding go to the
// parts that lost most, so the parts always add up to `whole`.
export function spread(whole, weights) {
  const sum = add(weights, (w) => w);
  if (!sum) return weights.map((_, i) => (i ? 0 : whole));
  const exact = weights.map((w) => (whole * w) / sum),
    parts = exact.map(Math.floor),
    rest = whole - add(parts, (n) => n);
  exact
    .map((v, i) => [v - parts[i], i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, Math.abs(rest))
    .forEach(([, i]) => (parts[i] += Math.sign(rest)));
  return parts;
}

// What an order charges, piece by piece after its discount and what else was taken off its
// price, and what of it is taxed:
// pieces + tax + missing + kept = total(o). The tax is always tax(o), never worked out again
// from rounded parts. `line` has a name and a quantity, ready for lineText().
export function taxParts(o) {
  const pieces = [
      ...o.lines.map((line) => ({
        kind: "rental",
        line,
        gross: lineTotal(line, o),
        taxed: !line.exempt,
      })),
      ...(o.extras || [])
        .filter((l) => !l.section)
        .map((line) => ({
          kind: "other",
          line,
          gross: line.qty * line.amount,
          taxed: true,
        })),
      ...(Number(o.fee)
        ? [
            {
              kind: isDelivery(o) ? "delivery" : "other",
              line: { qty: 1, name: o.feeName || "", amount: Number(o.fee) },
              gross: Number(o.fee),
              taxed: !o.feeExempt,
            },
          ]
        : []),
    ],
    net = sales(o),
    later = laterCharges(o),
    gross = subtotal(o) - later,
    price = gross - (o.discount || 0) + later,
    // What a charge that came up later still costs: no discount is off it.
    since = price ? Math.round((net * later) / price) : 0,
    booked = (taxed) =>
      pieces.filter((p) => !p.line.after && p.taxed === taxed),
    yes = booked(true),
    share = gross
      ? Math.round(((net - since) * add(yes, (p) => p.gross)) / gross)
      : 0;
  for (const [cents, group] of [
    [share, yes],
    [net - since - share, booked(false)],
    [since, pieces.filter((p) => p.line.after)],
  ])
    spread(
      cents,
      group.map((p) => p.gross),
    ).forEach((n, i) => (group[i].net = n));
  // A customer or a store that pays no tax: nothing on the order is taxed.
  if (!o.tax) for (const p of pieces) p.taxed = false;
  const taxed = o.tax ? share + since : 0;
  return {
    pieces,
    net,
    taxed,
    untaxed: net - taxed,
    tax: tax(o),
    missing: missingCharge(o) - spared(o),
    // Of a security deposit the owner kept, what did not pay for missing pieces.
    kept: (o.kept || 0) - (o.covered || 0),
  };
}

// How each item did on these orders, as a Map by its id: on how many of them it was, for how
// many days, and what was charged for it after what came off the price.
export function itemFigures(orders) {
  const all = new Map();
  for (const o of orders)
    for (const { kind, line, net } of taxParts(o).pieces) {
      if (kind !== "rental") continue;
      const v = all.get(line.id) || { orders: 0, days: 0, charged: 0 };
      all.set(line.id, {
        orders: v.orders + 1,
        days: v.days + line.qty * billDays(o),
        charged: v.charged + net,
      });
    }
  return all;
}

// Every payment and refund of an order by its day, also from before they were listed one by
// one, which comes first. `i` is the place in o.payments: that list stays in the order it was
// typed, as a row goes by its place in QuickBooks. The two orders only differ where staff
// chose a day (`entered`), so every other booking reads as it always did.
export function paymentsOf(o) {
  const list = (o.payments || []).map((p, i) => ({ ...p, i })),
    short = (o.paid || 0) - add(list, (p) => p.amount);
  if (list.some((p) => p.entered))
    list.sort((a, b) => a.date.localeCompare(b.date));
  if (short > 0)
    list.unshift({
      i: -1,
      date: String(o.created || o.start).slice(0, 10),
      method: "Earlier payment",
      amount: short,
    });
  return list;
}
// What came in on each day, after what went back that day, as a Map.
export function moneyByDay(d) {
  const days = new Map();
  for (const o of d.orders)
    for (const p of paymentsOf(o))
      days.set(p.date, (days.get(p.date) || 0) + p.amount);
  return days;
}
const clamp = (n, most) => Math.min(Math.max(n, 0), most);
// Every payment and refund with the tax inside it. Money pays the rental and its tax first
// and missing pieces last, so a part payment carries its share of the tax and a refund gives
// its share back: tax + taxed + untaxed + outside = amount on every row.
//
// Money beyond the whole bill was paid when the booking was bigger, and has gone back since.
// It counts as rental at the same share of tax, on both days: paid in March and refunded in
// April because half of it was dropped, it is a sale in March and a refund in April.
//
// Outside sales tax are missing pieces, security deposits kept (`missing`, `deposits`) and
// what is kept from a canceled booking (`canceled`, of which `canceledTax` had been collected
// as tax). A canceled booking keeps its rows as they were until the day it was canceled and
// then gets one row that moves what is left outside, so a period already filed stays the same.
export function moneyParts(o) {
  const parts = taxParts(o),
    whole = parts.net + parts.tax,
    canceled = o.status === "Canceled",
    // What missing pieces cost beyond the deposit that paid for them, also what went back for
    // them since: it had been paid for them, and not for the rental and its tax.
    broken = missingCharge(o) - (o.covered || 0),
    // The rental money so far, split: [in all, tax, taxed sales].
    rental = (x) => {
      const n = clamp(x, whole) + Math.max(0, x - whole - broken);
      return whole
        ? [
            n,
            Math.round((parts.tax * n) / whole),
            Math.round((parts.taxed * n) / whole),
          ]
        : [n, 0, 0];
    },
    // The deposit money so far: first what paid for missing pieces.
    pledge = (x) => clamp(x, o.covered || 0),
    list = paymentsOf(o),
    captured = new Set(list.filter((p) => p.deposit && p.pi).map((p) => p.pi)),
    rows = [];
  let rent = 0,
    deposits = 0,
    gone = canceled && !o.canceledOn;
  const row = (p, amount, tax, taxed, untaxed, more) =>
    rows.push({
      i: p.i,
      date: p.date,
      method: p.method,
      amount,
      tax,
      taxed,
      untaxed,
      outside: amount - tax - taxed - untaxed,
      missing: 0,
      deposits: 0,
      canceled: 0,
      canceledTax: 0,
      ...more,
    });
  function leave() {
    gone = true;
    const [n, tax, taxed] = rental(rent);
    if (!rent) return;
    // Money beyond the rental had paid for missing pieces.
    row(
      { i: null, date: o.canceledOn, method: "Booking canceled" },
      0,
      -tax,
      -taxed,
      tax + taxed - n,
      { missing: n - rent, canceled: rent, canceledTax: tax },
    );
  }
  for (const p of list) {
    if (canceled && !gone && p.date > o.canceledOn) leave();
    if (p.deposit || (p.pi && captured.has(p.pi))) {
      const had = pledge(deposits),
        missing = pledge((deposits += p.amount)) - had;
      row(p, p.amount, 0, 0, 0, { missing, deposits: p.amount - missing });
      continue;
    }
    const was = rental(rent),
      now = rental((rent += p.amount)),
      [n, tax, taxed] = now.map((v, k) => v - was[k]);
    if (gone)
      row(p, p.amount, 0, 0, 0, { canceled: p.amount, canceledTax: tax });
    else
      row(p, p.amount, tax, taxed, n - tax - taxed, { missing: p.amount - n });
  }
  if (canceled && !gone) leave();
  return rows;
}

// Two records with one email are one person: every guest checkout makes a new record.
// `same` is the first record of a person whose records were erased together: what they were
// known by is gone, and the reports still count one person.
export const personKey = (p) =>
  String(p.email || "")
    .trim()
    .toLowerCase() || "#" + (p.same || p.id);
const byStart = (a, b) =>
  a.start < b.start ? -1 : a.start > b.start ? 1 : a.id - b.id;
// What each customer is worth, as a Map from record id. All records of one person share the
// same figures: `ids` (their records), `bookings` (never requests, drafts or canceled ones),
// `spent` (what they paid after refunds, with tax, also for a booking the store has not
// confirmed yet or has canceled; money moved by a rain check counts once), `average` (what a
// booking came to), `due`, `first`, `last` and `next` (start days, "" when there is none),
// `canceled` (how many) and `credit` (rain checks they can still use).
export function customerValues(d, today = date()) {
  const people = new Map(),
    values = new Map();
  for (const p of d.people) {
    const key = personKey(p);
    if (!people.has(key))
      people.set(key, {
        key,
        ids: [],
        name: p.name,
        bookings: 0,
        spent: 0,
        average: 0,
        due: 0,
        first: "",
        last: "",
        next: "",
        canceled: 0,
        credit: 0,
      });
    people.get(key).ids.push(p.id);
    values.set(p.id, people.get(key));
  }
  const names = new Map(d.people.map((p) => [p.id, p.name])),
    latest = new Map(),
    billed = new Map();
  for (const o of d.orders) {
    const v = values.get(o.c);
    if (!v) continue;
    v.spent += o.paid || 0;
    if (o.status === "Canceled") {
      // A quote request the store turned down was never a booking.
      if (!o.declined) v.canceled++;
      v.credit += rainCheck(o, today);
    }
    if (!counted(o)) continue;
    const all = total(o);
    v.bookings++;
    v.due += all - (o.paid || 0);
    billed.set(v, (billed.get(v) || 0) + all);
    if (!v.first || o.start < v.first) v.first = o.start;
    if (o.start <= today) {
      if (o.start > v.last) v.last = o.start;
    } else if (!v.next || o.start < v.next) v.next = o.start;
    if (!latest.has(v) || byStart(latest.get(v), o) < 0) latest.set(v, o);
  }
  for (const [v, all] of billed) v.average = Math.round(all / v.bookings);
  for (const [v, o] of latest) v.name = names.get(o.c);
  return values;
}
const inside = (day, from, to) => (!from || day >= from) && (!to || day <= to);
// What each person booked in a period, by the day a rental starts: most money first. Only
// people with something in it. `revenue` and `due` add up to the same over all records.
// Revenue is all the money that came in, also for what is no booking (yet).
export function byCustomer(d, from, to) {
  const values = customerValues(d),
    rows = new Map();
  for (const o of d.orders) {
    const v = values.get(o.c),
      booking = counted(o);
    if (!v || !(booking || o.paid > 0) || !inside(o.start, from, to)) continue;
    if (!rows.has(v))
      rows.set(v, { name: v.name, orders: 0, revenue: 0, billed: 0, due: 0 });
    const row = rows.get(v);
    row.revenue += o.paid || 0;
    if (!booking) continue;
    row.orders++;
    row.billed += total(o);
    row.due += total(o) - (o.paid || 0);
  }
  return [...rows.values()]
    .map(({ billed, ...row }) => ({
      ...row,
      average: row.orders ? Math.round(billed / row.orders) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
}
// New against repeat customers, by the day a rental starts. A booking is `first` when it is
// the earliest that person ever made, wherever the period begins, and `again` after that, so
// someone who booked twice in the period is in both rows. `all` counts everyone once.
// `kept` is money kept from canceled bookings, which are not bookings. Money for one that is
// not confirmed yet is in the row the booking will be in. `share` is of revenue.
export function newAndRepeat(d, from, to) {
  const keys = new Map(d.people.map((p) => [p.id, personKey(p)])),
    earliest = new Map(),
    rows = {};
  for (const name of ["first", "again", "kept", "all"])
    rows[name] = { who: new Set(), bookings: 0, revenue: 0 };
  for (const o of d.orders) {
    const key = keys.get(o.c);
    if (!counted(o) || !key) continue;
    if (!earliest.has(key) || byStart(o, earliest.get(key)) < 0)
      earliest.set(key, o);
  }
  for (const o of d.orders) {
    const key = keys.get(o.c),
      booking = counted(o),
      first = earliest.get(key) || o;
    if (!key || !(booking || o.paid > 0) || !inside(o.start, from, to))
      continue;
    for (const row of [
      o.status === "Canceled"
        ? rows.kept
        : byStart(o, first) <= 0
          ? rows.first
          : rows.again,
      rows.all,
    ]) {
      row.who.add(key);
      row.bookings += booking ? 1 : 0;
      row.revenue += o.paid || 0;
    }
  }
  const revenue = rows.all.revenue;
  return Object.fromEntries(
    Object.entries(rows).map(([name, { who, ...row }]) => [
      name,
      {
        customers: who.size,
        ...row,
        share: revenue ? row.revenue / revenue : 0,
      },
    ]),
  );
}

// The periods an owner reports on, as [first day, last day]; "" is no limit.
const months = {
  "This month": (m) => [m, 1],
  "Last month": (m) => [m - 1, 1],
  "This quarter": (m) => [m - (m % 3), 3],
  "Last quarter": (m) => [m - (m % 3) - 3, 3],
  "This year": (m) => [m - (m % 12), 12],
  "Last year": (m) => [m - (m % 12) - 12, 12],
};
export const periods = ["All dates", ...Object.keys(months)];
export function period(name, today = date()) {
  if (!months[name]) return ["", ""];
  // Months counted from year 0, so that a period can reach into the year before.
  const [year, month] = today.split("-").map(Number),
    [from, long] = months[name](year * 12 + month - 1),
    first = (m) =>
      Math.floor(m / 12) + "-" + String((m % 12) + 1).padStart(2, "0") + "-01";
  return [first(from), date(-1, first(from + long))];
}

// Where an order counts for sales tax: the first five digits of a US code, any other whole.
export function taxPlace(o) {
  if (!o.delivery) return "Picked up from you";
  const code = postal(o.zip || postalIn(o.address));
  return /^\d{5}(\d{4})?$/.test(code)
    ? code.slice(0, 5)
    : code || "No postal code";
}
const taxArea = (o) =>
  o.delivery ? o.area || "No area" : "Picked up from you";
// The sales tax report for a period (both days included, "" for no limit).
// basis "Rental date": bookings that start in it, and the tax they were charged.
// basis "Payment date": money that came in or went back in it, and the tax inside.
// group "Postal code", "Delivery area" or "Month".
//   lines    taxable and untaxed sales; tax (charged, or collected by payment date);
//            collected (so far); by payment date refunds, as far as they lowered those (one
//            that failed comes back on the day it did), and moved, what left them for
//            outside.canceled because its booking was canceled; by rental date
//            why sales carry no tax, without {items, customers, delivery} = untaxed, and
//            delivery {taxed, untaxed}, included in taxable and untaxed
//   outside  what no sales tax was charged on: missing, deposits, canceled; canceledTax is
//            the sales tax inside `canceled`
//   groups   rows {name, bookings, taxable, untaxed, tax, collected}; `all` is their sum
//   rows     one for each booking, or each payment: its order `o` and the same figures
export function taxReport(
  d,
  { from = "", to = "", basis = "Rental date", group = "Postal code" } = {},
) {
  const paid = basis === "Payment date",
    rows = [],
    lines = {
      taxable: 0,
      untaxed: 0,
      without: { items: 0, customers: 0, delivery: 0 },
      delivery: { taxed: 0, untaxed: 0 },
      tax: 0,
      collected: 0,
      refunds: 0,
      moved: 0,
    },
    outside = { missing: 0, deposits: 0, canceled: 0, canceledTax: 0 };
  for (const o of d.orders) {
    const place = taxPlace(o),
      area = taxArea(o);
    if (paid) {
      for (const p of moneyParts(o)) {
        if (!inside(p.date, from, to)) continue;
        const { taxed: taxable, ...row } = p;
        rows.push({ o, place, area, ...row, taxable, collected: p.tax });
        if (p.i === null) lines.moved += p.tax + taxable + p.untaxed;
        // A rain check that moves on or a deposit given back is no refund of these sales.
        if (
          p.amount < 0
            ? !/^Moved to #/.test(p.method)
            : o.payments?.[p.i]?.note === "Refund failed"
        )
          lines.refunds -= p.tax + taxable + p.untaxed;
      }
      continue;
    }
    const kept = o.status === "Canceled" && o.paid > 0;
    if (!(counted(o) || kept) || !inside(o.start, from, to)) continue;
    const money = moneyParts(o),
      sum = (key) => add(money, (p) => p[key]),
      row = {
        o,
        place,
        area,
        date: o.start,
        taxable: 0,
        untaxed: 0,
        delivery: 0,
        tax: 0,
        collected: sum("tax"),
        total: kept ? 0 : total(o),
        paid: o.paid || 0,
        missing: kept ? sum("missing") : 0,
        deposits: kept ? sum("deposits") : 0,
        canceled: sum("canceled"),
        canceledTax: sum("canceledTax"),
      };
    if (!kept) {
      const parts = taxParts(o);
      Object.assign(row, {
        taxable: parts.taxed,
        untaxed: parts.untaxed,
        tax: parts.tax,
        missing: parts.missing,
        deposits: parts.kept,
      });
      for (const p of parts.pieces) {
        if (p.kind === "delivery") {
          row.delivery += p.net;
          lines.delivery[p.taxed ? "taxed" : "untaxed"] += p.net;
        }
        if (!p.taxed)
          lines.without[
            !o.tax ? "customers" : p.kind === "delivery" ? "delivery" : "items"
          ] += p.net;
      }
    }
    row.outside = row.missing + row.deposits + row.canceled;
    rows.push(row);
  }
  const groups = new Map(),
    fresh = (name) => ({
      name,
      who: new Set(),
      taxable: 0,
      untaxed: 0,
      tax: 0,
      collected: 0,
    }),
    all = fresh("All");
  for (const r of rows) {
    for (const key of ["taxable", "untaxed", "tax", "collected"])
      lines[key] += r[key];
    for (const key of Object.keys(outside)) outside[key] += r[key];
    const name = {
      "Postal code": r.place,
      "Delivery area": r.area,
      Month: r.date.slice(0, 7),
    }[group];
    // Money kept outside sales tax is no sale anywhere. A payment counts as it did on its
    // day, also when the booking was canceled later.
    if (paid ? !(r.taxable || r.untaxed || r.tax) : !counted(r.o)) continue;
    if (!groups.has(name)) groups.set(name, fresh(name));
    for (const g of [groups.get(name), all]) {
      g.who.add(r.o.id);
      for (const key of ["taxable", "untaxed", "tax", "collected"])
        g[key] += r[key];
    }
  }
  const done = ({ who, ...g }) => ({ ...g, bookings: who.size });
  return {
    lines,
    outside,
    rows,
    groups: [...groups.values()]
      .map(done)
      .sort((a, b) =>
        group === "Month"
          ? a.name.localeCompare(b.name)
          : b.taxable - a.taxable || a.name.localeCompare(b.name),
      ),
    all: done(all),
  };
}
