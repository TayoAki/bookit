// The bookings in a customer's account: what the server gives away of an order (app/api/mine.js)
// and what its card says (app/mine.js). No server or database.
import assert from "node:assert/strict";
import { mineOf } from "./app/api/mine.js";
import { total } from "./app/lib.js";
import { cardOf, sorted } from "./app/mine.js";
import { fulfillment } from "./app/states.js";

const settings = {
    name: "Test Co",
    email: "hi@example.com",
    upfront: "Percentage",
    upfrontAmount: 2500,
    siteDesign: {},
  },
  store = { settings, today: "2026-12-25", now: "2026-12-25T10:00" },
  site = { settings, zone: "America/New_York", products: [] },
  line = (id, name, qty, rate, more) => ({
    ...{ id, name, qty, rate, basis: "Fixed", unit: "" },
    ...more,
  }),
  order = (more) => ({
    ...{ id: 12, c: 3, status: "Requested", paid: 0, deposit: 10000, tax: 0 },
    ...{ start: "2027-01-09", end: "2027-01-10", timed: true },
    ...{ fromTime: "10:00", toTime: "16:00", fee: 0, discount: 0, extras: [] },
    lines: [line(1, "Canopy", 1, 12500), line(2, "Chair", 20, 500)],
    ...more,
  }),
  // As the page gets it, over the wire.
  sent = (o, more) => ({
    ...JSON.parse(JSON.stringify(mineOf(store, o))),
    files: [],
    ...more,
  }),
  card = (o, more) => cardOf(site, sent(o, more), store.today),
  texts = (list) =>
    list.map((v) => [v.label, v.text].filter(Boolean).join(" "));

// ---- A request, as on the screen after sending it
let v = card(order({ until: Date.parse("2027-01-08T14:41:00Z") }));
assert.deepEqual(v.pill, { text: "Requested", kind: "warn" });
assert.equal(v.title, "Jan 9 – 10");
assert.equal(v.name, "Request #12");
assert.equal(v.line, "Pickup Jan 9 at 10 AM · Return Jan 10 at 4 PM");
assert.deepEqual(
  v.items.map((l) => [l.name, l.note, l.text]),
  [
    ["Canopy", "1 × $125", "$125.00"],
    ["Chair", "20 × $5", "$100.00"],
  ],
);
assert.deepEqual(texts([v.total, ...v.money]), [
  "Total $225.00",
  "Booking deposit due first $56.25",
  "Remaining balance $168.75",
]);
assert.equal(
  v.notes[0],
  "A separate refundable security deposit of $100 is not in this total.",
);
assert.deepEqual(v.hold, {
  title: "Hold expires Jan 8 at 9:41 AM",
  text: "Contact the store before then.",
});
// Without cards the one thing to do is to reach the store: by phone, else by email.
assert.deepEqual(
  [v.main.does, v.main.text, v.main.href],
  ["email", "Contact Test Co", "mailto:hi@example.com"],
);
settings.siteDesign = { contact: "Call (404) 555-0142." };
assert.equal(card(order()).main.href, "tel:4045550142");
settings.siteDesign = {};

// ---- The one thing to do next
const main = (o, more) => card(order(o), more).main?.text;
assert.equal(main({}, { pay: true }), "Pay $56.25 deposit");
assert.equal(main({ paid: 5625 }, { pay: true }), "Pay $168.75");
assert.equal(main({}, { pay: true, sign: true }), "Sign and pay");
assert.equal(main({}, { sign: true }), "Sign the rental agreement");
assert.equal(main({ status: "Reserved", paid: 22500 }), undefined);
assert.equal(main({ status: "Reserved", paid: 5625 }), "Contact Test Co");
assert.equal(main({ status: "Returned", paid: 22500 }), undefined);
assert.equal(main({ status: "Canceled" }), undefined);
assert.ok(
  card(order(), { sign: true }).notes.includes(
    "Your rental agreement is not signed yet.",
  ),
);
// What the store gave back is not asked for.
assert.equal(
  main({
    status: "Returned",
    paid: 12500,
    payments: [{ amount: 22500 }, { amount: -10000 }],
  }),
  undefined,
);

// ---- Quotes
const quoted = {
  status: "Draft",
  asked: "2026-12-24T10:00:00Z",
  quote: {
    ...{ status: "sent", until: "2027-01-07", round: 1, total: 22500 },
    ...{ now: 5625, deposit: 10000 },
  },
};
v = card(order(quoted), { accept: true });
assert.deepEqual(v.pill, { text: "Quote sent", kind: "warn" });
assert.deepEqual(texts([v.total, ...v.money]), [
  "Total $225.00",
  "Due after acceptance $56.25",
  "Remaining $168.75",
]);
assert.ok(
  v.notes.includes(
    "Good until Jan 7. Your items are not held until you accept.",
  ),
);
assert.equal(v.main.text, "Review and accept quote");
// One that is signed in the email has no page of ours to accept it on.
v = card(
  order({
    ...{ status: "Draft", asked: quoted.asked },
    agreement: { status: "sent" },
  }),
);
assert.equal(v.main, null);
assert.ok(
  v.notes.includes("Your quote is in your email, and you accept it there."),
);
// No price before the store sent one, and none while it changes it, in anything that is sent.
for (const o of [
  { status: "Draft", asked: quoted.asked },
  { ...quoted, quote: { ...quoted.quote, outdated: true } },
]) {
  const all = sent(order(o));
  assert.equal(all.total, null);
  assert.deepEqual(all.more, []);
  assert.ok(!/amount|22500|12500|10000/.test(JSON.stringify(all)));
  assert.equal(card(order(o)).total, null);
}
// Rows that do not come to the price of the quote are left out, and the price stays.
v = card(order({ ...quoted, quote: { ...quoted.quote, total: 20000 } }));
assert.deepEqual([v.total.text, v.items[0].text, v.rows], ["$200.00", "", []]);

// ---- Rows of all kinds come to the total
{
  const o = order({
    ...{ fee: 4500, discount: 1000, tax: 8.9 },
    extras: [
      { name: "Setup on grass", qty: 2, amount: 1500 },
      { name: "Section", qty: 1, amount: 0, section: true },
    ],
  });
  const all = sent(o),
    sum = [...all.lines, ...all.more].reduce((n, l) => n + l.amount, 0);
  assert.equal(sum, total(o));
  assert.equal(all.total, total(o));
  assert.deepEqual(
    card(o).rows.map((r) => r.label),
    ["2 × Setup on grass", "Delivery", "Discount", "Tax"],
  );
  assert.equal(card(o).rows[2].text, "\u2212$10.00");
}

// ---- The pills are those of the office, but for what is the store's own business
const same = [
  { status: "Requested" },
  { status: "Reserved" },
  { status: "Out" },
  { status: "Out", start: "2026-12-20", end: "2026-12-22" },
  { status: "Returned" },
  { status: "Canceled" },
  { status: "Canceled", declined: true },
];
const at = Date.parse(store.now + "Z"),
  office = (o) => fulfillment({ zone: "UTC" }, o, at);
for (const more of same) {
  const { text, kind } = office(order(more));
  assert.deepEqual(sent(order(more)).pill, { text, kind }, text);
}
assert.equal(sent(order(same[3])).pill.text, "Late return");
const pill = (more) => Object.values(sent(order(more)).pill).join(" "),
  gone = { start: "2026-12-20", end: "2026-12-22" };
assert.equal(
  office(order({ ...gone, status: "Reserved" })).text,
  "Hand-over not marked",
);
assert.equal(pill({ ...gone, status: "Reserved" }), "Reserved violet");
const missing = [line(2, "Chair", 1, 500, { amount: null })];
assert.equal(
  office(order({ status: "Returned", missing })).text,
  "Count pending",
);
assert.equal(pill({ status: "Returned", missing }), "Returned good");
assert.equal(pill({ status: "Archived" }), "Done good");
assert.equal(
  pill({ status: "Draft", asked: quoted.asked }),
  "Quote requested quiet",
);

// ---- What comes first
const list = [
    sent(order({ id: 1, start: "2027-03-01", end: "2027-03-02" })),
    sent(order({ id: 2, status: "Returned", ...gone })),
    sent(order({ id: 3 })),
    sent(order({ id: 4, status: "Canceled" })),
    sent(
      order({
        ...{ id: 5, status: "Draft", asked: quoted.asked },
        ...gone,
      }),
    ),
    // It is back, and something is still to be paid.
    sent(order({ id: 6, status: "Returned", ...gone }), { pay: true }),
  ],
  { next, past } = sorted(list, store.today),
  ids = (all) => all.map((o) => o.id);
assert.deepEqual(
  [ids(next), ids(past)],
  [
    [6, 3, 1],
    [4, 2, 5],
  ],
);

// ---- Days, times and amounts
assert.equal(
  card(order({ start: "2025-07-04", end: "2025-07-04", status: "Returned" }))
    .title,
  "Jul 4, 2025",
);
assert.equal(card(order({ delivery: true, timed: false })).line, "Delivery");
assert.equal(
  card(order({ delivery: true })).line,
  "Delivery · Jan 9 at 10 AM to Jan 10 at 4 PM",
);
assert.equal(
  card(order({ lines: [line(1, "Garland", 30, 2000, { unit: "foot" })] }))
    .items[0].note,
  "30 feet × $20",
);
// Without a price for each there is how many.
assert.equal(
  cardOf(
    site,
    {
      ...sent(order()),
      lines: [{ id: 1, name: "Vase", qty: 3, amount: 10000 }],
    },
    store.today,
  ).items[0].note,
  "Quantity 3",
);
// Nothing to bring back.
assert.equal(
  card(order({ lines: [line(1, "Balloons", 2, 900, { keep: true })] })).line,
  "Pickup Jan 9 at 10 AM",
);
console.log(
  "PASS A customer's account: the card of each booking, its pill and what comes next",
);
