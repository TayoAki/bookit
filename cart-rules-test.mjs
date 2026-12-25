// Exact examples for the cart in a link (app/cart.js): what an email writes is what the store
// page fills in, nothing in a link can break the page, and an offer only speaks of days and
// items the store would take.
import assert from "node:assert/strict";
import {
  asDelivered,
  bookable,
  cartFrom,
  cartHash,
  cartHint,
  cleanCart,
  firstDates,
  workday,
} from "./app/cart.js";
import {
  closure,
  date,
  dayText,
  freeAt,
  joined,
  left,
  nowIn,
  openDays,
  restriction,
} from "./app/lib.js";
import { limitView, nearTimes, nextOpen } from "./app/limit.js";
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
  ask(store({ closed: day(20), reopen: day(40) })).problem,
  `Closed from ${dayText(day(20))}, open again on ${dayText(day(40))}.`,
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
// ---------------------------------------------------------------- Items that are only delivered
{
  const tent = item(4, { name: "Tent", deliveryOnly: true }),
    with4 = (settings, more) =>
      store(settings, { products: [item(1), item(2), tent], ...more }),
    lines = [
      { id: 1, qty: 2 },
      { id: 4, qty: 1 },
    ],
    both = cart({ lines, delivery: false });
  // The cart is a delivery while the tent is in it, however often it is written back, and
  // what they had chosen counts again after that.
  for (const mine of [false, true, undefined]) {
    let now = asDelivered({ ...both, delivery: mine }, true);
    assert.equal(now.delivery, true);
    now = asDelivered({ ...now, start: day(31) }, true);
    assert.equal(now.delivery, true);
    now = asDelivered({ ...now, lines: lines.slice(0, 1) }, false);
    assert.equal(now.delivery, !!mine);
    // Free again: the next choice is one of their own.
    assert.equal(
      asDelivered({ ...now, delivery: !mine }, false).delivery,
      !mine,
    );
  }
  // Saved, or on its way through an email, it keeps their choice too: the item decides
  // when the link is opened.
  for (const mine of [false, true]) {
    const kept = cleanCart(asDelivered({ ...both, delivery: mine }, true), [
      item(1),
      tent,
    ]);
    assert.equal(kept.delivery, mine);
    assert.equal(cartFrom(cartHash(kept), with4()).cart.delivery, mine);
  }
  // A day that is full for deliveries is full for the tent, and not for chairs alone.
  const vans = {
      limit: {
        counts: "Deliveries",
        back: false,
        day: 1,
        slot: null,
        minutes: 60,
        dates: [],
      },
    },
    out = {
      id: 9,
      c: 1,
      status: "Reserved",
      start: day(30),
      end: day(31),
      delivery: true,
      lines: [{ id: 2, qty: 1, rate: 1000, basis: "Fixed" }],
    },
    busy = with4(vans, { orders: [out] });
  assert.equal(ask(with4(), both).problem, "");
  assert.equal(
    ask(busy, both).problem,
    `No deliveries left on ${dayText(day(30))}. Choose another day.`,
  );
  assert.equal(ask(busy, { ...both, lines: lines.slice(0, 1) }).problem, "");
  // Nor for the chairs beside a tent that somebody else has: those they can pick up.
  const gone = { ...out, lines: [{ ...out.lines[0], id: 4, qty: 1 }] },
    rest = ask(
      with4(vans, {
        products: [item(1), { ...tent, stock: 1 }],
        orders: [gone],
      }),
      both,
    );
  assert.deepEqual([rest.lines.map((l) => l.id), rest.problem], [[1], ""]);
  // Travel counts for it: the store's vans need an hour before and after a delivery.
  const near = with4(
    { times: { setup: 0, travel: 60, clean: 0 } },
    {
      products: [item(1), { ...tent, stock: 1 }],
      orders: [
        {
          ...out,
          start: day(30),
          end: day(30),
          timed: true,
          fromTime: "08:00",
          toTime: "10:00",
          lines: [{ id: 4, qty: 1, rate: 1000, basis: "Fixed" }],
        },
      ],
    },
  );
  assert.deepEqual(
    ask(near, {
      ...both,
      start: day(30),
      end: day(30),
      timed: true,
      fromTime: "10:30",
      toTime: "12:00",
    }).lines.map((l) => l.id),
    [1],
  );
  // A store that does not deliver has no way to rent it out.
  assert.deepEqual(
    ask(with4({ delivery: false }), both).lines.map((l) => l.id),
    [1],
  );
}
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

// ---------------------------------------------------------------- Open days and hours
// Monday, December 28, 2026, half past three in the afternoon at the store.
{
  const now = "2026-12-28T15:32",
    week = [1, 2, 3, 4, 5, 6],
    says = (s, start, end, times, at = now) =>
      restriction(
        s,
        start,
        end,
        times ? { timed: true, fromTime: times[0], toTime: times[1] } : {},
        at,
      ),
    today = (from, to, s = {}, at) =>
      says(s, "2026-12-28", "2026-12-28", [from, to], at);
  // The store's own clock, wherever the page is open.
  const at = Date.parse("2026-12-28T20:32:00Z");
  assert.equal(nowIn("America/New_York", at), now);
  assert.equal(nowIn("Europe/Amsterdam", at), "2026-12-28T21:32");
  // Hours of today that are over cannot be booked, and the rest of today can.
  assert.equal(
    today("10:00", "16:00"),
    "It is already 3:32 PM at the store. Choose a later time.",
  );
  assert.equal(today("15:45", "17:00"), "");
  assert.equal(today("10:00", "16:00", {}, "2026-12-28"), "");
  assert.equal(says({}, "2026-12-29", "2026-12-29", ["08:00", "09:00"]), "");
  // By the day, today is open until the store closes.
  const hours = { opens: "08:00", closes: "18:00" };
  assert.equal(says(hours, "2026-12-28", "2026-12-29"), "");
  assert.equal(
    says(hours, "2026-12-28", "2026-12-29", null, "2026-12-28T18:00"),
    "The first day you can book is Tue, Dec 29.",
  );
  // A day of the week it is closed: which day, and which it is open.
  assert.deepEqual(
    [
      week,
      [1, 2, 3, 4, 5],
      [5, 6, 0],
      [1, 2, 4, 6, 0],
      [3],
      [0, 1, 2, 3, 4, 5, 6],
      undefined,
    ].map((week) => openDays({ week })),
    [
      "Mon to Sat",
      "Mon to Fri",
      "Fri to Sun",
      "Mon, Tue, Thu, Sat and Sun",
      "Wed",
      "",
      "",
    ],
  );
  assert.equal(
    says({ week }, "2026-12-31", "2027-01-03"),
    "Closed on Sun, Jan 3. Open Mon to Sat.",
  );
  assert.equal(says({ week }, "2027-01-02", "2027-01-04"), "");
  // Closed for a while: from when, and the first day after it that the store is open.
  const away = { closed: "2026-12-30", reopen: "2027-01-03" };
  assert.equal(
    closure({ ...away, week }, "2026-12-28"),
    "Closed from Wed, Dec 30, open again on Mon, Jan 4",
  );
  assert.equal(closure(away, "2027-01-03"), "");
  // One date alone, as older stores may have, is no closure.
  assert.equal(closure({ closed: away.closed }, "2026-12-28"), "");
  assert.equal(closure({ reopen: away.reopen }, "2026-12-28"), "");
  const shut = "Closed from Wed, Dec 30, open again on Sun, Jan 3.";
  assert.equal(says(away, "2026-12-31", "2027-01-02"), shut);
  // Nobody is there to take it back on the first closed day either.
  assert.equal(says(away, "2026-12-29", "2026-12-30"), shut);
  assert.equal(says(away, "2026-12-28", "2026-12-29"), "");
  assert.equal(says(away, "2027-01-03", "2027-01-05"), "");
  assert.equal(joined(["a", "b", "c"]), "a, b and c");

  // The first dates of an empty cart are ones the store takes.
  const first = (s, at = now) => {
    const r = firstDates(s, at);
    assert.equal(restriction(s, r.start, r.end, r, at), "");
    return [r.start.slice(5), r.fromTime, r.end.slice(5), r.toTime]
      .filter(Boolean)
      .join(" ");
  };
  assert.equal(first({}), "12-28 12-29");
  assert.equal(first({ lead: 2, minimum: 3 }), "12-30 01-02");
  assert.equal(first({ clock: true }), "12-28 15:45 12-28 23:45");
  assert.equal(first({ clock: true, ...hours }), "12-28 15:45 12-28 18:00");
  assert.equal(
    first({ clock: true, ...hours }, "2026-12-28T17:10"),
    "12-29 10:00 12-29 16:00",
  );
  assert.equal(
    first({ clock: true, ...hours }, "2026-12-28T07:10"),
    "12-28 10:00 12-28 16:00",
  );
  assert.equal(first({ ...hours }, "2026-12-28T18:30"), "12-29 12-30");
  assert.equal(first({ week }, "2027-01-02T09:00"), "01-04 01-05");
  assert.equal(first({ ...away, week }, "2026-12-30T09:00"), "01-04 01-05");
  // So are those of a link whose own are over.
  const link = cartFrom("#cart=1x1", store({ week }), "2027-01-02T09:00");
  assert.deepEqual([link.dated, link.cart.start], [false, "2027-01-04"]);
  // And a cart somebody is written about is not one for hours that are over.
  const late = {
    ...cart({ timed: true, fromTime: "10:00", toTime: "16:00" }),
    start: "2026-12-28",
    end: "2026-12-28",
  };
  assert.match(bookable(store(), late, null, now).problem, /^It is already/);

  // Other times and days that are offered are not over either.
  const p = item(1, { stock: 1 }),
    out = {
      id: 9,
      status: "Reserved",
      start: "2026-12-28",
      end: "2026-12-28",
      timed: true,
      fromTime: "10:00",
      toTime: "11:00",
      lines: [{ id: 1, qty: 1 }],
    },
    d = store(hours, { products: [p], orders: [out], today: "2026-12-28" }),
    r = {
      start: "2026-12-28",
      end: "2026-12-28",
      timed: true,
      fromTime: "09:30",
      toTime: "10:30",
      lines: [{ id: 1, qty: 1 }],
    };
  assert.equal(freeAt(d, p, r, "2026-12-28T07:00"), "11:00");
  assert.equal(freeAt(d, p, r, now), "15:45");
  // What should be back by now is away until the store's tomorrow is over, whatever day it is
  // where the visitor is: the store page knows the store's time and has no d.now.
  const there = "2099-05-11T12:30",
    [mon, tue, wed] = ["2099-05-11", "2099-05-12", "2099-05-13"],
    held = store(hours, {
      products: [p],
      orders: [{ ...out, start: mon, end: mon, status: "Out", late: true }],
    }),
    on = (start) => ({
      ...r,
      start,
      end: start,
      fromTime: "13:00",
      toTime: "14:00",
    }),
    free = (start) => left(held, p, start, start, null, on(start), there);
  assert.deepEqual([free(mon), free(tue), free(wed)], [0, 0, 1]);
  assert.equal(freeAt(held, p, on(mon), there), "");
  const view = {
      counts: "Bookings",
      full: [],
      closed: [],
      // From three until half past four.
      busy: { "2026-12-28": [[900, 990]] },
    },
    asked = { ...r, fromTime: "15:45", toTime: "16:15" },
    offered = (now) =>
      nearTimes(hours, view, asked, new Map(), now).map((v) => v.fromTime);
  assert.deepEqual(offered("2026-12-28T07:00"), ["15:00", "16:30"]);
  assert.deepEqual(offered(now), ["16:30"]);
  assert.equal(
    nextOpen(
      { week },
      null,
      { ...r, start: "2027-01-02", end: "2027-01-02" },
      new Map([[1, p]]),
      now,
    ).start,
    "2027-01-04",
  );
}

console.log(
  "Cart links hold what an email says, and only days a store would take",
);
