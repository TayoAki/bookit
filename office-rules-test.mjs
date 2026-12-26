// What the office reads at a glance: the pills of an order, its next step, the rows of "Needs
// attention", the figures, today's stops and the search in the head (app/states.js,
// app/attention.js and app/seek.js). No server or database.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as all from "lucide-react";
import {
  attention,
  figures,
  firstStops,
  greeting,
  orderFigures,
  orderViews,
  toDoToday,
  todaysStops,
  under,
  urgent,
} from "./app/attention.js";
import { icons } from "./app/icons.js";
import { mayDo, total } from "./app/lib.js";
import { operate, setStatus } from "./app/ops.js";
import { searchOrders } from "./app/find.js";
import { inDoubt, toCard, toLook } from "./app/refunds.js";
import { find } from "./app/seek.js";
import {
  clockOf,
  datesOf,
  deposit,
  forOffice,
  fulfillment,
  near,
  nextAction,
  nextStep,
  notice,
  payment,
  refusal,
  rightsOf,
  steps,
} from "./app/states.js";

// ---- A store in New York on December 25, 2026, 9:12 AM, wherever this test runs
const at = Date.parse("2026-12-25T14:12:00Z"),
  HOUR = 3600000,
  chair = {
    id: 1,
    name: "White chair",
    rate: 500,
    stock: 200,
    category: "Seats",
  },
  castle = {
    id: 2,
    name: "Bounce house",
    rate: 15000,
    stock: 3,
    category: "Inflatables",
    barcode: "BH-7",
  },
  balloons = { id: 3, name: "Balloons", rate: 900, stock: 50, keep: true },
  line = (p, qty, more) => ({
    id: p.id,
    name: p.name,
    rate: p.rate,
    // For the whole rental, however long it is.
    basis: "Fixed",
    qty,
    ...(p.keep && { keep: true }),
    ...more,
  }),
  // One castle: $150.
  order = (id, more) => ({
    id,
    c: 1,
    start: "2027-01-09",
    end: "2027-01-10",
    status: "Reserved",
    paid: 0,
    tax: 0,
    lines: [line(castle, 1)],
    ...more,
  }),
  crews = [
    { id: "b", name: "Blue van" },
    { id: "g", name: "Green van" },
  ],
  shop = (orders, settings, workspace) => ({
    settings: { name: "Lake", tax: 0, delivery: true, crews, ...settings },
    workspace: {
      kind: "Owner",
      zone: "America/New_York",
      connected: true,
      ...workspace,
    },
    products: [chair, castle, balloons],
    people: [
      {
        id: 1,
        name: "Maria Delgado",
        email: "maria@example.com",
        phone: "(404) 555-0142",
        address: "12 Oak St",
      },
      { id: 2, name: "José Chen", email: "jose@example.com", phone: "" },
      { id: 3, name: "Oliver Chen", email: "", phone: "" },
    ],
    orders,
    coupons: [],
    blocks: [],
    rules: [],
    tasks: [],
    documents: [],
  }),
  plain = (v) => v.replaceAll("\u00a0", " "),
  as = (d, kind) => rightsOf({ workspace: { ...d.workspace, kind } }),
  // The two pills of one order, as "text kind".
  both = (o, settings, moment = at) => {
    const d = shop([o], settings),
      f = fulfillment(d, o, moment),
      p = payment(d, o, moment);
    return [`${f.text} ${f.kind}`, `${p.text} ${p.kind}`];
  },
  states = (o, settings, moment) => both(order(1, o), settings, moment),
  timed = (from, to) => ({ timed: true, fromTime: from, toTime: to }),
  out = (more) => ({
    status: "Out",
    start: "2026-12-24",
    end: "2026-12-25",
    ...more,
  }),
  // A card refund of $25 that came back.
  // What Square did not let Relay find out: how somebody left a card page, or as in `more`.
  doubt = (more) => ({
    undone: [
      {
        ...{ at: 0, date: "2026-12-24", op: "look", about: "page" },
        ...{ pi: "sq:p1", amount: 12000, ...more },
      },
    ],
  }),
  failed = [
    {
      date: "2026-12-20",
      method: "Stripe",
      amount: 15000,
      pi: "pi_1",
      remaining: 12500,
    },
    {
      date: "2026-12-23",
      method: "Stripe",
      amount: -2500,
      pi: "pi_1",
      refund: "re_1",
      reversed: true,
    },
    {
      date: "2026-12-24",
      method: "Stripe",
      amount: 2500,
      pi: "pi_1",
      note: "Refund failed",
    },
  ],
  gone = (o, days = 7) => at + days * 24 * HOUR;

// ---- The clock of the store
assert.deepEqual(clockOf(shop([]), at), {
  now: "2026-12-25T09:12",
  today: "2026-12-25",
  time: "09:12",
});
// One minute before midnight there, and at midnight. In London it is the next morning.
const night = Date.parse("2026-12-26T04:59:00Z");
assert.equal(clockOf(shop([]), night).today, "2026-12-25");
assert.equal(clockOf(shop([]), night + 60000).now, "2026-12-26T00:00");
assert.equal(
  clockOf(shop([], {}, { zone: "Europe/London" }), night).today,
  "2026-12-26",
);
for (const [start, end, text] of [
  ["2027-01-09", "2027-01-10", "Jan 9 – 10"],
  ["2027-06-29", "2027-06-30", "Jun 29 – 30, 2027"],
  ["2026-12-24", "2026-12-24", "Dec 24"],
  ["2026-12-23", "2026-12-24", "Dec 23 – 24"],
  ["2026-11-30", "2026-12-02", "Nov 30 – Dec 2"],
  ["2026-12-30", "2027-01-02", "Dec 30 – Jan 2"],
])
  assert.equal(datesOf({ start, end }, "2026-12-25"), text);
assert.deepEqual(
  ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-20", "2025-12-25"].map(
    (v) => near(v, "2026-12-25"),
  ),
  ["yesterday", "today", "tomorrow", "Dec 20", "Dec 25, 2025"],
);

// ---- The pills
const lines = (...l) => ({ lines: l }),
  half = { upfront: "Fixed amount", upfrontAmount: 5000 },
  none = { upfront: "Nothing" };
for (const [name, o, pills, settings] of [
  ["a draft", { status: "Draft" }, ["Draft quiet", "Not due quiet"]],
  [
    "a draft with money on it",
    { status: "Draft", paid: 5000 },
    ["Draft quiet", "$50 paid quiet"],
  ],
  [
    "a quote request",
    { status: "Draft", asked: "2026-12-24T10:00:00Z" },
    ["Quote request warn", "Not due quiet"],
  ],
  [
    "one whose day has passed",
    { status: "Draft", asked: "2026-12-01T10:00:00Z", start: "2026-12-24" },
    ["Quote request quiet", "Not due quiet"],
  ],
  [
    "a quote was sent",
    { status: "Draft", quote: { status: "sent", until: "2026-12-25" } },
    ["Quote sent violet", "Not due quiet"],
  ],
  [
    "its last day is over",
    { status: "Draft", quote: { status: "sent", until: "2026-12-24" } },
    ["Quote ended quiet", "Not due quiet"],
  ],
  [
    "the store changed it since",
    {
      status: "Draft",
      quote: { status: "sent", until: "2027-01-01", outdated: true },
    },
    ["Quote out of date warn", "Not due quiet"],
  ],
  [
    "it was accepted",
    { status: "Draft", quote: { status: "accepted" } },
    ["Quote accepted warn", "Not due quiet"],
  ],
  [
    "a signed one was accepted",
    { status: "Draft", agreement: { accepted: "unconfirmed" }, asked: "x" },
    ["Quote accepted warn", "Not due quiet"],
  ],
  // The booking deposit first, then the rest from the day of the rental.
  ["a request", { status: "Requested" }, ["Requested warn", "$150 due warn"]],
  [
    "a part first",
    { status: "Requested", upfront: 5000 },
    ["Requested warn", "$50 due warn"],
  ],
  [
    "by the store's rule",
    { status: "Reserved" },
    ["Reserved violet", "$50 due warn"],
    half,
  ],
  [
    "the part is paid",
    { paid: 5000 },
    ["Reserved violet", "$100 left quiet"],
    half,
  ],
  [
    "seven days before the rest is due",
    { paid: 5000, start: "2027-01-01", end: "2027-01-02" },
    ["Reserved violet", "$100 due warn"],
    { ...half, balanceDays: 7 },
  ],
  [
    "eight days before",
    { paid: 5000, start: "2027-01-02", end: "2027-01-03" },
    ["Reserved violet", "$100 left quiet"],
    { ...half, balanceDays: 7 },
  ],
  [
    "today",
    { paid: 5000, start: "2026-12-25", end: "2026-12-26" },
    ["Reserved violet", "$100 due warn"],
  ],
  ["nothing first", {}, ["Reserved violet", "Not due quiet"], none],
  [
    "nothing first, and it is today",
    { start: "2026-12-25", end: "2026-12-26" },
    ["Reserved violet", "$150 due warn"],
    none,
  ],
  ["all paid", { paid: 15000 }, ["Reserved violet", "Paid good"]],
  ["too much", { paid: 16000 }, ["Reserved violet", "Overpaid warn"]],
  [
    "it costs nothing",
    lines(line({ ...chair, rate: 0 }, 1)),
    ["Reserved violet", "Not due quiet"],
  ],
  [
    "nobody marked the hand-over",
    { start: "2026-12-24", end: "2026-12-26", paid: 15000 },
    ["Hand-over not marked warn", "Paid good"],
  ],
  ["it is out", out({ paid: 15000 }), ["Checked out warn", "Paid good"]],
  [
    "it was due yesterday",
    out({ paid: 7500, start: "2026-12-23", end: "2026-12-24" }),
    ["Late return bad", "$75 due warn"],
  ],
  [
    "due at nine, and it is 9:12",
    out({ ...timed("09:00", "09:00"), paid: 15000 }),
    ["Late return bad", "Paid good"],
  ],
  [
    "due at 9:13",
    out({ ...timed("09:00", "09:13"), paid: 15000 }),
    ["Checked out warn", "Paid good"],
  ],
  [
    "a part is back",
    out({ ...lines(line(chair, 30, { still: 4 })), paid: 15000 }),
    ["Partly returned warn", "Paid good"],
  ],
  [
    "and pieces are missing",
    out({
      ...lines(line(chair, 30, { still: 4 })),
      missing: [{ id: 1, name: "White chair", qty: 2, amount: null }],
      paid: 15000,
    }),
    ["Count pending warn", "Paid good"],
  ],
  [
    "a crew's count without a charge",
    {
      status: "Returned",
      missing: [{ id: 2, name: "Bounce house", qty: 1, amount: null }],
      paid: 15000,
    },
    ["Count pending warn", "Paid good"],
  ],
  [
    "the office decided",
    {
      status: "Returned",
      missing: [{ id: 2, name: "Bounce house", qty: 1, amount: 4000 }],
      paid: 15000,
    },
    ["Returned good", "$40 due warn"],
  ],
  [
    "nothing to bring back",
    { status: "Returned", ...lines(line(balloons, 1)), paid: 900 },
    ["Done good", "Paid good"],
  ],
  [
    "filed away",
    { status: "Archived", paid: 15000 },
    ["Archived quiet", "Paid good"],
  ],
  [
    "filed away and never paid",
    { status: "Archived" },
    ["Archived quiet", "$150 due warn"],
  ],
  // Refunds.
  [
    "a refund failed",
    { status: "Returned", payments: failed, paid: 15000 },
    ["Returned good", "Refund failed bad"],
  ],
  [
    "nobody can know whether it did",
    {
      status: "Returned",
      paid: 15000,
      payments: [failed[0]],
      undone: [
        {
          at: 1,
          date: "2026-12-24",
          op: "refund",
          pi: "pi_1",
          amount: 2500,
          unsure: true,
        },
      ],
    },
    ["Returned good", "Refund unclear bad"],
  ],
  [
    "Stripe has not answered",
    { awaiting: { op: "refund", pi: "pi_1", amount: 100 }, paid: 15000 },
    ["Reserved violet", "Waiting for Stripe warn"],
  ],
  [
    "Square has not answered",
    { awaiting: { op: "refund", pi: "sq:M/1", amount: 100 }, paid: 15000 },
    ["Reserved violet", "Waiting for Square warn"],
  ],
  // Square does not let Relay look any more, so only the store can.
  [
    "somebody may have paid",
    doubt(),
    ["Reserved violet", "Payment unclear bad"],
  ],
  [
    "a refund may have failed",
    { status: "Returned", paid: 15000, ...doubt({ about: "refund" }) },
    ["Returned good", "Refund unclear bad"],
  ],
  [
    "a deposit that was released may still be held",
    { status: "Returned", paid: 15000, ...doubt({ about: "hold" }) },
    ["Returned good", "Deposit unclear bad"],
  ],
  [
    "somebody at the store looked",
    {
      paid: 15000,
      undone: [
        ...doubt().undone,
        { at: 0, date: "2026-12-25", op: "settled", pi: "sq:p1", seen: true },
      ],
    },
    ["Reserved violet", "Paid good"],
  ],
  [
    "a gift: nobody asks for it again",
    { paid: 10000, payments: [{ amount: 15000 }, { amount: -5000 }] },
    ["Reserved violet", "Partly refunded quiet"],
  ],
  [
    "it is owed again",
    {
      status: "Returned",
      paid: 10000,
      payments: [{ amount: 15000 }, { amount: -5000, owed: true }],
    },
    ["Returned good", "$50 due warn"],
  ],
  // Canceled.
  ["called off", { status: "Canceled" }, ["Canceled quiet", "Not due quiet"]],
  [
    "a quote request the store turned down",
    { status: "Canceled", declined: { at: "x" } },
    ["Declined quiet", "Not due quiet"],
  ],
  [
    "the money was kept",
    { status: "Canceled", paid: 5000 },
    ["Canceled quiet", "Kept $50 quiet"],
  ],
  [
    "a rain check, on its last day",
    { status: "Canceled", paid: 5000, raincheck: "2026-12-25" },
    ["Canceled quiet", "Rain check $50 quiet"],
  ],
  [
    "it has run out",
    { status: "Canceled", paid: 5000, raincheck: "2026-12-24" },
    ["Canceled quiet", "Kept $50 quiet"],
  ],
  [
    "it was used",
    {
      status: "Canceled",
      raincheck: "2027-12-24",
      payments: [{ amount: 5000 }, { amount: -5000, method: "Moved to #9" }],
    },
    ["Canceled quiet", "Rain check used quiet"],
  ],
  [
    "all went back",
    { status: "Canceled", payments: [{ amount: 5000 }, { amount: -5000 }] },
    ["Canceled quiet", "Refunded quiet"],
  ],
  // The security deposit beside the bill.
  [
    "it is needed today",
    { paid: 15000, deposit: 10000, start: "2026-12-25", end: "2026-12-26" },
    ["Reserved violet", "Deposit due warn"],
  ],
  [
    "the store still has it",
    { status: "Returned", paid: 15000, deposit: 10000, held: true },
    ["Returned good", "Deposit held warn"],
  ],
  [
    "money first",
    { status: "Returned", deposit: 10000, held: true },
    ["Returned good", "$150 due warn"],
  ],
  [
    "Stripe did not let go of it",
    {
      status: "Returned",
      paid: 15000,
      deposit: 10000,
      held: true,
      authorization: "pi_9",
      undone: [{ at: 0, date: "2026-12-24", op: "release", pi: "pi_9" }],
    },
    ["Returned good", "Deposit not released bad"],
  ],
])
  assert.deepEqual(states(o, settings), pills, name);
// Midnight at the store makes a return late, and its rest due.
{
  const back = out({ paid: 15000 }),
    due = { paid: 5000, start: "2026-12-26", end: "2026-12-27" };
  assert.deepEqual(states(back, {}, night)[0], "Checked out warn");
  assert.deepEqual(states(back, {}, night + 60000)[0], "Late return bad");
  assert.deepEqual(states(due, {}, night)[1], "$100 left quiet");
  assert.deepEqual(states(due, {}, night + 60000)[1], "$100 due warn");
}
// What is true besides, and the word where the amount stands beside it.
{
  const d = shop([]),
    late = order(1, {
      ...out({ start: "2026-12-20", end: "2026-12-21" }),
      ...lines(line(chair, 30, { still: 4 })),
    });
  assert.deepEqual(fulfillment(d, late, at).also, [
    "Partly returned",
    "Checked out",
  ]);
  const word = (o) => payment(d, order(1, o), at).word;
  assert.equal(word({ status: "Requested", upfront: 5000 }), "Unpaid");
  assert.equal(word({ paid: 5000 }), "Partly paid");
  assert.equal(word({ paid: 15000 }), "Paid");
  const pay = payment(d, order(1, { status: "Requested", upfront: 5000 }), at);
  assert.deepEqual([pay.due, pay.left], [5000, 15000]);
  assert.deepEqual(
    payment(
      d,
      order(1, { status: "Requested", checkout: { until: at + 1 } }),
      at,
    ).also,
    ["Card page open"],
  );
  // Without a moment it is now.
  assert.deepEqual(
    payment(
      d,
      order(1, {
        status: "Requested",
        checkout: { until: Date.now() + HOUR },
      }),
    ).also,
    ["Card page open"],
  );
  // Other money in its own sign.
  assert.equal(
    payment(shop([], { currency: "GBP" }), order(1, { status: "Out" }), at)
      .text,
    "£150 due",
  );
}
// The card of the security deposit.
for (const [o, text] of [
  [{}, undefined],
  [{ deposit: 10000 }, "Not recorded"],
  [{ deposit: 10000, held: true }, "Held"],
  [{ deposit: 10000, held: true, holding: { amount: 4000 } }, "$40 held"],
  [{ deposit: 10000, held: true, authorization: "pi_1" }, "Held on card"],
  [{ deposit: 10000, checkout: { hold: true } }, "Card page open"],
  [{ deposit: 10000, kept: 2500, status: "Returned" }, "Kept $25"],
  [{ deposit: 10000, status: "Returned" }, "Not held"],
  [{ deposit: 10000, holdLapsed: "2026-12-24" }, "Hold ran out"],
  [
    { deposit: 10000, holdLapsed: "2026-12-24", status: "Returned" },
    "Hold ran out",
  ],
  [{ deposit: 10000, status: "Canceled" }, undefined],
  [{ deposit: 10000, start: "2026-12-25" }, "Deposit due"],
])
  assert.equal(deposit(shop([]), order(1, o), at)?.text, text);

// ---- The next step in a list
const next = (o, kind = "Owner", settings, workspace) => {
  const x = order(1, o),
    d = shop([x], settings, { kind, ...workspace }),
    v = nextAction(d, x, at);
  return [v.words, v.open.title].join(" > ");
};
for (const [o, words, title = "Order #1", kind] of [
  [{ status: "Requested", until: at + HOUR }, "Review request"],
  [{ status: "Requested", checkout: { until: at + HOUR } }, "Open order"],
  [{ status: "Requested", awaiting: { op: "capture" } }, "Open order"],
  [{ status: "Draft" }, "Continue draft", "Edit order"],
  [{ status: "Draft", checkout: { until: at + HOUR } }, "Open order"],
  [{ status: "Draft", authorization: "pi_1" }, "Open order"],
  [
    { status: "Draft", quote: { status: "sent", until: "2027-01-01" } },
    "Open quote",
  ],
  [{ status: "Draft", asked: "2026-12-24T10:00:00Z" }, "Open quote"],
  [{}, "Open order"],
  [out(), "Open order"],
  [
    {
      status: "Returned",
      missing: [{ id: 2, name: "x", qty: 1, amount: null }],
    },
    "Review count",
    "Count back in #1",
  ],
  [
    // The server takes no count while a card page is open.
    {
      status: "Returned",
      missing: [{ id: 2, name: "x", qty: 1, amount: null }],
      checkout: { until: at + HOUR },
    },
    "Open order",
  ],
  [{ status: "Returned" }, "Open balance"],
  [{ status: "Returned", paid: 15000 }, "Open order"],
  [{ status: "Returned", paid: 15000, payments: failed }, "Review refund"],
  [{ status: "Archived" }, "View"],
  [{ status: "Archived", paid: 15000, payments: failed }, "Review refund"],
  [doubt(), "Review payment"],
  [{ status: "Archived", paid: 15000, ...doubt() }, "Review payment"],
  [{ paid: 15000, payments: failed, ...doubt() }, "Review payment"],
  [{ status: "Canceled" }, "View"],
]) {
  assert.equal(next(o), words + " > " + title);
  assert.equal(next(o, "Viewer"), "View > Order #1");
  assert.equal(
    next(o, "Owner", {}, { standing: { over: true } }),
    "View > Order #1",
    "nothing can be saved any more",
  );
}
// A deposit at Stripe is the owner's.
const stuck = {
  status: "Returned",
  paid: 15000,
  deposit: 10000,
  held: true,
  authorization: "pi_9",
  undone: [{ at: 0, date: "2026-12-24", op: "release", pi: "pi_9" }],
};
assert.equal(next(stuck), "Review deposit > Order #1");
assert.equal(next(stuck, "Manager"), "Open order > Order #1");
// One that only waits for its customer to pay is not for the office.
{
  const o = { status: "Requested", until: at + HOUR };
  assert.equal(
    next(o, "Owner", { autoReserve: true }),
    "Open order > Order #1",
  );
  const d = shop([order(1, o)], { autoReserve: true });
  assert.equal(forOffice(d, d.orders[0], at), false);
}

// ---- What the page of an order says of what only the store can find out
for (const [more, question, ...parts] of [
  [
    {},
    "Did Maria pay $120 by card?",
    "On Dec 24, 2026 somebody tried to, and Square did not let Relay look",
    "Look in your Square dashboard.",
    "paste a new key under Connections",
    "record it with “Add payment”",
  ],
  [
    { hold: true },
    "Did Maria allow the hold of $120?",
    "paste a new key under Connections and Relay releases it, so that you can ask for the deposit again",
    "A hold ends by itself after about 7 days.",
  ],
  [
    { about: "refund" },
    "Did the refund of $120 arrive?",
    "The order counts it as given back.",
    "if it failed, give the money back another way",
  ],
  [
    { about: "hold" },
    "The deposit of $120 may still be held on the card of Maria.",
    "It was released here on Dec 24, 2026, and Square did not let Relay in then.",
    "Relay releases it as soon as it can.",
    "paste the new one under Connections",
    "A hold ends by itself after about 7 days.",
  ],
  [
    { took: 11000 },
    "Square took $110, and the card page asked for $120.",
    "Relay did not put it on the order",
    "refund it there",
  ],
]) {
  const [v] = toLook(order(1, doubt(more))),
    [title, text] = inDoubt(v, "Maria", (n) => "$" + n / 100);
  assert.equal(title, question);
  for (const part of parts) assert.ok(text.includes(part), text);
}

// ---- The five steps
const five = (o) =>
  steps(shop([]), order(1, o), at)
    .map((v) => ({ done: "+", now: ">", later: "" })[v.state] + v.text)
    .join(" ");
for (const [o, text] of [
  [
    { status: "Requested" },
    "+Requested >Reserved Checked out Returned Archived",
  ],
  [{ status: "Draft" }, "+Draft >Reserved Checked out Returned Archived"],
  [
    { status: "Draft", quote: { status: "sent", until: "2027-01-01" } },
    "+Quote >Reserved Checked out Returned Archived",
  ],
  [{ upfront: 0 }, "+Requested +Reserved >Checked out Returned Archived"],
  [{}, "+Created +Reserved >Checked out Returned Archived"],
  [out(), "+Created +Reserved +Checked out >Returned Archived"],
  [
    { status: "Returned", ...lines(line(balloons, 1)) },
    "+Created +Reserved +Checked out +Done >Archived",
  ],
  [
    { status: "Archived" },
    "+Created +Reserved +Checked out +Returned +Archived",
  ],
  [{ status: "Canceled" }, "+Created Reserved Checked out Returned Archived"],
])
  assert.equal(five(o), text);

// ---- The card "Next action": what it offers goes through, by the store's own rules
{
  const card = (o, kind, more) => {
    const x = order(1, o),
      d = shop([x, ...(more || [])], {}, { kind: kind || "Owner" });
    return { ...nextStep(d, x, at), d, x };
  };
  let v = card({ status: "Requested", until: at + HOUR });
  assert.equal(v.words, "Confirm reservation");
  assert.equal(
    v.text,
    "Confirm reservation when the details are correct. Payment does not confirm it automatically.",
  );
  assert.deepEqual([v.why, v.edit, v.cancel], ["", true, true]);
  setStatus(
    { ...v.d, today: "2026-12-25", now: "2026-12-25T09:12" },
    v.x,
    v.send.status,
  );
  assert.equal(v.x.status, "Reserved");
  // Looking changed nothing, and it says what is in the way.
  v = card({ status: "Draft" }, "Owner", [
    order(2, { lines: [line(castle, 3)] }),
  ]);
  assert.equal(v.x.status, "Draft");
  assert.equal(v.why, "Insufficient availability: Bounce house.");
  v = card({});
  assert.equal(v.words, "Check out");
  assert.match(v.why, /^Pickup can be marked from Fri, Jan 8, the day before/);
  v = card({ start: "2026-12-26", end: "2026-12-27", delivery: true });
  assert.deepEqual([v.words, v.why], ["Mark delivered", ""]);
  assert.equal(v.open.title, "Mark delivered #1");
  v = card(out({ paid: 5000 }));
  assert.deepEqual(
    [v.words, v.open.title],
    ["Return equipment", "Count back in #1"],
  );
  assert.match(v.text, /\$100 is still to pay\.$/);
  assert.equal(
    card(out(lines(line(chair, 30, { still: 4 })))).words,
    "Count the rest",
  );
  const ends = (o, kind) => {
    const v = card({ status: "Returned", paid: 15000, ...o }, kind);
    return v.words || v.text;
  };
  assert.equal(ends({}), "Archive");
  assert.equal(ends({ paid: 0 }), "Add payment");
  assert.equal(ends({ paid: 16000 }), "Record a refund");
  // What came by card goes back to the card, which only the owner can do. Nobody is told that
  // nothing is left to do.
  {
    const byCard = {
      paid: 16000,
      cardPaid: 16000,
      payments: [{ pi: "pi_7", amount: 16000, remaining: 16000 }],
    };
    const v = card({ status: "Returned", ...byCard });
    assert.deepEqual(
      [v.words, v.open.at, v.text],
      ["Refund to the card", "card", "The customer paid $10 too much."],
    );
    assert.equal(
      ends(byCard, "Manager"),
      "The customer paid $10 too much. The owner can refund it to the card.",
    );
    // It begins with that sum, or with what failed before.
    assert.deepEqual(
      [byCard, { paid: 15000, payments: failed }, { ...byCard, paid: 15000 }]
        .map((o) => toCard(order(1, o)))
        .map((v) => [v.pi, v.start, v.max]),
      [
        ["pi_7", 1000, 16000],
        ["pi_1", 2500, 12500],
        ["pi_7", 16000, 16000],
      ],
    );
  }
  // A card let go of the deposit by itself: that is still to decide.
  {
    const ran = { deposit: 10000, holdLapsed: "2026-12-24" };
    assert.equal(
      card({ status: "Returned", paid: 15000, ...ran }).text,
      "The card let go of the security deposit on Dec 24. Take it again if you still need it, or file this order away.",
    );
    assert.match(card(out({ paid: 15000, ...ran })).text, /on Dec 24\.$/);
  }
  // All that is left at the hand-over, also where the store asks for it on another day.
  assert.match(
    card({ paid: 5000, start: "2026-12-26", end: "2026-12-27" }).text,
    /\$100 is still to pay\.$/,
  );
  assert.match(card({ paid: 5000 }).text, /\$100 is still to pay\.$/);
  // A plan that ended says so. It is nobody's role that is in the way.
  {
    const x = order(1),
      over = { over: true, title: "Your plan ended", text: "Choose one." };
    assert.deepEqual(
      [nextStep(shop([x], {}, { standing: over }), x, at)].map((v) => [
        v.words,
        v.text,
      ]),
      [["", "Your plan ended. Choose one."]],
    );
  }
  assert.equal(ends({ payments: failed }), "Review refund");
  assert.equal(ends({ payments: failed, ...doubt() }), "Review payment");
  assert.equal(ends({ deposit: 100, held: true }), "Release deposit");
  assert.match(ends({ deposit: 100, held: true }, "Clerk"), /^The owner or a/);
  assert.equal(
    ends({ missing: [{ id: 2, name: "x", qty: 1, amount: null }] }),
    "Set the charge",
  );
  assert.equal(card({ status: "Canceled", paid: 5000 }).text, "Kept $50");
  assert.equal(card({ status: "Archived" }).words, "Restore");
  assert.equal(card({}, "Viewer").words, "");
  assert.equal(card({ awaiting: { op: "refund", amount: 1 } }).words, "");
  assert.equal(
    refusal(v.d, order(1, { status: "Canceled" }), "Reserved", at),
    "This transition is unavailable.",
  );
}
// The note on top, with the hour the request really runs out at the store.
{
  const x = order(1, { status: "Requested", until: at + 30 * HOUR }),
    d = shop([x]);
  assert.deepEqual(notice(d, x, at), {
    kind: "warn",
    icon: "Clock",
    title: "Requested · not yet reserved",
    text: "Held until Sat, Dec 26, 3:12 PM. Recording payment alone does not confirm this booking.",
    pill: "Confirm or decline",
  });
  assert.equal(notice(d, order(2), at), null);
  assert.match(
    notice(d, order(2, out({ end: "2026-12-23", start: "2026-12-22" })), at)
      .text,
    /^Still out, 2 days late\./,
  );
}

// ---- What only the store can find out, as Square no longer lets Relay look
{
  const look = (more) => ({
      undone: [
        { at: 0, date: "2026-12-24", op: "look", about: "page", ...more },
      ],
    }),
    d = shop([
      order(5, look({ pi: "sq:a", amount: 12000 })),
      order(4, look({ pi: "sq:a", amount: 12000, hold: true })),
      order(3, look({ pi: "sq:a", amount: 12000, took: 9050 })),
      order(2, look({ pi: "sq:M/r", amount: 5000, about: "refund" })),
      order(6, look({ pi: "sq:M/h", amount: 5000, about: "hold" })),
      order(1, {
        undone: [
          ...look({ pi: "sq:a", amount: 12000 }).undone,
          { at: 0, date: "2026-12-24", op: "settled", pi: "sq:a", seen: "x" },
        ],
      }),
    ]),
    told = (rights) =>
      attention(d, at, rights)
        .filter((r) => r.kind === "look")
        .map((r) => [r.title, r.line, r.pill.text, r.words].join(" | "))
        .map(plain);
  assert.deepEqual(told(), [
    "#6 · Card payment needs a look | Maria Delgado · $50 deposit was released on Dec 24 and may still be held | Urgent | Review payment",
    "#5 · Card payment needs a look | Maria Delgado · $120 card payment on Dec 24 may have gone through | Urgent | Review payment",
    "#4 · Card payment needs a look | Maria Delgado · $120 deposit may be on hold since Dec 24 | Urgent | Review payment",
    "#3 · Card payment needs a look | Maria Delgado · $90.50 card payment on Dec 24 is not on the order | Urgent | Review payment",
    "#2 · Card payment needs a look | Maria Delgado · $50 refund may have failed on Dec 24 | Urgent | Review payment",
  ]);
  // Whoever sees no amounts reads none, and only looks.
  for (const line of told({ kind: "Viewer", may: () => false, money: false }))
    assert.ok(!/\$/.test(line) && line.endsWith("| View"), line);
}

// ---- Needs attention
{
  const quote = { status: "Draft", asked: "2026-12-24T10:00:00Z" },
    d = shop(
      [
        order(1042, {
          status: "Requested",
          upfront: 5000,
          until: at + 90 * HOUR,
        }),
        order(1041, { status: "Requested", until: at + 5 * HOUR, c: 2 }),
        order(1040, { status: "Requested", paid: 5000 }),
        order(1038, { status: "Returned", paid: 15000, payments: failed }),
        order(1031, {
          ...out({ start: "2026-12-23", end: "2026-12-24", paid: 15000 }),
          ...timed("10:00", "16:00"),
          c: 3,
        }),
        order(1036, {
          status: "Returned",
          delivery: true,
          crew: { back: "b" },
          paid: 15000,
          counted: "2026-12-24",
          // Its unit is in its name already, and is not said twice.
          missing: [
            { id: 1, name: "White chair", unit: "chair", qty: 2, amount: null },
          ],
        }),
        order(1039, {
          start: "2026-12-25",
          end: "2026-12-26",
          paid: 3000,
          c: 3,
        }),
        order(1030, {
          status: "Returned",
          start: "2026-12-20",
          end: "2026-12-21",
        }),
        order(1029, { ...stuck }),
        order(1028, { ...quote }),
        order(1027, { ...quote, quote: { status: "accepted" } }),
        order(1026, { start: "2026-12-24", end: "2026-12-26" }),
        order(1025, {
          start: "2027-02-01",
          end: "2027-02-02",
          lines: [line(castle, 9)],
        }),
        order(1024, { status: "Archived" }),
        // Paid, over, and nothing left to do.
        order(1023, { status: "Returned", paid: 15000 }),
      ],
      {},
      { connections: { trouble: ["Texts"] }, priceless: "Look at it." },
    );
  d.expiring = [{ order: 1025, expires: "2027-01-05" }];
  const rows = attention(d, at),
    told = (list) =>
      list.map((r) =>
        [plain(r.title), plain(r.line), r.pill.text, r.words].join(" | "),
      );
  assert.deepEqual(
    told(rows),
    [
      "Texts need attention | Connections says what is wrong and what to do | Urgent | Open Connections",
      "Customers get no delivery price | Look at it. | Urgent | Open Settings",
      "#1038 · Refund needs review | Maria Delgado · $25 card refund failed on Dec 24 | Urgent | Review refund",
      "#1029 · Deposit needs review | Maria Delgado · $100 deposit was not released on Dec 24 | Urgent | Review deposit",
      "#1031 · Late return | Oliver Chen · Due yesterday, 4 PM | Overdue | Open order",
      "#1027 · Quote accepted | Maria Delgado · Jan 9–10 · not reserved yet | Not reserved | Open quote",
      "#1025 · Short of stock | Maria Delgado · Feb 1–2 · needs 9 × Bounce house, 3 left | Short | Open order",
      "#1040 · Booking request | Maria Delgado · Jan 9–10 · paid $50 | Requested | Review request",
      "#1041 · Booking request | José Chen · Jan 9–10 · $150 due · runs out 2:12 PM | Ends today | Review request",
      "#1042 · Booking request | Maria Delgado · Jan 9–10 · $50 deposit due | Requested | Review request",
      "#1028 · Quote request | Maria Delgado · Jan 9–10 | Requested | Open quote",
      "#1036 · Count needs a decision | 2 × White chair missing or broken · Blue van collected | Review | Review count",
      "#1026 · Hand-over not marked | Maria Delgado · Pickup was yesterday | Not marked | Open order",
      "#1039 · Balance due | Oliver Chen · $120 due today | Unpaid | Open balance",
      "#1030 · Balance due | Maria Delgado · $150 due since Dec 20 | Unpaid | Open balance",
      "#1025 · Certificate runs out | Maria Delgado · Jan 5, before the rental ends | Add a new one | Open order",
    ].map((v) => v),
  );
  assert.equal(urgent(rows), 8);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
  // Every icon is one that there is, also those of the page of an order.
  const code = readFileSync(new URL("app/states.js", import.meta.url), "utf8"),
    named = [
      ...code.matchAll(/icon: (?:o\.\w+ \? "(\w+)" : )?"(\w+)"/g),
    ].flatMap((m) => m.slice(1).filter(Boolean));
  assert.ok(named.length > 9);
  for (const name of [...named, ...rows.map((r) => r.icon)])
    assert.ok(icons[name], name);
  // Those of what happened to an order and of the parts that fold as well. No page looks an icon
  // up among all there are: then all of them would be in the script of the store page.
  const app = new URL("app/", import.meta.url),
    read = (name) => readFileSync(new URL(name, app), "utf8");
  for (const [, name] of read("happened.js").matchAll(/"([A-Z]\w+)"/g))
    assert.ok(!all[name] || name === "View" || icons[name], name);
  for (const file of readdirSync(app).filter((f) => f.endsWith(".jsx"))) {
    const text = read(file);
    for (const [, name] of text.matchAll(/ icon="(\w+)"/g))
      assert.ok(icons[name], file + " " + name);
    assert.ok(!/\bI\[/.test(text), file + " takes an icon by a name");
  }
  // What each opens.
  assert.deepEqual(
    rows.map((r) => r.open.tab || r.o.id),
    [
      "Connections",
      "Settings",
      1038,
      1029,
      1031,
      1027,
      1025,
      1040,
      1041,
      1042,
      1028,
      1036,
      1026,
      1039,
      1030,
      1025,
    ],
  );
  // Somebody who can only look, somebody without the money at Stripe, and a crew.
  assert.ok(
    attention(
      { ...d, workspace: { ...d.workspace, kind: "Viewer" } },
      at,
    ).every((r) => r.open.tab || (r.words === "View" && !r.open.at)),
  );
  assert.equal(
    attention(d, at, as(d, "Manager")).find((r) => r.kind === "deposit").words,
    "Open order",
  );
  assert.deepEqual(attention(d, at, as(d, "Crew")), []);
  assert.deepEqual(attention(d, at, rightsOf({})), []);
  // Nobody reads an amount who may not see one.
  assert.doesNotMatch(
    told(attention(d, at, { ...rightsOf(d), money: false })).join(),
    /\$\d|Balance/,
  );

  // ---- The figures
  const seen = (list) =>
    list.map((f) => [f.label, f.value, f.line].join(" | "));
  assert.deepEqual(seen(figures(d, at)), [
    "Needs attention | 16 | 8 urgent",
    "Deliveries today | 0 | 1 pickup",
    "Returns today | 1 | 1 past due",
    // 1039, 1030, 1026, 1025 and 1024: firm, and not requests, drafts or what was called off.
    "Outstanding balance | $1,920 | Across 5 bookings",
  ]);
  assert.deepEqual(
    seen(figures(d, at, as(d, "Crew"), [])).at(-1),
    "Checked out | 1 | Equipment with customers",
  );
  assert.deepEqual(seen(orderFigures(d, at)), [
    "Requested | 3 | Waiting for office",
    "Reserved | 3 | Firm bookings",
    "Checked out | 1 | Equipment with customers",
    "Returned | 5 | Pending settlement or archive",
  ]);
  assert.deepEqual(
    orderViews(d, at).map((v) => v.label + " " + v.count),
    [
      "All orders 15",
      "Needs attention 13",
      "Today 2",
      "Archived 1",
      "Pickups today 1",
      "Returns today 1",
      "Not paid 5",
    ],
  );
  // Each figure opens a list with as many orders as it says, or the card on the same page.
  for (const f of figures(d, at).filter((f) => f.open.view))
    assert.equal(
      f.key === "owed" ? f.line.match(/\d+/)[0] : f.value,
      String(orderViews(d, at).find((v) => v.key === f.open.view).count),
      f.label,
    );
  assert.deepEqual(figures(d, at)[0].open, { card: "attention" });
  // What the chips count is what the rows are about.
  const waits = orderViews(d, at)[1];
  assert.deepEqual(
    d.orders.filter((o) => !waits.has(o)).map((o) => o.id),
    [1024, 1023],
  );
}
// A quiet store, one that delivers everything, and one that never does.
{
  const said = (...v) =>
    figures(shop(...v), at).map(
      (f) => f.label + ": " + f.value + ", " + f.line,
    );
  assert.deepEqual(said([]), [
    "Needs attention: 0, Nothing is waiting",
    "Deliveries today: 0, Nothing goes out",
    "Returns today: 0, Nothing comes back",
    "Outstanding balance: $0, Everything is paid",
  ]);
  const today = { start: "2026-12-25", end: "2026-12-26", paid: 15000 },
    ends = { start: "2026-12-24", end: "2026-12-25", paid: 15000 },
    list = [
      order(1, { ...today, delivery: true }),
      order(2, { ...today, delivery: true, status: "Out" }),
      order(3, { ...today }),
      order(4, { ...ends, status: "Out" }),
      order(5, { ...ends, status: "Returned" }),
      // Out and back on one day.
      order(6, { ...today, end: today.start, status: "Reserved" }),
      order(7, { ...today, lines: [line(balloons, 1)], end: today.start }),
    ];
  assert.deepEqual(said(list).slice(1, 3), [
    "Deliveries today: 2, 1 of 2 completed · 3 pickups",
    "Returns today: 3, 1 of 3 completed",
  ]);
  // Filed away on the same day, both still count: they were done today.
  assert.deepEqual(
    said([
      ...list,
      order(8, { ...today, delivery: true, status: "Archived" }),
      order(9, { ...ends, status: "Archived" }),
    ]).slice(1, 3),
    [
      "Deliveries today: 3, 2 of 3 completed · 3 pickups",
      "Returns today: 4, 2 of 4 completed",
    ],
  );
  // With one that is late as well, how many are back already is still said.
  assert.equal(
    said([
      ...list,
      order(8, {
        ...ends,
        start: "2026-12-22",
        end: "2026-12-23",
        status: "Out",
      }),
    ])[2],
    "Returns today: 4, 1 past due · 1 completed",
  );
  assert.match(said([], { deliveryOnly: true })[2], /^Collections today/);
  assert.deepEqual(
    said(list.slice(2), {
      delivery: false,
      words: { person: "guest", people: "guests" },
    })[1],
    "Pickups today: 3, 0 of 3 completed",
  );
}

// ---- The greeting, by the store's own clock
for (const [utc, day, title] of [
  ["2026-12-25T14:12:00Z", "Friday, December 25", "Good morning, Jamie."],
  ["2026-12-25T17:00:00Z", "Friday, December 25", "Good afternoon, Jamie."],
  ["2026-12-25T21:59:00Z", "Friday, December 25", "Good afternoon, Jamie."],
  ["2026-12-25T22:00:00Z", "Friday, December 25", "Good evening, Jamie."],
  ["2026-12-26T04:59:00Z", "Friday, December 25", "Good evening, Jamie."],
  ["2026-12-26T09:00:00Z", "Saturday, December 26", "Good morning, Jamie."],
]) {
  const v = greeting(shop([]), Date.parse(utc), "Jamie Davis");
  assert.deepEqual([v.day, v.title], [day, title]);
}
assert.equal(greeting(shop([]), at).title, "Good morning.");

// ---- Today's stops, with two crews
{
  const drive = (id, more, from, to) =>
      order(id, { delivery: true, paid: 15000, ...timed(from, to), ...more }),
    goes = { start: "2026-12-25", end: "2026-12-27" },
    ends = { start: "2026-12-24", end: "2026-12-25", status: "Out" },
    d = shop([
      drive(1, { ...ends, crew: { back: "g" }, c: 2 }, "10:00", "15:30"),
      drive(2, { ...goes, crew: { out: "g" }, c: 3 }, "13:00", "13:00"),
      drive(3, { ...ends, crew: { back: "b" } }, "10:00", "11:30"),
      drive(
        4,
        { ...goes, status: "Out", crew: { out: "b" } },
        "09:00",
        "09:00",
      ),
      drive(
        5,
        { ...ends, end: "2026-12-23", start: "2026-12-22" },
        "09:00",
        "09:00",
      ),
      drive(6, { ...goes, status: "Requested", timed: false }),
      order(7, { ...goes, ...timed("10:00", "12:00") }),
      order(8, { ...ends, ...timed("10:00", "14:00") }),
      order(9, { ...ends, timed: false }),
    ]),
    { line: head, rows } = todaysStops(d, at);
  assert.equal(head, "Friday · Local store time · 2 crews");
  assert.deepEqual([rows[3].time, rows[3].clock], ["13:00", "1:00 PM"]);
  assert.deepEqual(
    rows.map((r) => [r.title, r.line, r.pill.text, r.pill.kind].join(" | ")),
    [
      "Late · No crew yet | Collect · Maria Delgado | Late return | bad",
      "09:00 · Blue van | Drop-off · Maria Delgado | Delivered | good",
      "11:30 · Blue van | Collect · Maria Delgado | Next | warn",
      "13:00 · Green van | Drop-off · Oliver Chen | Reserved | violet",
      "15:30 · Green van | Collect · José Chen | Upcoming | quiet",
      "Any time · No crew yet | Drop-off · Maria Delgado | Requested | warn",
    ],
  );
  assert.deepEqual(
    toDoToday(d, at).map((r) =>
      [r.time, "#" + r.id, r.name, r.action, r.pill.text, r.delivery].join(
        " | ",
      ),
    ),
    [
      "Dec 23 | #5 | Maria Delgado | Count and collect | Late return | true",
      "10:00 AM | #7 | Maria Delgado | Check out | Reserved | false",
      "11:30 AM | #3 | Maria Delgado | Count and collect | Checked out | true",
      "1:00 PM | #2 | Oliver Chen | Mark delivered | Reserved | true",
      "2:00 PM | #8 | Maria Delgado | Return equipment | Checked out | false",
      "3:30 PM | #1 | José Chen | Count and collect | Checked out | true",
      "Any time | #9 | Maria Delgado | Return equipment | Checked out | false",
    ],
  );
  // The card has room for four: what is late, what no crew has and what comes next.
  assert.deepEqual(
    firstStops(rows, 4).map((r) => r.id),
    [5, 3, 2, 6],
  );
  assert.equal(firstStops(rows, 9).length, rows.length);
  // At midnight there everything of that day is late, and nothing goes out any more.
  assert.ok(
    todaysStops(d, night + 60000).rows.every(
      (r) =>
        r.pill.kind === "bad" ||
        r.pill.text === "Hand-over not marked" ||
        r.done,
    ),
  );
  assert.equal(under(d, d.orders[0], at), "1 item · Green van");
  assert.equal(under(d, d.orders[6], at), "1 item · Pickup");
  assert.equal(under(d, order(1, { status: "Draft" }), at), "1 item · Draft");
  const own = shop(d.orders, {
    words: {
      things: "decor",
      person: "client",
      people: "clients",
      thing: "piece",
    },
  });
  assert.equal(toDoToday(own, at)[4].action, "Return decor");
  assert.equal(under(own, d.orders[6], at), "1 piece · Pickup");
  // Without crews the number says which one it is.
  assert.equal(
    todaysStops(shop(d.orders, { crews: [] }), at).rows[1].title,
    "09:00 · #4",
  );
}

// ---- The search in the head
{
  const d = shop([
      order(451, { c: 2 }),
      order(145, { status: "Returned" }),
      order(45, { c: 3, delivery: true, address: "4 Elm St, London" }),
      order(46, { start: "2026-12-01", status: "Archived", c: 3 }),
    ]),
    says = (q, rights) =>
      find(d, q, rights, at).groups.map(
        (g) => g.label + ": " + g.rows.map((r) => r.title).join(", "),
      );
  for (const [q, found] of [
    ["", []],
    ["   ", []],
    ["#45", ["Orders: #45 · Oliver Chen"]],
    ["45", ["Orders: #45 · Oliver Chen, #451 · José Chen"]],
    ["jose", ["Orders: #451 · José Chen", "Customers: José Chen"]],
    [
      "chen",
      [
        // What still goes on stands before what is over.
        "Orders: #451 · José Chen, #45 · Oliver Chen, #46 · Oliver Chen",
        "Customers: José Chen, Oliver Chen",
      ],
    ],
    [
      "maria@example.com",
      ["Orders: #145 · Maria Delgado", "Customers: Maria Delgado"],
    ],
    [
      "404 555 0142",
      ["Orders: #145 · Maria Delgado", "Customers: Maria Delgado"],
    ],
    ["bounce", ["Inventory: Bounce house"]],
    ["bh-7", ["Inventory: Bounce house"]],
    ["elm st", ["Orders: #45 · Oliver Chen"]],
    ["zzz", []],
  ])
    assert.deepEqual(says(q), found, q);
  assert.equal(find(d, "zzz", undefined, at).none, true);
  // "All … orders" says how many the list has that it opens, which also looks at streets.
  {
    const street = shop([
      ...d.orders,
      order(9, { delivery: true, address: "45 Chen Rd" }),
    ]);
    for (const q of ["45", "chen", "oliver chen"]) {
      const [g] = find(street, q, undefined, at).groups;
      assert.equal(g.count, searchOrders(street, street.orders, q).length, q);
    }
  }
  const [first] = find(d, "45", undefined, at).groups[0].rows;
  assert.equal(first.line, "Jan 9–10 · Delivery");
  assert.deepEqual(
    [first.pill.text, first.open.title],
    ["Reserved", "Order #45"],
  );
  assert.deepEqual(find(d, "jose", undefined, at).groups[1].rows[0].open, {
    person: 2,
  });
  // A crew finds its jobs, and neither the list of customers nor the stock.
  assert.deepEqual(says("chen", as(d, "Crew")).length, 1);
  assert.deepEqual(says("bounce", as(d, "Crew")).length, 1);
  assert.doesNotMatch(
    JSON.stringify(
      find(d, "chen", as(d, "Crew"), at).groups[0].rows.map(({ o, ...r }) => r),
    ),
    /@|\$/,
  );
}

// ---- 5,000 orders: each in less than the blink of an eye
{
  const day = (n) =>
      new Date(Date.UTC(2026, 11, 25 + n)).toISOString().slice(0, 10),
    kinds = ["Returned", "Archived", "Archived", "Archived", "Canceled"],
    make = () => {
      const d = shop(
        Array.from({ length: 5000 }, (_, i) => {
          const n = i < 400 ? (i % 60) - 2 : -3 - (i % 700),
            status =
              i < 400
                ? n < 0
                  ? "Out"
                  : i % 9
                    ? "Reserved"
                    : "Requested"
                : kinds[i % 5];
          return order(i + 1, {
            c: i + 1,
            start: day(n),
            end: day(n + 1),
            status,
            delivery: i % 2 > 0,
            crew: { out: i % 4 ? "b" : "g" },
            paid: i % 7 ? 15000 : 5000,
            lines: [line(chair, 2), line(castle, 1)],
            ...(i % 500 === 499 && { payments: failed, paid: 15000 }),
          });
        }),
      );
      d.products = [
        { ...chair, stock: 5000 },
        { ...castle, stock: 900 },
      ];
      d.people = d.orders.map((o) => ({
        id: o.id,
        name: ["Ann Oak", "José Muñoz", "Derek Nolan"][o.id % 3] + " " + o.id,
        email: `p${o.id}@example.com`,
        phone: "(231) 555-" + String(o.id).padStart(4, "0"),
      }));
      return d;
    },
    took = (name, fn, most = 50) => {
      // The best of five, and the time this program worked: others run on the same computer.
      const ms = Math.min(
        ...[1, 2, 3, 4, 5].map(() => {
          const d = make(),
            began = process.cpuUsage();
          fn(d);
          const { user, system } = process.cpuUsage(began);
          return (user + system) / 1000;
        }),
      );
      if (process.argv[2]) console.log(name, ms.toFixed(1) + " ms");
      assert.ok(ms < most, `${name} took ${Math.round(ms)} ms`);
    };
  make();
  // The page works out what is short once (shortages) and hands it on.
  took("attention", (d) => attention(d, at, undefined, { short: [] }));
  took("the figures", (d) => figures(d, at, undefined, []));
  took("the list", (d) => orderViews(d, at, undefined, []));
  took("stops and to do", (d) => [todaysStops(d, at), toDoToday(d, at)]);
  took("a name", (d) => find(d, "jose", undefined, at));
  took("every pill and button", (d) =>
    d.orders.map((o) => [
      fulfillment(d, o, at),
      payment(d, o, at),
      nextAction(d, o, at),
      total(o),
    ]),
  );
  took("one card", (d) => nextStep(d, d.orders[5], at));
}
console.log("office: all assertions passed");
