// What goes to QuickBooks (server/books.mjs), without a server or QuickBooks: random bookings
// are lived through one event at a time and sent at random moments to a small set of books,
// which must then say what Relay says, to the cent. Then exact examples.
import assert from "node:assert/strict";
import { date, typed } from "./app/lib.js";
import {
  bookOf,
  centsOf,
  customerBody,
  customerNames,
  invoiceBody,
  latin,
  mark,
  paymentBody,
  quoted,
  readOff,
  refundBody,
  tagOf,
  todo,
  tookBack,
  want,
} from "./server/books.mjs";
import { born, compare, deliver, dice, happen, redate } from "./books-life.mjs";
const sum = (list, of = (v) => v) => list.reduce((n, v) => n + of(v), 0);

const seen = {},
  LIVES = Number(process.env.LIVES) || 8000;
for (let n = 1; n <= LIVES; n++) {
  const d = dice(n * 7919),
    first = "2026-05-" + String(d.int(1, 28)).padStart(2, "0"),
    store = [born(d, 1, first), born(d, 2, first)],
    state = store.map(() => ({
      sent: {},
      books: { invoice: null, payments: {}, refunds: {} },
    })),
    said = [];
  let day = "2026-04-01",
    closed = "";
  const say = () => JSON.stringify({ n, said, store, state }),
    send = (k) =>
      deliver(store[k], state[k].sent, state[k].books, {
        today: "2026-12-31",
        closed,
        old: n % 3 === 0,
      });
  for (let i = d.int(1, 14); i--;) {
    const k = d.int(0, 1);
    day = date(d.int(0, 6), day);
    const did = happen(d, store[k], day, store);
    if (!did) continue;
    said.push(did + (k + 1));
    seen[did] = (seen[did] || 0) + 1;
    if (d.chance() < 0.35) send(d.int(0, 1));
    if (d.chance() < 0.03) closed = date(-3, day);
  }
  store.forEach((o, k) => {
    const book = send(k),
      { sent, books } = state[k];
    const how = compare(o, books, say);
    seen[how] = (seen[how] || 0) + 1;
    if (!book) return assert.ok(!books.invoice && !o.paid, say());
    // Once everything is there, nothing is left to do, and asking again asks the same.
    const again = bookOf(o, { today: "2026-12-31", closed, sent });
    assert.equal(want(again), want(book), say());
    // Books closed later move nothing that is there.
    const later = bookOf(o, {
      today: "2026-12-31",
      closed: "2026-12-30",
      sent,
    });
    assert.deepEqual(todo(later, sent), [], say());
    assert.equal(want(later), want(book));
    // Staff put a day right once all is there: that day changes, and nothing else does. Only what
    // was taken back on the same day, and so never sent, can go over now.
    const at = o.payments.flatMap((p, i) => (typed(p) ? [i] : []));
    if (!at.length || !redate(d, o, d.pick(at), "2026-12-30")) return;
    const next = todo(bookOf(o, { today: "2026-12-31", closed, sent }), sent),
      kinds = next.map((s) => s.kind);
    assert.ok(
      kinds.includes("payment") || kinds.every((kind) => kind === "date"),
      kinds + say(),
    );
    seen.days = (seen.days || 0) + kinds.length;
    send(k);
    compare(o, books, say);
  });
}
for (const how of [
  ...["canceled", "open", "paid", "given", "fails", "credit"],
  ...["late", "redate", "days"],
])
  assert.ok(seen[how] > 50, how + " " + JSON.stringify(seen));
console.log(JSON.stringify(seen));

// ---- Exact examples. $100.00 of chairs and $8.00 tax
const order = (more) => ({
    id: 1042,
    c: 1,
    status: "Reserved",
    start: "2026-06-06",
    end: "2026-06-07",
    created: "2026-05-01",
    lines: [{ id: 1, name: "Chair", qty: 10, rate: 1000, basis: "Fixed" }],
    extras: [],
    tax: 8,
    payments: [],
    paid: 0,
    ...more,
  }),
  paid = (...rows) => ({
    payments: rows.map(([date, amount, method = "Cash", more]) => ({
      date,
      amount,
      method,
      ...more,
    })),
    paid: sum(rows, ([, amount]) => amount),
  }),
  today = "2026-06-30",
  look = (o, more) => bookOf(o, { today, ...more }),
  short = (book) => ({
    invoice: book.invoice.void
      ? "void"
      : [
          book.invoice.total,
          book.invoice.tax,
          book.invoice.date,
          ...book.invoice.lines.map(
            (l) => l.item + " " + l.cents + (l.taxed ? " taxed" : ""),
          ),
        ],
    payments: book.payments.map((p) => [p.cents, p.date]),
    refunds: book.refunds.map((r) => [r.cents, r.tax, r.date]),
  });
// Paid in two parts, $40.00 given back: the sale stays, the refund has its share of the tax.
assert.deepEqual(
  short(
    look(
      order(
        paid(["2026-05-02", 5000], ["2026-05-20", 5800], ["2026-05-21", -4000]),
      ),
    ),
  ),
  {
    invoice: [10800, 800, "2026-06-06", "rental 10000 taxed"],
    payments: [
      [5000, "2026-05-02"],
      [5800, "2026-05-20"],
    ],
    refunds: [[4000, 296, "2026-05-21"]],
  },
);
// A card is a card, whichever company took it. With a test key of Square no money moved, so nothing
// of that reaches the books.
{
  const rows = (book) => [
      ...book.payments.map((p) => [p.cents, p.memo]),
      ...book.refunds.map((r) => [r.cents, r.memo]),
    ],
    by = (method, mark) =>
      rows(
        look(
          order(
            paid(
              ["2026-05-02", 5000, method, { pi: mark + "a" }],
              ["2026-05-03", -2000, method, { pi: mark + "a", refund: "r" }],
              ["2026-05-04", 700],
            ),
          ),
        ),
      );
  assert.deepEqual(by("Square", "sq:SHOP/"), by("Stripe", "pi_"));
  assert.deepEqual(
    by("Square test", "sq:test-SHOP/").map(([cents]) => cents),
    [700],
  );
}
// Paid again after that: the customer had owed the $40.00, so it is on the invoice.
assert.deepEqual(
  short(
    look(
      order(
        paid(
          ["2026-05-02", 10800],
          ["2026-05-21", -4000],
          ["2026-05-22", 4000],
        ),
      ),
    ),
  ).invoice,
  [14800, 1096, "2026-06-06", "rental 10000 taxed", "refunds 3704 taxed"],
);
// The same as soon as the store says that they pay it again: $40.00 of it is open.
assert.deepEqual(
  short(
    look(
      order(
        paid(
          ["2026-05-02", 10800],
          ["2026-05-21", -4000, "Cash", { owed: true }],
        ),
      ),
    ),
  ).invoice,
  [14800, 1096, "2026-06-06", "rental 10000 taxed", "refunds 3704 taxed"],
);
// Canceled, half kept: no sale any more. The tax in what was kept is not income.
{
  const o = order({
      status: "Canceled",
      canceledOn: "2026-05-30",
      ...paid(["2026-05-02", 10800], ["2026-05-30", -5400]),
    }),
    book = look(o);
  assert.equal(book.invoice.total, 10800);
  assert.equal(book.invoice.date, "2026-05-30");
  assert.equal(book.payments[0].cents, 10800);
  assert.equal(book.refunds[0].cents, 5400);
  const kept = (lines) =>
    sum(lines, (l) => (l.item === "canceledtax" ? l.cents : 0));
  assert.equal(
    kept(book.invoice.lines) - sum(book.refunds, (r) => kept(r.lines)),
    400,
  );
  // Nothing was paid: nothing is sent, and what was sent is voided.
  assert.equal(
    look(order({ status: "Canceled", canceledOn: "2026-05-30" })),
    null,
  );
  assert.deepEqual(
    todo(
      look(order({ status: "Canceled" }), {
        sent: { invoice: { id: "1", hash: "x" } },
      }),
      { invoice: { id: "1", hash: "x" } },
    ),
    [{ kind: "void" }],
  );
}
// Typed in by mistake and taken back the same day: nobody sees either.
assert.deepEqual(
  short(look(order(paid(["2026-05-02", 10800], ["2026-05-02", -10800]))))
    .payments,
  [],
);
// The same on two days is money that came and went.
assert.equal(
  look(order(paid(["2026-05-02", 10800], ["2026-05-03", -10800]))).refunds
    .length,
  1,
);
// A payment of last Friday that was typed in today and taken back today. Relay's own reports have
// it on both days, and so do the books.
const typedIn = { entered: "2026-05-20" };
assert.deepEqual(
  short(
    look(
      order(
        paid(
          ["2026-05-15", 10800, "Cash", typedIn],
          ["2026-05-20", -10800, "Cash"],
        ),
      ),
    ),
  ).refunds,
  [[10800, 800, "2026-05-20"]],
);
// With the day of the payment on the refund too, nobody sees either. And when one of the two gets
// another day later, both go over after all.
{
  const o = (back) =>
    order(
      paid(
        ["2026-05-15", 10800, "Cash", typedIn],
        [back, -10800, "Cash", typedIn],
      ),
    );
  assert.deepEqual(todo(look(o("2026-05-15"))), [{ kind: "invoice" }]);
  assert.deepEqual(
    todo(look(o("2026-05-16"))).map((s) => s.kind),
    ["invoice", "payment", "refund"],
  );
  // One that went over before the other was typed: then both are there, on one day.
  assert.deepEqual(
    todo(
      look(o("2026-05-15"), {
        sent: { 0: { id: "7", cents: 10800, day: "2026-05-15" } },
      }),
      { 0: { id: "7", cents: 10800, day: "2026-05-15" } },
    ).map((s) => s.kind),
    ["invoice", "refund"],
  );
}
// Two payments of one day are two payments, whenever they were typed in.
assert.deepEqual(
  short(
    look(
      order(paid(["2026-05-15", 5400], ["2026-05-15", 5400, "Cash", typedIn])),
    ),
  ).payments,
  [
    [5400, "2026-05-15"],
    [5400, "2026-05-15"],
  ],
);
// Another day for what is there already is one step for each, with the real day beside it where the
// books are closed. What Relay noted before staff could choose has no day of its own.
{
  const o = (first, second) =>
      order(
        paid(
          ["2026-05-15", 10800, "Cash", first],
          ["2026-05-20", -5000, "Cash", second],
        ),
      ),
    invoice = look(o()).invoice,
    sent = {
      invoice: {
        id: "1",
        who: 1,
        total: 10800,
        day: invoice.day,
        date: invoice.date,
        hash: mark(invoice),
      },
      0: { id: "2", cents: 10800, date: "2026-05-15" },
      1: {
        id: "3",
        cents: 5000,
        date: "2026-05-20",
        day: "2026-05-20",
        split: [370, 4630, 0],
      },
    },
    asks = (o, had = sent, more) =>
      todo(look(o, { sent: had, ...more }), had).map((s) => [
        s.kind,
        s.of,
        s.row.i,
        s.row.date,
      ]);
  assert.deepEqual(asks(o()), []);
  // A change without a clear answer may be there, also when Relay is back to what it was.
  const unsure = (i) => ({ ...sent, [i]: { ...sent[i], maybe: {} } });
  assert.deepEqual(asks(o(), unsure(0)), [
    ["date", "payment", 0, "2026-05-15"],
  ]);
  assert.deepEqual(asks(o(), unsure(1)), [["date", "refund", 1, "2026-05-20"]]);
  assert.deepEqual(
    todo(look(o(), { sent: unsure("invoice") }), unsure("invoice")),
    [{ kind: "change" }],
  );
  assert.deepEqual(asks(o({ date: "2026-05-14", entered: "2026-05-15" })), [
    ["date", "payment", 0, "2026-05-14"],
  ]);
  assert.deepEqual(
    asks(
      o(
        { date: "2026-05-14", entered: "2026-05-15" },
        { date: "2026-05-18", entered: "2026-05-20" },
      ),
      sent,
      { closed: "2026-05-16" },
    ),
    [
      ["date", "payment", 0, "2026-05-17"],
      ["date", "refund", 1, "2026-05-18"],
    ],
  );
  // Once it is there and noted, nothing is left; and the first day again is a step too.
  const there = {
    ...sent,
    0: { ...sent[0], date: "2026-05-14", day: "2026-05-14" },
  };
  assert.deepEqual(
    asks(o({ date: "2026-05-14", entered: "2026-05-15" }), there),
    [],
  );
  assert.deepEqual(asks(o(), there), [["date", "payment", 0, "2026-05-15"]]);
  // Books that were closed since move nothing.
  assert.deepEqual(asks(o(), sent, { closed: "2026-06-30" }), []);
}
// A refund that may be a gift is no part of the invoice. Its share of the tax was worked out after
// two payments. With a day between them it comes to a cent less, which is no news for the invoice.
{
  const o = (back) =>
      order(
        paid(
          ["2026-05-02", 5000],
          ["2026-05-20", 5800],
          ["2026-05-21", -1007, "Cash", back],
        ),
      ),
    sent = {},
    books = { invoice: null, payments: {}, refunds: {} };
  deliver(o(), sent, books, { today });
  const moved = o({ date: "2026-05-03", entered: "2026-05-21" });
  assert.deepEqual(
    todo(look(moved, { sent }), sent).map((s) => s.kind),
    ["date"],
  );
}
// A booking canceled before Relay noted when has its invoice on the day the last money was typed
// in, whatever day that money has now.
{
  const day = (date, more) =>
    look(
      order({
        status: "Canceled",
        ...paid(["2026-05-02", 10800], [date, -5800, "Cash", more]),
      }),
    ).invoice.day;
  assert.equal(day("2026-05-20"), "2026-05-20");
  assert.equal(day("2026-05-11", { entered: "2026-05-20" }), "2026-05-20");
}
// A rain check: no money moves, and both sides say so.
{
  const from = look(
      order({
        id: 7,
        status: "Canceled",
        canceledOn: "2026-05-30",
        ...paid(["2026-05-02", 10800], ["2026-05-30", -10800, "Moved to #8"]),
      }),
    ),
    to = look(
      order({ id: 8, ...paid(["2026-05-30", 10800, "Rain check from #7"]) }),
    );
  assert.equal(
    from.refunds[0].note,
    "Relay booking 7, moved to booking 8. No money left your account.",
  );
  assert.equal(
    to.payments[0].note,
    "Relay booking 8, rain check from booking 7. No money reached your account.",
  );
}
// What goes over, and what does not yet.
for (const status of ["Draft", "Quoted", "Requested", "Expired"])
  assert.equal(look(order({ status })), null, status);
assert.equal(look(order({ start: "2026-07-06" })), null, "not started, unpaid");
assert.ok(look(order({ start: "2026-07-06", ...paid(["2026-05-02", 1]) })));
assert.equal(
  look(order(), { since: "2026-06-07" }),
  null,
  "before the first day",
);
assert.ok(look(order(), { since: "2026-06-06" }));
// Books closed up to June 10: what is new goes on the day after, with its real day beside it.
{
  const book = look(order(paid(["2026-05-02", 10800])), {
    closed: "2026-06-10",
  });
  assert.equal(book.invoice.date, "2026-06-11");
  assert.equal(
    book.invoice.note,
    "Relay booking 1042. Real date June 6, 2026.",
  );
  assert.equal(book.payments[0].date, "2026-06-11");
  assert.equal(
    book.payments[0].note,
    "Relay booking 1042, cash. Real date May 2, 2026.",
  );
}
// Every note says whose it is: by the number, and by the mark that no other booking gets.
{
  const mark = "3f9a1c07be",
    book = look(
      order({ mark, ...paid(["2026-05-02", 10800], ["2026-05-03", -100]) }),
      { closed: "2026-05-02" },
    );
  assert.deepEqual(
    [book.invoice, ...book.payments, ...book.refunds].map((v) => v.note),
    [
      "Relay booking 1042 (ref 3f9a1c07be)",
      "Relay booking 1042 (ref 3f9a1c07be), cash. Real date May 2, 2026.",
      "Relay booking 1042 (ref 3f9a1c07be), refund, cash",
    ],
  );
  // It alone is no change, so an update of Relay sends nothing again.
  assert.equal(
    want(book),
    want(
      look(order({ ...paid(["2026-05-02", 10800], ["2026-05-03", -100]) }), {
        closed: "2026-05-02",
      }),
    ),
  );
  for (const [note, tag] of [
    ["Relay booking 1042", { id: 1042, mark: null }],
    ["Relay booking 1042, cash", { id: 1042, mark: null }],
    ["Relay booking 1042. Real date June 6, 2026.", { id: 1042, mark: null }],
    ["Voided - Relay booking 1042", { id: 1042, mark: null }],
    ["Relay booking 1042 (ref 3f9a1c07be), refund", { id: 1042, mark }],
    ["Voided - Relay booking 1042 (ref 3f9a1c07be)", { id: 1042, mark }],
    // Something typed in front of it changes nothing: nobody else has the mark.
    ["Paid. Relay booking 1042 (ref 3f9a1c07be)", { id: 1042, mark }],
    // Without the mark it has to be Relay's own note, or nobody knows (mark "").
    ["See Relay booking 1042", { id: 1042, mark: "" }],
    ["Relay booking 1042 and 1043", { id: 1042, mark: "" }],
    ["Relay booking 1042 paid by check", { id: 1042, mark: "" }],
    ["Relay booking", null],
    ["", null],
    [undefined, null],
  ])
    assert.deepEqual(tagOf({ PrivateNote: note }), tag, note);
  // The number Relay gives an invoice, when nothing is left of the note.
  for (const [DocNumber, PrivateNote, tag] of [
    ["R1042", "Thank you", { id: 1042, mark: "" }],
    ["R1042", "Relay booking 7 (ref 3f9a1c07be)", { id: 7, mark }],
    ["1042", "Thank you", null],
    ["R1042-2", undefined, null],
  ])
    assert.deepEqual(tagOf({ DocNumber, PrivateNote }), tag, DocNumber);
}
// The requests themselves.
{
  const company = {
      items: { rental: "11", refunds: "12", tax: "13" },
      usesTax: true,
      rate: "3",
      deposit: "4",
      numbers: true,
      currency: "",
    },
    book = look(
      order({
        lines: [
          { id: 1, name: "Zażółć “x”", qty: 3, rate: 333, basis: "Fixed" },
          { id: 2, name: "Tent", qty: 1, rate: 5000, exempt: true },
        ],
        ...paid(["2026-05-02", 1079], ["2026-05-03", -100]),
      }),
    ),
    invoice = invoiceBody(book.invoice, 5, company, 1042),
    text = JSON.stringify(invoice);
  for (const word of ["UnitPrice", "Qty", "GlobalTaxCalculation", "BillEmail"])
    assert.ok(!text.includes(word), word);
  assert.deepEqual(
    [
      invoice.AllowOnlineCreditCardPayment,
      invoice.AllowOnlineACHPayment,
      invoice.EmailStatus,
      invoice.DocNumber,
      invoice.PrivateNote,
    ],
    [false, false, "NotSet", "R1042", "Relay booking 1042"],
  );
  assert.deepEqual(
    invoice.Line.map((l) => [
      l.Amount,
      l.Description,
      l.SalesItemLineDetail.TaxCodeRef.value,
    ]),
    [
      [9.99, '3 × Zazólc "x"', "TAX"],
      [50, "1 × Tent", "NON"],
    ],
  );
  assert.deepEqual(invoice.TxnTaxDetail, {
    TotalTax: 0.8,
    TxnTaxCodeRef: { value: "3" },
  });
  assert.ok(
    !(
      "DocNumber" in
      invoiceBody(book.invoice, 5, { ...company, numbers: false }, 1042)
    ),
  );
  // Sales tax off over there: the tax is a line, and nothing is taxed.
  const own = invoiceBody(book.invoice, 5, { ...company, usesTax: false }, 1);
  assert.ok(!own.TxnTaxDetail);
  assert.deepEqual(
    own.Line.map((l) => [
      l.Amount,
      l.SalesItemLineDetail.ItemRef.value,
      l.SalesItemLineDetail.TaxCodeRef.value,
    ]),
    [
      [9.99, "11", "NON"],
      [50, "11", "NON"],
      [0.8, "13", "NON"],
    ],
  );
  assert.deepEqual(paymentBody(book.payments[0], 5, company, 77), {
    CustomerRef: { value: "5" },
    TxnDate: "2026-05-02",
    TotalAmt: 10.79,
    PrivateNote: "Relay booking 1042, cash",
    DepositToAccountRef: { value: "4" },
    Line: [{ Amount: 10.79, LinkedTxn: [{ TxnId: "77", TxnType: "Invoice" }] }],
  });
  const refund = refundBody(book.refunds[0], 5, company);
  assert.equal(
    centsOf(sum(refund.Line, (l) => l.Amount)) +
      centsOf(refund.TxnTaxDetail?.TotalTax || 0),
    100,
  );
  assert.ok(refund.Line.every((l) => l.Amount > 0));
  // Read back from there, it is what was sent, also when the booking's tax is another by now.
  const back = {
      i: 1,
      cents: 1100,
      date: "2026-05-02",
      note: "Relay booking 1042, refund, cash",
      tax: 80,
      lines: [
        { item: "refunds", text: "Refund", cents: 900, taxed: true },
        { item: "refunds", text: "Refund", cents: 100 },
        { item: "canceledtax", text: "Sales tax in money kept", cents: 20 },
      ],
    },
    read = (usesTax, meant) =>
      tookBack(
        { ...refundBody(back, 5, { ...company, usesTax }), TotalAmt: 11 },
        meant,
        usesTax,
      );
  assert.deepEqual(read(true, [0, 0, 0]), [80, 900, 20]);
  assert.deepEqual(read(false, [80, 900, 20]), [80, 900, 20]);
  assert.deepEqual(read(false, [0, 5000, 0]), [80, 900, 20]);
  assert.deepEqual(read(false, [0, 0, 0]), [80, 900, 20]);
  // Of one line without tax it cannot be told, so it is what the booking has now.
  back.lines = [{ item: "refunds", text: "Refund", cents: 1100 }];
  back.tax = 0;
  assert.deepEqual(read(false, [0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(read(false, [0, 5000, 0]), [0, 1100, 0]);
  // The same total with another tax is not the same invoice.
  const sale = (tax, cents) =>
    readOff(
      invoiceBody(
        {
          ...book.invoice,
          tax,
          lines: [{ item: "rental", text: "Tent", cents, taxed: true }],
        },
        5,
        company,
        1042,
      ),
    );
  assert.equal(sale(80, 1000), sale(80, 1000));
  assert.notEqual(sale(80, 1000), sale(0, 1080));
}
// Names, letters and queries.
assert.equal(latin("Łódź – “Ünï” 桌子 \u0000x"), 'Lódz - "Ünï" x');
assert.deepEqual(customerNames({ id: 9, name: "A: B\tC", email: "a@b.co" }), [
  "A B C",
  "A B C (a@b.co)",
  "A B C (Relay 9)",
]);
assert.deepEqual(customerNames({ id: 9, name: "桌子" }), [
  "Relay customer 9",
  "Relay customer (Relay 9)",
]);
assert.deepEqual(
  customerBody({ id: 9, email: "桌@b.co", phone: "555 0100" }, "X", {
    currency: "USD",
  }),
  {
    DisplayName: "X",
    PrimaryPhone: { FreeFormNumber: "555 0100" },
    CurrencyRef: { value: "USD" },
  },
);
// An address QuickBooks refuses would hold up the booking, so it stays here.
for (const email of [
  "dana@example.com.",
  "dana@@example.com",
  "a@b.co,c@d.co",
  "<dana@b.co>",
  "da..na@b.co",
  "x".repeat(96) + "@b.co",
])
  assert.deepEqual(customerBody({ id: 9, email }, "X", {}), {
    DisplayName: "X",
  });
const reach = { id: 9, email: "Dana.O'Neil+1@b.co", phone: "555 0100" };
assert.deepEqual(customerBody(reach, "X", {}).PrimaryEmailAddr, {
  Address: "Dana.O'Neil+1@b.co",
});
assert.deepEqual(customerBody(reach, "X", {}, true), { DisplayName: "X" });
assert.equal(quoted("O'Neil \\ Co"), "'O\\'Neil \\\\ Co'");
console.log("QuickBooks bookings: exact examples pass");
