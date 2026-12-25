// The money figures of app/figures.js: on many random orders the parts add up to the total and
// to what was paid, to the cent, then exact examples. No server needed.
import assert from "node:assert/strict";
import {
  isDelivery,
  lineTotal,
  missingCharge,
  percent,
  subtotal,
  tax,
  total,
  untaxedFee,
} from "./app/lib.js";
import {
  byCustomer,
  counted,
  customerValues,
  itemFigures,
  moneyByDay,
  moneyParts,
  newAndRepeat,
  paymentsOf,
  period,
  periods,
  personKey,
  spread,
  taxParts,
  taxReport,
} from "./app/figures.js";
import { csv, parseCSV } from "./app/csv.js";
const sum = (list, of = (v) => v) => list.reduce((n, v) => n + of(v), 0);
let seed = 7;
const chance = () =>
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff,
  int = (a, b) => a + Math.floor(chance() * (b - a + 1)),
  pick = (list) => list[int(0, list.length - 1)];
// total() as it was before a delivery could be left out of sales tax.
const plainTotal = (o) => {
  const gross = subtotal(o),
    net = gross - (o.discount || 0),
    exempt = sum(o.lines, (l) => (l.exempt ? lineTotal(l, o) : 0));
  return (
    net +
    Math.round((net * (gross ? 1 - exempt / gross : 0) * o.tax) / 100) +
    (o.kept || 0) +
    missingCharge(o) -
    (o.covered || 0)
  );
};
const day = (n) => "2026-05-" + String(n).padStart(2, "0");
// An order with a life: discounts, part payments, refunds, failed refunds, a kept deposit,
// missing pieces, cancellation with and without its day on record.
function random(id) {
  const o = {
    id,
    c: int(1, 40),
    start: day(int(1, 28)),
    status: pick(["Reserved", "Out", "Returned", "Archived"]),
    tax: pick([0, 6, 7.25, 8.875, 9.975]),
    lines: Array.from({ length: int(1, 5) }, () => ({
      id: 1,
      name: "Chair",
      qty: int(1, 9),
      rate: int(0, 40000),
      exempt: chance() < 0.25,
      basis: "Rental",
    })),
    extras: Array.from({ length: int(0, 3) }, () =>
      chance() < 0.3
        ? { name: "Section", section: true, qty: 0, amount: 0 }
        : { name: "Stairs", qty: int(1, 3), amount: int(0, 5000) },
    ),
    fee: pick([0, 0, 3500, 7999]),
    feeName: pick(["Delivery", "Cleaning", "Delivery fee"]),
    payments: [],
  };
  o.end = day(Number(o.start.slice(8)) + 1);
  assert.equal(total(o), plainTotal(o));
  if (isDelivery(o) && chance() < 0.5) o.feeExempt = true;
  if (chance() < 0.4)
    o.discount = int(0, Math.floor(sum(o.lines, (l) => lineTotal(l, o)) / 2));
  if (chance() < 0.2)
    o.missing = [
      { id: 1, qty: int(1, 3), amount: pick([null, int(100, 5000)]) },
    ];
  let paid = 0,
    on = 1;
  const add = (amount, more = {}) => {
    o.payments.push({
      date: day((on += int(0, 2))),
      method: "Cash",
      amount,
      ...more,
    });
    paid += amount;
  };
  if (chance() < 0.15) {
    o.kept = int(500, 9000);
    add(o.kept, { pi: "dep", deposit: true });
    o.covered = int(0, Math.min(o.kept, missingCharge(o)));
  }
  // Paid in full while it was bigger, and the difference refunded.
  if (chance() < 0.15) {
    const dropped = int(1, 20000);
    add(total(o) - paid + dropped);
    add(-dropped);
  }
  for (let i = int(0, 5); i--;) {
    const due = total(o) - paid,
      back = paid - (o.kept || 0);
    if (chance() < 0.7 && due > 0) add(int(1, due));
    else if (back > 0) {
      const amount = int(1, back);
      add(-amount);
      if (chance() < 0.1) {
        o.payments.at(-1).reversed = true;
        add(amount, { note: "Refund failed" });
      }
    }
  }
  if (chance() < 0.2) {
    o.status = "Canceled";
    delete o.missing;
    if (o.covered) o.covered = 0;
    if (chance() < 0.7) {
      o.canceledOn = day(on);
      if (paid && chance() < 0.5) add(-int(1, paid - (o.kept || 0) || 1));
    }
  }
  o.paid = paid;
  // Money from before payments were listed.
  if (chance() < 0.05 && total(o) > paid && o.status !== "Canceled") {
    o.paid += int(1, total(o) - paid);
    o.created = day(1);
  }
  return o;
}
const many = Array.from(
  { length: Number(process.env.ORDERS) || 6000 },
  (_, i) => random(i + 1),
);
for (const o of many) {
  const say = () => JSON.stringify(o),
    p = taxParts(o),
    rows = moneyParts(o);
  assert.equal(
    sum(p.pieces, (v) => v.net) + p.tax + p.missing + p.kept,
    total(o),
    say(),
  );
  assert.equal(p.taxed + p.untaxed, p.net);
  assert.equal(
    sum(p.pieces, (v) => (v.taxed ? v.net : 0)),
    p.taxed,
  );
  assert.equal(
    sum(p.pieces, (v) => v.gross),
    subtotal(o),
  );
  assert.ok(p.pieces.every((v) => v.net >= 0 && Number.isInteger(v.net)));
  // The tax belongs to the taxed part: a cent of rounding at most times the rate, and half
  // a cent of its own.
  assert.ok(Math.abs((p.taxed * o.tax) / 100 - p.tax) <= 0.56, say());
  for (const r of rows) {
    assert.equal(r.tax + r.taxed + r.untaxed + r.outside, r.amount, say());
    assert.equal(r.missing + r.deposits + r.canceled, r.outside, say());
  }
  // Without missing pieces no money is said to be for them. (The app takes no refund of cash
  // that was never paid, which a few of these orders have.)
  let rent = 0;
  const real = o.payments.every((r) => r.deposit || (rent += r.amount) >= 0);
  if (real && !p.missing)
    assert.ok(
      rows.every((r) => !r.missing),
      say(),
    );
  assert.equal(
    sum(rows, (r) => r.amount),
    o.paid,
    say(),
  );
  const got = sum(rows, (r) => r.tax);
  if (o.status === "Canceled") {
    assert.equal(got, 0);
    assert.equal(
      sum(rows, (r) => r.canceled + r.deposits),
      o.paid,
    );
    assert.ok(sum(rows, (r) => r.canceledTax) <= p.tax);
  } else {
    assert.ok(got >= 0 && got <= p.tax, say());
    if (o.paid === total(o)) {
      assert.equal(got, p.tax);
      assert.equal(
        sum(rows, (r) => r.missing),
        p.missing,
        say(),
      );
      assert.equal(
        sum(rows, (r) => r.deposits),
        p.kept,
      );
    }
  }
}
// The report over all of them: rows, groups and lines are the same money, and the same as
// the orders.
const all = {
  people: Array.from({ length: 40 }, (_, i) => ({ id: i + 1, name: "P" + i })),
  orders: many.map((o) => ({
    ...o,
    delivery: isDelivery(o),
    zip: isDelivery(o) ? pick(["33602", "33602-1234", "M5V 2T6", ""]) : "",
    area: pick(["North", ""]),
  })),
};
const live = all.orders.filter(counted);
for (const basis of ["Rental date", "Payment date"])
  for (const group of ["Postal code", "Delivery area", "Month"]) {
    const r = taxReport(all, { basis, group });
    for (const key of ["taxable", "untaxed", "tax", "collected"]) {
      assert.equal(
        sum(r.groups, (g) => g[key]),
        r.lines[key],
      );
      assert.equal(r.all[key], r.lines[key]);
      assert.equal(
        sum(r.rows, (v) => v[key]),
        r.lines[key],
      );
    }
    if (basis === "Rental date") {
      assert.equal(r.lines.tax, sum(live, tax));
      assert.equal(
        r.lines.taxable +
          r.lines.untaxed +
          r.lines.tax +
          r.outside.missing +
          r.outside.deposits +
          r.outside.canceled,
        sum(live, total) +
          sum(
            all.orders.filter((o) => o.status === "Canceled"),
            (o) => Math.max(0, o.paid),
          ),
      );
      assert.equal(sum(Object.values(r.lines.without)), r.lines.untaxed);
      assert.equal(r.all.bookings, live.length);
    } else
      assert.equal(
        r.lines.taxable +
          r.lines.untaxed +
          r.lines.tax +
          sum(["missing", "deposits", "canceled"], (k) => r.outside[k]),
        sum(all.orders, (o) => o.paid),
      );
  }
// Two halves of a period are the whole of it.
for (const basis of ["Rental date", "Payment date"]) {
  const part = (from, to) => taxReport(all, { from, to, basis }).lines;
  for (const key of ["taxable", "untaxed", "tax", "collected", "refunds"])
    assert.equal(
      part("", day(14))[key] + part(day(15), "")[key],
      part("", "")[key],
    );
}

// Typed in another order than it came, with the days that staff chose for it, the same money
// makes the same figures, and every row keeps its own place in the list.
{
  let mixed = 0;
  for (const o of many) {
    if (!o.payments.length) continue;
    // Rows of one day stay in the order they were typed.
    const deck = o.payments
        .map((p, i) => ({ p, i, at: chance() }))
        .sort((a, b) => a.at - b.at),
      days = new Map();
    for (const { p, i } of deck)
      days.set(
        p.date,
        [...(days.get(p.date) || []), i].sort((a, b) => a - b),
      );
    const from = deck.map(({ p }) => days.get(p.date).shift()),
      late = {
        ...o,
        payments: from.map((i) => ({ ...o.payments[i], entered: day(28) })),
      },
      kept = structuredClone(late);
    if (from.some((i, k) => i !== k)) mixed++;
    assert.deepEqual(
      moneyParts(late).map((r) => ({ ...r, i: from[r.i] ?? r.i })),
      moneyParts(o),
      JSON.stringify(late),
    );
    assert.deepEqual(
      [...moneyByDay({ orders: [late] })].sort(),
      [...moneyByDay({ orders: [o] })].sort(),
    );
    // Only read by its days: the list itself stays as it was written.
    assert.deepEqual(late, kept);
  }
  assert.ok(mixed > many.length / 3, mixed);
}

assert.deepEqual(spread(100, [1, 1, 1]), [34, 33, 33]);
assert.deepEqual(spread(1, [5, 5]), [1, 0]);
assert.deepEqual(spread(0, [0, 0]), [0, 0]);
assert.deepEqual(spread(10, []), []);

const base = {
  id: 1,
  c: 1,
  start: "2026-04-04",
  end: "2026-04-05",
  status: "Reserved",
  tax: 8,
  lines: [{ id: 1, name: "Tent", qty: 1, rate: 10000, basis: "Fixed" }],
  payments: [],
  paid: 0,
};
// Discount over a taxed line, an exempt one and a delivery that is not taxed. $100 + $50 +
// $50 less $20: $90 taxed, $45 and $45 not, tax 8% of $90.
{
  const o = {
    ...base,
    lines: [
      ...base.lines,
      { id: 2, name: "Book", qty: 1, rate: 5000, basis: "Fixed", exempt: true },
    ],
    fee: 5000,
    feeName: "Delivery",
    feeExempt: true,
    discount: 2000,
  };
  assert.equal(total(o), 18720);
  const p = taxParts(o);
  assert.deepEqual(
    p.pieces.map((v) => [v.kind, v.line.name, v.net, v.taxed]),
    [
      ["rental", "Tent", 9000, true],
      ["rental", "Book", 4500, false],
      ["delivery", "Delivery", 4500, false],
    ],
  );
  assert.deepEqual([p.taxed, p.untaxed, p.tax], [9000, 9000, 720]);
  // Without the flag, as on every order so far, delivery is taxed.
  assert.equal(total({ ...o, feeExempt: undefined }), 19080);
  const { lines } = taxReport({ people: [], orders: [o] });
  assert.deepEqual(lines.without, {
    items: 4500,
    customers: 0,
    delivery: 4500,
  });
  assert.deepEqual(lines.delivery, { taxed: 0, untaxed: 4500 });
  // A customer who pays no tax.
  const none = taxReport({ people: [], orders: [{ ...o, tax: 0 }] }).lines;
  assert.deepEqual(none.without, { items: 0, customers: 18000, delivery: 0 });
  assert.equal(none.taxable, 0);
}
// Only the line Relay calls delivery is one; the same line under another name is a charge.
assert.ok(isDelivery({ fee: 100, feeName: "Delivery to Tampa" }));
assert.ok(isDelivery({ fee: 100, feeName: "delivery" }));
assert.ok(!isDelivery({ fee: 100, feeName: "Cleaning" }));
assert.ok(!isDelivery({ fee: 100, feeName: "Deliveryman tip" }));
assert.ok(!isDelivery({ fee: 0, feeName: "Delivery" }));
const trip = { fee: 100, feeName: "Delivery" };
assert.equal(untaxedFee({}, trip), false);
assert.equal(untaxedFee({ taxDelivery: true }, trip), false);
assert.equal(untaxedFee({ taxDelivery: false }, trip), true);
assert.equal(
  untaxedFee({ taxDelivery: false }, { ...trip, feeName: "Setup" }),
  false,
);

// $108 paid 50 and 58, then 40 back: the tax inside follows the money.
const paid = (o, ...rows) => ({
  ...o,
  payments: rows.map(([date, amount, more]) => ({
    date,
    amount,
    method: "Cash",
    ...more,
  })),
  paid: sum(rows, (r) => r[1]),
});
{
  const o = paid(
      base,
      ["2026-03-01", 5000],
      ["2026-03-20", 5800],
      ["2026-04-06", -4000],
    ),
    rows = moneyParts(o);
  assert.deepEqual(
    rows.map((r) => [r.tax, r.taxed, r.untaxed, r.outside]),
    [
      [370, 4630, 0, 0],
      [430, 5370, 0, 0],
      [-296, -3704, 0, 0],
    ],
  );
  const by = (from, to) =>
    taxReport({ people: [], orders: [o] }, { from, to, basis: "Payment date" })
      .lines;
  assert.equal(by("2026-03-01", "2026-03-31").tax, 800);
  assert.equal(by("2026-04-01", "2026-04-30").tax, -296);
  assert.equal(by("2026-04-01", "2026-04-30").refunds, 4000);
}
// Canceled in April with everything kept: March stays as it was filed, April takes the sale
// back, and the $8 collected as tax stay in sight.
{
  const o = {
      ...paid(base, ["2026-03-01", 10800]),
      status: "Canceled",
      canceledOn: "2026-04-02",
    },
    d = { people: [], orders: [o] },
    march = { from: "2026-03-01", to: "2026-03-31", basis: "Payment date" },
    april = { from: "2026-04-01", to: "2026-04-30", basis: "Payment date" },
    before = taxReport(
      { people: [], orders: [{ ...o, status: "Reserved" }] },
      march,
    ),
    after = taxReport(d, march);
  assert.deepEqual(after.lines, before.lines);
  assert.deepEqual(after.groups, before.groups);
  assert.equal(after.all.bookings, 1);
  assert.equal(taxReport(d, april).lines.tax, -800);
  // The page can say where that minus comes from.
  assert.equal(taxReport(d, april).lines.moved, -10800);
  assert.equal(after.lines.moved, 0);
  assert.deepEqual(taxReport(d, april).outside, {
    missing: 0,
    deposits: 0,
    canceled: 10800,
    canceledTax: 800,
  });
  // By rental date it is no booking, only money kept.
  const rental = taxReport(d);
  assert.equal(rental.lines.tax, 0);
  assert.equal(rental.outside.canceled, 10800);
  assert.equal(rental.outside.canceledTax, 800);
  assert.deepEqual(rental.groups, []);
  // Half of it given back a week later: half of the tax is still there.
  const half = paid(o, ["2026-03-01", 10800], ["2026-04-09", -5400]);
  assert.equal(
    taxReport({ people: [], orders: [half] }).outside.canceledTax,
    400,
  );
  // Given back on the day it was canceled: that refund still carries its tax, and only what
  // is left moves outside.
  const same = paid(o, ["2026-03-01", 10800], ["2026-04-02", -5400]);
  assert.deepEqual(
    moneyParts(same).map((r) => [r.method, r.tax, r.canceled]),
    [
      ["Cash", 800, 0],
      ["Cash", -400, 0],
      ["Booking canceled", -400, 5400],
    ],
  );
  // Canceled before the day was recorded: all of it is outside, with the tax inside named.
  const old = { ...o, canceledOn: undefined };
  assert.deepEqual(taxReport({ people: [], orders: [old] }, march).outside, {
    missing: 0,
    deposits: 0,
    canceled: 10800,
    canceledTax: 800,
  });
}
// A refund that failed came back: no refund, no change.
{
  const o = paid(
    base,
    ["2026-04-01", 10800],
    ["2026-04-02", -10800, { reversed: true }],
    ["2026-04-02", 10800, { note: "Refund failed" }],
  );
  const { lines } = taxReport(
    { people: [], orders: [o] },
    { basis: "Payment date" },
  );
  assert.equal(lines.refunds, 0);
  assert.equal(lines.tax, 800);
}
// It fails a month later: that month gets back what the first one gave up.
{
  const o = paid(
      base,
      ["2026-04-01", 10800],
      ["2026-04-02", -10800, { reversed: true }],
      ["2026-05-02", 10800, { note: "Refund failed" }],
    ),
    by = (from, to) =>
      taxReport(
        { people: [], orders: [o] },
        { from, to, basis: "Payment date" },
      ).lines;
  assert.deepEqual(
    [by("2026-04-01", "2026-04-30"), by("2026-05-01", "2026-05-31")].map(
      (l) => [l.tax, l.refunds],
    ),
    [
      [0, 10800],
      [800, -10800],
    ],
  );
}
// Paid in full in March, and in April half of it was dropped and refunded: March was a sale of
// all of it, with its tax, and nothing here is a missing piece.
{
  const o = paid(base, ["2026-03-01", 21600], ["2026-04-01", -10800]),
    d = { people: [], orders: [o] },
    by = (from, to) => taxReport(d, { from, to, basis: "Payment date" });
  const march = by("2026-03-01", "2026-03-31"),
    april = by("2026-04-01", "2026-04-30");
  assert.deepEqual(
    [march, april].map((r) => [r.lines.taxable, r.lines.tax, r.lines.refunds]),
    [
      [20000, 1600, 0],
      [-10000, -800, 10800],
    ],
  );
  for (const r of [march, april]) assert.equal(r.outside.missing, 0);
  // Given away in the end: all of it paid back.
  const free = paid(
    { ...base, discount: 10000 },
    ["2026-03-01", 10800],
    ["2026-04-01", -10800],
  );
  assert.deepEqual(
    moneyParts(free).map((r) => [r.untaxed, r.missing]),
    [
      [10800, 0],
      [-10800, 0],
    ],
  );
}
// $30 of missing pieces, half paid from a $15 deposit that was kept.
{
  const o = {
      ...paid(
        base,
        ["2026-04-01", 10800],
        ["2026-04-06", 1500, { pi: "a", deposit: true }],
        ["2026-04-07", 1500],
      ),
      missing: [{ id: 1, qty: 2, amount: 1500 }],
      kept: 1500,
      covered: 1500,
    },
    rows = moneyParts(o);
  assert.equal(total(o), 13800);
  assert.deepEqual(
    rows.map((r) => [r.missing, r.deposits]),
    [
      [0, 0],
      [1500, 0],
      [1500, 0],
    ],
  );
  assert.equal(taxReport({ people: [], orders: [o] }).outside.missing, 3000);
}
// Part of a kept deposit is given back: it comes out of the deposit, with no tax inside.
{
  const o = {
    ...paid(
      base,
      ["2026-04-01", 10800],
      ["2026-04-06", 1500, { pi: "a", deposit: true }],
      ["2026-04-08", -500, { pi: "a" }],
    ),
    kept: 1000,
  };
  assert.deepEqual(
    moneyParts(o).map((r) => [r.tax, r.deposits]),
    [
      [800, 0],
      [0, 1500],
      [0, -500],
    ],
  );
}
// Places: US codes by five digits, others whole, and what has none.
{
  const at = (more) => ({ ...base, delivery: true, ...more }),
    names = (group) =>
      taxReport(
        {
          people: [],
          orders: [
            at({ id: 1, zip: "33602-1234" }),
            at({ id: 2, zip: "", address: "4 Oak St, Tampa, FL 33602" }),
            at({ id: 3, zip: "m5v 2t6", area: "Downtown" }),
            at({ id: 4, address: "Behind the church" }),
            { ...base, id: 5 },
          ],
        },
        { group },
      ).groups.map((g) => [g.name, g.bookings]);
  assert.deepEqual(names("Postal code"), [
    ["33602", 2],
    ["M5V2T6", 1],
    ["No postal code", 1],
    ["Picked up from you", 1],
  ]);
  assert.deepEqual(names("Delivery area"), [
    ["No area", 3],
    ["Downtown", 1],
    ["Picked up from you", 1],
  ]);
  assert.deepEqual(names("Month"), [["2026-04", 5]]);
}

// What customers are worth.
const order = (id, c, start, more = {}) => ({
  ...base,
  id,
  c,
  start,
  end: start,
  tax: 0,
  ...more,
});
assert.equal(
  personKey({ id: 4, email: " Dana@Example.com" }),
  "dana@example.com",
);
assert.equal(personKey({ id: 4, email: "" }), "#4");
{
  // Money counts on the day it came or went, also from before payments had days.
  const d = {
    orders: [
      paid(base, ["2026-04-01", 10000], ["2026-04-03", -4000]),
      { ...paid(base, ["2026-04-03", 500]), paid: 700, created: "2026-03-30" },
    ],
  };
  assert.deepEqual([...moneyByDay(d)].sort(), [
    ["2026-03-30", 200],
    ["2026-04-01", 10000],
    ["2026-04-03", -3500],
  ]);
}
assert.equal(personKey({ id: 4, email: "", same: 2 }), "#2");
assert.equal(
  personKey({ id: 4, email: "a@example.com", same: 2 }),
  "a@example.com",
);
{
  // Three guest records with one email are one person.
  const d = {
      people: [
        { id: 1, name: "Dana", email: "dana@example.com" },
        { id: 2, name: "Dana R", email: "DANA@example.com" },
        { id: 3, name: "Dana Reyes", email: "dana@example.com " },
        { id: 4, name: "No email", email: "" },
        { id: 5, name: "Also none", email: "" },
      ],
      orders: [
        order(1, 1, "2025-06-01", { status: "Archived", paid: 10000 }),
        order(2, 2, "2026-06-01", { status: "Returned", paid: 10000 }),
        order(3, 3, "2026-08-01", { paid: 2500 }),
        order(4, 3, "2026-09-01", { status: "Requested" }),
        order(5, 3, "2026-09-01", { status: "Draft" }),
        // A quote request the store declined.
        order(8, 3, "2026-09-02", { status: "Canceled", declined: {} }),
        order(6, 4, "2026-02-01", { status: "Canceled", paid: 4000 }),
        order(7, 4, "2026-03-01", { status: "Out", paid: 10000 }),
      ],
    },
    all = customerValues(d, "2026-06-10"),
    dana = all.get(1);
  assert.equal(all.get(3), dana);
  assert.deepEqual(dana, {
    key: "dana@example.com",
    ids: [1, 2, 3],
    name: "Dana Reyes",
    bookings: 3,
    spent: 22500,
    average: 10000,
    due: 7500,
    first: "2025-06-01",
    last: "2026-06-01",
    next: "2026-08-01",
    canceled: 0,
    credit: 0,
  });
  // Records without an email are never joined, and a canceled booking is none.
  assert.equal(all.get(4).bookings, 1);
  assert.equal(all.get(4).canceled, 1);
  assert.equal(all.get(4).spent, 14000);
  assert.equal(all.get(5).bookings, 0);
  assert.equal(all.get(5).last, "");
  // The day itself has started.
  assert.equal(customerValues(d, "2026-08-01").get(1).last, "2026-08-01");
  assert.equal(customerValues(d, "2026-08-01").get(1).next, "");
  const rows = newAndRepeat(d, "", "");
  assert.deepEqual(
    Object.values(rows).map((r) => [r.customers, r.bookings, r.revenue]),
    [
      [2, 2, 20000],
      [1, 2, 12500],
      [1, 0, 4000],
      [2, 4, 36500],
    ],
  );
  assert.equal(rows.first.share + rows.again.share + rows.kept.share, 1);
  // The first booking was last year, so this year she came back.
  const year = newAndRepeat(d, "2026-01-01", "2026-12-31");
  assert.deepEqual([year.first.customers, year.again.customers], [1, 1]);
  assert.equal(newAndRepeat(d, "2030-01-01", "").all.share, 0);
  // The first one canceled, then a real one: that one is the first.
  const real = {
    people: d.people,
    orders: [
      order(1, 1, "2026-01-01", { status: "Canceled" }),
      order(2, 1, "2026-02-01"),
    ],
  };
  assert.equal(newAndRepeat(real, "", "").first.bookings, 1);
  assert.equal(newAndRepeat(real, "", "").again.bookings, 0);
  // Two on one day: the one made first is the first.
  const both = [
    order(2, 1, "2026-02-01", { paid: 200 }),
    order(1, 1, "2026-02-01", { paid: 100 }),
  ];
  const split = newAndRepeat({ people: d.people, orders: both }, "", "");
  assert.deepEqual([split.first.revenue, split.again.revenue], [100, 200]);
}
// Two chairs were lost and paid for, then found. Giving that money back takes nothing from
// the sales, and a refund after it does.
{
  const o = order(1, 1, "2026-05-01", {
      lines: [{ id: 1, name: "Chair", qty: 10, rate: 1000, basis: "Fixed" }],
      missing: [{ id: 1, qty: 2, amount: 1000 }],
      paid: 11000,
      payments: [
        { date: "2026-05-02", amount: 12000, method: "Cash" },
        { date: "2026-05-05", amount: -1000, method: "Cash" },
      ],
    }),
    refunds = () =>
      taxReport({ people: [], orders: [o] }, { basis: "Payment date" }).lines
        .refunds;
  assert.equal(refunds(), 0);
  o.payments.push({ date: "2026-05-06", amount: -3000, method: "Cash" });
  o.paid = 8000;
  assert.equal(refunds(), 2000);
}
// A rain check moves money from one booking to the next, and counts once.
{
  const d = {
    people: [{ id: 1, name: "Sam", email: "sam@example.com" }],
    orders: [
      order(1, 1, "2026-05-01", {
        status: "Canceled",
        paid: 0,
        raincheck: "2027-05-01",
        payments: [
          { date: "2026-04-01", amount: 10000, method: "Cash" },
          { date: "2026-05-10", amount: -10000, method: "Moved to #2" },
        ],
      }),
      order(2, 1, "2026-07-01", {
        paid: 10000,
        payments: [{ date: "2026-05-10", amount: 10000 }],
      }),
      order(3, 1, "2026-05-02", {
        status: "Canceled",
        paid: 3000,
        raincheck: "2027-05-01",
      }),
    ],
  };
  const v = customerValues(d, "2026-06-10").get(1);
  assert.deepEqual([v.spent, v.credit, v.bookings], [13000, 3000, 1]);
  // Nobody got money back: the first booking's was moved.
  for (const canceledOn of ["2026-05-01", "2026-05-10", undefined]) {
    d.orders[0].canceledOn = canceledOn;
    assert.equal(taxReport(d, { basis: "Payment date" }).lines.refunds, 0);
  }
  // Once it has run out it is money kept.
  assert.equal(customerValues(d, "2027-06-10").get(1).credit, 0);
}

// "Customer performance" adds up to what it added up to with one row for each record, in any
// period, also now that records with one email are one row.
{
  const d = {
    ...all,
    people: all.people.map((p) => ({
      ...p,
      email: p.id % 3 ? "" : "guest" + (p.id % 6) + "@example.com",
    })),
  };
  for (const [from, to] of [
    ["", ""],
    ["2026-05-08", "2026-05-20"],
    ["2026-05-28", ""],
    ["2027-01-01", "2027-12-31"],
  ]) {
    const within = (o) => (!from || o.start >= from) && (!to || o.start <= to),
      open = d.orders.filter((o) => counted(o) && within(o)),
      canceled = d.orders.filter(
        (o) => o.status === "Canceled" && o.paid > 0 && within(o),
      ),
      rows = byCustomer(d, from, to);
    assert.equal(
      sum(rows, (r) => r.orders),
      open.length,
    );
    assert.equal(
      sum(rows, (r) => r.revenue),
      sum([...open, ...canceled], (o) => o.paid),
    );
    assert.equal(
      sum(rows, (r) => r.due),
      sum(open, (o) => total(o) - o.paid),
    );
    assert.ok(rows.every((r, i) => !i || rows[i - 1].revenue >= r.revenue));
  }
  assert.equal(
    byCustomer(d).length,
    new Set(
      d.orders
        .filter((o) => counted(o) || (o.status === "Canceled" && o.paid > 0))
        .map((o) => personKey(d.people.find((p) => p.id === o.c))),
    ).size,
  );
}
{
  const d = {
    people: [
      { id: 1, name: "Ann", email: "ann@example.com" },
      { id: 2, name: "Ann Lee", email: "ANN@example.com" },
      { id: 3, name: "Bo", email: "" },
      { id: 4, name: "Never booked", email: "" },
    ],
    orders: [
      order(1, 1, "2026-05-01", { paid: 4000 }),
      order(2, 2, "2026-05-03", { paid: 10000 }),
      order(3, 3, "2026-05-04", { status: "Canceled", paid: 500 }),
      order(4, 3, "2026-06-04", { status: "Requested" }),
    ],
  };
  const each = total(d.orders[0]);
  assert.deepEqual(
    byCustomer(d).map((r) => [r.orders, r.revenue, r.average, r.due]),
    [
      [2, 14000, each, 2 * each - 14000],
      [0, 500, 0, 0],
    ],
  );
}

// Money for a booking that is not confirmed yet came in all the same: from that person, in
// the row the booking will be in, but it is no booking.
{
  const d = {
    people: [
      { id: 1, name: "Ann", email: "ann@example.com" },
      { id: 2, name: "Bo", email: "bo@example.com" },
    ],
    orders: [
      order(1, 1, "2026-05-01", { paid: 4000 }),
      order(2, 1, "2026-06-01", { status: "Requested", paid: 3000 }),
      order(3, 2, "2026-05-02", { status: "Requested", paid: 2000 }),
      order(4, 2, "2026-05-03", { status: "Draft", paid: 1000 }),
      order(5, 2, "2026-05-04", { status: "Requested" }),
    ],
  };
  const all = customerValues(d, "2026-05-10");
  assert.deepEqual([all.get(1).spent, all.get(1).bookings], [7000, 1]);
  assert.deepEqual(
    [all.get(2).spent, all.get(2).bookings, all.get(2).due],
    [3000, 0, 0],
  );
  assert.deepEqual(
    byCustomer(d).map((r) => [r.name, r.orders, r.revenue]),
    [
      ["Ann", 1, 7000],
      ["Bo", 0, 3000],
    ],
  );
  const rows = newAndRepeat(d, "", "");
  assert.deepEqual(
    [rows.first, rows.again, rows.kept, rows.all].map((r) => [
      r.customers,
      r.bookings,
      r.revenue,
    ]),
    [
      [2, 1, 7000],
      [1, 0, 3000],
      [0, 0, 0],
      [2, 1, 10000],
    ],
  );
}

// Periods end on the last day of their month, whichever year that is in.
assert.deepEqual(
  periods.map((name) => period(name, "2026-08-31")),
  [
    ["", ""],
    ["2026-08-01", "2026-08-31"],
    ["2026-07-01", "2026-07-31"],
    ["2026-07-01", "2026-09-30"],
    ["2026-04-01", "2026-06-30"],
    ["2026-01-01", "2026-12-31"],
    ["2025-01-01", "2025-12-31"],
  ],
);
assert.deepEqual(period("Last month", "2027-01-15"), [
  "2026-12-01",
  "2026-12-31",
]);
assert.deepEqual(period("Last quarter", "2027-02-15"), [
  "2026-10-01",
  "2026-12-31",
]);
assert.deepEqual(period("Last month", "2028-03-31"), [
  "2028-02-01",
  "2028-02-29",
]);
assert.deepEqual(period("Dates", "2026-08-31"), ["", ""]);

// A tax rate keeps three decimals.
assert.deepEqual(
  ["8.875", 7, "0", 100, 9.97549, 0.1 + 0.2].map(percent),
  [8.875, 7, 0, 100, 9.975, 0.3],
);
for (const v of ["", " ", null, "-1", 100.001, "seven", NaN, undefined, {}])
  assert.throws(() => percent(v), /Enter a tax rate from 0 to 100\./);

// Spreadsheets: numbers stay numbers, text cannot be a formula.
assert.equal(
  csv([
    ["Order", "Name", "Total"],
    [12, '=HYPERLINK("x")', -49.95],
    ["-12", "Ann, Bo", null],
    [NaN, "+1 727", 0],
  ]),
  '"Order","Name","Total"\r\n12,"\'=HYPERLINK(""x"")",-49.95\r\n"\'-12","Ann, Bo",""\r\n"NaN","\'+1 727",0',
);
// The customer export goes back in: the figures after the first four columns are left alone.
const people = ["Name", "Email", "Phone", "Tags"],
  read = (rows, headers = people) => parseCSV("\uFEFF" + csv(rows), headers);
assert.deepEqual(
  read([
    [...people, "Bookings", "Total spent", "Owes"],
    ['Ann "Bo" Lee, Jr', "ann@example.com", "+1 727 555 0101", "VIP", 3, 45, 0],
    ["=Sam", "", "", "", 0, 0, ""],
  ]),
  [
    {
      name: 'Ann "Bo" Lee, Jr',
      email: "ann@example.com",
      phone: "+1 727 555 0101",
      tags: "VIP",
    },
    { name: "=Sam", email: "", phone: "", tags: "" },
  ],
);
// A file with only the four columns, as before.
assert.equal(read([people, ["Ann", "", "", ""]]).length, 1);
assert.deepEqual(
  read(
    [
      ["Name", "Category", "Rate", "Stock"],
      ["Chair", "Seats", 2.5, 40],
    ],
    ["Name", "Category", "Rate", "Stock"],
  ),
  [{ name: "Chair", category: "Seats", rate: 250, stock: 40 }],
);
// The list of items as the Inventory page writes it, read again. A line that starts like a
// formula is kept from being one, and comes back as it was.
{
  const top = ["Name", "Category", "Stock", "Rate", "Barcode"],
    more = ["Short facts", "Delivery only"],
    facts = ["13 × 13 ft · up to 8 children", '- 5" high, "soft"', ""];
  assert.deepEqual(
    parseCSV(
      csv([
        [...top, ...more],
        ...facts.map((v) => ["Tent", "Tents", 3, 185, "", v, "yes"]),
      ]),
      top,
      more,
    ).map((v) => [v.category, v.rate, v.brief, v.deliveryOnly]),
    facts.map((v) => ["Tents", 18500, v, true]),
  );
}
// The columns may stand in any order: each is found by its name.
assert.deepEqual(
  read([
    ["Email", "Tags", "Name", "Phone"],
    ["ann@example.com", "VIP", "Ann", ""],
  ]),
  [{ name: "Ann", email: "ann@example.com", phone: "", tags: "VIP" }],
);
for (const [rows, words] of [
  [
    [
      ["Name", "Email", "Phone"],
      ["a", "b", "c"],
    ],
    /column names/,
  ],
  [
    [
      [...people, "Owes"],
      ["Ann", "", "", ""],
    ],
    /Check row 2/,
  ],
  [[people, ["", "ann@example.com", "", ""]], /Check row 2/],
  [[people], /1 to 500/],
])
  assert.throws(() => read(rows), words);
assert.throws(() => parseCSV('Name,Email,Phone,Tags\n"Ann,,,', people), /quot/);
// ---- The day staff chose for a payment
{
  const row = (date, amount, more) => ({
      date,
      amount,
      method: "Cash",
      ...more,
    }),
    of = (o) => moneyParts(o).map((r) => [r.i, r.date, r.amount, r.tax]);
  // $108.00 with $8.00 tax: $50.00 today, and then the $30.00 of last month is typed in.
  const o = {
    ...base,
    payments: [
      row("2026-04-04", 5000),
      row("2026-03-20", 3000, { entered: "2026-04-05" }),
    ],
    paid: 8000,
  };
  assert.deepEqual(of(o), [
    [1, "2026-03-20", 3000, 222],
    [0, "2026-04-04", 5000, 371],
  ]);
  // What is from before payments were listed stays the first, whatever day it is put on.
  assert.deepEqual(
    paymentsOf({ ...o, paid: 9000, created: "2026-04-01" }).map((p) => p.i),
    [-1, 1, 0],
  );
  // Without a day that staff chose, the rows stay as they were typed, also where the store's
  // clock was once set to another place in between.
  assert.deepEqual(
    paymentsOf({
      payments: [row("2026-04-04", 5000), row("2026-04-03", 3000)],
      paid: 8000,
    }).map((p) => p.i),
    [0, 1],
  );
  // A refund from before the cancellation that is typed in after it. The sale and its tax go
  // back with it, and only what was left that day is moved out of sales tax.
  const off = {
    ...base,
    status: "Canceled",
    canceledOn: "2026-04-02",
    payments: [
      row("2026-03-20", 10800),
      row("2026-04-01", -5400, { entered: "2026-04-05" }),
    ],
    paid: 5400,
  };
  assert.deepEqual(of(off), [
    [0, "2026-03-20", 10800, 800],
    [1, "2026-04-01", -5400, -400],
    [null, "2026-04-02", 0, -400],
  ]);
  // And one that is put back to the day after it takes back what was kept.
  assert.deepEqual(
    of({ ...off, payments: [off.payments[0], row("2026-04-03", -5400)] }),
    [
      [0, "2026-03-20", 10800, 800],
      [null, "2026-04-02", 0, -800],
      [1, "2026-04-03", -5400, 0],
    ],
  );
}
// ---- What each item brought in: after discounts and what came off the price later
{
  const made = (more) => ({
      id: 1,
      c: 1,
      start: "2027-05-01",
      end: "2027-05-02",
      status: "Returned",
      tax: 10,
      paid: 0,
      lines: [
        { id: 1, name: "Tent", qty: 1, rate: 10000, basis: "Rental" },
        { id: 2, name: "Chair", qty: 10, rate: 500, basis: "Rental" },
      ],
      extras: [{ name: "Stairs", qty: 1, amount: 5000 }],
      ...more,
    }),
    of = (o) =>
      [...itemFigures([o])].map(([id, v]) => [id, v.orders, v.charged]);
  assert.deepEqual(of(made()), [
    [1, 1, 10000],
    [2, 1, 5000],
  ]);
  assert.deepEqual(of(made({ discount: 3000 })), [
    [1, 1, 8500],
    [2, 1, 4250],
  ]);
  // A longer return at the old price: the days are charged, and taken off again.
  const longer = made({ adjust: -11000 }),
    [tent, chair] = of(longer).map((v) => v[2]);
  assert.ok(tent < 10000 && chair < 5000, of(longer).join(" "));
}
console.log("figures: all assertions passed");
