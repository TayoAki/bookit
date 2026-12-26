// Exact examples for checkout questions, quote requests and the jobs limit (app/questions.js,
// app/quotes.js, app/limit.js), and what they say while a store uses none of them.
import assert from "node:assert/strict";
import { date, dueNow, subtotal, tax, total } from "./app/lib.js";
import { couponText } from "./app/emails.js";
import { codeGone, codeNote, priceOrder } from "./app/ops.js";
import { postalIn } from "./app/areas.js";
import {
  answerCharge,
  answerLines,
  answerRows,
  answersOf,
  answerText,
  answerWords,
  applies,
  cleanQuestions,
  fits,
  questionsOf,
  readAnswers,
  sampleAnswers,
} from "./app/questions.js";
import {
  firstPayment,
  quoteState,
  quoteText,
  quoteUntil,
  requestText,
  waiting,
} from "./app/quotes.js";
import {
  cleanLimit,
  countsBy,
  dayText,
  limitFull,
  limitProblem,
  limitView,
  mostOn,
  nearTimes,
  nextOpen,
  onlyClosed,
  places,
  placesOf,
  stretchText,
  takeAnyway,
} from "./app/limit.js";
import { KINDS, photoUrl, pictures } from "./app/photos.js";
const refused = (fn, words) =>
  assert.throws(
    fn,
    (e) => e.status === 400 && (!words || e.message === words),
    words,
  );

// ---------------------------------------------------------------- Questions
// Today's one question, and none.
assert.deepEqual(questionsOf({}), []);
assert.deepEqual(questionsOf(undefined), []);
const old = { question: "Any stairs?", required: true };
assert.deepEqual(questionsOf(old), [
  {
    id: "q1",
    ask: "Any stairs?",
    kind: "Short text",
    required: true,
    when: "Always",
    items: [],
    charge: null,
    options: [],
  },
]);
// An empty list turns questions off, also when the old one is still there.
assert.deepEqual(questionsOf({ ...old, questions: [] }), []);
const before = { question: "Any stairs?", answer: "Two steps" };
assert.deepEqual(answersOf(before, old), [
  {
    q: "q1",
    ask: "Any stairs?",
    kind: "Short text",
    value: "Two steps",
    text: "Two steps",
  },
]);
assert.equal(answersOf(before, { question: "Another one" })[0].q, "old");
assert.equal(answersOf(before)[0].q, "old");
assert.deepEqual(answersOf({ question: "Any stairs?", answer: "" }), []);
assert.deepEqual(answersOf({}), []);
assert.equal(answerText(before), "Any stairs? Two steps");
assert.deepEqual(answerLines(answersOf(before), []), []);
// The old post with one answer: kept, cut, and needed when it is required.
const line = (id, qty, more = {}) => ({
  id,
  qty,
  name: id === 1 ? "Chair" : "Tent",
  rate: 200,
  basis: "Daily",
  ...more,
});
const chairs = { delivery: false, lines: [line(1, 10)] };
assert.equal(
  readAnswers(old, chairs, [{ q: "q1", value: " Two steps " }], {
    need: true,
  })[0].text,
  "Two steps",
);
refused(
  () => readAnswers(old, chairs, undefined, { need: true }),
  "Answer “Any stairs?”",
);
assert.deepEqual(readAnswers(old, chairs, undefined, {}), []);

const products = [{ id: 1 }, { id: 2 }];
const s = {
  questions: cleanQuestions(
    [
      {
        id: "stairs",
        ask: " Are there stairs? ",
        kind: "Yes or no",
        when: "Always",
        charge: { amount: 2500 },
      },
      {
        id: "setup",
        ask: "Set them up for you?",
        kind: "Yes or no",
        when: "Items",
        items: [1, 1, 99],
        charge: { amount: 150, each: true },
      },
      {
        id: "floor",
        ask: "Which floor?",
        kind: "Choose one",
        when: "Delivery",
        options: [
          { id: "a", label: "Ground" },
          { id: "b", label: "Upstairs", charge: { amount: 4000, each: true } },
        ],
      },
      {
        id: "steps",
        ask: "How many steps?",
        kind: "Number",
        charge: { amount: 100 },
      },
      {
        id: "say",
        ask: "Anything else?",
        kind: "Short text",
        charge: { amount: 5 },
      },
      { id: "yard", ask: "Your yard", kind: "Photo", required: true },
    ],
    products,
  ),
};
assert.deepEqual(
  s.questions.map((q) => [q.ask, q.required, q.items, q.charge]),
  [
    // Nobody may skip a question that costs money.
    ["Are there stairs?", true, [], { amount: 2500, each: false }],
    ["Set them up for you?", true, [1], { amount: 150, each: true }],
    ["Which floor?", true, [], null],
    ["How many steps?", true, [], { amount: 100, each: false }],
    ["Anything else?", false, [], null],
    ["Your yard", true, [], null],
  ],
);
// By the piece only makes sense with chosen items.
assert.deepEqual(s.questions[2].options[1].charge, {
  amount: 4000,
  each: false,
});
assert.deepEqual(cleanQuestions([], products), []);
const one = (more) => ({ ask: "Size?", kind: "Yes or no", ...more });
refused(() => cleanQuestions("x", products));
refused(
  () => cleanQuestions([one({ ask: "  " })], products),
  "Write each question.",
);
refused(
  () => cleanQuestions(Array(13).fill(one()), products),
  "You can ask up to 12 questions.",
);
refused(
  () => cleanQuestions([one({ kind: "Essay" })], products),
  "Choose the kind of answer for “Size?”.",
);
refused(
  () => cleanQuestions([one({ when: "Items", items: [99] })], products),
  "Choose the items “Size?” is about.",
);
for (const amount of [-1, 1.5, 10000001, "5", NaN])
  refused(() => cleanQuestions([one({ charge: { amount } })], products));
const choice = (...labels) => [
  one({ kind: "Choose one", options: labels.map((label) => ({ label })) }),
];
refused(
  () => cleanQuestions(choice("Small"), products),
  "Give “Size?” at least two choices.",
);
refused(() => cleanQuestions(choice("Small", "small "), products));
refused(() => cleanQuestions(choice("Small", ""), products));
refused(() =>
  cleanQuestions(
    choice(...Array.from({ length: 13 }, (_, i) => "S" + i)),
    products,
  ),
);
// Ids: kept when they are good, never twice, never the word for a question that is gone.
{
  const ids = cleanQuestions(
    [
      one({ id: "abc" }),
      one({ id: "abc" }),
      one({ id: "old" }),
      one({ id: "A B" }),
      one(),
    ],
    products,
  ).map((q) => q.id);
  assert.equal(ids[0], "abc");
  assert.equal(new Set(ids).size, 5);
  assert.ok(ids.slice(1).every((id) => /^[a-f0-9]{8}$/.test(id)));
}

// Which are asked.
assert.deepEqual(
  s.questions.filter((q) => applies(q, chairs)).map((q) => q.id),
  ["stairs", "setup", "steps", "say", "yard"],
);
assert.ok(applies(s.questions[2], { ...chairs, delivery: true }));
assert.ok(!applies(s.questions[1], { lines: [line(2, 1)] }));

const photo = "0b0f5d7a-5d0c-4a3e-9d61-0f3f6a1f2b3c";
const post = (more = {}) =>
  answerRows({
    stairs: "Yes",
    setup: "Yes",
    steps: "3",
    yard: { ids: [photo] },
    ...more,
  });
const book = (rows, r = chairs, options = { need: true }) =>
  readAnswers(s, r, rows, options);
{
  const answers = book(post());
  assert.deepEqual(
    answerLines(answers, chairs.lines).map((l) => [
      l.name,
      l.qty,
      l.amount,
      l.answer,
    ]),
    [
      ["Are there stairs? Yes", 1, 2500, "stairs"],
      ["Set them up for you? Yes", 10, 150, "setup"],
      ["How many steps? 3", 3, 100, "steps"],
    ],
  );
  assert.equal(answerCharge(answers, chairs.lines), 2500 + 1500 + 300);
  // By the piece follows the quantity, and nothing doubles however often it is made again.
  for (const qty of [10, 20, 0])
    assert.equal(
      answerLines(answers, [line(1, qty), line(2, 5)]).find(
        (l) => l.answer === "setup",
      )?.qty ?? 0,
      qty,
    );
  const o = { lines: chairs.lines, extras: [], answers };
  for (let i = 0; i < 3; i++)
    o.extras = [
      ...o.extras.filter((l) => !l.answer),
      ...answerLines(o.answers, o.lines),
    ];
  assert.equal(o.extras.length, 3);
  assert.deepEqual(answers.at(-1), {
    q: "yard",
    ask: "Your yard",
    kind: "Photo",
    value: "",
    text: "1 photo",
    files: [photo],
  });
  assert.equal(
    answerText({ answers }),
    "Are there stairs? Yes\nSet them up for you? Yes\nHow many steps? 3\nYour yard 1 photo",
  );
}
// "No" and 0 cost nothing.
assert.equal(
  answerCharge(
    book(post({ stairs: "No", setup: "No", steps: "0" })),
    chairs.lines,
  ),
  0,
);
// Nothing a visitor sends sets a price or answers a question that is not asked.
{
  const rows = [
    { q: "stairs", value: "Yes", amount: 0, charge: { amount: 0 } },
    { q: "stairs", value: "No" },
    { q: "floor", value: "b" },
    { q: "made up", value: "Yes" },
    null,
    ...post().slice(1),
  ];
  const answers = book(rows);
  assert.deepEqual(
    answers.map((a) => a.q),
    ["stairs", "setup", "steps", "yard"],
  );
  assert.equal(answers[0].charge.amount, 2500);
}
refused(() => book(post({ stairs: "" })), "Answer “Are there stairs?”");
refused(() => book(post({ stairs: "Maybe" })), "Answer “Are there stairs?”");
refused(
  () => book(post({ steps: "2.5" })),
  "Enter a whole number for “How many steps?”.",
);
refused(() => book(post({ steps: "1000" })));
refused(() => book(post({ steps: "-1" })));
refused(() => book(post({ yard: {} })), "Add a photo for “Your yard”.");
refused(() => book(post({ yard: { ids: ["../etc"] } })));
refused(() =>
  book(
    post({
      yard: { ids: Array.from({ length: 4 }, () => crypto.randomUUID()) },
    }),
  ),
);
refused(
  () => book(post({ floor: "gone" }), { ...chairs, delivery: true }),
  "The choices for “Which floor?” changed. Refresh and choose again.",
);
assert.equal(
  book(post({ floor: "b" }), { ...chairs, delivery: true }).find(
    (a) => a.q === "floor",
  ).text,
  "Upstairs",
);
assert.deepEqual(book(post({ yard: { later: true } })).at(-1), {
  q: "yard",
  ask: "Your yard",
  kind: "Photo",
  value: "",
  text: "Will be sent later",
  files: [],
  later: true,
});
assert.equal(
  book(post({ say: "x".repeat(900) })).find((a) => a.q === "say").text.length,
  500,
);
// Half typed, in a price check: counts as nothing.
assert.deepEqual(
  book(answerRows({ stairs: "Yes", steps: "2." }), chairs, {}).map((a) => a.q),
  ["stairs"],
);
// More than 10 photos on one booking.
{
  const many = {
      questions: Array.from({ length: 4 }, (_, i) => ({
        ...s.questions[5],
        id: "p" + i,
      })),
    },
    rows = (...counts) =>
      many.questions.map((q, i) => ({
        q: q.id,
        value: {
          ids: Array.from({ length: counts[i] }, () => crypto.randomUUID()),
        },
      }));
  assert.equal(
    readAnswers(many, chairs, rows(3, 3, 3, 1), { need: true }).length,
    4,
  );
  refused(
    () => readAnswers(many, chairs, rows(3, 3, 3, 2), { need: true }),
    "A booking can have 10 photos. Remove some.",
  );
}
// A long question is shortened, never the answer.
{
  const [l] = answerLines(
    [
      {
        q: "x",
        ask: "Q".repeat(150),
        kind: "Choose one",
        text: "T".repeat(60),
        charge: { amount: 1, each: false, items: [] },
      },
    ],
    [],
  );
  assert.equal(l.name.length, 150);
  assert.ok(l.name.endsWith("… " + "T".repeat(60)));
}

// Staff edit the order.
{
  const had = book(post()),
    staff = (rows, settings = s, r = chairs, was = had) =>
      readAnswers(settings, r, rows, { staff: true, old: was }),
    of = (list, q) => list.find((a) => a.q === q),
    dearer = structuredClone(s);
  dearer.questions[0].charge.amount = 9900;
  // Nothing sent: nothing changes, also when the price went up since.
  assert.deepEqual(staff(undefined, dearer), had);
  assert.deepEqual(staff([{ q: "stairs", value: "Yes" }], dearer), had);
  // Changed to No and back: today's price.
  const no = staff([{ q: "stairs", value: "No" }], dearer);
  assert.equal(of(no, "stairs").charge, undefined);
  assert.equal(
    of(staff([{ q: "stairs", value: "Yes" }], dearer, chairs, no), "stairs")
      .charge.amount,
    9900,
  );
  // Waived, and still waived after an edit about something else.
  const waived = staff([{ q: "stairs", value: "Yes", amount: 0 }]);
  assert.equal(answerCharge(waived, chairs.lines), 1800);
  assert.equal(
    answerCharge(
      staff([{ q: "say", value: "Hi" }], dearer, chairs, waived),
      chairs.lines,
    ),
    1800,
  );
  assert.equal(
    answerCharge(
      staff([{ q: "stairs", value: "Yes" }], dearer, chairs, waived),
      chairs.lines,
    ),
    1800,
  );
  refused(() => staff([{ q: "stairs", value: "Yes", amount: -5 }]));
  // No amount can be put on an answer that has no charge.
  assert.equal(
    of(staff([{ q: "say", value: "Hi", amount: 700 }]), "say").charge,
    undefined,
  );
  // Emptied: gone, without a complaint that it is required.
  assert.equal(of(staff([{ q: "stairs", value: "" }]), "stairs"), undefined);
  // The item it was about left the order: the charge goes with it. Photos stay.
  const tent = { ...chairs, lines: [line(2, 1)] };
  assert.deepEqual(
    staff(undefined, s, tent).map((a) => a.q),
    ["stairs", "steps", "yard"],
  );
  // Delivery switched off.
  const there = book(post({ floor: "b" }), { ...chairs, delivery: true });
  assert.ok(of(there, "floor"));
  assert.equal(of(staff(undefined, s, chairs, there), "floor"), undefined);
  // The question was removed from Settings: the answer and its charge stay until staff
  // change them.
  const none = { questions: [] };
  assert.deepEqual(staff(undefined, none, chairs), had);
  assert.equal(
    of(staff([{ q: "steps", value: "5" }], none), "steps").charge.amount,
    100,
  );
  assert.equal(
    of(staff([{ q: "stairs", value: "" }], none), "stairs"),
    undefined,
  );
  const sent = { ...chairs, delivery: true };
  refused(() => staff([{ q: "floor", value: "a" }], none, sent, there));
  // An order from before, saved again: the same words, now as an answer.
  assert.deepEqual(
    readAnswers(old, chairs, undefined, {
      staff: true,
      old: answersOf(before, old),
    }),
    answersOf(before, old),
  );
}
assert.deepEqual(
  sampleAnswers(s, { ...chairs, delivery: true }).map((v) => v.value),
  ["Yes", "Yes", "a", "1", "Rehearsal answer"],
);
assert.equal(
  readAnswers(
    { questions: s.questions.slice(0, 5) },
    chairs,
    sampleAnswers(s, chairs),
    { need: true },
  ).length,
  4,
);
// Words about the event: the question itself only when the answer is Yes.
assert.deepEqual(
  answerWords({
    answers: [
      { ask: "Is it a wedding?", text: "Yes" },
      { ask: "Is it a funeral?", text: "No" },
      { ask: "Kind of party", text: "Birthday" },
    ],
  }),
  ["Is it a wedding?", "No", "Birthday"],
);

// What a charge does to the money. 10 chairs at $2 for a day, stairs $25, tax 10%.
{
  const priced = (more = {}, setup = {}) => {
    const answers = setup.answers || book(post({ setup: "No", steps: "0" })),
      r = {
        c: 1,
        start: "2027-06-04",
        end: "2027-06-05",
        lines: [line(1, 10)],
        fee: 0,
        ...more,
      };
    r.extras = answerLines(answers, r.lines);
    priceOrder(
      {
        products: [{ id: 1 }],
        orders: [],
        groups: [],
        settings: { tax: 10, policy: "No deposit" },
        coupons: [
          {
            id: 1,
            name: "TEN",
            enabled: true,
            scope: "All products",
            kind: "Percentage",
            value: 1000,
            minimum: 4000,
          },
        ],
        people: [{ id: 1, discount: setup.discount || 0 }],
      },
      r,
    );
    return r;
  };
  const plain = priced();
  assert.deepEqual(
    [subtotal(plain), tax(plain), total(plain)],
    [4500, 450, 4950],
  );
  assert.equal(total(priced({ lines: [line(1, 10, { exempt: true })] })), 4750);
  // The charge counts toward the coupon's minimum, but the coupon is off the chairs only.
  assert.equal(total(priced({ code: "TEN" })), 4730);
  assert.equal(total(priced({}, { discount: 1000 })), 4455);
  assert.equal(
    dueNow({ upfront: "Percentage", upfrontAmount: 5000 }, plain),
    2475,
  );
  const setup = book(post({ stairs: "No", steps: "0" }));
  assert.equal(subtotal(priced({}, { answers: setup })), 2000 + 1500);
  assert.equal(
    subtotal(priced({ lines: [line(1, 20)] }, { answers: setup })),
    4000 + 3000,
  );
}

// An answer still belongs to its question while the kind and the choice are there.
{
  const color = {
    kind: "Choose one",
    options: [{ id: "red" }, { id: "blue" }],
  };
  assert.ok(fits(color, { kind: "Choose one", value: "red" }));
  assert.ok(!fits(color, { kind: "Choose one", value: "gold" }));
  assert.ok(!fits(color, { kind: "Short text", value: "red" }));
  assert.ok(fits({ kind: "Number" }, { kind: "Number", value: "3" }));
  assert.ok(!fits({ kind: "Number" }, { kind: "Short text", value: "3" }));
}

// ---------------------------------------------------------------- Quotes
{
  const today = "2026-06-02",
    draft = { status: "Draft", start: "2026-06-20" },
    asked = { ...draft, asked: "2026-06-01T10:00:00Z" },
    text = (o) => quoteText(o, today);
  // An ordinary draft, and one with a quote out through SignuDoc, read as today.
  assert.equal(text(draft), "");
  assert.equal(
    text({ ...draft, agreement: { kind: "quote", status: "sent" } }),
    "",
  );
  assert.equal(waiting(draft, today), false);
  assert.equal(text(asked), "Quote request");
  assert.equal(waiting(asked, today), true);
  assert.equal(waiting({ ...asked, start: today }, today), true);
  assert.equal(waiting({ ...asked, start: "2026-06-01" }, today), false);
  assert.equal(waiting({ ...asked, status: "Reserved" }, today), false);
  assert.equal(text({ ...asked, status: "Canceled" }), "");
  const sent = { ...asked, quote: { status: "sent", until: today } };
  assert.equal(waiting(sent, today), false);
  assert.equal(text(sent), "Quote sent");
  assert.equal(quoteText(sent, "2026-06-03"), "Quote ended");
  // The first payment of 200.00 at half, and of what is left once something was paid.
  const half = { upfront: "Percentage", upfrontAmount: 5000 },
    big = {
      lines: [],
      extras: [{ qty: 1, amount: 20000 }],
      fee: 0,
      discount: 0,
      tax: 0,
      paid: 0,
    };
  assert.equal(firstPayment(half, big), 10000);
  assert.equal(firstPayment(half, { ...big, paid: 4000 }), 16000);
  assert.equal(firstPayment(half, { ...big, paid: 10000 }), 0);
  assert.equal(firstPayment({ upfront: "Nothing" }, big), 0);
  assert.equal(firstPayment({ upfront: "Nothing" }, { ...big, paid: 1 }), 0);
  // Changed after it was sent: nobody can accept it until it is sent again.
  const changed = { ...sent, quote: { ...sent.quote, outdated: true } };
  assert.equal(text(changed), "Quote out of date");
  assert.equal(requestText(changed, today), "The store is changing your quote");
  assert.equal(quoteText(changed, "2026-06-03"), "Quote ended");
  assert.equal(
    text({
      status: "Draft",
      asked: "x",
      agreement: { status: "sent", outdated: true },
    }),
    "Quote out of date",
  );
  assert.equal(
    text({ ...draft, quote: { status: "accepted" } }),
    "Quote accepted, not reserved",
  );
  assert.equal(
    text({ ...asked, agreement: { status: "viewed" } }),
    "Quote sent",
  );
  assert.equal(
    text({ ...asked, agreement: { status: "declined" } }),
    "Quote ended",
  );
  assert.equal(
    waiting({ ...asked, agreement: { status: "sent" } }, today),
    false,
  );
  assert.equal(quoteUntil(draft, today), "2026-06-16");
  assert.equal(quoteUntil({ start: "2026-06-05" }, today), "2026-06-05");
}

// ---------------------------------------------------------------- Coupons
// A code says why it does not hold, with the amounts, and beside the code (`coupon`). A
// request nobody has paid uses nothing up for the customer who made it. Who used one before
// is said to a customer whose address it is for sure, and to the store.
{
  const code = (more) => ({
      id: 1,
      name: "SPRING15",
      kind: "Percentage",
      value: 1500,
      minimum: 20000,
      scope: "All products",
      ids: [],
      limit: 0,
      once: true,
      enabled: true,
      ...more,
    }),
    people = [
      { id: 1, email: "gwen@example.com" },
      { id: 2, email: "rob@example.com" },
      { id: 3, email: "gwen@example.com" },
    ],
    d = (orders = [], more, settings = {}) => ({
      settings: { currency: "USD", ...settings },
      products: [],
      kits: [],
      groups: [],
      rules: [],
      people,
      orders,
      coupons: [code(more)],
    }),
    had = (id, c, more) => ({
      id,
      c,
      code: "SPRING15",
      status: "Requested",
      paid: 0,
      ...more,
    }),
    // Somebody signed in is `c`, and a guest nobody.
    tries = (d, c, { rate = 20000, pub = true, start } = {}) => {
      const r = {
        c,
        codeBefore: !c,
        code: "SPRING15",
        start: start || "2027-05-10",
        end: "2027-05-11",
        lines: [{ id: 1, qty: 1, rate, basis: "Fixed" }],
      };
      try {
        priceOrder(d, r, pub);
        return r.discount;
      } catch (e) {
        assert.deepEqual([e.status, e.more], [400, { coupon: true }]);
        return e.message;
      }
    },
    [guest, gwen, rob] = [null, 3, 2];
  assert.equal(tries(d(), gwen), 3000);
  assert.equal(
    tries(d(), gwen, { rate: 13500 }),
    "SPRING15 needs at least $200 before tax. This rental comes to $135, so $65 is missing.",
  );
  assert.match(
    tries(d([], {}, { words: { booking: "event" } }), gwen, { rate: 13500 }),
    / This event comes to /,
  );
  for (const [dates, says] of [
    [{ start: "2027-05-11" }, "from Tue, May 11"],
    [{ end: "2027-05-10" }, "until Mon, May 10"],
    [
      { start: "2027-04-01", end: "2027-04-30" },
      "from Thu, Apr 1 until Fri, Apr 30",
    ],
  ])
    assert.equal(tries(d([], dates), gwen), `SPRING15 is for dates ${says}.`);
  // Requests nobody paid, and ones that ran out, give the code back to who made them.
  const free = [
    had(10, 1),
    had(11, 1, { status: "Canceled" }),
    had(12, 1, { status: "Draft" }),
  ];
  assert.equal(tries(d(free), gwen), 3000);
  assert.equal(tries(d(free, { limit: 1 }), gwen), 3000);
  // For everybody else a request holds its place among the uses that are left.
  assert.equal(tries(d(free, { limit: 1 }), rob), "Coupon limit reached.");
  assert.equal(tries(d(free, { limit: 1 }), guest), "Coupon limit reached.");
  // One that is paid, taken by the store, or being paid right now is a use.
  for (const more of [
    { paid: 5000 },
    { status: "Reserved" },
    { status: "Returned" },
  ]) {
    assert.equal(
      tries(d([had(10, 1, more)]), gwen),
      "You already used SPRING15. It works once for each customer.",
    );
    assert.equal(tries(d([had(10, 1, more)]), guest), 3000);
  }
  assert.equal(
    tries(d([had(10, 1, { checkout: { id: "cs_1" } })]), gwen),
    "Your earlier request has SPRING15, which works once for each customer. Pay for that one, or leave the code out here.",
  );
  assert.equal(tries(d([had(10, 1, { paid: 1 })]), rob), 3000);
  // What somebody only typed Gwen's address on takes nothing from her before it is paid or
  // taken, whatever card page is open for it. Of the uses that are left, an open card page
  // holds one for everybody.
  const typed = (more) => had(10, 1, { codeBefore: true, ...more }),
    page = { checkout: { id: "cs_1" } };
  assert.equal(tries(d([typed()]), gwen), 3000);
  assert.equal(tries(d([typed(page)]), gwen), 3000);
  assert.equal(tries(d([typed()], { limit: 1 }), gwen), 3000);
  assert.equal(
    tries(d([typed(page)], { limit: 1 }), gwen),
    "Coupon limit reached.",
  );
  for (const more of [{ paid: 1 }, { status: "Reserved" }])
    assert.match(tries(d([typed(more)]), gwen), /^You already used SPRING15/);
  // Staff read it about their customer, whichever of their records it is.
  assert.equal(
    tries(d([had(10, 1, { status: "Reserved" })]), gwen, { pub: false }),
    "This customer already used SPRING15. It works once for each.",
  );

  // Two requests with one code: whichever is paid first has it, and the other cannot be
  // paid with it any more.
  const one = had(20, 1),
    two = had(21, 3),
    both = (first, more) =>
      codeGone(d([{ ...one, ...first }, two], more), two)?.id;
  assert.equal(both({}), undefined);
  assert.equal(both({ paid: 100 }), 20);
  assert.equal(both({ status: "Reserved" }), 20);
  assert.equal(both({ status: "Canceled", paid: 100 }), undefined);
  assert.equal(both({ paid: 100, c: 2 }), undefined);
  assert.equal(both({ paid: 100 }, { once: false }), undefined);
  assert.equal(both({ paid: 100 }, { once: false, limit: 1 }), 20);
  assert.equal(both(page), 20);
  assert.equal(both({ ...page, codeBefore: true }), undefined);
  assert.equal(both({ paid: 100, codeBefore: true }), 20);
  assert.equal(
    codeGone(d([{ ...one, paid: 100 }]), { ...two, status: "Reserved" }),
    undefined,
  );

  // Nobody told a guest that their address used the code, so their order says it to the store,
  // on which one. They can pay whatever becomes of the others. Only another one of the same
  // record stands in the way.
  const sent = (orders, more) => {
    const all = d(orders, more),
      r = { ...had(30, 3), coupon: all.coupons[0], codeBefore: true };
    return [
      codeNote(all, r),
      codeGone({ ...all, orders: [r, ...orders] }, r)?.id,
    ];
  };
  const used = had(10, 1, { status: "Reserved" }),
    also = (on) =>
      `SPRING15 was also used with this email on ${on}. It works once per customer.`;
  assert.deepEqual(sent([]), ["", undefined]);
  assert.deepEqual(
    sent([used, had(11, 2), had(12, 1, { status: "Canceled" })]),
    [also("order #10"), undefined],
  );
  // One that came later counts too, and one of somebody who had typed the address as well.
  assert.deepEqual(sent([used, had(31, 1, { codeBefore: true, paid: 100 })]), [
    also("orders #10, #31"),
    undefined,
  ]);
  // What nobody paid has used nothing, such as the request they send again with other dates.
  for (const more of [{}, { codeBefore: true }, page, { status: "Draft" }])
    assert.equal(sent([had(10, 1, more)])[0], "");
  assert.deepEqual(sent([used], { once: false }), ["", undefined]);
  assert.deepEqual(sent([used], { once: false, limit: 1 }), ["", undefined]);
  assert.equal(sent([had(10, 3, { paid: 100 })])[1], 10);
  // An order of somebody who was told, or that the store wrote down, needs no note.
  assert.equal(codeNote(d([used]), { ...had(30, 3), coupon: code() }), "");
  // The store has read it, and prices the order again as often as it likes. Another code or
  // customer is another matter.
  const told = {
      ...had(30, 3),
      codeBefore: true,
      lines: [],
      start: "2027-05-10",
    },
    priced = (more, was) => {
      const r = {
        ...told,
        end: "2027-05-11",
        lines: [{ id: 1, qty: 1, rate: 20000, basis: "Fixed" }],
        ...more,
      };
      try {
        priceOrder(d([used]), r, false, was, told);
        return r.codeBefore;
      } catch (e) {
        return e.message;
      }
    };
  assert.equal(priced(), true);
  assert.equal(priced({ code: "" }), undefined);
  assert.equal(
    priced({ c: 1 }),
    "This customer already used SPRING15. It works once for each.",
  );
  assert.equal(priced({ c: 2 }), undefined);

  // What an email promises says what it takes, and not what is used up.
  const promise = (more, orders) => couponText(d(orders, more), "SPRING15");
  assert.equal(promise({}), "15% off orders from USD 200");
  assert.equal(
    promise({ kind: "Fixed amount", value: 1050, minimum: 0 }),
    "USD 10.50 off",
  );
  assert.equal(
    promise({ scope: "Specific products", minimum: 0, end: "2099-06-30" }),
    "15% off, on some equipment, for dates until Tue, Jun 30",
  );
  assert.equal(promise({ limit: 1 }, [had(10, 1)]), "");
  assert.equal(
    promise({ limit: 1 }, [had(10, 1, { status: "Canceled" })]),
    "15% off orders from USD 200",
  );
}

// ---------------------------------------------------------------- Jobs limit
// No limit: nothing to say anywhere.
{
  const d = { settings: {}, products: [], orders: [{ id: 1 }] };
  assert.equal(limitView(d), null);
  assert.equal(limitProblem(null, chairs), "");
  assert.deepEqual(countsBy(d), {});
  assert.deepEqual(places(null, chairs), []);
  assert.equal(mostOn(null, "2026-06-06"), null);
}
const today = "2026-06-01",
  sat = "2026-06-06",
  sun = "2026-06-07";
for (const raw of [null, "", {}, { day: "", slot: null, dates: [] }])
  assert.equal(cleanLimit(raw, today), null);
assert.deepEqual(cleanLimit({ day: "8" }, today), {
  counts: "Deliveries",
  back: false,
  day: 8,
  slot: null,
  minutes: 60,
  dates: [],
});
for (const raw of [
  { day: 0 },
  { day: 2.5 },
  { day: 1000 },
  { slot: 100 },
  { dates: [{ from: "2026-06-31", most: 1 }] },
  { dates: [{ from: sun, to: sat, most: 1 }] },
  { dates: [{ from: sat, to: sat, most: "" }] },
  { dates: [{ from: sat, to: sat, most: -1 }] },
  { dates: Array(61).fill({ from: sat, to: sat, most: 1 }) },
])
  refused(() => cleanLimit(raw, today));
refused(
  () =>
    cleanLimit(
      {
        dates: [
          { from: sat, to: sun, most: 1 },
          { from: "2026-06-05", to: sat, most: 0 },
        ],
      },
      today,
    ),
  "Sat, Jun 6 is in two special dates.",
);
const limit = (more) => ({
  counts: "Bookings",
  back: false,
  day: null,
  slot: null,
  minutes: 60,
  dates: [],
  ...more,
});
// Past special days are dropped, and a special day replaces the day's number.
assert.equal(
  cleanLimit(
    { dates: [{ from: "2026-05-30", to: "2026-05-31", most: 1 }] },
    today,
  ),
  null,
);
{
  const l = limit({ day: 8, dates: [{ from: sat, to: sun, most: 0 }] });
  assert.deepEqual(
    ["2026-06-05", sat, sun, "2026-06-08"].map((v) => mostOn(l, v)),
    [8, 0, 0, 8],
  );
}
// What counts as a job.
const job = (more) => ({
  status: "Reserved",
  start: sat,
  end: sat,
  timed: true,
  fromTime: "10:00",
  toTime: "16:00",
  delivery: true,
  lines: [line(1, 1)],
  ...more,
});
{
  const l = (more) => limit({ counts: "Deliveries", ...more }),
    kept = line(1, 1, { keep: true });
  assert.deepEqual(places(l(), job()), [{ day: sat, time: "10:00" }]);
  assert.deepEqual(places(l(), job({ delivery: false })), []);
  assert.equal(places(limit(), job({ delivery: false })).length, 1);
  assert.deepEqual(places(l(), job({ timed: false })), [
    { day: sat, time: null },
  ]);
  assert.deepEqual(places(l({ back: true }), job({ end: sun })), [
    { day: sat, time: "10:00" },
    { day: sun, time: "16:00", back: true },
  ]);
  assert.equal(places(l(), job({ end: sun })).length, 1);
  assert.equal(places(l({ back: true }), job()).length, 1);
  assert.equal(
    places(l({ back: true }), job({ end: sun, lines: [kept] })).length,
    1,
  );
  // A cart hold has only an item's id, so the item says whether it stays.
  const hold = job({ end: sun, lines: [{ id: 1, qty: 1 }] });
  assert.equal(
    places(l({ back: true }), hold, new Map([[1, { keep: true }]])).length,
    1,
  );
  assert.equal(places(l({ back: true }), hold, new Map([[1, {}]])).length, 2);
}
const store = (settings, orders = [], holds = []) => ({
  settings: { currency: "USD", ...settings },
  products: [{ id: 1, stock: 99 }],
  orders: orders.map((o, i) => ({ id: i + 1, ...o })),
  holds,
});
const see = (d, more) => limitView(d, { today, ...more });
{
  const d = store({ limit: limit({ day: 2 }) }, [
    job(),
    job({ status: "Requested" }),
    job({ status: "Draft" }),
    job({ status: "Canceled" }),
    job({ start: "2026-05-20", end: "2026-05-20" }),
  ]);
  assert.deepEqual(countsBy(d, { since: today }), { [sat]: 2 });
  const view = see(d);
  assert.deepEqual(view, {
    counts: "Bookings",
    back: false,
    pickup: true,
    full: [sat],
    closed: [],
    busy: {},
  });
  assert.equal(
    limitProblem(view, job()),
    "Sat, Jun 6 is fully booked. Choose another day.",
  );
  assert.equal(limitProblem(view, job({ start: sun, end: sun })), "");
  // The order being changed keeps its place; so do places it already had.
  assert.deepEqual(see(d, { omit: 1 }).full, []);
  assert.equal(
    limitProblem(view, job(), undefined, [{ day: sat, time: "10:00" }]),
    "",
  );
  // One that began before today still brings its things back today, and only that counts.
  const returning = store({ limit: limit({ day: 1, back: true }) }, [
    job({ start: "2026-05-31", end: today }),
  ]);
  assert.deepEqual(countsBy(returning, { since: today }), { [today]: 1 });
  // Holds count while they last.
  const held = store(
    { limit: limit({ day: 1 }) },
    [],
    [{ ...job(), until: Date.now() + 1000 }],
  );
  assert.deepEqual(see(held).full, [sat]);
  held.holds[0].until = Date.now() - 1;
  assert.deepEqual(see(held).full, []);
}
// In the customer's words.
{
  const full = [sat, sun],
    view = (more) => ({
      counts: "Deliveries",
      back: true,
      pickup: true,
      full,
      closed: [],
      busy: {},
      ...more,
    });
  assert.equal(
    limitProblem(view(), job()),
    "No deliveries left on Sat, Jun 6. Choose another day, or pick up your order.",
  );
  assert.equal(
    limitProblem(view({ pickup: false }), job()),
    "No deliveries left on Sat, Jun 6. Choose another day.",
  );
  assert.equal(limitProblem(view(), job({ delivery: false })), "");
  // Picking it up is no way out for something that is only delivered.
  assert.equal(
    limitProblem(view(), job(), new Map([[1, { id: 1, deliveryOnly: true }]])),
    "No deliveries left on Sat, Jun 6. Choose another day.",
  );
  assert.equal(
    limitProblem(
      view({ full: [], closed: [{ from: sat, to: sat }] }),
      job(),
      new Map([[1, { id: 1, deliveryOnly: true }]]),
    ),
    "No deliveries on Sat, Jun 6. Choose another day.",
  );
  assert.equal(
    limitProblem(view({ full: [sun] }), job({ end: sun })),
    "No collections left on Sun, Jun 7. Choose another return day.",
  );
  assert.equal(
    limitProblem(
      view({ counts: "Bookings", full: [], closed: [{ from: sat, to: sat }] }),
      job(),
    ),
    "We take no bookings for Sat, Jun 6. Choose another day.",
  );
}
// Close together: with one job an hour, 10:00 takes 9:01 to 10:59. With two, 10:00 and 10:30
// take 9:31 to 10:59.
{
  const taken = (slot, ...times) =>
      see(
        store(
          { limit: limit({ slot }) },
          times.map((fromTime) => job({ fromTime })),
        ),
      ),
    free = (view, ...times) =>
      times.filter((fromTime) => !limitProblem(view, job({ fromTime })));
  assert.deepEqual(taken(1, "10:00").busy, { [sat]: [[540, 660]] });
  assert.deepEqual(
    free(taken(1, "10:00"), "09:00", "09:01", "10:59", "11:00"),
    ["09:00", "11:00"],
  );
  assert.deepEqual(
    free(taken(2, "10:30", "10:00"), "09:30", "09:31", "10:59", "11:00"),
    ["09:30", "11:00"],
  );
  assert.deepEqual(taken(2, "10:00").busy, {});
  // An hour block would let 9:59 and 10:01 both through.
  assert.deepEqual(free(taken(1, "09:59"), "10:01"), []);
  // Exactly an hour apart is not within the hour.
  assert.deepEqual(taken(2, "10:00", "11:00").busy, {});
  assert.deepEqual(taken(1, "10:00", "10:30", "13:00").busy, {
    [sat]: [
      [540, 690],
      [720, 840],
    ],
  });
  assert.equal(
    limitProblem(taken(1, "10:00"), job()),
    "10:00 AM on Sat, Jun 6 is taken.",
  );
  // Two hours apart leaves exactly the hour between them.
  assert.deepEqual(free(taken(1, "10:00", "12:00"), "11:00", "11:01"), [
    "11:00",
  ]);
  // Rentals by the day have no time.
  assert.equal(limitProblem(taken(1, "10:00"), job({ timed: false })), "");
  // Free times beside a taken one, with the end moved along and inside opening hours.
  // These days lie ahead, because a day that has passed is never offered.
  const soon = date(30),
    near = (settings, more) =>
      nearTimes(
        settings,
        { ...taken(1, "10:00"), busy: { [soon]: [[540, 660]] } },
        job({ start: soon, end: soon, ...more }),
      );
  assert.deepEqual(near({}), [
    { fromTime: "09:00", end: soon, toTime: "15:00" },
    { fromTime: "11:00", end: soon, toTime: "17:00" },
  ]);
  assert.deepEqual(near({ opens: "10:00", closes: "20:00" }), [
    { fromTime: "11:00", end: soon, toTime: "17:00" },
  ]);
  assert.deepEqual(near({}, { fromTime: "10:10", toTime: "23:30" })[1], {
    fromTime: "11:00",
    end: date(31),
    toTime: "00:20",
  });
  assert.deepEqual(near({}, { timed: false }), []);
  assert.deepEqual(near({}, { start: date(-3), end: date(-3) }), []);
}
// The next open day passes full, closed and non-working days.
{
  const start = date(30),
    on = (n) => date(n, start),
    r = job({ start, end: on(1), timed: false }),
    view = {
      counts: "Bookings",
      back: false,
      pickup: true,
      full: [start, on(1)],
      closed: [{ from: on(2), to: on(3) }],
      busy: {},
    },
    weekday = (n) => new Date(on(n) + "T12:00:00").getDay(),
    week = [0, 1, 2, 3, 4, 5, 6].filter((n) => n !== weekday(4));
  assert.deepEqual(nextOpen({}, view, r), { start: on(4), end: on(5) });
  assert.deepEqual(nextOpen({ week }, view, r), { start: on(5), end: on(6) });
  assert.equal(
    nextOpen({}, { ...view, closed: [{ from: start, to: on(200) }] }, r),
    null,
  );
}
// Quick with many orders, and nothing in it tells how many or who.
{
  const d = store(
    { limit: limit({ counts: "Deliveries", day: 3, slot: 2, back: true }) },
    Array.from({ length: 20000 }, (_, i) =>
      job({
        start: date(i % 300, today),
        end: date((i % 300) + 1, today),
        fromTime: String(8 + (i % 9)).padStart(2, "0") + ":00",
        name: "Dana Reyes",
        address: "4 Oak St",
      }),
    ),
  );
  const began = performance.now(),
    view = see(d),
    took = performance.now() - began;
  assert.ok(took < 200, "limitView took " + Math.round(took) + " ms");
  assert.equal(view.full.length, 301);
  assert.deepEqual(Object.keys(view).sort(), [
    "back",
    "busy",
    "closed",
    "counts",
    "full",
    "pickup",
  ]);
  assert.ok(!/Dana|Oak|"id"/.test(JSON.stringify(view)));
}
// What staff read: the numbers, for the day or the time that has no room, and nothing about
// places the order holds already, days that have passed or orders that are no job.
{
  const jobs = (n) =>
      Array.from({ length: n }, (_, id) => job({ id, fromTime: "10:00" })),
    items = new Map(),
    full = (d, r, more) => limitFull(d, r, items, { today, ...more }),
    d = store({ limit: limit({ counts: "Bookings", day: 2 }) }, jobs(3)),
    on = dayText(job().start);
  assert.equal(
    full(d, job({ id: 9 })),
    on + " is full: 3 jobs, and you take 2.",
  );
  assert.equal(
    full(d, job({ id: 0 }), { omit: 0 }),
    on + " is full: 2 of 2 jobs.",
  );
  // One job a day: "3 of 1 job" would be no sentence.
  const single = store(
    { limit: limit({ counts: "Bookings", day: 1 }) },
    jobs(3),
  );
  assert.equal(
    full(single, job({ id: 9 })),
    on + " is full: 3 jobs, and you take 1.",
  );
  assert.equal(
    full({ ...single, orders: single.orders.slice(0, 1) }, job({ id: 9 })),
    on + " is full: 1 of 1 job.",
  );
  assert.equal(
    full(d, job({ id: 0 }), { omit: 0, had: placesOf(d, d.orders[0], items) }),
    "",
  );
  assert.deepEqual(placesOf(d, job({ status: "Draft" }), items), []);
  assert.deepEqual(placesOf(d, undefined, items), []);
  assert.equal(limitFull(d, job(), items, { today: date(1, job().end) }), "");
  assert.equal(full(store({ limit: null }, jobs(3)), job()), "");
  const start = job().start;
  assert.equal(
    full(
      store({
        limit: limit({ dates: [{ from: start, to: start, most: 0 }] }),
      }),
      job({ delivery: true }),
    ),
    "You take no jobs on " + on + ".",
  );
  assert.equal(
    full(
      store(
        { limit: limit({ counts: "Bookings", slot: 1, minutes: 90 }) },
        jobs(1),
      ),
      job({ fromTime: "11:00" }),
    ),
    "11:00 AM on " +
      on +
      " is too close to other jobs: you take 1 within 1.5 hours.",
  );
  assert.equal(
    takeAnyway(on + " is full: 3 jobs, and you take 2."),
    "tick “Take it anyway” to add one more.",
  );
  assert.equal(
    takeAnyway("11:00 AM is too close to other jobs."),
    "tick “Take it anyway” to add this one.",
  );
}
assert.deepEqual([30, 60, 90, 120].map(stretchText), [
  "30 minutes",
  "1 hour",
  "1.5 hours",
  "2 hours",
]);
// A request for a quote may ask for a full day and a taken time, and not for a closed day.
{
  const view = {
      counts: "Bookings",
      back: false,
      pickup: true,
      full: [job().start],
      closed: [],
      busy: { [job().start]: [[540, 660]] },
    },
    shut = { from: job().start, to: job().start };
  assert.notEqual(limitProblem(view, job()), "");
  assert.equal(limitProblem(onlyClosed(view), job()), "");
  assert.notEqual(
    limitProblem(onlyClosed({ ...view, closed: [shut] }), job()),
    "",
  );
  assert.equal(onlyClosed(null), null);
}
// What the link of an emailed quote leads to, and what the customer's own list says.
{
  const on = "2026-06-10",
    quote = (more, order) => ({
      status: "Draft",
      asked: "2026-06-01T10:00:00.000Z",
      quote: { status: "sent", until: on, ...more },
      ...order,
    });
  for (const [o, state, text] of [
    [quote(), "open", "Quote sent, see your email"],
    [quote({ until: "2026-06-09" }), "ended", "Quote ended"],
    [quote({ outdated: true }), "changed", "The store is changing your quote"],
    [quote({ status: "withdrawn" }), "closed", "Quote ended"],
    [
      quote({ status: "accepted", until: "2026-06-09", outdated: true }),
      "accepted",
      "Quote accepted, the store will confirm",
    ],
    [quote({ status: "accepted" }, { status: "Reserved" }), "accepted", ""],
    [
      quote({}, { status: "Canceled", declined: { at: on, message: "" } }),
      "open",
      "Declined",
    ],
  ]) {
    assert.equal(quoteState(o, on), state);
    assert.equal(requestText(o, on), text);
  }
  assert.equal(
    requestText({ status: "Draft", asked: "2026-06-01T10:00:00.000Z" }, on),
    "Quote requested",
  );
}

// ---------------------------------------------------------------- Postal codes and photos
for (const [address, code] of [
  ["12 Oak St, Tampa, FL 33602", "33602"],
  ["12 Oak St, Tampa, FL 33602-1234, USA", "33602-1234"],
  ["1 King St W, Toronto ON M5H 1A1", "M5H 1A1"],
  ["1 King St W, Toronto ON M5H1A1, Canada", "M5H1A1"],
  ["10 Downing St, London SW1A 2AA", "SW1A 2AA"],
  ["5 High St, Leeds ls1 4ap, United Kingdom", "ls1 4ap"],
  ["7 George St, Sydney NSW 2000", "2000"],
  ["7 St Georges Tce, Perth WA 6000, Australia", "6000"],
  ["12 Oak St, Suite 2000", ""],
  ["12 Oak St, Unit B2 2nd", ""],
  ["12345 Oak St, Tampa FL", ""],
  ["", ""],
  [undefined, ""],
])
  assert.equal(postalIn(address), code, address);
assert.deepEqual(pictures({}), []);
assert.deepEqual(pictures({ photo: "data:x", photos: [] }), [
  { src: "data:x", small: "data:x", alt: "" },
]);
assert.deepEqual(
  pictures({ photo: "data:x", photos: [{ id: "a", alt: "Red" }, { id: "b" }] }),
  [
    { id: "a", src: "/files?id=a", small: "/files?id=a&s=1", alt: "Red" },
    { id: "b", src: "/files?id=b", small: "/files?id=b&s=1", alt: "" },
  ],
);
assert.equal(photoUrl("a"), "/files?id=a");
assert.equal(KINDS.certificate, "Certificate of insurance");
console.log("checkout rules: all assertions passed");
