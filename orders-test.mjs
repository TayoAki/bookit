// The money of an order, whatever happens to it: random stores with random orders are booked,
// changed, handed over, paid, paid back, counted and charged for later through the app's own
// request handlers, while the store changes its prices and settings. After every step the
// rules in orders/rules.mjs have to hold. orders/steps.mjs has the steps, orders/store.mjs
// what stands in for the database and Stripe.
//
//   node orders-test.mjs                the same stores each time, in a few seconds
//   LIVES=500 SEED=1000 node orders-test.mjs   more of them, and others
import assert from "node:assert/strict";
import {
  asks,
  date,
  firstDue,
  full,
  givenBack,
  tax,
  terms,
  total,
} from "./app/lib.js";
import { compare, deliver, dice } from "./books-life.mjs";
import { after, moment, tries } from "./orders/rules.mjs";
import { begin, form, offered, steps } from "./orders/steps.mjs";
import {
  clock,
  data,
  db,
  look,
  money,
  staff,
  tells,
  visitor,
} from "./orders/store.mjs";
import * as stripe from "./orders/stripe.mjs";
import { fresh } from "./server/emails.mjs";

const LIVES = Number(process.env.LIVES) || 40,
  SEED = Number(process.env.SEED) || 1,
  names = Object.keys(steps),
  did = {},
  broken = new Map();
console.error = () => {};
async function live(seed) {
  const d = dice(seed * 7919),
    said = [],
    then = {},
    say = (rule, text) => {
      const kind = rule + ": " + text.replace(/\d+/g, "#");
      if (!broken.has(kind))
        broken.set(
          kind,
          `${rule}: ${text}\n  SEED=${seed}\n  ${said.join("\n  ")}`,
        );
    };
  begin(d);
  for (let i = d.int(8, 24); i--;) {
    const now = data().orders.length
      ? names.filter((name) => offered(name).length)
      : ["book", "request"];
    let at = d.chance() * now.reduce((n, name) => n + steps[name][0], 0);
    const name = now.find((name) => (at -= steps[name][0]) < 0),
      o = d.pick(offered(name)),
      made = steps[name][2](d, o);
    if (!made) continue;
    const was = structuredClone(data()),
      mails = new Set(db.jobs);
    said.push((o ? `#${o.id} ` : "") + made.say);
    const r = await (made.send || made.change)(),
      answer = made.send && r,
      id =
        o?.id ??
        data().orders.find((o) => !was.orders.some((v) => v.id === o.id))?.id;
    did[name] = (did[name] || 0) + 1;
    after({
      was,
      made,
      r: answer,
      id,
      mails: db.jobs.filter((j) => !mails.has(j)),
      then: then[id],
      say,
    });
    if (answer && answer.status !== 200)
      said.push("  refused: " + answer.error);
    else if (id && (!o || made.renewed)) then[id] = was;
    // The page is loaded again, and what ran out of time goes then.
    const status = data().orders.map((o) => o.status);
    await look();
    data().orders.forEach((o, i) => {
      if (made.owed && o.id === id && o.status !== status[i])
        say("owes", `they still have to pay, and it is ${o.status}`);
    });
    moment(say);
    for (const o of data().orders)
      if (o.id === id || !id) await tries(o.id, say);
  }
  for (const o of data().orders)
    if (!["Draft", "Requested"].includes(o.status)) {
      const books = { invoice: null, payments: {}, refunds: {} };
      try {
        deliver(o, {}, books, { today: "2027-12-31" });
        if (books.invoice || o.paid) compare(o, books, () => "QuickBooks");
      } catch (e) {
        say(
          "books",
          `order ${o.id}: ${e.message}, ${e.actual} and ${e.expected}`,
        );
      }
    }
}
// ---- Exactly, step by step: what was wrong once
const day = (n) => date(n, "2027-03-01"),
  order = () => data().orders[0],
  // What an order comes to, what is paid and what is left.
  sums = (o = order()) => [total(o), o.paid, total(o) - o.paid],
  worked = (r) => assert.equal(r.status, 200, r.error),
  does = async (b) => worked(await staff({ id: 1, ...b })),
  book = (more) =>
    does({
      op: "order",
      id: undefined,
      c: 1,
      start: day(0),
      end: day(2),
      lines: chairs(10),
      fee: 0,
      ...more,
    }),
  chairs = (qty) => [{ id: 1, qty }],
  save = (more) => does(form(order(), { note: "Call first", ...more })),
  to = (status, more) => does({ op: "status", status, ...more }),
  pay = (amount) => does({ op: "payment", amount, method: "Cash" }),
  repay = (amount, owed) =>
    does({ op: "payment", amount, method: "Cash", refund: true, owed }),
  owner = async (b) => worked(await money({ id: 1, ...b })),
  card = async (amount, op = "charge") => {
    await owner({ op, amount });
    worked(await tells(stripe.finish(order().checkout.id)));
  },
  // A deposit is held and then, or a part of it, kept.
  keeps = async (held, amount) => {
    await card(held, "hold");
    await owner({ op: "capture", amount, reason: "Stains" });
  },
  back = (amount, owed) =>
    owner({
      op: "refund",
      amount,
      owed,
      pi: order().payments.findLast((p) => p.remaining > 0).pi,
    }),
  fails = async () =>
    worked(
      await tells(
        stripe.failRefund(order().payments.findLast((p) => p.refund).refund),
      ),
    ),
  missing = (qty, amount = 2000) => (qty ? [{ id: 1, qty, amount }] : []),
  count = (...v) => does({ op: "count", missing: missing(...v) }),
  charge = (amount) => does({ op: "charge", name: "Late days", amount }),
  extend = (n, keep) => does({ op: "extend", end: day(n), keep }),
  letter = () => db.jobs.at(-1).body,
  // What is open on the invoice in QuickBooks.
  open = () => {
    const books = { invoice: null, payments: {}, refunds: {} };
    deliver(order(), {}, books, { today: "2027-12-31" });
    return Object.values(books.payments).reduce(
      (left, n) => left - n,
      books.invoice.total,
    );
  },
  // 10 chairs at $10 a day for two days with 10 percent tax come to $220.
  shop = (settings, more) =>
    begin(dice(1), {
      settings: {
        name: "Shop",
        email: "s@example.com",
        currency: "USD",
        open: true,
        delivery: true,
        tax: 10,
        policy: "No deposit",
        amount: 0,
        upfront: "Full amount",
        ...settings,
      },
      products: [
        { id: 1, name: "Chair", rate: 1000, basis: "Daily" },
        { id: 2, name: "Tent", rate: 5000, basis: "Daily" },
        { id: 3, name: "Crew", rate: 12000, basis: "Fixed", exempt: true },
      ].map((p) => ({ stock: 500, visible: true, replace: 2000, ...p })),
      groups: [],
      coupons: [],
      ...more,
    }),
  secured = (amount) => shop({ policy: "Fixed amount", amount }),
  out = async (more) => {
    await book(more);
    await to("Out");
  };
// A kept deposit went back: Relay asks for the rental, and "Nothing is left" is not said.
secured(25000);
await book();
await to("Out");
await to("Returned", { missing: [] });
await keeps(25000, 25000);
await back(25000);
assert.deepEqual(
  [...sums(), asks(order()), open()],
  [22000, 0, 22000, true, 22000],
);
// The same for a charge that comes after it.
secured(25000);
await book();
await pay(22000);
await to("Out");
await to("Returned", { missing: [] });
await keeps(25000, 25000);
await back(25000);
await charge(5000);
assert.match(letter(), /Total now: USD 275\.00\nLeft to pay: USD 55\.00/);
assert.deepEqual([...sums(), asks(order())], [27500, 22000, 5500, true]);
// The same when it had paid for pieces, and the rest is let go of.
secured(5000);
await book();
await pay(22000);
await to("Out");
await to("Returned", { missing: missing(2) });
await keeps(5000, 4000);
assert.deepEqual(sums(), [26000, 26000, 0]);
assert.match(
  letter(),
  /Security deposit kept: USD 40\.00[^]*\nTotal: USD 260\.00/,
);
await back(1500);
assert.deepEqual([...sums(), asks(order())], [26000, 24500, 1500, true]);
await does({ op: "waive", amount: 1500 });
assert.deepEqual([...sums(), tax(order())], [24500, 24500, 0, 2000]);
// A coupon and what a question was asked for stay as they were booked.
const seats = {
    id: 1,
    name: "SEAT",
    kind: "Percentage",
    value: 1000,
    scope: "Specific collections",
    ids: [1],
    minimum: 0,
    enabled: true,
  },
  first = {
    id: "stairs",
    ask: "Stairs?",
    kind: "Yes or no",
    when: "Always",
    items: [],
    charge: { amount: 4500, each: false },
    options: [],
  };
shop(
  { questions: [first] },
  { coupons: [seats], groups: [{ id: 1, name: "Seats", ids: [1] }] },
);
await book({
  lines: [...chairs(10), { id: 2, qty: 1 }],
  code: "SEAT",
  answers: [{ q: "stairs", value: "Yes" }],
});
assert.deepEqual([total(order()), order().discount], [35750, 2000]);
data().settings.questions = [{ ...first, when: "Items", items: [3] }];
for (const ids of [[1, 2], [2], []]) {
  data().groups[0].ids = ids;
  if (!ids.length) data().coupons = [];
  await save();
  assert.deepEqual([total(order()), order().discount], [35750, 2000]);
}
// Its minimum and its dates are for new bookings, and so is a new deposit rule.
shop(
  {},
  {
    coupons: [{ ...seats, scope: "All products", minimum: 40000, end: day(5) }],
  },
);
await out({ end: day(5), code: "SEAT" });
await extend(3);
await to("Reserved");
Object.assign(data().settings, { policy: "Fixed amount", amount: 50000 });
await save({ lines: chairs(11) });
assert.deepEqual([total(order()), order().deposit], [32670, 0]);
// Pieces that were paid stay paid when the count is saved again.
secured(10000);
await out();
await to("Returned", { missing: missing(2) });
await pay(26000);
await keeps(10000, 10000);
await charge(5000);
await count(2);
assert.deepEqual(sums(), [41500, 36000, 5500]);
await count(3);
await count(2);
assert.deepEqual(sums(), [41500, 36000, 5500]);
// Money that has to go back stays so, and keeps no order out.
shop();
await out({ end: day(5) });
await card(55000);
await back(22000, false);
await extend(3);
await fails();
assert.deepEqual(sums(), [33000, 55000, -22000]);
await charge(10000);
assert.deepEqual(sums(), [44000, 55000, -11000]);
await does({ op: "charge", drop: 0 });
await to("Returned", { missing: [] });
assert.deepEqual(sums(), [33000, 55000, -22000]);
// A request that was paid once does not run out, whatever became of the money.
shop();
worked(
  await visitor({
    op: "request",
    name: "Guest",
    email: "guest@example.com",
    accepted: true,
    start: day(9),
    end: day(11),
    fee: 0,
    lines: [{ ...terms(data().products[0]), id: 1, qty: 10 }],
  }),
);
await card(10000);
clock.add(2);
await back(4000, true);
await back(6000, false);
await look();
assert.deepEqual([order().status, ...sums()], ["Requested", 16000, 0, 16000]);
// What is asked for first is no more than what is left.
assert.deepEqual(
  [order().upfront, firstDue(data().settings, order())],
  [22000, 16000],
);
// A price that stayed is the price of the time before: also for the deposit, for one item more
// and for one less.
shop({ policy: "Percentage", amount: 5000 });
await out({
  end: day(4),
  fixedMode: true,
  fixed: 5000,
  fee: 2500,
  feeName: "Delivery",
});
await extend(1, true);
await to("Reserved");
assert.deepEqual([total(order()), order().deposit], [41250, 20625]);
await save({ lines: [...chairs(10), { id: 2, qty: 1 }] });
assert.deepEqual([total(order()), order().deposit], [63250, 31625]);
await save({ lines: chairs(10) });
assert.deepEqual([total(order()), order().deposit], [41250, 20625]);
// What was let off, or charged later, is no part of what the deposit goes by.
shop({ policy: "Percentage", amount: 5000 });
await out();
await pay(22000);
await repay(22000, false);
await charge(1000);
await to("Reserved");
await save({ lines: chairs(11) });
assert.deepEqual([total(order()), order().deposit], [3300, 12100]);
await save({ lines: chairs(10) });
assert.deepEqual([total(order()), order().deposit], [1100, 11000]);
// Also where nothing is left to pay before and after a change.
shop({ policy: "Percentage", amount: 5000 });
await book({
  fee: 2500,
  feeName: "Delivery",
  delivery: true,
  address: "9 Elm St",
});
await pay(24750);
await repay(24750, false);
assert.deepEqual([total(order()), order().deposit], [0, 12375]);
await save({ fee: 0, feeName: "", delivery: false, address: "" });
assert.deepEqual([total(order()), order().deposit], [0, 11000]);
// Not owed again, on a draft too.
shop();
await book({ draft: true });
await pay(22000);
await repay(22000, false);
assert.deepEqual(sums(), [0, 0, 0]);
// A later charge has its own tax, whatever is off the order or not taxed on it.
shop();
await out({ lines: [...chairs(10), { id: 3, qty: 1 }], pct: 1000 });
assert.deepEqual([total(order()), tax(order())], [30600, 1800]);
await charge(5000);
assert.deepEqual([total(order()), tax(order())], [36100, 2300]);
// A longer time at the same price and back again, to the cent.
for (let rate = 101; rate < 140; rate++) {
  shop({ tax: 7.25 });
  data().products[0].rate = rate;
  await out({ end: day(1), lines: chairs(7) });
  await charge(5000);
  const was = total(order());
  await extend(3, true);
  await extend(1);
  assert.equal(total(order()), was, "at " + rate);
}
// QuickBooks holds as open what Relay says is left: also after a refund that lowered the price.
shop();
await book();
await pay(10000);
await repay(4000, false);
assert.deepEqual([...sums(), open()], [18000, 6000, 12000, 12000]);
// A refund nobody said a word about may be a gift, and Relay does not ask for it. Once the price
// came down by it that is settled, and what comes up after that is owed.
for (const lower of [
  () => does({ op: "waive", amount: 22000 }),
  () => extend(2),
]) {
  shop();
  await out({ end: day(4) });
  await pay(44000);
  await repay(22000);
  assert.deepEqual([...sums(), asks(order())], [44000, 22000, 22000, false]);
  await lower();
  assert.deepEqual([...sums(), open()], [22000, 22000, 0, 0]);
  await charge(4000);
  assert.deepEqual(
    [...sums(), asks(order()), open()],
    [26400, 22000, 4400, true, 4400],
  );
  assert.match(letter(), /Left to pay: USD 44\.00/);
}
// After a charge it is part of what is asked for, and the store can still let go of just that.
shop();
await out();
await pay(22000);
await repay(10000);
await charge(2000);
assert.deepEqual([...sums(), givenBack(order())], [24200, 12000, 12200, 10000]);
await does({ op: "waive" });
assert.deepEqual(
  [...sums(), asks(order()), open()],
  [14200, 12000, 2200, true, 2200],
);
// Of one that the price came down by in part it lets go of the rest, which is what the button
// names, and not of what came up since.
shop();
await out({ end: day(4) });
await pay(44000);
await repay(22000);
await extend(3);
await charge(5000);
assert.deepEqual([...sums(), givenBack(order())], [38500, 22000, 16500, 11000]);
await does({ op: "waive" });
assert.deepEqual([...sums(), asks(order())], [27500, 22000, 5500, true]);
// Where the store has to decide about a refund, an email that waited says nothing of it.
shop();
await out();
await charge(5000);
await pay(27500);
await repay(10000);
const waited = {
  kind: "charge",
  body: "Total now: USD 275.00\nLeft to pay: USD 275.00\n\nThank you",
  html: "<p>Total now: USD 275.00<br>Left to pay: USD 275.00</p>",
};
assert.deepEqual(fresh(waited, { data: data(), prefs: {} }, order()), {
  body: "Total now: USD 275.00\n\nThank you",
  html: "<p>Total now: USD 275.00</p>",
});
await pay(10000);
assert.match(
  fresh(waited, { data: data(), prefs: {} }, order()).body,
  /275\.00\nNothing is left to pay\.\n\nThank/,
);
// A later charge that was paid is not taken off in the form either, before its money is back,
// and then it is the one that goes, not what came off the price before it.
shop();
await out();
await pay(22000);
await repay(5500, false);
await charge(3000);
await pay(3300);
assert.deepEqual(sums(), [19800, 19800, 0]);
await to("Reserved");
const without = (extras) => staff({ id: 1, ...form(order(), { extras }) });
for (const extras of [[], [{ ...order().extras[0], amount: 1000 }]]) {
  const { status, error } = await without(extras);
  assert.equal(status, 400);
  assert.match(error, /\$198 is paid\. Refund/);
}
await save();
assert.deepEqual(sums(), [19800, 19800, 0]);
await repay(3300, true);
worked(await without([]));
assert.deepEqual(sums(), [16500, 16500, 0]);
// What came off the rental stays off it when a piece is missed after that: no more tax.
shop();
await out();
await pay(22000);
await repay(11000, false);
assert.deepEqual([...sums(), tax(order())], [11000, 11000, 0, 1000]);
await to("Returned", { missing: missing(2) });
assert.deepEqual([...sums(), tax(order())], [15000, 11000, 4000, 1000]);
// Nor is it asked for again when a piece turns up that was missing when the money went back. Nobody
// had paid for that piece, or only for a part of it, so that was no more than the part back.
for (const some of [0, 3000]) {
  shop();
  await out();
  await pay(22000);
  await to("Returned", { missing: missing(1, 8000) });
  if (some) await pay(some);
  await repay(5000, false);
  assert.deepEqual(sums(), [25000, 17000 + some, 8000 - some]);
  await count(0);
  assert.deepEqual(sums(), [17000 + some, 17000 + some, 0]);
}
// A wrong count that is put right before its email left: they hear nothing of it. Before the
// one about the return left, that one has the right count.
const told = () =>
  db.jobs
    .filter((j) => /missing or broken/i.test(j.body))
    .map((j) => [j.kind, /\nCharge: (.*)/.exec(j.body)?.[1]]);
shop();
await out();
await to("Returned", { missing: missing(3) });
assert.deepEqual(told(), [["returned", "USD 60.00"]]);
await count(1);
assert.deepEqual(told(), [["returned", "USD 20.00"]]);
await count(0);
assert.deepEqual(told(), []);
for (const j of db.jobs) j.sent = true;
await count(5);
assert.deepEqual(told(), [["missing", "USD 100.00"]]);
await count(0);
assert.deepEqual(told(), []);
await count(5);
for (const j of db.jobs) j.sent = true;
await count(0);
assert.deepEqual(told(), [
  ["missing", "USD 100.00"],
  ["missing", undefined],
]);
// One more of an item can make an order cheaper: with a customer's discount beside a coupon that
// is worth more than the items, or with an item without tax. Taking it off again leaves what was
// there, also what a refund took off the price for good.
const fixed = (value) => ({
  ...seats,
  name: "FIX",
  kind: "Fixed",
  value,
  scope: "All products",
  ids: [],
  stack: true,
});
for (const [exempt, pct, all, more] of [
  [false, 1000, 4730, 4510],
  [true, 0, 5357, 5278],
]) {
  shop({}, { coupons: [fixed(exempt ? 4000 : 6000)] });
  data().products[0].exempt = exempt;
  const booked = { lines: chairs(1), fee: 5000, feeName: "Setup", code: "FIX" };
  await book({ ...booked, pct });
  assert.equal(total(order()), all);
  await save({ lines: chairs(2) });
  assert.equal(total(order()), more);
  await save({ lines: chairs(1) });
  await card(all);
  // Stripe cannot pay back what is still owed after all.
  await back(all - 2000, false);
  await back(2000, true);
  await fails();
  assert.deepEqual(sums(), [2000, 2000, 0]);
  for (let n = 0; n < 2; n++) {
    await save({ lines: chairs(2) });
    assert.deepEqual(sums(), [2000, 2000, 0]);
    await save({ lines: chairs(1) });
    assert.deepEqual(sums(), [2000, 2000, 0]);
  }
  // With something else on it as well, it costs what it would without that in between.
  const both = [...chairs(2), { id: 2, qty: 1 }];
  await save({ lines: both });
  const at = sums();
  await save({ lines: chairs(1) });
  await save({ lines: chairs(2) });
  await save({ lines: both });
  assert.deepEqual(sums(), at);
  // Nor while some of it is to be paid again, whatever is added then.
  await save({ lines: chairs(1) });
  const paid = structuredClone(order());
  await save({ lines: chairs(2) });
  await back(500, true);
  await save({ lines: both });
  await save({ lines: chairs(2) });
  assert.deepEqual(sums(), [2000, 1500, 500]);
  data().orders[0] = paid;
  // Once something else on it cost less in between, that is what the refund was for.
  const start = structuredClone(order()),
    ends = [];
  for (const first of [chairs(1), chairs(2)]) {
    data().orders[0] = structuredClone(start);
    await save({ lines: first });
    await save({ lines: [{ id: 2, qty: 1 }], fee: 0, feeName: "" });
    const [now] = sums();
    await save({ lines: chairs(1), fee: 5000, feeName: "Setup" });
    ends.push([now, ...sums()]);
  }
  assert.deepEqual(ends[1], ends[0]);
  data().orders[0] = start;
  // Nor is anything of it left when the other refund did not go through either.
  await save({ lines: chairs(1) });
  await save({ lines: chairs(2) });
  worked(
    await tells(
      stripe.failRefund(
        order().payments.find((p) => p.refund && !p.reversed).refund,
      ),
    ),
  );
  assert.deepEqual(sums(), [more, all, more - all]);
  await save({ lines: chairs(1) });
  assert.deepEqual(sums(), [all, all, 0]);
}
// What Relay asks for before a price comes down was for just that. It does not come off again
// with the next item, whether one more of an item made it cheaper or today's prices did. What
// was given back on top of that stays off.
const delivery = { fee: 10000, feeName: "Delivery", delivery: true };
for (const [booked, change, asked, ...gifts] of [
  [
    { lines: chairs(1), fee: 5000, feeName: "Setup", code: "FIX", pct: 1000 },
    () => ({ lines: chairs(2) }),
    220,
  ],
  [
    { code: "FIX" },
    () => ((data().coupons[0].value = 15000), { today: true }),
    9900,
    500,
  ],
  [{}, () => ((data().products[0].exempt = true), { today: true }), 2000, 500],
  [
    { ...delivery, address: "9 Elm St" },
    () => ((data().settings.taxDelivery = false), { today: true }),
    1000,
    500,
  ],
  [
    { fee: 10000, feeName: "Setup" },
    () => ((data().settings.taxDelivery = false), { feeName: "Delivery" }),
    1000,
    500,
  ],
])
  for (const gift of [0, ...gifts]) {
    shop({}, { coupons: [fixed(6000)] });
    await book(booked);
    const all = total(order());
    await pay(all);
    const more = change(),
      { error } = await staff({ id: 1, ...form(order(), more) });
    assert.equal(+/Refund \$([\d.]+) first/.exec(error)[1], asked / 100);
    await repay(asked + gift, false);
    await save(more);
    const left = all - asked - gift;
    assert.deepEqual(sums(), [left, left, 0]);
    await save({ lines: [...order().lines, { id: 2, qty: 1 }] });
    assert.equal(full(order()) - total(order()), gift);
  }
// Less time and more again is another matter: the refund was for that.
shop();
await out({ end: day(5) });
await pay(55000);
await repay(22000, false);
await extend(3);
await extend(5);
assert.deepEqual(sums(), [55000, 33000, 22000]);
// A piece that is missed and found leaves the deposit where it was, also while the customer has
// to get money back, and when the deposit is not enough for one more.
for (const each of [700, 8000]) {
  secured(10000);
  await out();
  await to("Returned", { missing: missing(1, each) });
  await keeps(10000, 10000);
  await card(22000);
  await back(5000);
  await pay(5000);
  await fails();
  assert.deepEqual(sums(), [32000, 37000, -5000]);
  await count(2, each);
  await count(1, each);
  assert.deepEqual(sums(), [32000, 37000, -5000]);
}
// A deposit goes toward what is missing, also what was counted while a part of it was on its way
// back to the customer and Stripe could not refund that after all.
secured(10000);
await out();
await pay(22000);
await keeps(10000, 10000);
await back(9000);
await to("Returned", { missing: missing(3) });
assert.deepEqual(sums(), [28000, 23000, 5000]);
await fails();
assert.deepEqual(sums(), [32000, 32000, 0]);
// What went back without a word is given away, for all QuickBooks knows. That is no more tax than
// nobody paid, also when a part had been paid too much and another part for a missing piece.
shop();
await out();
await to("Returned", { missing: missing(1, 6000) });
await card(22000);
await pay(6000);
await back(5000, true);
await pay(5000);
await fails();
await back(17000);
await count(1, 6000);
assert.deepEqual(sums(), [28000, 16000, 12000]);
{
  const books = { invoice: null, payments: {}, refunds: {} };
  deliver(order(), {}, books, { today: "2027-12-31" });
  compare(order(), books, () => "QuickBooks");
  assert.equal(books.invoice.tax - books.refunds[5].tax, 1455);
}

// ---- At random
const from = performance.now();
for (let i = 0; i < LIVES; i++) await live(SEED + i);
assert.equal(broken.size, 0, "\n" + [...broken.values()].join("\n\n"));
if (LIVES >= 40)
  for (const name of names) assert.ok(did[name], name + " never happened");
console.log(
  `Money of orders: ${Object.values(did).reduce((a, b) => a + b)} steps in ${LIVES} random stores, every rule holds (${Math.round((performance.now() - from) / 1000)} s)`,
);
process.exit();
