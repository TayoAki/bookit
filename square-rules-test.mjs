// The rules of cards that Square takes, beside Stripe: whose is what (app/cards.js), what an answer
// of Square means and whether news is from it (server/square.mjs), and what
// server/cards.mjs does with the answers of Square, with a store, Stripe and Square in memory
// (orders/store.mjs, stripe.mjs and square.mjs).
import assert from "node:assert/strict";
import {
  byCard,
  cardsBroken,
  cardsBy,
  cardsChosen,
  cardsFor,
  cardsNow,
  cardsOf,
  isTest,
  methodOf,
  setCards,
} from "./app/cards.js";
import { typed } from "./app/lib.js";
import { mostByHand, stuckHold, toLook } from "./app/refunds.js";
import { dice } from "./books-life.mjs";
import { begin } from "./orders/steps.mjs";
import * as square from "./orders/square.mjs";
import {
  clock,
  data,
  db,
  hears,
  money,
  staff,
  tells,
} from "./orders/store.mjs";
import * as stripe from "./orders/stripe.mjs";
import { hash } from "./server/db.mjs";
// Only now: what stands above is loaded before imports.mjs can put its Square in place.
const { waits } = await import("./server/emails.mjs"),
  cards = await import("./server/cards.mjs"),
  { genuine, meaning } = await import("./server/square.mjs");
const say = console.log,
  { S } = square;
console.error = () => {};

// ---- Who takes the cards
{
  const state = (p) => [cardsNow(p), cardsChosen(p), cardsBroken(p)],
    after = (prefs, ...presses) => {
      for (const v of presses) setCards(prefs, v);
      return state(prefs);
    };
  assert.deepEqual(state(undefined), ["", "", false]);
  assert.deepEqual(state({}), ["", "", false]);
  // A store from before there was a choice.
  assert.deepEqual(state({ ready: true, account: "a" }), [
    "stripe",
    "stripe",
    false,
  ]);
  const on = { choice: "square", square: true },
    fault = { square: false };
  assert.deepEqual(after({}, on), ["square", "square", false]);
  assert.deepEqual(after({}, on, fault), ["", "square", true]);
  assert.deepEqual(after({}, on, fault, { square: true }), [
    "square",
    "square",
    false,
  ]);
  // The first that can is taken when nobody chose, and nobody loses theirs to the other one.
  assert.deepEqual(after({}, { square: true })[0], "square");
  assert.deepEqual(after({}, { stripe: true })[0], "stripe");
  assert.deepEqual(after({ ready: true }, { square: true })[0], "stripe");
  assert.deepEqual(after({}, on, { stripe: true })[0], "square");
  assert.deepEqual(after({}, on, fault, { stripe: true }), [
    "",
    "square",
    true,
  ]);
  // Changing over and back.
  const both = { ready: true, account: "a" };
  assert.equal(after(both, on)[0], "square");
  assert.equal(both.ready, false);
  assert.equal(both.account, "a");
  assert.equal(after(both, { choice: "stripe", stripe: true })[0], "stripe");
  assert.deepEqual(both.square, { on: false, well: true });
  // Stopped: neither turns itself on again.
  assert.deepEqual(
    after(both, { choice: "none" }, { square: true }, { stripe: true }),
    ["", "none", false],
  );
  // An older release only knows `ready`, and connected Stripe meanwhile.
  const old = {
    cards: "square",
    square: { on: true, well: true },
    ready: true,
  };
  assert.equal(cardsNow(old), "stripe");
  setCards(old);
  assert.deepEqual([old.cards, old.square.on], ["stripe", false]);
  // Forgotten, as after disconnecting.
  assert.deepEqual(after({}, on, { choice: "", square: false }), [
    "",
    "",
    false,
  ]);
  // Nothing new for a page of a store with Stripe.
  assert.deepEqual(cardsFor({ ready: true }), {});
  assert.deepEqual(cardsFor({}), {});
  assert.deepEqual(cardsFor({ square: { on: true } }), { by: "square" });
}

// ---- Whose is what
for (const [id, company, method] of [
  ["pi_1", "stripe", "Stripe"],
  [undefined, "stripe", "Stripe"],
  ["sq:SHOP/abc", "square", "Square"],
  ["sq:test-SHOP/abc", "square", "Square test"],
]) {
  assert.equal(cardsOf(id), company);
  assert.equal(methodOf(id), method);
  assert.equal(cardsBy(id).toLowerCase(), company);
  assert.equal(isTest(id), method === "Square test");
  assert.ok(byCard({ method }) && !typed({ method }));
}
assert.ok(!byCard({ method: "Cash" }) && typed({ method: "Cash" }));

// ---- News that Square signed: the example is the one in Square's own documentation
{
  const [raw, url, key, header] = [
      '{"hello":"world"}',
      "https://example.com/webhook",
      "asdf1234",
      "2kRE5qRU2tR+tBGlDwMEw2avJ7QM4ikPYD/PJ3bd9Og=",
    ],
    ok = (more = {}) => {
      const v = { raw, header, url, hooks: [key], ...more };
      return genuine(v.raw, v.header, v.url, v.hooks);
    };
  assert.ok(ok());
  // Square can change its key, and news signed with the older one is still on its way.
  assert.ok(ok({ hooks: ["newer", key] }) && ok({ hooks: [key, "older"] }));
  for (const more of [
    { hooks: ["another"] },
    { hooks: [] },
    { hooks: undefined },
    { raw: raw + " " },
    { url: url + "/" },
    { header: header.toLowerCase() },
    { header: header.slice(0, -1) },
    { header: "" },
    { header: null },
  ])
    assert.equal(ok(more), false, JSON.stringify(more));
}

// ---- What an answer of Square means. Only what surely was not done may be called that.
{
  const PAY = ["POST", "/v2/payments"],
    REFUND = ["POST", "/v2/refunds"],
    LOOK = ["GET", "/v2/payments/p1"],
    LIST = ["GET", "/v2/refunds"],
    errors = (code, category) => ({ errors: [{ code, category }] }),
    INVALID = "INVALID_REQUEST_ERROR",
    CARD = "PAYMENT_METHOD_ERROR",
    BACK = "REFUND_ERROR",
    payment = (status, code) => ({
      payment: { id: "p1", status },
      ...(code && errors(code, CARD)),
    });
  for (const [ask, status, body, kind, more] of [
    // Good ones.
    [PAY, 200, payment("COMPLETED"), null],
    [PAY, 200, payment("APPROVED"), null],
    [LIST, 200, {}, null],
    [["DELETE", "/v2/webhooks/subscriptions/s1"], 200, {}, null],
    [["POST", "/v2/payments/cancel"], 200, {}, null],
    // Nobody knows.
    [PAY, 0, null, "quiet"],
    [PAY, 200, null, "quiet"],
    [PAY, 200, {}, "quiet"],
    [LOOK, 200, {}, "quiet"],
    [REFUND, 200, { payment: { id: "p1" } }, "quiet"],
    [PAY, 500, errors("INTERNAL_SERVER_ERROR", "API_ERROR"), "quiet"],
    [PAY, 503, null, "quiet"],
    [PAY, 408, errors("REQUEST_TIMEOUT", INVALID), "quiet"],
    [PAY, 409, errors("CONFLICT", INVALID), "quiet"],
    [PAY, 400, errors("TEMPORARY_ERROR", CARD), "quiet"],
    [PAY, 400, errors("IDEMPOTENCY_KEY_REUSED", INVALID), "quiet"],
    [["PUT", "/v2/payments/p1"], 400, errors("VERSION_MISMATCH"), "quiet"],
    [PAY, 200, payment("COMPLETED", "GENERIC_DECLINE"), "quiet"],
    [PAY, 200, payment("APPROVED", "GENERIC_DECLINE"), "quiet"],
    // The card.
    [PAY, 402, errors("GENERIC_DECLINE", CARD), "card", { statusCode: 402 }],
    [PAY, 402, payment("FAILED", "CVV_FAILURE"), "card"],
    [PAY, 200, payment("CANCELED"), "card"],
    // The store's account at Square, whatever stands beside it.
    [PAY, 400, errors("INVALID_LOCATION", INVALID), "account"],
    [PAY, 400, errors("PAYMENT_LIMIT_EXCEEDED", CARD), "account"],
    [PAY, 402, payment("FAILED", "CARD_PROCESSING_NOT_ENABLED"), "account"],
    // The key: nothing was done.
    [
      PAY,
      401,
      errors("UNAUTHORIZED", "AUTHENTICATION_ERROR"),
      "key",
      { unsent: true, statusCode: 403 },
    ],
    [LOOK, 403, errors("INSUFFICIENT_SCOPES", "AUTHENTICATION_ERROR"), "out"],
    [LOOK, 404, errors("NOT_FOUND", INVALID), "gone"],
    [
      PAY,
      429,
      errors("RATE_LIMITED", "RATE_LIMIT_ERROR"),
      "busy",
      { statusCode: 429 },
    ],
    // A refund: these numbers are about it, and not about the key.
    [REFUND, 403, errors("REFUND_DECLINED", BACK), "refused"],
    [REFUND, 404, errors("PAYMENT_NOT_REFUNDABLE", BACK), "refused"],
    [
      REFUND,
      400,
      errors("REFUND_ALREADY_PENDING", BACK),
      "refused",
      { later: true },
    ],
    // A word that Square gets later.
    [
      REFUND,
      422,
      errors("SOMETHING_NEW", INVALID),
      "refused",
      { statusCode: 400 },
    ],
  ]) {
    const e = meaning(...ask, status, body),
      what = [...ask, status, JSON.stringify(body)].join(" ");
    assert.equal(e?.kind ?? null, kind, what);
    assert.equal(!!e?.unsent, !!more?.unsent, what);
    for (const [k, v] of Object.entries(more || {}))
      assert.equal(e[k], v, what);
  }
}

// ---- Orders of a store with Square
const order = () => data().orders[0],
  fine = (r) => (assert.equal(r.status, 200, r.error), r),
  no = (r, status, said) => {
    assert.equal(r.status, status, r.error);
    assert.match(r.error, said);
  },
  owner = (b) => money({ id: 1, ...b }),
  uses = (more) => setCards(db.w.prefs, more),
  // 10 chairs at $10 a day for two days, reserved, with a deposit of $200.
  shop = async () => {
    begin(dice(1), {
      settings: {
        name: "Shop",
        email: "s@example.com",
        currency: "USD",
        open: true,
        tax: 0,
        policy: "Fixed amount",
        amount: 20000,
        upfront: "Full amount",
      },
      products: [
        {
          id: 1,
          name: "Chair",
          rate: 1000,
          basis: "Daily",
          stock: 500,
          visible: true,
        },
      ],
      groups: [],
      coupons: [],
    });
    uses({ choice: "square", square: true });
    fine(
      await staff({
        op: "order",
        c: 1,
        start: "2027-03-01",
        end: "2027-03-03",
        lines: [{ id: 1, qty: 10 }],
        fee: 0,
      }),
    );
    order().payKeys = [hash("key")];
  },
  link = async (op, amount) => {
    fine(await owner({ op, amount }));
    return order().checkout.id;
  },
  paid = async (amount = 20000) => {
    square.finish(await link("charge", amount));
    fine(await owner({ op: "sync" }));
    return order().payments.at(-1).pi;
  },
  held = async () => {
    const pi = square.finish(await link("hold", 20000));
    fine(await owner({ op: "sync" }));
    return pi;
  },
  worker = async () => {
    const by = cards.unsettled(order());
    if (by) await cards.askAgain([{ space: db.w.id, id: 1 }]).catch(() => {});
    return by;
  },
  minutes = (n) => clock.add(n / 1440),
  told = () => db.told.map((v) => v.subject.replace("Shop · ", ""));

// Paying: the page is Relay's own, the money goes on the order with Square's name.
await shop();
{
  const id = await link("charge", 5000),
    { url } = order().checkout;
  assert.match(url, /\/pay\/card#sq:page/);
  assert.deepEqual(S.pages.get(id).name, "Booking deposit #1");
  no(await owner({ op: "charge", amount: 5000 }), 409, /outstanding amount/);
  square.finish(id);
  assert.equal(fine(await owner({ op: "sync" })).message, "The customer paid.");
  const [p] = order().payments;
  assert.deepEqual([p.method, p.amount, order().paid], ["Square", 5000, 5000]);
  assert.match(p.pi, /^sq:SHOP\/p/);
}
// The customer's own way there: the open page again, but a new one when the store takes cards
// another way since.
{
  const pays = (amount = 15000) =>
      money({ op: "online", link: true, id: 1, key: "key", amount }),
    first = fine(await pays()).url,
    { id } = order().checkout;
  assert.equal(fine(await pays()).url, first);
  S.pages.get(id).merchant = "another";
  const second = fine(await pays()).url;
  assert.notEqual(second, first);
  assert.equal(S.pages.get(id).state, "expired");
  uses({ choice: "stripe", stripe: true });
  assert.match(fine(await pays()).url, /^https:\/\/stripe\.example/);
  assert.equal(S.pages.get(second.split("#")[1]).state, "expired");
  uses({ choice: "square" });
  assert.match(fine(await pays()).url, /\/pay\/card#/);
  assert.deepEqual(
    [...stripe.S.sessions.values()].map((v) => v.status),
    ["expired"],
  );
  uses({ choice: "none" });
  no(await pays(), 409, /^This store cannot take card payments right now/);
  no(
    await owner({ op: "charge", amount: 15000 }),
    409,
    /^Your store takes no cards right now\. Turn that on under Connections\.$/,
  );
}

// Giving back.
await shop();
let pi = await paid();
{
  const back = (amount, more) =>
    owner({ op: "refund", pi, amount, owed: false, ...more });
  fine(await back(1000));
  assert.equal(order().paid, 19000);
  assert.match(db.jobs.at(-1).body, /up to 14 business days/);
  // Done, and the answer got lost: once at Square and once on the order.
  S.next = "lost";
  no(
    await back(2000),
    503,
    /^Square did not answer\. .*Do not do it in Square/,
  );
  assert.equal(order().paid, 19000);
  no(
    await staff({ op: "charge", id: 1, name: "x", amount: 1 }),
    409,
    /Square's answer/,
  );
  fine(await back(2000));
  assert.deepEqual([square.refundsOf(pi).length, order().paid], [2, 17000]);
  // A clear no, and one that only has to wait.
  S.next = "no";
  no(await back(1000), 409, /^Square refused this\. .* your Square dashboard/);
  assert.equal(order().undone.length, 1);
  S.next = "later";
  no(await back(1000), 409, /^Try again later\.$/);
  assert.equal(order().undone.length, 1);
  assert.ok(!order().awaiting);
  // The key is refused: before anything was sent that is a no with a sentence of its own.
  S.shut = "key";
  no(await back(1000), 409, /^Paste a new key\.$/);
  assert.equal(order().undone.length, 2);
  assert.ok(!order().awaiting && !order().undone.at(-1).ask);
  S.shut = "";
  // Pressed again after no answer it says nothing about the first time.
  S.next = "never";
  no(await back(1000), 503, /did not answer/);
  const { found } = square.square;
  square.square.found = async () => {};
  S.shut = "key";
  no(await back(1000), 503, /^Relay asked Square to .* Paste a new key\.$/);
  assert.ok(order().awaiting);
  square.square.found = found;
  S.shut = "";
}
// Nothing of it at Square: after fifteen minutes and not after five that is given up on. Square may
// have done it all the same.
{
  const asked = order().awaiting;
  minutes(6);
  assert.equal(await worker(), "square");
  assert.ok(order().awaiting);
  minutes(10);
  await worker();
  assert.ok(!order().awaiting);
  const lost = order().undone.at(-1);
  assert.deepEqual(
    [lost.op, lost.pi, lost.ask, lost.since],
    ["refund", pi, asked.id.slice(0, 32), asked.at],
  );
  assert.equal(told().at(-1), "Refund did not go out · booking #1");
  assert.match(db.told.at(-1).body, /and Square did not answer then/);
  const late = {
    id: "sq:SHOP/late",
    status: "succeeded",
    amount: 1000,
    payment_intent: pi,
    ask: lost.ask,
  };
  // While Square is quiet no other refund of that payment goes out.
  S.shut = "quiet";
  const back = () => owner({ op: "refund", pi, amount: 1500, owed: false });
  no(await back(), 503, /^Square is not answering/);
  assert.ok(!order().awaiting);
  // Nor when nobody may look for the earlier one.
  S.shut = "key";
  no(await back(), 409, /^Paste a new key\.$/);
  assert.ok(!order().awaiting && order().undone.some((v) => v.ask));
  S.shut = "";
  S.refunds.set(late.id, late);
  const paidThen = order().paid;
  no(await back(), 409, /^Square did the earlier refund after all\./);
  assert.equal(order().paid, paidThen - 1000);
  assert.ok(!order().awaiting);
  assert.ok(!order().undone.some((v) => v.ask));
  // Once, and the next one goes through.
  fine(await back());
  assert.equal(order().paid, paidThen - 2500);
  fine(await hears({ order: 1, refund: late, ask: late.ask, action: "x" }));
  assert.equal(order().paid, paidThen - 2500);
}
// Given up on, given back in cash, and then Square did it after all: what went back to the card
// meanwhile leaves less there than that. The order never offers more than it has.
{
  await shop();
  const pi = await paid(),
    cash = (amount, more) =>
      staff({ op: "payment", id: 1, amount, method: "Cash", ...more }),
    back = (amount) => owner({ op: "refund", pi, amount, owed: false });
  fine(await staff({ op: "status", id: 1, status: "Out" }));
  fine(await staff({ op: "charge", id: 1, name: "Extra", amount: 20000 }));
  fine(await cash(20000));
  S.next = "never";
  no(await back(15000), 503, /did not answer/);
  minutes(16);
  await worker();
  const { ask } = order().undone.at(-1);
  fine(await cash(15000, { refund: true, owed: false }));
  assert.equal(order().payments.at(-1).card, 15000);
  fine(await back(3000));
  const refund = {
    id: "sq:SHOP/later",
    status: "succeeded",
    amount: 15000,
    payment_intent: pi,
    ask,
  };
  S.refunds.set(refund.id, refund);
  fine(await hears({ order: 1, refund, ask, action: "x" }));
  const o = order(),
    [row] = o.payments.filter((p) => p.card);
  assert.deepEqual(
    [o.paid, mostByHand(o), o.cardPaid, o.payments[0].remaining, row.card],
    [7000, 7000, 0, 0, 2000],
  );
}
await shop();
pi = await paid();
// News of a refund brings the first 32 letters of what it was asked for with.
{
  S.next = "never";
  no(
    await owner({ op: "refund", pi, amount: 700, owed: false }),
    503,
    /did not answer/,
  );
  const { id } = order().awaiting,
    news = {
      id: "sq:SHOP/news",
      status: "pending",
      amount: 700,
      payment_intent: pi,
    },
    before = order().paid;
  fine(await hears({ order: 1, refund: news, ask: id.slice(0, 32) }));
  assert.ok(!order().awaiting && order().payments.at(-1).pending);
  assert.equal(order().paid, before - 700);
  news.status = "failed";
  fine(await hears({ order: 1, refund: news, ask: id.slice(0, 32) }));
  assert.equal(order().paid, before);
  assert.match(db.told.at(-1).body, /^Square could not refund USD 7\.00/);
}

// Deposits.
await shop();
pi = await held();
assert.equal(order().authorization, pi);
{
  const keep = (amount) => owner({ op: "capture", amount, reason: "Stains" });
  // An amount that was lowered there and then not kept.
  S.payments.get(pi).held = 7500;
  no(await keep(10000), 409, /^Only \$75\.00 of this deposit is still held\./);
  assert.ok(!order().awaiting && !order().undone);
  assert.equal(order().heldNow, 7500);
  S.payments.get(pi).partial = false;
  no(await keep(5000), 409, /^Square cannot keep part of this hold\./);
  // All of it is held again: nothing to remember.
  S.payments.get(pi).held = 20000;
  no(await keep(5000), 409, /^Square cannot keep part of this hold\./);
  assert.ok(!("heldNow" in order()));
  S.payments.get(pi).held = 7500;
  // An owner who stopped taking cards still gets what is under way.
  uses({ choice: "none" });
  fine(await keep(7500));
  assert.deepEqual([order().kept, order().heldNow], [7500, undefined]);
  assert.ok(!order().held && !order().authorization);
}
await shop();
pi = await held();
S.next = "never";
no(await owner({ op: "release" }), 503, /release the deposit/);
minutes(16);
await worker();
assert.equal(told().at(-1), "Deposit was not released · booking #1");
assert.ok(stuckHold(order()));
S.payments.get(pi).status = "canceled";
fine(
  await hears({ order: 1, hold: { id: pi, status: "canceled" }, action: "x" }),
);
assert.equal(told().at(-1), "Deposit hold expired · booking #1");
assert.match(db.told.at(-1).body, /^Square released the USD 200\.00/);

// The office lets go of a deposit while Square lets nobody in: it is off the order, but it is still
// held, so the order says so until it is really over.
for (const [status, end] of [
  ["canceled", "Security deposit released"],
  ["succeeded", "Security deposit kept"],
]) {
  await shop();
  const pi = await held(),
    gone = (hold) => cards.holdGone({ space: db.w.id, order: 1, hold }),
    mail = () => db.jobs.at(-1).subject;
  S.shut = "key";
  assert.match(
    fine(await owner({ op: "release" })).message,
    /^Square did not let Relay in, so .*200\.00 is still held on the customer's card\./,
  );
  S.shut = "";
  const [look] = toLook(order()),
    before = db.jobs.length;
  assert.deepEqual(
    [look.about, look.pi, look.amount, order().authorization, order().held],
    ["hold", pi, 20000, undefined, false],
  );
  const hold = { id: pi, status, amount_received: 20000, created: 0 };
  // Another one says nothing about it.
  await gone({ ...hold, id: "sq:SHOP/other" });
  assert.equal(toLook(order()).length, 1);
  await gone(hold);
  await gone(hold);
  assert.equal(toLook(order()).length, 0);
  assert.equal(db.jobs.length, before + 1);
  assert.match(mail(), RegExp("^" + end));
  assert.equal(order().kept || 0, status === "succeeded" ? 20000 : 0);
}
// Of one that Square does not know at all there is nothing to let go.
await shop();
S.payments.delete(await held());
assert.match(
  fine(await owner({ op: "release" })).message,
  /^Square does not let Relay look at this payment any more\./,
);
assert.ok(!order().authorization && !toLook(order()).length);

// A deposit held with Stripe stays there when the store takes cards with Square.
await shop();
uses({ choice: "stripe", stripe: true });
fine(await owner({ op: "hold", amount: 20000 }));
fine(await tells(stripe.finish(order().checkout.id)));
uses({ choice: "square" });
fine(await owner({ op: "capture", amount: 5000, reason: "Stains" }));
assert.deepEqual(
  [order().payments[0].method, order().payments[0].amount],
  ["Stripe", 5000],
);

// Nobody knows how a try to pay ended, and Square lets nobody look any more.
await shop();
{
  const id = await link("charge", 20000);
  S.pages.get(id).state = "asking";
  no(await owner({ op: "expire" }), 503, /^Square is not answering/);
  assert.equal(order().checkout.id, id);
  S.shut = "key";
  assert.match(
    fine(await owner({ op: "expire" })).message,
    /^Square does not let Relay look/,
  );
  assert.ok(!order().checkout);
  const [look] = toLook(order());
  assert.deepEqual(
    [look.about, look.pi, look.amount, look.hold],
    ["page", id, 20000, undefined],
  );
  assert.ok(!stuckHold(order()));
  // The same said by the worker: no second line.
  const lost = {
    space: db.w.id,
    order: 1,
    page: id,
    amount: 20000,
    why: "access",
  };
  await cards.pageLost(lost);
  assert.deepEqual([toLook(order()).length, told().length], [1, 0]);
  // It was paid after all: on the order once, and the line goes by itself.
  const late = { space: db.w.id, order: 1, page: id, amount: 20000 };
  await cards.lateMoney({ ...late, pi: "sq:SHOP/x1" });
  await cards.lateMoney({ ...late, pi: "sq:SHOP/x1" });
  assert.deepEqual(
    [order().paid, toLook(order()).length, told()],
    [20000, 0, ["Late card payment · booking #1"]],
  );
  await cards.lateMoney({ ...late, pi: "sq:SHOP/x2", second: true });
  assert.equal(order().paid, 40000);
  assert.equal(told().at(-1), "Second card payment · booking #1");
}
// Late money ends a page that asks for it once more, and no other one.
for (const [asks, left] of [
  [20000, 0],
  [5000, 1],
]) {
  await shop();
  const first = await link("charge", 15000);
  S.pages.get(first).state = "expired";
  fine(await owner({ op: "sync" }));
  const next = await link("charge", asks);
  await cards.lateMoney({
    ...{ space: db.w.id, order: 1, page: first },
    ...{ pi: "sq:SHOP/x5", amount: 15000 },
  });
  assert.equal(order().paid, 15000);
  assert.equal(order().checkout ? 1 : 0, left);
  assert.equal(S.pages.get(next).state, left ? "open" : "expired");
}
await shop();
{
  const id = await link("hold", 20000),
    lost = {
      space: db.w.id,
      order: 1,
      page: id,
      amount: 20000,
      hold: true,
      why: "access",
    };
  await cards.pageLost(lost);
  assert.ok(!order().checkout && toLook(order())[0].hold);
  assert.deepEqual(told(), ["Look at a payment in Square · booking #1"]);
  assert.match(db.told[0].body, /authorize the deposit of USD 200\.00/);
  // Somebody at the store looked: that counts, also when it comes to light later.
  no(await staff({ op: "looked", id: 1, pi: "sq:other" }), 400, /nothing left/);
  fine(await staff({ op: "looked", id: 1, pi: id }));
  no(await staff({ op: "looked", id: 1, pi: id }), 400, /nothing left/);
  await cards.pageLost(lost);
  assert.deepEqual([toLook(order()).length, told().length], [0, 1]);
  await cards.lateMoney({
    space: db.w.id,
    order: 1,
    page: id,
    pi: "sq:SHOP/x3",
    amount: 20000,
  });
  assert.equal(order().paid, 0);
  assert.match(db.told.at(-1).body, /Relay changed nothing/);
  await cards.lateMoney({
    space: db.w.id,
    order: 99,
    page: "sq:gone",
    pi: "sq:SHOP/x4",
    amount: 100,
  });
  assert.match(db.told.at(-1).body, /not in Relay any more/);
}
// No real money, so nobody is told.
await shop();
{
  const id = await link("charge", 20000);
  await cards.pageLost({
    space: db.w.id,
    order: 1,
    page: id,
    amount: 20000,
    why: "access",
    test: true,
  });
  assert.ok(!order().checkout && !toLook(order()).length);
  await cards.lateMoney({
    space: db.w.id,
    order: 1,
    page: id,
    pi: "sq:test-SHOP/x",
    amount: 20000,
  });
  assert.deepEqual([order().payments[0].method, told()], ["Square test", []]);
}

// ---- Who the worker asks
{
  const ago = (ms) => Date.now() - ms,
    is = (o, by) => assert.equal(cards.unsettled(o), by, JSON.stringify(o));
  is({}, "");
  is({ awaiting: { pi: "pi_1" } }, "stripe");
  is({ awaiting: { pi: "sq:A/1" } }, "square");
  for (const [id, by] of [
    ["cs_1", "stripe"],
    ["sq:1", "square"],
  ]) {
    is({ checkout: { id, until: ago(-1000) } }, "");
    is({ checkout: { id, until: ago(1000) } }, by);
    // Of a page that ended nobody sends news, so only Stripe is asked no more after a day.
    is(
      { checkout: { id, until: ago(2 * 86400000) } },
      by === "square" ? by : "",
    );
  }
  // The email about a request asks to pay: it waits while a try may have no answer yet.
  const email = { kind: "requested" },
    page = (id, minutes) => ({
      ...order(),
      checkout: { id, until: ago(minutes * 60000) },
    });
  assert.ok(waits(email, page("cs_1", -5)) && waits(email, page("sq:1", -5)));
  assert.equal(waits(email, page("cs_1", 60)), undefined);
  assert.ok(waits(email, page("sq:1", 60)) > Date.now());
  assert.equal(waits(email, page("sq:1", 130)), undefined);
}

// News are read before anybody knows who sent them, so not without end.
{
  const { letter } = await import("./server/hooks.mjs");
  let read = 0;
  const of = (parts) => ({
    body: (async function* () {
      for (let i = 0; i < parts; i++) {
        read++;
        yield Buffer.alloc(1e6, "x");
      }
    })(),
  });
  assert.equal((await letter(of(3))).length, 3e6);
  read = 0;
  assert.equal(await letter(of(400)), "");
  assert.equal(read, 6, "it stops as soon as it is too long");
  assert.equal(await letter({}), "");
}
say(
  "Square: who takes the cards, whose is what, what an answer means, and what an order makes of it",
);
