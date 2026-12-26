// The three steps of the checkout (app/steps.js) and the money and "Request received" they lead
// to (app/sums.js): what each step holds and says, what is still wrong in it, which step a
// refusal of the server belongs to, and that every sum is the server's own to the cent.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STEPS,
  check,
  checkAll,
  faultAt,
  handover,
  openStep,
  otherWay,
  promise,
  stepAfter,
  stepBefore,
  stepIn,
  stepsOf,
  stepUrl,
  toKeep,
} from "./app/steps.js";
import {
  holdText,
  listAmount,
  momentAt,
  percentOf,
  priceOf,
  quoteSums,
  reach,
  received,
  sentOf,
  sums,
  whenOf,
} from "./app/sums.js";
import { date, dueNow, terms, total } from "./app/lib.js";
import { deliveryQuote } from "./app/areas.js";
import { priceOrder } from "./app/ops.js";
import {
  answerLines,
  answerRows,
  cleanQuestions,
  readAnswers,
} from "./app/questions.js";

const NOW = "2027-01-02T09:00",
  day = (n) => date(n, "2027-01-02"),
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
    settings: {
      name: "Sunny Rentals",
      email: "hello@example.com",
      open: true,
      minimum: 1,
      lead: 0,
      delivery: true,
      deliveryFee: 1500,
      quotes: "Off",
      accounts: "Optional",
      tax: 0,
      ...settings,
    },
    zone: "America/New_York",
    country: "US",
    products: [
      item(1, { name: "Bounce house", rate: 15000, deposit: 10000 }),
      item(2, { name: "White chair", rate: 500, stock: 40 }),
    ],
    orders: [],
    people: [],
    blocks: [],
    coupons: [],
    groups: [],
    rules: [],
    requests: { hours: 24, cards: false, sign: false },
    ...more,
  }),
  lined = (d, ...list) =>
    list.flatMap(([id, qty]) => {
      const p = d.products.find((p) => p.id === id);
      return p ? [{ id, qty, name: p.name, ...terms(p) }] : [];
    }),
  cart = (d, more = {}) => ({
    lines: lined(d, [1, 1], [2, 10]),
    start: day(7),
    end: day(8),
    timed: true,
    fromTime: "10:00",
    toTime: "16:00",
    delivery: false,
    email: "pat@example.com",
    ...more,
  }),
  form = { name: "Pat Rivera", phone: "404 555 0101", address: "1 Bay St" },
  faults = (step, d, c, f = form, more) =>
    check(step, d, c, f, { now: NOW, ...more }).map((v) => [v.field, v.text]);

// ---------------------------------------------------------------- Addresses
const at =
  "https://sunny.example/store?store=sunny&view=rentals&category=A&item=3";
assert.equal(stepUrl(at, "review"), "/store?store=sunny&view=cart");
assert.equal(stepUrl(at, "confirm"), "/store?store=sunny&view=confirm");
assert.equal(stepUrl(at, "received"), "/store?store=sunny&view=received");
assert.equal(stepUrl(at, ""), "/store?store=sunny");
for (const step of [...STEPS, "received"])
  assert.equal(stepIn(new URL(stepUrl(at, step), at).search), step);
assert.equal(stepIn("?view=menu"), "");
assert.equal(stepIn("?view=toString"), "");
assert.deepEqual(STEPS.map(stepBefore), ["", "review", "details"]);
assert.deepEqual(STEPS.map(stepAfter), ["details", "confirm", ""]);

let d = store(),
  c = cart(d);
const open = (wanted, d, c, f = form, more) =>
  openStep(d, c, f, wanted, { now: NOW, ...more });
for (const step of STEPS) {
  assert.equal(open(step, d, c), step);
  // An empty cart has only its first step, which says so.
  assert.equal(open(step, d, { ...c, lines: [] }), "review");
}
// After a reload the first step that lacks something is shown.
assert.equal(open("confirm", d, c, {}), "details");
assert.equal(open("confirm", d, { ...c, start: day(-3) }), "review");
assert.equal(open("details", d, c, {}), "details");
// A price that is on its way sends nobody back.
const far = store({ miles: { unit: "mi", base: 1000, each: 200, free: 5 } }),
  away = cart(far, { delivery: true, zip: "30303" });
assert.equal(open("confirm", far, away), "confirm");
assert.equal(open("received", d, c), "");
assert.equal(open("received", d, c, form, { receipt: { id: 1 } }), "received");
assert.equal(open("menu", d, c), "");
// A tick is never kept.
assert.deepEqual(
  toKeep({ ...form, note: "Gate", accepted: true, offers: true, texts: true }),
  { ...form, note: "Gate" },
);
assert.ok(Object.values(toKeep()).every((v) => v === undefined));

// ---------------------------------------------------------------- What is wrong in a step
for (const step of ["review", "details", "confirm"])
  assert.deepEqual(faults(step, d, c), []);
assert.deepEqual(faults("review", d, { ...c, lines: [] }), [
  ["items", "Your cart is empty."],
]);
assert.deepEqual(
  faults("review", store({ clock: true }), { ...c, timed: false }),
  [["times", "Choose the start and end times of your rental."]],
);
assert.deepEqual(faults("review", d, { ...c, end: day(6) }).length > 0, true);
assert.equal(
  faults("review", store({ lead: 10 }), c)[0][1],
  "The first day you can book is Tue, Jan 12.",
);
const few = { ...c, lines: lined(d, [1, 11], [2, 1]) };
assert.deepEqual(check("review", d, few, form, { now: NOW }), [
  {
    step: "review",
    field: "items",
    item: 1,
    text: "Bounce house is unavailable. Change dates or quantity.",
  },
]);
// A quote can ask for more than there is.
assert.deepEqual(
  faults("review", store({ quotes: "Beside" }), { ...few, quote: true }),
  [],
);
assert.deepEqual(
  faults("review", d, { ...c, lines: [{ ...c.lines[0], id: 77 }] }),
  [["items", "Item unavailable."]],
);
{
  // An item that is only delivered, in a store that stopped delivering.
  const d = store(
    { delivery: false },
    { products: [item(1, { name: "Tent", deliveryOnly: true })] },
  );
  assert.deepEqual(faults("review", d, cart(d, { lines: lined(d, [1, 1]) })), [
    ["items", "Tent is delivery only, and this store does not deliver now."],
  ]);
}
{
  // A full day takes no booking, and a quote can still be asked for it.
  const d = store({ quotes: "Beside" });
  d.limit = { full: [day(7)], busy: {}, closed: [], counts: "Bookings" };
  assert.match(faults("review", d, c)[0][1], /fully booked/);
  assert.deepEqual(faults("review", d, { ...c, quote: true }), []);
}
assert.deepEqual(faults("review", d, { ...c, code: "spring" }), [
  ["coupon", "Apply your code, or take it out."],
]);
const applied = { ...c, code: "spring", tried: "SPRING" };
assert.deepEqual(
  faults("review", d, { ...applied, refused: "Coupon not active." }),
  [["coupon", "Coupon not active."]],
);
assert.deepEqual(
  faults("review", d, { ...applied, applied: "SPRING", discount: 100 }),
  [],
);
assert.deepEqual(
  check("review", d, applied, form, { now: NOW, checking: true }),
  [{ step: "review", field: "coupon", text: "Checking the code…", wait: true }],
);

assert.deepEqual(faults("details", d, { ...c, email: "" }, {}), [
  ["name", "Enter your name."],
  ["email", "Enter a valid email."],
]);
assert.deepEqual(
  faults("details", store({ requirePhone: true }), c, { name: "P" }),
  [["phone", "Enter your phone number."]],
);
const pat = { id: 3, name: "Pat", email: "p@example.com", phone: "4045550101" };
assert.deepEqual(
  faults(
    "details",
    store({ requirePhone: true, accounts: "Checkout" }, { profile: pat }),
    { ...c, email: "" },
    {},
  ),
  [],
);
assert.deepEqual(faults("details", store({ accounts: "Checkout" }), c, {}), [
  ["account", "Sign in to complete your booking."],
]);
assert.deepEqual(
  faults("details", store({ accounts: "Checkout", quotes: "Instead" }), c, {}),
  [["account", "Sign in to ask for a quote."]],
);
const brought = { ...c, delivery: true };
assert.deepEqual(faults("details", d, brought, { name: "P" }), [
  ["address", "Enter a delivery address."],
]);
assert.deepEqual(faults("details", store({ deliveryOnly: true }), c), [
  ["delivery", "Every booking here is delivered. Enter a delivery address."],
]);
assert.deepEqual(faults("details", store({ delivery: false }), brought), [
  ["delivery", "This store does not deliver."],
]);
const areas = store({
  areas: [{ name: "Decatur", codes: ["30030"], fee: 6000, minimum: 50000 }],
  areasOnly: true,
});
assert.deepEqual(faults("details", areas, { ...brought, zip: "" }), [
  ["zip", "Enter the postal code of the delivery address."],
]);
assert.deepEqual(faults("details", areas, { ...brought, zip: "30303" }), [
  ["zip", "Sorry, we do not deliver to 30303."],
]);
assert.deepEqual(faults("details", areas, { ...brought, zip: "30030" }), [
  ["zip", "Delivery to Decatur starts at $500 of equipment."],
]);
{
  const d = store({
      ...areas.settings,
      areas: [{ name: "Decatur", codes: ["30030"], fee: 6000 }],
    }),
    to = (address) =>
      faults("details", d, { ...brought, zip: "30030" }, { ...form, address });
  assert.deepEqual(to("1 Bay St, Decatur, GA 30030-1234"), []);
  assert.deepEqual(to("1 Bay St, Atlanta, GA 30303"), [
    [
      "zip",
      "The address says 30303 but the postal code is 30030. Correct one of them.",
    ],
  ]);
}
// By distance: still being asked, not to be had, and known. A quote needs no price for it.
assert.deepEqual(check("details", far, away, form, { now: NOW }), [
  {
    step: "details",
    field: "zip",
    text: "Checking the delivery price…",
    wait: true,
  },
]);
assert.deepEqual(faults("details", far, away, form, { failed: true }), []);
assert.deepEqual(faults("details", far, away, form, { far: 9 }), []);
assert.match(faults("details", far, away, form, { far: null })[0][1], /30303/);
{
  const d = store({ ...far.settings, quotes: "Instead" });
  assert.deepEqual(faults("details", d, away, form, { far: null }), []);
}

const QUESTIONS = cleanQuestions(
  [
    {
      ask: "What is the surface?",
      kind: "Choose one",
      options: [
        { label: "Grass" },
        { label: "Concrete", charge: { amount: 1500 } },
      ],
    },
    {
      ask: "Are there stairs?",
      kind: "Yes or no",
      when: "Delivery",
      charge: { amount: 2500 },
    },
    {
      ask: "Chair covers?",
      kind: "Yes or no",
      when: "Items",
      items: [2],
      charge: { amount: 150, each: true },
    },
    { ask: "How many tables?", kind: "Number", charge: { amount: 500 } },
    { ask: "A photo of the place", kind: "Photo", required: true },
    { ask: "Your colors?", kind: "Short text" },
  ],
  d.products,
);
const [surface, stairs, covers, tables, photo] = QUESTIONS.map((q) => q.id),
  file = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  concrete = QUESTIONS[0].options[1].id,
  answers = {
    [surface]: concrete,
    [covers]: "Yes",
    [tables]: "3",
    [photo]: { ids: [file(1)] },
  };
const asks = store({ questions: QUESTIONS });
assert.deepEqual(faults("details", asks, c), [
  ["question", "Answer “What is the surface?”"],
  ["question", "Answer “Chair covers?”"],
  ["question", "Answer “How many tables?”"],
  ["question", "Add a photo for “A photo of the place”."],
]);
assert.deepEqual(
  check("details", asks, c, form, { now: NOW }).map((v) => v.question),
  [surface, covers, tables, photo],
);
assert.deepEqual(faults("details", asks, { ...c, answers }), []);
assert.deepEqual(
  faults("details", asks, {
    ...brought,
    answers: { ...answers, [tables]: "x" },
  }),
  [
    ["question", "Answer “Are there stairs?”"],
    ["question", "Enter a whole number for “How many tables?”."],
  ],
);
{
  // Whatever the server would refuse in the answers, the step has said before.
  const photos = cleanQuestions(
      [1, 2, 3, 4].map((n) => ({ ask: "Photo " + n, kind: "Photo" })),
      [],
    ),
    many = Object.fromEntries(
      photos.map((q, i) => [
        q.id,
        { ids: [0, 1, 2].map((n) => file(i * 3 + n)) },
      ]),
    ),
    s = { questions: photos };
  assert.throws(
    () => readAnswers(s, c, answerRows(many), { need: true }),
    (e) => e.more.at === "question" && e.more.q === photos[3].id,
  );
  assert.deepEqual(faults("details", store(s), { ...c, answers: many }), [
    ["question", "A booking can have 10 photos. Remove some."],
  ]);
}

const strict = store({ terms: "Keep it clean." }, { texts: { label: "x" } });
assert.deepEqual(faults("confirm", strict, c), [
  ["accepted", "Accept the rental terms."],
]);
assert.deepEqual(faults("confirm", strict, c, { ...form, accepted: true }), []);
assert.deepEqual(
  faults("confirm", store({ terms: "x", quotes: "Instead" }), c),
  [],
);
const ticked = { ...form, accepted: true, texts: true };
assert.deepEqual(faults("confirm", strict, c, ticked), []);
assert.deepEqual(faults("confirm", strict, c, { ...ticked, phone: "12" }), [
  ["texts", "Check your phone number, or untick texts."],
]);
assert.match(
  faults("confirm", strict, c, { ...ticked, phone: "+44 20 7946 0958" })[0][1],
  /numbers of our own country/,
);
assert.deepEqual(
  checkAll(strict, { ...c, code: "x" }, {}, { now: NOW }).map((v) => v.step),
  ["review", "details", "confirm"],
);

// ---------------------------------------------------------------- What the server says no to
const where = (answer) => {
  const v = faultAt({ error: "Why.", ...answer }, asks, brought);
  assert.equal(v.text, "Why.");
  return [v.step, v.field, v.reload, v.again];
};
for (const [answer, ...said] of [
  [{ at: "items" }, "review", "items", true, false],
  [{ at: "dates" }, "review", "dates", true, false],
  [{ at: "times" }, "review", "times", true, false],
  [{ coupon: true }, "review", "coupon", false, false],
  [{ at: "coupon" }, "review", "coupon", false, false],
  // Their sign-in ended, which the page does not know before it loads again.
  [{ at: "account" }, "details", "account", true, false],
  [{ at: "name" }, "details", "name", false, false],
  [{ at: "email" }, "details", "email", false, false],
  [{ at: "phone" }, "details", "phone", true, false],
  [{ at: "delivery", deliver: true }, "details", "delivery", true, false],
  [{ at: "items", deliver: true }, "review", "items", true, false],
  [{ at: "address" }, "details", "address", true, false],
  [{ at: "zip" }, "details", "zip", false, false],
  [{ at: "accepted" }, "confirm", "accepted", true, false],
  [{ at: "texts" }, "confirm", "texts", false, false],
  [{ at: "quote" }, "confirm", "quote", true, false],
  [{ at: "price", distance: 12 }, "confirm", "price", false, true],
  [{ at: "price" }, "confirm", "price", true, true],
  [{ at: "price", price: { discount: 1 } }, "confirm", "price", true, true],
  // Offline, too many requests, a robot, a server that fell over: about no step.
  [{}, "", "", false, false],
  [{ closed: { name: "x" } }, "", "", false, false],
  [{ at: "constructor" }, "", "", false, false],
])
  assert.deepEqual(where(answer), said, JSON.stringify(answer));
assert.equal(faultAt({ at: "question", q: tables }, asks, c).question, tables);
assert.equal(faultAt({ at: "question", q: tables }, asks, c).reload, true);
// A photo that is gone is said with its question, and loading does not bring it back.
const lost = faultAt({ at: "question", ask: "A photo of the place" }, asks, c);
assert.deepEqual([lost.question, lost.reload], [photo, false]);
// One that is not asked for this cart has no field to go to.
assert.equal(
  faultAt({ at: "question", q: stairs }, asks, c).question,
  undefined,
);
// Every field the server names is one the steps know, and every one of theirs has a step.
{
  const named = ["app/api/route.js", "app/questions.js", "app/ops.js"]
    .concat(["server/texts.mjs", "server/media.mjs"])
    .flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/\bat: "(\w+)"/g)].map((m) => m[1]);
    });
  assert.ok(named.length > 8, "the server names fields");
  for (const at of named) assert.ok(where({ at })[0], at);
}

// ---------------------------------------------------------------- What the steps say
let steps = stepsOf(d, c, form, { at: "details" });
assert.deepEqual(
  steps.map((v) => [v.id, v.label, v.state, v.head, v.title, v.button]),
  [
    [
      "review",
      "1. Review",
      "done",
      "Cart",
      "Your rental",
      "Continue to details",
    ],
    [
      "details",
      "2. Details",
      "now",
      "Checkout",
      "Booking details",
      "Review & confirm",
    ],
    [
      "confirm",
      "3. Confirm",
      "later",
      "Checkout",
      "Review & confirm",
      "Request booking",
    ],
  ],
);
assert.deepEqual(
  steps.map((v) => v.holds.map((h) => h.id)),
  [
    ["dates", "items", "sums", "coupon"],
    ["contact", "way", "questions"],
    ["summary", "sums", "promise"],
  ],
);
const part = (d, step, id, c = cart(d), f = form, more) =>
  stepsOf(d, c, f, more)
    .find((v) => v.id === step)
    .holds.find((h) => h.id === id);
assert.deepEqual(
  part(d, "details", "way").options.map((v) => [v.label, v.cost, v.chosen]),
  [
    ["Pickup", "Free", true],
    ["Delivery", "$15.00", false],
  ],
);
assert.deepEqual(
  part(far, "details", "way", away, form, { far: 10 }).options[1].cost,
  "$20.00",
);
assert.equal(part(far, "details", "way", away).options[1].cost, "Get price");
assert.deepEqual(
  part(far, "details", "way", away).fields.map((f) => f.name),
  ["address", "zip"],
);
assert.equal(part(store({ delivery: false }), "details", "way"), undefined);
assert.deepEqual(
  part(store({ deliveryOnly: true }), "details", "way").options.map(
    (v) => v.id,
  ),
  ["delivery"],
);
assert.deepEqual(
  part(asks, "details", "questions").fields.map((f) => [f.label, f.required]),
  [
    ["What is the surface?", true],
    ["Chair covers?", true],
    ["How many tables?", true],
    ["A photo of the place", true],
    ["Your colors?", false],
    ["Rental notes", false],
  ],
);
assert.deepEqual(
  part(strict, "confirm", "terms").fields.map((f) => [f.name, f.required]),
  [
    ["accepted", true],
    ["texts", false],
  ],
);
// Without a number there is nothing to text.
assert.deepEqual(
  part(strict, "confirm", "terms", c, {}).fields.map((f) => f.name),
  ["accepted"],
);
// A store that wants an account asks for nothing else before that.
assert.deepEqual(
  stepsOf(store({ accounts: "Checkout" }), c)[1].holds.map((h) => h.id),
  ["account"],
);
// Everything a fault can name is a field or a part of its step.
for (const [d, its] of [
  [asks, { ...brought, answers: {} }],
  [areas, { ...brought, zip: "" }],
  [strict, { ...c, code: "x" }],
])
  for (const v of checkAll(d, its, {}, { now: NOW })) {
    const { holds } = stepsOf(d, its, {}).find((s) => s.id === v.step),
      names = holds.flatMap((h) => [
        h.id,
        ...(h.fields || []).map((f) => f.question || f.name),
      ]);
    assert.ok(names.includes(v.question || v.field), v.field);
  }
// Both ways of a store that has both, and one that only makes quotes.
const both = store({ quotes: "Beside" });
assert.deepEqual(
  [both, both, store({ quotes: "Instead" })].map((d, i) => {
    const last = stepsOf(d, { ...c, quote: i === 1 })[2];
    return [
      last.button,
      otherWay("confirm", d, { ...c, quote: i === 1 }, form, { now: NOW }),
    ];
  }),
  [
    ["Request booking", "Ask for a quote instead"],
    ["Send quote request", "Book instead"],
    ["Send quote request", ""],
  ],
);
// Whoever cannot book what they have in the cart asks for a quote in the step that says so: they
// never get to the last one. Where asking would not help either, it is not offered.
{
  const ASK = "Ask for a quote instead",
    way = (step, change, settings, more, limit) => {
      const d = store({ quotes: "Beside", ...settings }, limit && { limit });
      return otherWay(
        step,
        d,
        { ...cart(d), ...change },
        { ...form, ...more?.form },
        { now: NOW, ...more },
      );
    },
    many = { lines: lined(both, [1, 11], [2, 1]) },
    areas = {
      areas: [{ name: "Near", codes: ["303"], fee: 1500 }],
      areasOnly: true,
    },
    brought = { delivery: true, zip: "99501" },
    full = {
      ...{ counts: "Bookings", back: false, pickup: true },
      ...{ full: [day(7)], closed: [], busy: {} },
    };
  assert.equal(way("review", {}), "");
  assert.equal(way("details", {}), "");
  assert.equal(way("review", many), ASK);
  assert.equal(way("review", many, { quotes: "Off" }), "");
  assert.equal(way("review", many, { quotes: "Instead" }), "");
  // The counter stops at what there is, and says so.
  assert.equal(way("review", {}, {}, { short: true }), ASK);
  assert.equal(way("details", brought, areas), ASK);
  assert.equal(way("details", { ...brought, zip: "30303" }, areas), "");
  // A name that is missing keeps nobody from asking, and asking does not bring it.
  assert.equal(way("details", {}, {}, { form: { name: "" } }), "");
  assert.equal(way("review", { end: day(6) }), "");
  assert.equal(way("review", many, { lead: 10 }), "");
  assert.equal(way("review", { end: day(6) }, {}, { short: true }), "");
  assert.equal(way("review", {}, {}, {}, full), ASK);
  assert.equal(way("review", { quote: true }), "Book instead");
  assert.equal(way("confirm", { lines: [] }), "");
}
assert.deepEqual(promise(both, { ...c, quote: true }), {
  title: "Quote request, not a booking",
  text: "Nothing is booked or charged. Sunny Rentals checks your dates and sends you a price to accept.",
});
assert.deepEqual(promise(d, c, { at: Date.UTC(2027, 0, 2, 14) }), {
  title: "Request, not a confirmed booking",
  text: "Your items are held for 24 hours, unless confirmed or paid sooner.",
});
const paying = store(
  { autoReserve: true, upfront: "Percentage", upfrontAmount: 2500 },
  { requests: { hours: 72, cards: true, sign: false } },
);
assert.equal(
  promise(paying, c).title,
  "Your card payment confirms the booking",
);
const LONG = Date.UTC(2027, 0, 2, 14);
assert.match(promise(paying, c, { at: LONG }).text, /held for 3 days/);
// A hold that would last longer than until the rental starts holds nothing after that.
assert.equal(
  promise(d, { ...c, start: day(1) }, { at: LONG + 3 * 3600000 }).text,
  "Your items are held until your rental starts, unless confirmed or paid sooner.",
);
assert.match(
  promise(d, { ...c, start: day(1), timed: false }, { at: LONG }).text,
  /held for 24 hours/,
);
// Where nothing is due first, no card can confirm it.
assert.equal(
  promise(
    { ...paying, settings: { ...paying.settings, upfront: "Nothing" } },
    c,
  ).title,
  "Request, not a confirmed booking",
);
assert.deepEqual([1, 24, 36, 48, 720].map(holdText), [
  "1 hour",
  "24 hours",
  "36 hours",
  "2 days",
  "30 days",
]);
assert.deepEqual(handover(d, c), {
  title: "Pickup at Sunny Rentals",
  text: "Jan 9 · 10:00 AM",
});
// The store's own words, and none of the usual ones.
{
  const d = store({
      words: {
        booking: "event",
        bookings: "events",
        things: "decor",
        thing: "piece",
      },
      terms: "x",
    }),
    said = JSON.stringify([
      stepsOf(d, c, form),
      promise(d, c),
      checkAll(
        d,
        { ...c, lines: [{ ...c.lines[0], id: 9 }] },
        {},
        { now: NOW },
      ),
      sums(d, c),
      received(d, { id: 1, sent: sent() }, Date.now()),
    ]);
  assert.match(said, /Your event/);
  assert.match(said, /Piece unavailable/);
  assert.doesNotMatch(said, /\b(rentals?|equipment)\b/);
}

// ---------------------------------------------------------------- Dates and amounts
const when = (more) => whenOf({ ...c, ...more });
assert.deepEqual(when({}), {
  days: "Sat Jan 9 – Sun Jan 10",
  short: "Jan 9 – 10",
  times: "10 AM – 4 PM",
  way: "Pickup",
  line: "10 AM – 4 PM · Pickup",
  span: "Jan 9, 10 AM → Jan 10, 4 PM",
});
assert.deepEqual(when({ end: day(7), delivery: true }), {
  days: "Sat Jan 9",
  short: "Jan 9",
  times: "10 AM – 4 PM",
  way: "Delivery",
  line: "10 AM – 4 PM · Delivery",
  span: "Jan 9, 10 AM → 4 PM",
});
assert.equal(when({ timed: false }).span, "Jan 9 → Jan 10");
assert.equal(when({ timed: false }).line, "Pickup");
assert.equal(when({ start: day(28), end: day(31) }).short, "Jan 30 – Feb 2");
assert.equal(when({ start: "" }).days, "");
assert.equal(listAmount(15000), "$150.00");
assert.equal(listAmount(123456, "EUR"), "€1,234.56");
assert.equal(
  momentAt("America/New_York", Date.UTC(2027, 0, 8, 14, 41)),
  "Jan 8 at 9:41 AM",
);

// ---------------------------------------------------------------- The rows of money
const quarter = store({ upfront: "Percentage", upfrontAmount: 2500 }),
  shown = (d, c, more) => {
    const v = sums(d, c, more);
    return [...v.rows, v.total, v.first, v.rest, v.deposit]
      .filter(Boolean)
      .map((r) => [r.label, r.text]);
  };
assert.deepEqual(shown(quarter, c), [
  ["Rental subtotal", "$200.00"],
  ["Pickup", "Free"],
  ["Tax (estimated)", "$0.00"],
  ["Estimated total", "$200.00"],
  ["Booking deposit (25%)", "$50.00"],
  ["Remaining balance", "$150.00"],
  ["Refundable security deposit", "$100.00"],
]);
assert.equal(
  sums(quarter, c).first.note,
  "Counts toward total; $150 due before rental.",
);
assert.deepEqual(shown(quarter, c, { at: "confirm" }), [
  ["1 × Bounce house, 10 × White chair", "$200.00"],
  ["Total", "$200.00"],
  ["Booking deposit (part of total)", "$50.00"],
  ["Remaining balance", "$150.00"],
  ["Refundable security deposit", "$100.00"],
]);
// More items than fit in one line stand below each other, each with its price.
{
  const d = store(
      {},
      {
        products: [1, 2, 3, 4].map((n) =>
          item(n, { name: "Tent " + n, rate: n * 1000 }),
        ),
      },
    ),
    some = (n) =>
      sums(
        d,
        {
          ...c,
          lines: lined(d, ...[1, 2, 3, 4].slice(0, n).map((v) => [v, v])),
        },
        { at: "confirm" },
      ).rows.map((r) => [r.label, r.text]);
  assert.deepEqual(some(4), [
    ["1 × Tent 1", "$10.00"],
    ["2 × Tent 2", "$40.00"],
    ["3 × Tent 3", "$90.00"],
    ["4 × Tent 4", "$160.00"],
  ]);
  assert.deepEqual(some(3), [
    ["1 × Tent 1, 2 × Tent 2, 3 × Tent 3", "$140.00"],
  ]);
}
assert.equal(sums(d, c).first.label, "Due to hold your date");
assert.equal(
  sums(store({ upfront: "Nothing" }), c).first.note,
  "The total is due before your rental.",
);
// The smallest deposit of the store came out higher than its part, so no percentage is said.
assert.equal(
  sums(
    store({ upfront: "Percentage", upfrontAmount: 2500, upfrontMinimum: 9000 }),
    c,
  ).first.label,
  "Booking deposit",
);
assert.equal(
  percentOf({ upfront: "Percentage", upfrontAmount: 1250 }, 800, 100),
  "12.5",
);
// Nothing of a quote is due yet, and a delivery only the store can price is said to be one.
{
  const d = store({ ...far.settings, quotes: "Instead" }),
    v = sums(d, away, { far: null });
  assert.equal(v.first, null);
  assert.equal(v.rest, null);
  assert.equal(
    v.rows.find((r) => r.id === "way").text,
    "The store will price it",
  );
  assert.equal(v.note, "The delivery charge is not in this total yet.");
}
assert.equal(
  sums(far, away).rows.find((r) => r.id === "way").text,
  "Checking…",
);
assert.equal(sums(d, { ...c, lines: [] }), null);
assert.equal(sums(d, { ...c, end: day(1) }), null);

// Many carts in many stores: what the page says is what the server's own price function gives
// for the same request, to the cent, and the rows add up to it.
let seed = 20270102;
const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  },
  upTo = (n) => Math.floor(random() * (n + 1)),
  one = (...list) => list[upTo(list.length - 1)];
let discounted = 0,
  parted = 0,
  delivered = 0;
for (let n = 0; n < 4000; n++) {
  const products = [1, 2, 3, 4].map((id) =>
      item(id, {
        rate: upTo(30000),
        basis: one("Fixed", "Daily", "Weekly", "Hourly"),
        stock: 99,
        exempt: random() < 0.15,
        noDiscount: random() < 0.15,
        service: random() < 0.1,
        keep: random() < 0.1,
        deposit: one(0, 0, 2500, upTo(9999)),
      }),
    ),
    profile = random() < 0.4 && {
      id: 5,
      name: "Pat",
      email: "pat@example.com",
      discount: one(0, 500, 1000, 1275),
      customerTax: one(undefined, 0, 825),
      depositPolicy: one("Default", "No deposit", "Fixed amount", "Percentage"),
      customerAmount: upTo(9000),
    },
    coupon = {
      name: "SPRING",
      kind: one("Percentage", "Fixed amount"),
      value: one(1000, 333, 2500),
      minimum: 0,
      scope: "All products",
      ids: [],
      limit: 0,
      enabled: true,
      stack: true,
    },
    d = store(
      {
        tax: one(0, 700, 825, 1013),
        taxDelivery: one(true, false, undefined),
        upfront: one("Full amount", "Percentage", "Fixed amount", "Nothing"),
        upfrontAmount: one(1000, 2500, 3333),
        upfrontMinimum: one(0, 0, 5000),
        policy: one(
          "Product deposits",
          "No deposit",
          "Fixed amount",
          "Percentage",
        ),
        amount: one(500, 1500, 10000),
        quotes: one("Off", "Off", "Beside", "Instead"),
        questions: QUESTIONS,
        ...one(
          { deliveryFee: one(0, 1500, 999) },
          { areas: [{ name: "Decatur", codes: ["300"], fee: one(0, 4500) }] },
          { miles: { unit: "mi", base: 1000, each: 175, free: 5 } },
        ),
      },
      { products, coupons: [coupon], profile: profile || null },
    ),
    ids = products.map((p) => p.id).filter(() => random() < 0.6),
    c = cart(d, {
      lines: lined(
        d,
        ...(ids.length ? ids : [1]).map((id) => [id, 1 + upTo(12)]),
      ),
      end: day(7 + upTo(9)),
      toTime: one("16:00", "11:30"),
      delivery: random() < 0.5,
      zip: one("30030", "31901"),
      quote: random() < 0.5,
      answers: {
        [surface]: one(concrete, QUESTIONS[0].options[0].id, ""),
        [stairs]: one("Yes", "No"),
        [covers]: one("Yes", "No", ""),
        [tables]: one("0", "4", "x"),
      },
    }),
    far = upTo(40);
  // The order as the server makes it of such a request (mutate in app/api/route.js).
  const lines = c.lines.map((l) => ({
      ...terms(products.find((p) => p.id === l.id)),
      id: l.id,
      qty: l.qty,
      name: l.name,
    })),
    given = readAnswers(d.settings, c, answerRows(c.answers)),
    trip = c.delivery && deliveryQuote(d.settings, c.zip, { ...c, lines }, far),
    // With a coupon the page has the server's answer to "estimate" in its cart.
    coded = random() < 0.4,
    made = {
      ...{ id: 1, c: profile ? 5 : 6, start: c.start, end: c.end },
      ...{ timed: true, fromTime: c.fromTime, toTime: c.toTime, lines },
      extras: answerLines(given, lines),
      fee: trip ? trip.fee || 0 : 0,
      feeName: c.delivery ? "Delivery" : "",
      delivery: c.delivery,
      code: coded ? "SPRING" : "",
      payments: [],
      paid: 0,
      status: "Requested",
    };
  try {
    priceOrder(
      { ...d, people: [profile || { id: 6, name: "Pat", discount: 0 }] },
      made,
      true,
    );
  } catch (e) {
    assert.ok(e.more?.coupon, e.message);
    continue;
  }
  if (coded)
    Object.assign(c, {
      code: "spring",
      tried: "SPRING",
      applied: "SPRING",
      discount: made.discount,
    });
  const price = priceOf(d, c, { far }),
    said = JSON.stringify([d.settings, c, profile, products]);
  assert.equal(price.all, total(made), said);
  assert.equal(price.now, dueNow(d.settings, made), said);
  assert.equal(price.r.deposit, made.deposit || 0, said);
  for (const at of ["review", "confirm"]) {
    const v = sums(d, c, { far, at });
    assert.equal(
      v.rows.reduce((n, r) => n + r.amount, 0),
      total(made),
      said,
    );
    assert.equal(v.total.amount, total(made));
    if (v.rest) assert.equal(v.first.amount + v.rest.amount, total(made));
    assert.equal(v.deposit?.amount || 0, made.deposit || 0);
    if (price.asking) assert.equal(v.first, null);
    else if (total(made)) assert.equal(v.first.amount, price.now);
  }
  // And what stands there after sending is the order itself.
  made.upfront = price.now;
  const after = received(d, { id: 1, sent: sentOf(made) }, Date.now());
  assert.equal(after.sums.rows[0].amount, total(made));
  if (after.sums.rows.length === 3)
    assert.equal(
      after.sums.rows[1].amount + after.sums.rows[2].amount,
      total(made),
    );
  discounted += made.discount > 0;
  parted += price.now > 0 && price.now < price.all;
  delivered += made.fee > 0;
}
for (const n of [discounted, parted, delivered]) assert.ok(n > 400, String(n));

// The page of a quote, from what its link gets.
const quoted = {
  currency: "USD",
  paid: 0,
  rows: [{ text: "1 × Bounce house", amount: 12500 }],
  total: 12500,
  quote: { total: 12500, now: 3125, deposit: 10000 },
};
{
  const v = quoteSums(quoted);
  assert.deepEqual(
    [...v.rows, v.total, v.first, v.rest].map((r) => [r.label, r.text]),
    [
      ["1 × Bounce house", "$125.00"],
      ["Total", "$125.00"],
      ["Due after acceptance", "$31.25"],
      ["Remaining", "$93.75"],
    ],
  );
  assert.equal(
    v.note,
    "A separate refundable security deposit of $100 is not in this total.",
  );
  const all = quoteSums({ ...quoted, quote: { total: 12500, now: 12500 } });
  assert.deepEqual([all.rest, all.note], [null, ""]);
  const none = quoteSums({ ...quoted, quote: { total: 12500, now: 0 } });
  assert.deepEqual([none.first.text, none.rest.amount], ["Nothing yet", 12500]);
}

// ---------------------------------------------------------------- "Request received"
const UNTIL = Date.UTC(2027, 0, 8, 14, 41),
  BEFORE = UNTIL - 3600000;
function sent(more) {
  return {
    ...{ id: 1042, status: "Requested", asked: false, accepted: false },
    ...{ start: day(7), end: day(8), timed: true },
    ...{ fromTime: "10:00", toTime: "16:00", delivery: false },
    ...{ total: 20000, now: 5000, paid: 0, deposit: 10000 },
    ...{ unpriced: false, until: 1799419260000 },
    ...more,
  };
}
const got = (d, more, order, opts) =>
    received(d, { id: 1042, sent: sent(order), ...more }, BEFORE, opts),
  states = (v) => v.steps.map((s) => s.state).join();
assert.equal(sent().until, UNTIL);
{
  const v = got(d);
  assert.deepEqual(
    [v.kind, v.head, v.eyebrow, v.title, v.text, v.pill.text],
    [
      "request",
      "Request received",
      "Request #1042 received",
      "You\u2019re one step closer!",
      "Your request is in. Sunny Rentals still needs to confirm your booking.",
      "Requested",
    ],
  );
  assert.deepEqual(
    v.steps.map((s) => [s.state, s.title, s.text]),
    [
      ["done", "Request received", "Jan 9 – 10 · Pickup"],
      [
        "now",
        "Contact the store to pay $50 deposit",
        "Card payments are not available here yet.",
      ],
      [
        "next",
        "Reservation confirmed",
        "Wait for confirmation before relying on the date.",
      ],
    ],
  );
  assert.deepEqual(
    v.sums.rows.map((r) => [r.label, r.text]),
    [
      ["Rental total", "$200.00"],
      ["Booking deposit due first", "$50.00"],
      ["Remaining balance", "$150.00"],
    ],
  );
  assert.equal(
    v.sums.note,
    "Your separate $100 refundable security deposit is not included in the rental total.",
  );
  assert.deepEqual(v.hold, {
    title: "Hold expires Jan 8 at 9:41 AM",
    text: "Contact the store before expiration.",
  });
  assert.deepEqual(v.main, {
    does: "email",
    href: "mailto:hello@example.com",
    to: "hello@example.com",
    text: "Contact Sunny Rentals",
  });
  assert.deepEqual(
    v.more.map((b) => b.text),
    ["Continue browsing"],
  );
}
// A store with a number is called, one with neither has nothing to press but going on.
{
  const phoned = store({ siteDesign: { contact: "Call 404 555 0199" } });
  assert.equal(got(phoned).main.does, "call");
  assert.match(got(phoned).main.href, /^tel:/);
  assert.equal(reach({}), null);
  assert.equal(got(store({ email: "" })).main.does, "continue");
}
// With cards: the deposit first, then all of it, and signing between them.
const cards = store({}, { requests: { hours: 24, cards: true, sign: true } }),
  card = { key: "k", slug: "sunny", id: 1042, amount: 5000, full: 20000 },
  key = { key: "s", slug: "sunny", id: 1042 };
{
  const v = got(cards, { card, sign: key, mailed: "pat@example.com" });
  assert.deepEqual(
    [v.main, ...v.more, v.contact].map((b) => [b.does, b.text]),
    [
      ["pay", "Pay $50 deposit by card"],
      ["pay", "Pay all $200 now"],
      ["continue", "Continue browsing"],
      ["email", "Contact Sunny Rentals"],
    ],
  );
  assert.deepEqual([v.main.amount, v.more[0].amount], [5000, 20000]);
  assert.deepEqual(v.sign, {
    title: "Rental agreement",
    text: "Read and sign the rental agreement here.",
  });
  assert.match(v.steps[2].text, /^Payment alone does not confirm it/);
  assert.match(v.later, /goes to pat@example\.com by email/);
  assert.match(v.hold.text, /^Pay before then/);
  assert.match(
    got(cards, { card }, {}, { returned: "canceled" }).notice,
    /^Your payment was not finished/,
  );
}
const whole = got(
  { ...cards, settings: { ...cards.settings, autoReserve: true } },
  { card: { ...card, amount: 20000, full: undefined } },
  { now: 20000 },
);
assert.equal(whole.main.text, "Pay $200 by card");
assert.equal(
  whole.steps[2].text,
  "Your payment confirms it, if everything is still free.",
);
assert.equal(whole.sums.rows.length, 1);
// Cards are there and the amount is too small for one: nobody reads that there are none.
assert.equal(
  got(cards, {}, { total: 40, now: 40 }).steps[1].text,
  "This amount is too small for a card.",
);
assert.equal(
  got(d, {}, { now: 0 }).steps[1].title,
  "The store checks your request",
);
// Signing has a place of its own, and the button is for the store that waits for the money.
assert.deepEqual(
  [got(d, { sign: key }).main.does, !!got(d, { sign: key }).sign, got(d).sign],
  ["email", true, null],
);
// Paid, and the store still has to say yes: no hold that runs out, and nothing to pay twice.
{
  const v = got(cards, { card }, { paid: 5000, until: null });
  assert.deepEqual(
    [v.kind, states(v), v.hold, v.main.does],
    ["request", "done,done,now", null, "email"],
  );
  assert.equal(v.steps[1].title, "$50 paid");
  assert.deepEqual(
    v.sums.rows.map((r) => [r.label, r.amount]),
    [
      ["Rental total", 20000],
      ["Paid", 5000],
      ["Left to pay", 15000],
    ],
  );
}
// Back from the card page, before Stripe told the store: paid, without knowing how much, and
// nobody is asked to pay again or told that it runs out.
{
  const came = { returned: "received" },
    v = got(cards, { card: { ...card, mails: true }, sign: key }, {}, came);
  assert.deepEqual(
    [v.kind, states(v), v.hold, v.main.does, v.steps[1].title],
    ["request", "done,done,now", null, "email", "Payment received"],
  );
  assert.equal(v.sums.rows.length, 1);
  assert.equal(v.notice, "Our email about your payment is on its way.");
  assert.equal(v.sign.text, "One thing is left: your rental agreement.");
  assert.equal(got(cards, { card }, {}, came).notice, "");
  const late = received(cards, { id: 1, sent: sent(), card }, UNTIL, came);
  assert.equal(late.kind, "request");
}
// The store stopped taking cards after it was sent. Nobody gets a button that would be refused,
// and it says why.
{
  const off = { ...cards, requests: { ...cards.requests, cards: false } },
    v = got(off, { card, mailed: "pat@example.com" });
  assert.ok(![v.main, ...v.more].some((b) => b.does === "pay"));
  assert.deepEqual(
    [v.main.does, v.later, v.steps[1].text, v.hold.text],
    [
      "email",
      "",
      "This store is not taking card payments online right now.",
      "Contact the store before expiration.",
    ],
  );
  // One that never took any is another matter.
  assert.equal(
    got(off, {}).steps[1].text,
    "Card payments are not available here yet.",
  );
}
// They left the card page before anybody knew whether their payment worked: nobody pays again
// until that is known, and then it says that there was no charge.
{
  const trying = { amount: 5000, hold: false },
    v = got(cards, { card, trying, mailed: "pat@example.com" });
  assert.ok(![v.main, ...v.more].some((b) => b.does === "pay"));
  assert.deepEqual(
    [states(v), v.steps[1].title, v.hold, v.later],
    [
      "done,now,next",
      "We do not know yet whether your payment worked",
      null,
      "",
    ],
  );
  assert.match(v.steps[1].text, /^Please do not pay again\./);
  const paid = got(cards, { card, trying }, { paid: 5000, until: null });
  assert.equal(paid.steps[1].title, "$50 paid");
  const none = got(cards, { card, nothing: true });
  assert.equal(none.main.does, "pay");
  assert.equal(
    none.notice,
    "We found no charge on your card. You can pay again.",
  );
  // A deposit that may be held keeps nobody from paying.
  const held = { card, trying: { amount: 10000, hold: true } };
  assert.equal(got(cards, held).main.does, "pay");
}
// Reserved at once.
{
  const v = got(
    cards,
    { card },
    { status: "Reserved", paid: 20000, until: null },
  );
  assert.deepEqual(
    [v.kind, v.pill.text, states(v), v.hold, v.main.does],
    ["reserved", "Reserved", "done,done,done", null, "continue"],
  );
  assert.equal(v.steps[1].title, "Paid in full");
  assert.ok(![v.main, ...v.more].some((b) => b.does === "pay"));
}
// A quote holds nothing and has nothing to pay.
{
  const v = got(
    both,
    { asked: true, mailed: "pat@example.com" },
    { status: "Draft", asked: true, now: 0, until: null, unpriced: true },
  );
  assert.deepEqual(
    [v.kind, states(v), v.main.does, v.sums.rows.length],
    ["quote", "done,now,next", "continue", 1],
  );
  assert.match(v.sums.note, /^Delivery is not in it yet\./);
  assert.equal(v.hold.title, "Your items are not held yet");
  // Once the store has answered, the first receipt says nothing true any more.
  const late = got(
    both,
    { asked: true },
    { status: "Draft", asked: true },
    {
      waiting: false,
    },
  );
  assert.deepEqual([late.kind, late.main.does], ["changed", "email"]);
  // They accepted the quote on its own page, and this one was still open.
  const reserved = { status: "Reserved", accepted: true, until: null },
    taken = got(both, { asked: true }, reserved, { waiting: false });
  assert.deepEqual(
    [taken.kind, taken.head, taken.title, taken.pill.text, taken.hold],
    [
      "reserved",
      "Booking confirmed",
      "Your date is reserved!",
      "Reserved",
      null,
    ],
  );
  assert.deepEqual(
    taken.steps.map((s) => [s.state, s.title]),
    [
      ["done", "Quote accepted"],
      ["done", "Reservation confirmed"],
      ["now", "Pay $50 deposit"],
    ],
  );
  assert.equal(taken.steps[2].text, "Contact the store to pay it.");
  assert.equal(taken.main.does, "email");
  assert.ok(!JSON.stringify(taken).includes("Nothing is booked"));
  const paid = got(cards, { asked: true }, { ...reserved, paid: 5000 });
  assert.deepEqual(
    [paid.kind, states(paid), paid.steps[1].title, paid.main.does],
    ["reserved", "done,done,done", "$50 paid", "continue"],
  );
  // The store reserved a request that nobody paid yet.
  const kept = got(cards, { card }, { status: "Reserved", until: null });
  assert.equal(
    kept.steps[2].text,
    "Use the link in our email, or contact the store.",
  );
  assert.equal(
    got(cards, {}, { ...reserved, now: 0 }).steps[1].title,
    "Nothing to pay now",
  );
}
// A rental that starts before its hold ends: nobody can count on the time after that.
{
  const soon = { start: "2027-01-08", fromTime: "09:00", end: day(8) };
  assert.deepEqual(got(d, {}, soon).hold, {
    title: "Hold expires Jan 8 at 9:00 AM",
    text: "Contact the store before your rental starts.",
  });
  assert.equal(
    got(cards, { card }, soon).hold.text,
    "Pay before your rental starts to keep your items.",
  );
  assert.equal(
    got(d, {}, { ...soon, start: "2027-01-07", timed: false }).hold.title,
    "Hold expires Jan 7",
  );
}
// A tab that was open while Relay was updated has a receipt without `sent`.
{
  const owes = { now: 5000, all: 20000, until: UNTIL },
    old = received(d, { id: 7, owes, delivery: true }, BEFORE);
  assert.deepEqual(
    [old.kind, old.steps[0].text, old.sums.rows[1].text, old.hold.title],
    ["request", "Delivery", "$50.00", "Hold expires Jan 8 at 9:41 AM"],
  );
  const quote = received(both, { id: 7, asked: true }, BEFORE);
  assert.deepEqual([quote.kind, !!quote.sums], ["quote", false]);
  // Sent twice, with something changed in between: the first one counts, and it says so.
  for (const more of [{ sent: sent() }, { asked: true }])
    assert.deepEqual(
      [true, undefined].map(
        (older) =>
          /^We had this request already/.test(
            received(both, { id: 7, ...more, older }, BEFORE).notice,
          ) || received(both, { id: 7, ...more, older }, BEFORE).notice,
      ),
      [true, ""],
    );
}
// Its time is up, or the store said no.
for (const v of [
  received(d, { id: 1042, sent: sent(), card }, UNTIL),
  got(d, { card }, { status: "Canceled" }),
]) {
  assert.deepEqual([v.kind, v.hold, v.sums], ["over", null, null]);
  assert.notEqual(v.main.does, "pay");
}
// What the server gives out of an order: figures and dates, no person and no key.
assert.deepEqual(
  Object.keys(
    sentOf({
      ...{ id: 1, c: 5, status: "Requested", start: day(1), end: day(2) },
      ...{ lines: [], extras: [], fee: 0, tabKey: "x", address: "1 Bay St" },
      ...{ until: UNTIL, note: "Gate" },
    }),
  ).sort(),
  Object.keys(sent()).sort(),
);
console.log("steps: ok");
