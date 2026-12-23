// Exact examples for the rules in app/lib.js and app/areas.js.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  left,
  busy,
  blocked,
  freeAt,
  mayDo,
  missingDue,
  readable,
  stillOut,
  dueNow,
  afterCancel,
  asks,
  billRows,
  firstDue,
  givenBack,
  openBalance,
  rainCheck,
  savable,
  cover,
  lineText,
  period,
  tax,
  total,
  unitText,
} from "./app/lib.js";
import { cleanAreas, deliveryQuote, postalIn, place } from "./app/areas.js";
const H = 60,
  p = { id: 1, stock: 1 },
  t = (day, a, b, x = {}) => ({
    start: day,
    end: day,
    timed: true,
    fromTime: a,
    toTime: b,
    ...x,
  });
const booked = (o) => ({
  id: 9,
  status: "Reserved",
  lines: [{ id: 1, qty: 1 }],
  ...o,
});
const d = (times, ...orders) => ({
  settings: { times },
  products: [p],
  orders,
});
const S = "2027-05-15";
const free = (D, o, P = p) => left(D, P, o.start, o.end, null, o);
const store = { setup: 1 * H, travel: 30, clean: 2 * H };
const D = d(store, booked(t(S, "10:00", "12:00", { delivery: true })));
// 12:00 + 30 travel + 2h clean = 14:30; next needs 30+60 before => earliest 16:00
assert.equal(free(D, t(S, "16:00", "18:00", { delivery: true })), 1);
assert.equal(free(D, t(S, "15:59", "18:00", { delivery: true })), 0);
assert.equal(free(D, t(S, "15:30", "18:00")), 1); // collected, no travel
assert.equal(free(D, t(S, "15:29", "18:00")), 0);
// before: end + clean(2h)+30 <= 10:00-1:30=8:30 => end by 6:00
assert.equal(free(D, t(S, "04:00", "06:00", { delivery: true })), 1);
assert.equal(free(D, t(S, "04:00", "06:01", { delivery: true })), 0);
// rush
assert.equal(
  free(D, t(S, "12:00", "13:00", { delivery: true, rush: true })),
  1,
);
assert.equal(
  free(D, t(S, "11:59", "13:00", { delivery: true, rush: true })),
  0,
);
// product override
assert.equal(
  free(D, t(S, "12:30", "13:00"), { ...p, times: { setup: 0, clean: 0 } }),
  1,
);
// no settings at all unchanged
assert.equal(
  free(
    { products: [p], orders: [booked(t(S, "10:00", "12:00"))] },
    t(S, "12:00", "13:00"),
  ),
  1,
);
// by-day: hours ignored, whole days count
const day = (a, b, x = {}) => ({ start: a, end: b, ...x });
assert.equal(
  free(
    d({ setup: 300, clean: 600 }, booked(day(S, "2027-05-16"))),
    day("2027-05-16", "2027-05-17"),
  ),
  1,
);
assert.equal(
  free(
    d({ setup: 0, clean: 1440 }, booked(day(S, "2027-05-16"))),
    day("2027-05-16", "2027-05-17"),
  ),
  0,
);
assert.equal(
  free(
    d({ setup: 0, clean: 1440 }, booked(day(S, "2027-05-16"))),
    day("2027-05-17", "2027-05-18"),
  ),
  1,
);
assert.equal(
  free(
    d({ setup: 0, clean: 1440 }, booked(day(S, "2027-05-16"))),
    day("2027-05-14", "2027-05-15"),
  ),
  0,
);
// stock of 2 peak counting with overlap in the buffers only
const two = { id: 1, stock: 2 };
const T = d(store, booked(t(S, "08:00", "10:00")), {
  ...booked(t(S, "15:00", "17:00")),
  id: 10,
});
assert.equal(free(T, t(S, "11:00", "13:00"), two), 1);
// downtime is not widened
const B = {
  ...d(store),
  blocks: [{ id: 1, start: S, end: "2027-05-16", lines: [{ id: 1, qty: 1 }] }],
};
assert.equal(free(B, t("2027-05-16", "01:00", "05:00")), 1);
assert.equal(free(B, t("2027-05-16", "00:59", "05:00")), 0);
// overnight drying crosses midnight
const N = d({ setup: 0, clean: 14 * H }, booked(t(S, "10:00", "18:00")));
assert.equal(free(N, t("2027-05-16", "08:00", "10:00")), 1);
assert.equal(free(N, t("2027-05-16", "07:59", "10:00")), 0);
assert.deepEqual(busy(D, p, t(S, "10:00", "12:00", { delivery: true })), {
  from: S + "T08:30",
  until: S + "T14:30",
});
assert.equal(blocked(d({}), booked(t(S, "10:00", "12:00"))), null);
// due now
const o = {
  lines: [{ id: 1, qty: 1, rate: 30000 }],
  start: S,
  end: "2027-05-16",
  tax: 0,
};
for (const [s, v] of [
  [{}, 30000],
  [{ upfront: "Percentage", upfrontAmount: 2500 }, 7500],
  [{ upfront: "Percentage", upfrontAmount: 1500, upfrontMinimum: 5000 }, 5000],
  [{ upfront: "Fixed amount", upfrontAmount: 7500 }, 7500],
  [{ upfront: "Fixed amount", upfrontAmount: 99900 }, 30000],
  [{ upfront: "Nothing" }, 0],
  [{ upfront: "Fixed amount", upfrontAmount: 29980 }, 30000],
  [{ upfront: "Percentage", upfrontAmount: 0 }, 0],
])
  assert.equal(dueNow(s, o), v, JSON.stringify(s));
// areas
const areas = cleanAreas([
  { name: "St Pete", codes: "337, 33701", fee: 0, minimum: 0 },
  { name: "Tampa", codes: "336 33602-1234", fee: 4500, minimum: 20000 },
]);
const s = { delivery: true, areas, deliveryFee: 9900, currency: "USD" };
const r = { ...o };
assert.deepEqual(deliveryQuote(s, "33710", r), { fee: 0, area: "St Pete" });
assert.deepEqual(deliveryQuote(s, "33602-1234", r), {
  fee: 4500,
  area: "Tampa",
});
assert.deepEqual(deliveryQuote(s, "34201", r), { fee: 9900, area: "" });
assert.match(
  deliveryQuote({ ...s, areasOnly: true }, "34201", r).problem,
  /do not deliver to 34201/,
);
assert.match(
  deliveryQuote(s, "33602", { ...r, lines: [{ id: 1, qty: 1, rate: 10000 }] })
    .problem,
  /Tampa starts at \$200 of/,
);
assert.ok(deliveryQuote(s, "", r).missing);
assert.throws(
  () =>
    cleanAreas([
      { name: "A", codes: "337" },
      { name: "B", codes: "337" },
    ]),
  /both A and B/,
);
assert.equal(postalIn("12345 Oak St, Tampa FL"), "");
assert.equal(postalIn("12 Oak St, Tampa FL 33602"), "33602");
assert.equal(postalIn("1 King St, Toronto M5V 2T6, Canada"), "M5V 2T6");
assert.equal(
  place({ delivery: true, address: "12 Oak St, Tampa FL 33602", zip: "33602" }),
  "12 Oak St, Tampa FL 33602",
);
assert.equal(
  place({ delivery: true, address: "12 Oak St", zip: "33602" }),
  "12 Oak St 33602",
);
assert.equal(place({ delivery: false, address: "x" }), "");
assert.equal(
  rainCheck(
    { status: "Canceled", raincheck: "2027-01-01", paid: 500 },
    "2027-01-01",
  ),
  500,
);
assert.equal(
  rainCheck(
    { status: "Canceled", raincheck: "2027-01-01", paid: 500 },
    "2027-01-02",
  ),
  0,
);
// Units: how an amount and a price read.
for (const [n, unit, text] of [
  [1, "foot", "foot"],
  [12, "foot", "feet"],
  [2, "square foot", "square feet"],
  [2, "sq ft", "sq ft"],
  [40, "person", "people"],
  [3, "box", "boxes"],
  [2, "canopy", "canopies"],
  [2, "day", "days"],
  [4, "yards", "yards"],
])
  assert.equal(unitText(n, unit), text);
assert.equal(lineText({ qty: 150, name: "Chair" }), "150 × Chair");
assert.equal(
  lineText({ qty: 12, unit: "foot", name: "Garland" }),
  "12 feet × Garland",
);
assert.equal(period({ basis: "Fixed", unit: "foot" }), " / foot");
assert.equal(period({ unit: "chair" }), " / chair / day");
assert.equal(period({ basis: "Fixed" }), " / order");
assert.equal(period({ basis: "Fixed", keep: true }), " each");
// What the customer keeps is used up: a promise on one day counts on every later day, and
// against an earlier rental that would leave too few. Stock that arrives between them helps.
{
  const kept = { id: 1, stock: 10, keep: true },
    on = (day, qty, x = {}) =>
      booked({ start: day, end: "2027-05-30", lines: [{ id: 1, qty, ...x }] }),
    ask = (D, day, P = kept) =>
      left(D, P, day, "2027-06-30", null, { delivery: true });
  assert.equal(ask(d(store, on("2027-05-10", 6)), "2027-05-20"), 4);
  assert.equal(ask(d(store, on("2027-05-10", 6)), "2027-05-01"), 4);
  assert.equal(ask(d(store, on("2027-05-10", 6, { gone: true })), S), 10);
  const more = { ...kept, lots: [{ qty: 5, start: "2027-05-12T00:00" }] };
  assert.equal(ask(d(store, on("2027-05-10", 6)), "2027-05-20", more), 9);
  assert.equal(ask(d(store, on("2027-05-20", 6)), "2027-05-01", more), 9);
  assert.equal(ask(d(store, on("2027-05-10", 6)), "2027-05-01", more), 4);
}
// A store's colour can be read in white, on white and on the grey page behind the cards.
{
  const light = (hex) =>
      [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0),
    page = readFileSync(
      new URL("app/style.css", import.meta.url),
      "utf8",
    ).match(/--page: (#[0-9a-f]{6})/)[1];
  for (const accent of ["#d9455f", "#8f5bd8", "#cc0999", "#ffd400", "#1d4fd7"])
    assert.ok(
      (light(page) + 0.05) / (light(readable(accent)) + 0.05) >= 4.5,
      accent + " on the page",
    );
}
// What a role may do is one rule for the server and for the buttons of the pages.
{
  const who = (op) =>
    ["Owner", "Manager", "Clerk", "Crew", "Viewer"].filter((r) => mayDo(r, op));
  assert.deepEqual(who("settings"), ["Owner"]);
  assert.deepEqual(who("product"), ["Owner", "Manager"]);
  assert.deepEqual(who("order"), ["Owner", "Manager", "Clerk"]);
}
// Missing pieces and a kept deposit: outside tax, and counted once when one pays the other.
{
  const o = {
    start: S,
    end: "2027-05-16",
    tax: 10,
    paid: 11000,
    lines: [{ id: 1, qty: 1, rate: 10000, basis: "Daily" }],
  };
  const due = () => (cover(o), total(o) - o.paid);
  assert.equal(due(), 0);
  o.missing = [
    { id: 1, qty: 2, amount: 1200 },
    { id: 2, qty: 1, amount: null },
  ];
  assert.deepEqual([due(), tax(o)], [2400, 1000]);
  // What the deposit still has to pay of it: after the customer paid some, only the rest.
  assert.equal(missingDue(o), 2400);
  assert.equal(missingDue({ ...o, paid: o.paid + 900 }), 1500);
  assert.equal(missingDue({ ...o, paid: o.paid + 2400 }), 0);
  assert.equal(missingDue({ ...o, paid: 0 }), 2400); // the rental itself is not its business
  // Captured: the money comes in and the same amount is recorded as kept.
  const capture = (n) => {
    o.kept = (o.kept || 0) + n;
    o.paid += n;
  };
  capture(1000);
  assert.deepEqual([due(), o.covered, missingDue(o)], [1400, 1000, 1400]);
  capture(5000);
  assert.deepEqual([due(), o.covered, tax(o)], [0, 2400, 1000]);
  capture(-6000);
  assert.deepEqual([due(), o.covered], [2400, 0]);
  // Paid in cash first: a deposit kept after that is for something else.
  o.paid += 2400;
  capture(5000);
  assert.deepEqual([due(), o.covered], [0, 0]);
  o.missing = [];
  assert.equal(total(o), 16000);
}
{
  // What a bill lists adds up to its total, whatever is on it.
  const o = {
    start: "2026-01-11",
    end: "2026-01-12",
    lines: [
      { id: 1, name: "Tent", qty: 2, rate: 10000, basis: "Daily" },
      { id: 2, name: "Loan", qty: 1, rate: 0, basis: "Daily" },
    ],
    extras: [
      { name: "Setup", qty: 3, amount: 1234 },
      { name: "Notes", section: true, qty: 0, amount: 0 },
      { name: "Free help", qty: 1, amount: 0 },
    ],
    fee: 2500,
    feeName: "Delivery",
    discount: 1700,
    tax: 8.875,
    paid: 0,
    kept: 3000,
    covered: 1000,
    missing: [
      { id: 1, name: "Tent", qty: 1, amount: 1000 },
      { id: 2, name: "Loan", qty: 1, amount: null },
    ],
  };
  assert.equal(
    billRows(o).reduce((n, r) => n + r.amount, 0),
    total(o),
  );
  assert.deepEqual(
    billRows(o).map((r) => r.text),
    [
      "2 × Tent",
      "1 × Loan",
      "3 × Setup",
      "Delivery",
      "Discount",
      "Tax",
      "Missing or broken: 1 × Tent",
      "Security deposit kept",
    ],
  );
}
{
  // Money the store gave back is open again, and only the store asks for it.
  const o = {
    status: "Reserved",
    start: "2026-01-11",
    end: "2026-01-12",
    lines: [{ id: 1, qty: 1, rate: 10000, basis: "Daily" }],
    tax: 0,
    paid: 0,
    payments: [],
  };
  const pay = (amount, more) => {
    o.paid += amount;
    o.payments.push({ amount, ...more });
    return [openBalance(o), givenBack(o), asks(o)];
  };
  assert.deepEqual([openBalance(o), asks(o)], [10000, true]);
  assert.deepEqual(pay(4000), [6000, 0, true]);
  assert.deepEqual(pay(-1000), [7000, 1000, true]);
  assert.deepEqual(pay(7000), [0, 0, false]);
  assert.deepEqual(pay(-2500), [2500, 2500, false]);
  assert.deepEqual(pay(-500, { reversed: true })[2], true);
  assert.deepEqual(pay(500, { note: "Refund failed" }), [2500, 2500, false]);
  // A part of it is paid again: now the rest is the customer's.
  assert.deepEqual(pay(1000), [1500, 0, true]);
  for (const status of ["Draft", "Canceled"])
    assert.equal(openBalance({ ...o, status }), null);
}
{
  // What is asked for first: what the customer was told, or the store's rule; the rest once
  // something is paid or the rental has begun.
  const s = { upfront: "Percentage", upfrontAmount: 2500 },
    o = {
      status: "Reserved",
      start: "2026-01-11",
      end: "2026-01-12",
      lines: [{ id: 1, qty: 1, rate: 10000, basis: "Daily" }],
      tax: 0,
      paid: 0,
    };
  assert.equal(firstDue(s, o), 2500);
  assert.equal(firstDue(s, { ...o, upfront: 6000 }), 6000);
  assert.equal(firstDue(s, { ...o, upfront: 0 }), 0);
  assert.equal(firstDue(s, { ...o, upfront: 6000, paid: 1000 }), 9000);
  assert.equal(firstDue(s, { ...o, upfront: 6000, status: "Out" }), 10000);
}
{
  // A rain check is never worth a security deposit the store kept, and one that was used is
  // not called expired.
  const o = {
      status: "Canceled",
      raincheck: "2027-01-01",
      paid: 13000,
      kept: 3000,
      payments: [{ amount: 13000 }],
    },
    say = (more, day = "2026-06-01") =>
      afterCancel({ ...o, ...more }, (v) => "$" + v / 100, day),
    moved = [{ amount: -10000, method: "Moved to #7" }];
  assert.equal(savable(o), 10000);
  assert.equal(say(), "Kept $30 · Rain check $100 until 2027-01-01");
  assert.equal(
    say({ paid: 3000, payments: moved }),
    "Kept $30 · Rain check used",
  );
  assert.equal(say({ paid: 0, kept: 0, payments: moved }), "Rain check used");
  assert.equal(
    say({}, "2027-01-02"),
    "Kept $130 · Rain check expired 2027-01-01",
  );
  assert.equal(say({ raincheck: undefined }), "Kept $130");
  assert.equal(say({ raincheck: undefined, paid: 0 }), "Nothing paid");
}
{
  // What did not come back is not free today, whatever the booking said, and is free again
  // from tomorrow. `today` is the store's.
  const late = { ...d({}, booked({ start: S, end: "2027-05-17" })), today: S },
    from = (start, end, x) => free(late, { start, end, ...x }),
    o = late.orders[0];
  assert.equal(from("2027-05-18", "2027-05-19"), 1);
  o.status = "Out";
  late.today = "2027-05-17"; // its last day: not late yet
  assert.equal(from("2027-05-17", "2027-05-18"), 1);
  assert.deepEqual(stillOut(late, p), []);
  late.today = "2027-05-20";
  assert.equal(from("2027-05-20", "2027-05-21"), 0);
  assert.equal(from("2027-05-19", "2027-05-22"), 0);
  assert.equal(from("2027-05-21", "2027-05-22"), 1);
  assert.deepEqual(stillOut(late, p), [o]);
  // Staff who have it in their hands say so.
  assert.equal(from("2027-05-20", "2027-05-21", { rush: true }), 1);
  // The settings do not say how long a late order keeps its items.
  assert.equal(blocked(late, o), null);
  assert.equal(busy(late, p, o).until, "2027-05-21T00:00");
  // By the clock it is free from the start of tomorrow, never later today.
  const at = (a, b, n = "2027-05-20") => t(n, a, b);
  assert.equal(freeAt(late, p, at("09:00", "10:00")), "");
  assert.equal(free(late, at("00:00", "01:00", "2027-05-21")), 1);
  o.end = "2027-03-01"; // out for months
  o.start = "2027-02-01";
  assert.equal(freeAt(late, p, at("09:00", "10:00")), "");
  // Back in, or kept by the customer for good: nothing is late.
  o.status = "Returned";
  assert.equal(from("2027-05-20", "2027-05-21"), 1);
  o.status = "Out";
  o.lines[0].gone = true;
  assert.equal(from("2027-05-20", "2027-05-21"), 1);
}
console.log(
  "Setup, travel and cleaning gaps, late returns, booking deposits, delivery areas, rain-check expiry, units, kept items, missing pieces, bills, refunds and what is due first: assertions passed",
);
