// Exact examples for the cart in a link (app/cart.js): what an email writes is what the store
// page fills in, nothing in a link can break the page, and an offer only speaks of days and
// items the store would take.
import assert from "node:assert/strict";
import {
  bookable,
  cartFrom,
  cartHash,
  cartHint,
  cleanCart,
  workday,
} from "./app/cart.js";
import { date, dayText, restriction } from "./app/lib.js";
import { limitView } from "./app/limit.js";
import { words } from "./app/words.js";
const day = (n) => date(n),
  item = (id, more = {}) => ({
    id,
    name: "Item " + id,
    rate: 1000,
    stock: 10,
    basis: "Fixed",
    visible: true,
    ...more,
  }),
  store = (settings = {}, more = {}) => ({
    settings: { open: true, minimum: 1, lead: 0, delivery: true, ...settings },
    products: [item(1), item(2), item(3, { visible: false })],
    orders: [],
    people: [],
    blocks: [],
    kits: [],
    groups: [],
    rules: [],
    ...more,
  }),
  cart = (more = {}) => ({
    lines: [
      { id: 1, qty: 2 },
      { id: 2, qty: 40 },
    ],
    start: day(30),
    end: day(31),
    ...more,
  });

// ---------------------------------------------------------------- There and back
for (const c of [
  cart(),
  cart({ delivery: true }),
  cart({ timed: true, fromTime: "10:00", toTime: "14:30" }),
]) {
  const link = cartFrom(cartHash(c, "cart"), store());
  assert.deepEqual(
    link.cart.lines.map(({ id, qty }) => ({ id, qty })),
    c.lines,
  );
  for (const k of ["start", "end"]) assert.equal(link.cart[k], c[k]);
  assert.equal(link.cart.timed, !!c.timed);
  assert.equal(link.cart.fromTime, c.fromTime || "");
  assert.equal(link.cart.delivery, !!c.delivery);
  assert.deepEqual([link.gone, link.via, link.dated], [0, "cart", true]);
}
assert.equal(
  cartFrom(cartHash(cart({ delivery: true })), store({ delivery: false })).cart
    .delivery,
  false,
);

// ---------------------------------------------------------------- Links that are old, cut off or made up
const from = (hash, d = store()) => cartFrom(hash, d);
for (const bad of [
  "",
  "#code=x",
  "#cart=",
  "#cart=9x1",
  "#cart=3x1",
  "#cart=1x0",
  "#cart=__x",
  "#cart=1e3x2",
  "#cart=-1x2",
])
  assert.equal(from(bad), null, bad);
assert.equal(from("#cart=1x99999999&start=" + day(3)), null);
let link = from("#cart=1x2_3x1_9x4&start=" + day(3) + "&end=" + day(4));
assert.deepEqual([link.cart.lines.length, link.gone], [1, 2]);
// The same item twice is one line, and never more than anyone types.
assert.equal(from("#cart=1x9999_1x9999&start=x").cart.lines[0].qty, 9999);
for (const [start, end] of [
  [day(-3), day(-2)],
  [day(5), day(3)],
  ["2026-02-31", day(3)],
  [day(3), day(900)],
  ["<b>", ""],
]) {
  link = from(`#cart=1x1&start=${start}&end=${end}&via=<script>`);
  assert.equal(link.dated, false);
  assert.equal(link.via, "");
  assert.deepEqual([link.cart.start, link.cart.end], [day(0), day(1)]);
}
link = from(
  `#cart=1x1&start=${day(1)}&end=${day(2)}`,
  store({ lead: 3, minimum: 2 }),
);
assert.deepEqual(
  [link.dated, link.cart.start, link.cart.end],
  [false, day(3), day(5)],
);
// Bad times make it a rental by the day.
assert.equal(
  from(`#cart=1x1&start=${day(3)}&end=${day(4)}&from=9&to=25:00`).cart.timed,
  false,
);

// ---------------------------------------------------------------- What it says
assert.equal(
  cartHint(null),
  "The items from your email are not offered any more. Here is what we have now.",
);
assert.equal(
  cartHint({ gone: 1, via: "cart", dated: true }),
  "Here is the cart you left. 1 item is no longer offered.",
);
assert.equal(
  cartHint({ gone: 2, via: "again", dated: false }),
  "We filled in what you had last time. Check the date and the items before you book. 2 items are no longer offered. Choose your dates.",
);
// In the store's own words, one or many.
const pieces = words({ words: { thing: "piece" } });
assert.deepEqual(
  [
    cartHint(null, pieces),
    cartHint({ gone: 1, via: "again", dated: true }, pieces),
    cartHint({ gone: 3, via: "", dated: true }, pieces),
  ],
  [
    "The pieces from your email are not offered any more. Here is what we have now.",
    "We filled in what you had last time. Check the date and the pieces before you book. 1 piece is no longer offered.",
    "3 pieces are no longer offered.",
  ],
);

// ---------------------------------------------------------------- What a store keeps
assert.equal(cleanCart(null, []), null);
assert.equal(cleanCart({ lines: "x" }, store().products), null);
assert.deepEqual(
  Object.keys(
    cleanCart(
      { ...cart(), name: "Pat", email: "p@x.co", note: "secret" },
      store().products,
    ),
  ),
  ["lines", "start", "end", "timed", "fromTime", "toTime", "delivery", "gone"],
);
assert.equal(
  cleanCart(
    { lines: Array.from({ length: 5000 }, () => ({ id: 1, qty: 1 })) },
    store().products,
  ).lines[0].qty,
  60,
);

// ---------------------------------------------------------------- Whether to write about it at all
const ask = (d, c = cart()) => bookable(d, c, limitView(d));
let r = ask(store());
assert.deepEqual([r.lines.map((l) => l.qty), r.problem], [[2, 10], ""]); // what is left of 40
// The store's own today counts, not the clock of the server or the visitor.
const soon = { ...cart(), start: date(0), end: date(1) },
  mind = store();
mind.settings.lead = 1;
assert.deepEqual(
  [date(-1), date(0)].map(
    (today) => bookable(mind, soon, limitView(mind), today).problem,
  ),
  ["", `The first day you can book is ${dayText(date(1))}.`],
);
// Each refusal says what would do.
{
  const s = { minimum: 3, lead: 0, opens: "08:00", closes: "18:00" },
    says = (last, slot) => restriction(s, date(0), date(last), slot, date(0));
  assert.equal(says(2), "Choose at least 3 days.");
  assert.equal(
    says(3, { timed: true, fromTime: "03:00", toTime: "10:00" }),
    "Choose times between 8:00 AM and 6:00 PM.",
  );
  assert.equal(says(3), "");
}
// An item that stands on two lines is not promised twice.
r = ask(store(), {
  ...cart(),
  lines: [
    { id: 2, qty: 6 },
    { id: 2, qty: 30 },
  ],
});
assert.deepEqual([r.lines.map((l) => l.qty), r.problem], [[6, 4], ""]);
assert.equal(ask(store({ open: false })).problem, "Bookings are paused.");
assert.equal(
  ask(store({ away: true, closed: day(20), reopen: day(40) })).problem,
  "Closed on these dates.",
);
const taken = {
  id: 9,
  c: 1,
  status: "Reserved",
  start: day(30),
  end: day(31),
  delivery: false,
  lines: [{ id: 1, qty: 10, rate: 1000, basis: "Fixed" }],
};
assert.deepEqual(
  ask(store({}, { orders: [taken] })).lines.map((l) => l.id),
  [2],
);
// The jobs a day: a full day is a problem, a day the store closed too.
const jobs = (more) => ({
  limit: {
    counts: "Bookings",
    back: false,
    day: 1,
    slot: null,
    minutes: 60,
    dates: [],
    ...more,
  },
});
assert.match(ask(store(jobs(), { orders: [taken] })).problem, /fully booked/i);
assert.equal(ask(store(jobs({ day: 2 }), { orders: [taken] })).problem, "");
const shut = { dates: [{ from: day(30), to: day(30), most: 0 }] };
assert.notEqual(ask(store(jobs(shut))).problem, "");
// A store that prices each rental first may say yes to a full day and to taken items, not to
// a closed one.
r = ask(store({ ...jobs(), quotes: "Instead" }, { orders: [taken] }));
assert.deepEqual([r.lines.map((l) => l.qty), r.problem], [[2, 40], ""]);
assert.notEqual(ask(store({ ...jobs(shut), quotes: "Instead" })).problem, "");
// Stores by the clock give a cart without times theirs.
assert.deepEqual(workday({ opens: "11:00", closes: "15:00" }), {
  fromTime: "11:00",
  toTime: "15:00",
});
assert.deepEqual(workday({}, { fromTime: "09:00" }), {
  fromTime: "09:00",
  toTime: "16:00",
});
assert.equal(ask(store({ clock: true })).problem, "");

console.log(
  "Cart links hold what an email says, and only days a store would take",
);
