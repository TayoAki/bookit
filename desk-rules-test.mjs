// What the pages work out by themselves: whether a change may go again after somebody else
// saved something, what the page says when both changed the same, how orders and customers
// are found, what an imported file says, and what "Needs attention" on Overview lists. No
// server or database.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { attention } from "./app/attention.js";
import {
  everybody,
  findDocuments,
  findPeople,
  has,
  searchOrders,
} from "./app/find.js";
import { fileText, parseCSV } from "./app/csv.js";
import {
  madeBy,
  meanwhile,
  post,
  typedOrder,
  unchanged,
  written,
} from "./app/same.js";
import { operate, setStatus } from "./app/ops.js";
import { failedRefunds } from "./app/refunds.js";
import { requests } from "./app/waits.js";
import { words } from "./app/words.js";
import { wholeForm } from "./app/api/settings.js";
const our = words({}),
  // What a row of "Needs attention" says: what it is, and the line below that.
  told = (rows) =>
    rows.map((r) => (r.title + " | " + r.line).replaceAll("\u00a0", " "));

// ---- A store with four people, two items and three orders
const chair = { id: 1, name: "Chair", rate: 500, stock: 20, deposit: 0 },
  table = { id: 2, name: "Round table", rate: 900, stock: 5, deposit: 0 },
  line = (p, qty) => ({ id: p.id, name: p.name, rate: p.rate, qty }),
  order = (id, c, more) => ({
    id,
    c,
    start: "2027-05-01",
    end: "2027-05-02",
    status: "Reserved",
    paid: 0,
    lines: [line(chair, 4)],
    ...more,
  }),
  store = () => ({
    rev: 7,
    settings: { name: "Lake", tax: 6 },
    products: [chair, table],
    people: [
      {
        id: 1,
        name: "José Muñoz",
        email: "jose@example.com",
        phone: "(231) 555-0200",
        address: "12 Oak St, Tampa, FL 33602",
      },
      { id: 2, name: "Derek Nolan", email: "derek@example.com", phone: "" },
      { id: 3, name: "Derek Nolan", email: "DEREK@example.com", phone: "7" },
      { id: 4, name: "Ann Oak", email: "", phone: "+44 (0)20 7946 0018" },
      { id: 5, name: "Mrs Nolan", email: "derek@example.com", phone: "" },
    ],
    orders: [
      order(451, 2),
      order(145, 1),
      order(45, 4, {
        delivery: true,
        address: "4 Elm St, London",
        zip: "SW1A 1AA",
        area: "Westminster",
        tags: "vip",
        lines: [line(table, 1)],
      }),
    ],
    documents: [
      { id: 45, kind: "Invoice", name: "Ann", order: { id: 9 } },
      { id: 2, kind: "Invoice", name: "Ann", order: { id: 45 } },
      { id: 3, kind: "Quote", name: "Bo", order: { id: 145 } },
    ],
    coupons: [{ id: 1, name: "SPRING", value: 500 }],
    blocks: [],
    tasks: [],
    rulesets: [],
    templates: {},
    clients: [],
    outbox: [],
  });

// ---- Finding
const d = store(),
  ids = (q) => searchOrders(d, d.orders, q).map((o) => o.id);
assert.deepEqual(ids(""), [451, 145, 45]);
for (const [q, found] of Object.entries({
  "#45": [45],
  "# 45": [45],
  // The one with exactly this number first, then those that have it in theirs.
  45: [45, 451, 145],
  "José m": [145],
  jose: [145],
  "nolan derek": [451],
  "jose@example.com": [145],
  "(231) 555-0200": [145],
  2315550200: [145],
  "+1 231 555 0200": [145],
  "555-0200": [145],
  "0200": [145],
  "020 7946 0018": [45],
  "+442079460018": [45],
  "4 elm st": [45],
  westminster: [45],
  "sw1a 1aa": [45],
  sw1a1aa: [45],
  33602: [145],
  "round table": [45],
  vip: [45],
  "#4": [],
  "999 nobody": [],
}))
  assert.deepEqual(ids(q), found, q);
const people = (q) => d.people.filter(findPeople(q)).map((p) => p.id);
assert.deepEqual(people("2315550200"), [1]);
assert.deepEqual(people("231-555-0200"), [1]);
assert.deepEqual(people("munoz"), [1]);
assert.deepEqual(people("oak"), [1, 4]);
assert.deepEqual(
  d.documents.filter(findDocuments("#45")).map((v) => v.id),
  [45, 2],
);
assert.deepEqual(
  d.documents.filter(findDocuments("quote bo")).map((v) => v.id),
  [3],
);
assert.ok(has("tent white", "White party tent", "Tents"));
// Everybody once, by name: a guest has a record for every booking, and the latest counts.
// Two people who share an email are two.
assert.deepEqual(
  everybody(d).map((p) => p.id),
  [4, 3, 1, 5],
);
// 5,000 orders are searched at every letter somebody types.
{
  const many = {
    ...d,
    people: Array.from({ length: 5000 }, (_, i) => ({
      id: i + 1,
      name: "Person " + i,
      email: i + "@example.com",
      phone: "231 555 " + String(i).padStart(4, "0"),
    })),
    orders: Array.from({ length: 5000 }, (_, i) => order(i + 1, i + 1)),
  };
  const at = performance.now();
  for (const q of [
    "2",
    "23",
    "231",
    "2315",
    "23155",
    "231555",
    "2315550",
    "23155504999",
  ])
    searchOrders(many, many.orders, q);
  assert.equal(searchOrders(many, many.orders, "2315554999").length, 1);
  everybody(many);
  assert.ok(performance.now() - at < 1500, "searching takes too long");
}

// ---- Whether a change may go again: what it rests on is as the person saw it
const but = (change) => {
    const v = store();
    v.rev++;
    change(v);
    return v;
  },
  edit = { ...order(145, 1), op: "order" },
  fresh = { ...edit, id: undefined };
for (const [name, change, b, may] of [
  [
    "a customer nobody here deals with",
    (v) => (v.people[3].phone = "1"),
    edit,
    true,
  ],
  ["another order", (v) => (v.orders[0].paid = 9), edit, true],
  ["this order", (v) => (v.orders[1].paid = 9), edit, false],
  ["which crew goes to it", (v) => (v.orders[1].crew = { out: 1 }), edit, true],
  ["its customer", (v) => (v.people[0].discount = 5), edit, false],
  // It keeps the prices it was booked with, unless somebody asks for today's.
  [
    "the price of its item",
    (v) => (v.products[0] = { ...chair, rate: 1 }),
    edit,
    true,
  ],
  [
    "that price, for today's prices",
    (v) => (v.products[0] = { ...chair, rate: 1 }),
    { ...edit, today: true },
    false,
  ],
  [
    "that price, for a new order",
    (v) => (v.products[0] = { ...chair, rate: 1 }),
    fresh,
    false,
  ],
  [
    "the price of an item that is new on it",
    (v) => (v.products[1] = { ...table, rate: 1 }),
    { ...edit, lines: [line(chair, 4), line(table, 1)] },
    false,
  ],
  [
    "the price of another",
    (v) => (v.products[1] = { ...table, rate: 1 }),
    edit,
    true,
  ],
  [
    "the stock of its item",
    (v) => (v.products[0] = { ...chair, stock: 1 }),
    edit,
    true,
  ],
  ["the tax", (v) => (v.settings.tax = 7), fresh, false],
  [
    "another order, for a new one",
    (v) => v.orders.push(order(452, 3)),
    fresh,
    true,
  ],
  [
    "the paid amount",
    (v) => (v.orders[1].paid = 9),
    { op: "payment", id: 145 },
    false,
  ],
  [
    "another order, for a payment",
    (v) => (v.orders[0].paid = 9),
    { op: "payment", id: 145 },
    true,
  ],
  [
    "this item",
    (v) => (v.products[0] = { ...chair, stock: 1 }),
    { op: "product", id: 1 },
    false,
  ],
  [
    "anything, for a new item",
    (v) => (v.products[0] = { ...chair, stock: 1 }),
    { op: "product" },
    true,
  ],
  ["this coupon", (v) => (v.coupons = []), { op: "coupons", id: 1 }, false],
  [
    "prices, for a reservation",
    (v) => (v.settings.tax = 7),
    { op: "status", id: 145, status: "Reserved" },
    false,
  ],
  ["the settings", (v) => (v.settings.name = "Sea"), { op: "settings" }, false],
  // The form of the settings sends only what was changed in it.
  [
    "another setting",
    (v) => (v.settings.name = "Sea"),
    { op: "settings", only: true, taxRate: 7 },
    true,
  ],
  [
    "the same setting",
    (v) => (v.settings.tax = 5),
    { op: "settings", only: true, taxRate: 7 },
    false,
  ],
  [
    "a day of the week",
    (v) => (v.settings.week = [1]),
    { op: "settings", only: true, day0: false },
    false,
  ],
  [
    "what an account email says",
    (v) => (v.mail = { Registration: ["Hi", "Hello"] }),
    { op: "settings", only: true, name: "Lakeside" },
    true,
  ],
  [
    "an order, for the settings",
    (v) => (v.orders = []),
    { op: "settings" },
    true,
  ],
  // What nobody thought of goes only with the store exactly as it was seen.
  [
    "anything, for an unknown change",
    (v) => (v.orders = []),
    { op: "sequence" },
    false,
  ],
])
  assert.equal(unchanged(d, but(change), b), may, name);
// The same for the coupon of an order, which it has a copy of.
for (const [coupon, may] of [
  [{ id: 1, name: "SPRING", value: 500 }, true],
  [undefined, false],
]) {
  const was = store(),
    b = { ...edit, code: "SPRING", coupon };
  Object.assign(was.orders[1], { code: "SPRING", coupon });
  assert.equal(unchanged(was, { ...was, coupons: [] }, b), may);
}
// The order in which the fields of a record come says nothing.
assert.equal(written({ a: 1, b: [2], key: "x" }), written({ b: [2], a: 1 }));

// ---- Sending it: once more by itself, or not
{
  const sent = [];
  let now, answers;
  globalThis.fetch = async (url, { body }) => {
    sent.push(JSON.parse(body));
    const [status, data] = answers.shift();
    return { status, ok: status < 400, json: async () => data };
  };
  const old = [409, { error: "changed", changed: true }],
    go = async (list, then, b = { op: "coupons", name: "NEW" }) => {
      sent.length = 0;
      answers = [...list];
      now = then;
      return post(
        "/api",
        b,
        { ...d, workspace: { space: "s" } },
        async () => now,
      );
    };
  let v = await go([[200, { ok: 1 }]], null);
  assert.deepEqual(
    [v.data.ok, sent.length, sent[0].rev, sent[0].workspace],
    [1, 1, 7, "s"],
  );
  v = await go(
    [old, [200, { ok: 1 }]],
    but((v) => (v.orders[0].paid = 9)),
  );
  assert.deepEqual(
    [v.data.ok, v.now, sent.map((b) => b.rev)],
    [1, undefined, [7, 8]],
  );
  // Somebody deleted the coupon that is changed: nothing goes, and the page gets to know.
  v = await go(
    [old],
    but((v) => (v.coupons = [])),
    { op: "coupons", id: 1 },
  );
  assert.deepEqual([v.res.status, v.now.coupons, sent.length], [409, [], 1]);
  // Another refusal is not a reason to go again.
  v = await go([[409, { error: "No stock" }]], now);
  assert.deepEqual(
    [v.data.error, v.now, sent.length],
    ["No stock", undefined, 1],
  );
  // A store that changes all the time: five times and no more.
  v = await go(
    Array(9).fill(old),
    but(() => {}),
  );
  assert.equal(sent.length, 5);
  // The page could not be read again, such as when the sign-in ended just now.
  v = await go([old], undefined);
  assert.deepEqual([v.res.status, v.now, sent.length], [409, undefined, 1]);
}

// ---- An answer that got lost: what the save made is not made twice
for (const [name, change, b, id] of [
  [
    "a coupon",
    (v) => v.coupons.push({ id: 2, name: "FALL" }),
    { op: "coupons", name: " fall " },
    2,
  ],
  [
    "one that was there",
    () => {},
    { op: "coupons", name: "SPRING" },
    undefined,
  ],
  ["an order", (v) => v.orders.unshift(order(452, 1)), { ...fresh }, 452],
  [
    "an order of a new customer",
    (v) => {
      v.people.push({ id: 6, name: "Mia" });
      v.orders.unshift(order(452, 6));
    },
    { ...fresh, c: -1, name: "Mia" },
    452,
  ],
  [
    "the order of somebody else",
    (v) => v.orders.unshift(order(452, 2)),
    { ...fresh },
    undefined,
  ],
  [
    "other items",
    (v) => v.orders.unshift(order(452, 1, { lines: [line(chair, 5)] })),
    { ...fresh },
    undefined,
  ],
  [
    "an import",
    (v) => v.people.push({ id: 6, name: "Mia" }),
    { op: "import", kind: "customer", rows: [{ name: "Mia" }] },
    6,
  ],
  [
    "a document",
    (v) => v.documents.push({ id: 4, kind: "Quote", order: { id: 145 } }),
    { op: "issue", id: 145, kind: "Quote" },
    4,
  ],
  [
    "a change",
    (v) => v.coupons.push({ id: 2, name: "FALL" }),
    { op: "coupons", id: 1, name: "FALL" },
    undefined,
  ],
])
  assert.equal(madeBy(d, but(change), b)?.id, id, name);

// ---- Both changed the same record
{
  const was = { ...order(145, 1), note: "By the lake", tags: "" },
    now = { ...was, tags: "vip", note: "Call first", payKeys: ["x"] },
    typed = (mine, more) =>
      meanwhile(our, { was, now, mine, typed: [], ...more });
  let v = typed({ ...was, start: "2027-04-30" });
  assert.deepEqual(
    [v.form.start, v.form.tags, v.form.note],
    ["2027-04-30", "vip", "Call first"],
  );
  assert.equal(
    v.news,
    "Somebody else changed order #145 meanwhile: the notes and the tags. What you typed is still here.",
  );
  v = typed({ ...was, note: "Ring twice" });
  assert.equal(v.form.note, "Ring twice");
  assert.match(
    v.news,
    /You both changed the notes \(they wrote “Call first”\)/,
  );
  // Both typed the same: nothing to choose.
  assert.doesNotMatch(typed({ ...was, note: "Call first" }).news, /both/);
  // Only what Relay keeps for itself: nobody hears about it.
  assert.equal(
    meanwhile(our, {
      was,
      now: { ...was, payKeys: ["x"] },
      mine: was,
      typed: [],
    }).news,
    "",
  );
  // Fields only the page has, and a save of this person that got no answer.
  v = meanwhile(our, {
    was: d.people[0],
    now: { ...d.people[0], phone: "1" },
    mine: d.people[0],
    typed: ["phone"],
    lost: true,
  });
  assert.match(
    v.news,
    /^Your save before the connection was lost, or somebody else, changed “José Muñoz” meanwhile: the phone number\./,
  );
  // What was refunded is not owed again, and the return moved: the price is another one too.
  assert.match(
    meanwhile(our, {
      was,
      now: { ...was, end: "2027-05-04", adjust: -500, holding: { amount: 1 } },
      mine: was,
      typed: [],
    }).news,
    /meanwhile: the dates and times, the price and the payments\./,
  );
  // Somebody said that nothing of a refund that failed is to be given back.
  assert.match(
    meanwhile(our, {
      was,
      now: { ...was, undone: [{ at: 0, op: "settled" }] },
      mine: was,
      typed: [],
    }).news,
    /meanwhile: the payments\./,
  );
  // A setting of an item, such as that it is only delivered.
  assert.match(
    meanwhile(our, {
      was: chair,
      now: { ...chair, deliveryOnly: true },
      mine: chair,
      typed: [],
    }).news,
    /changed “Chair” meanwhile: the settings\./,
  );
  // A store's own words.
  assert.match(
    meanwhile(words({ words: { person: "patient" } }), {
      was,
      now: { ...was, c: 2 },
      mine: was,
      typed: [],
    }).news,
    /the patient/,
  );
}
// How the list of items is searched is not typed in the order.
assert.equal(typedOrder({ c: 1, find: "ch", tax: 6 }), typedOrder({ c: 1 }));

// ---- Files
const text = "Name,Email,Phone,Tags\r\nJosé “Pepe” Muñoz,,,\r\n",
  bytes = (s, kind) =>
    kind === "utf16le"
      ? Buffer.from("\uFEFF" + s, "utf16le")
      : kind === "utf16be"
        ? Buffer.from("\uFEFF" + s, "utf16le").swap16()
        : kind === "windows"
          ? // Its curly quotes are one byte each.
            Buffer.from(
              s.replaceAll("“", "\x93").replaceAll("”", "\x94"),
              "latin1",
            )
          : Buffer.from(s, "utf8"),
  read = (b) => fileText(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
for (const [kind, guess] of [
  ["utf8", false],
  ["utf16le", false],
  ["utf16be", false],
  ["windows", true],
]) {
  const v = read(bytes(text, kind));
  assert.equal(v.guess, guess, kind);
  assert.equal(
    parseCSV(v.text, ["Name", "Email", "Phone", "Tags"])[0].name,
    "José “Pepe” Muñoz",
    kind,
  );
}
assert.throws(
  () => read(bytes("Name\nJos\uFFFD Mu\n")),
  /cannot be read, as in “Jos\uFFFD”/,
);
// A letter that no Windows file has: another program's file.
assert.throws(
  () => read(Buffer.from([0x4a, 0x8d, 0x6f, 0xff])),
  /cannot be read/,
);
assert.throws(
  () => read(Buffer.from("PK\x03\x04\x14\0", "latin1")),
  /not a CSV file/,
);
const items = ["Name", "Category", "Stock", "Rate", "Barcode"];
assert.throws(
  () => parseCSV("Name,Category,Stock,Rate\nBench,Seats,4,2.50\n", items),
  /no column named “Barcode”\. Its first row needs these column names: Name, Category, Stock, Rate, Barcode\./,
);
assert.deepEqual(
  parseCSV("Barcode;Rate;Stock;Category;Name\n1;2.5;4;Seats;Bench\n", items),
  [{ name: "Bench", category: "Seats", stock: 4, rate: 250, barcode: "1" }],
);
for (const [row, says] of [
  ["Bench,Seats,4", /Check row 4: it has 3 columns, and the first row has 5\./],
  [",Seats,4,2.50,", /Check row 4: it has no name\./],
  ["Bench,Seats,4.5,2.50,", /Check row 4: the stock of “Bench”/],
  [
    'Bench,Seats,4,"2,50",',
    /Check row 4: the daily rate of “Bench” must be a price like 2\.50\./,
  ],
])
  // An empty row counts, as in the spreadsheet.
  assert.throws(
    () => parseCSV(items + "\nA,B,1,1,\n\n" + row + "\n", items),
    says,
  );

// A column that a file may leave out, as every one from before has.
{
  const more = ["Delivery only"],
    read = (top, row) => parseCSV(top + "\n" + row + "\n", items, more)[0],
    top = items + ",Delivery only";
  assert.deepEqual(read(items + "", "Bench,Seats,4,2.50,"), {
    name: "Bench",
    category: "Seats",
    stock: 4,
    rate: 250,
    barcode: "",
  });
  for (const [said, is] of [
    ["yes", true],
    ["Yes", true],
    ["no", false],
    ["", false],
  ])
    assert.equal(
      read(top, "Tent,Tents,4,2.50,," + said).deliveryOnly,
      is,
      said,
    );
  assert.throws(
    () => read(top, "Tent,Tents,4,2.50,,maybe"),
    /Check row 2: “Delivery only” of “Tent” must be yes or no\./,
  );
}
// So is the line under the name in the store, by its own heading or beside the other one.
{
  const more = ["Short facts", "Delivery only"],
    read = (top, row) => parseCSV(top + "\n" + row + "\n", items, more)[0],
    top = items + ",Short facts";
  assert.equal(
    read(top, 'Tent,Tents,4,2.50,,"20 x 20 ft,  40 guests"').brief,
    "20 x 20 ft, 40 guests",
  );
  assert.equal(read(top, "Tent,Tents,4,2.50,,").brief, "");
  assert.ok(!("brief" in read(items + "", "Tent,Tents,4,2.50,")));
  assert.deepEqual(
    read(top + ",Delivery only", "Tent,Tents,4,2.50,,40 guests,yes"),
    {
      ...{ name: "Tent", category: "Tents", stock: 4, rate: 250, barcode: "" },
      brief: "40 guests",
      deliveryOnly: true,
    },
  );
  assert.equal(
    read(top, "Tent,Tents,4,2.50,," + "a".repeat(80)).brief.length,
    80,
  );
  assert.throws(
    () => read(top, "Tent,Tents,4,2.50,," + "a".repeat(81)),
    /Check row 2: the short facts of “Tent” must fit in 80 characters\./,
  );
}

// ---- A name is found with the apostrophe of any keyboard, and with any dash
{
  const names = [
    "Maeve O\u2019Brien",
    "Pat O'Brien",
    "Smith\u2013Jones",
    "Al-Amin",
  ];
  for (const [typed, found] of [
    ["o'brien", 2],
    ["o\u2019brien", 2],
    ["o\u2018brien", 2],
    ["o\u02BCbrien", 2],
    ["smith-jones", 1],
    ["al\u2011amin", 1],
  ])
    assert.equal(names.filter((v) => has(typed, v)).length, found, typed);
}

// ---- Saving one thing in Settings leaves the rest as the pages show it
{
  const form = (settings, b) =>
    wholeForm({ settings, mail: {} }, { only: true, ...b });
  assert.deepEqual(
    [{}, { registration: false, verify: false }]
      .map((s) => form({ name: "Lake", ...s }, { phone: "1" }))
      .map((v) => [v.registration, v.verify, v.phone, v.name]),
    [
      [true, true, "1", "Lake"],
      [false, false, "1", "Lake"],
    ],
  );
  assert.equal(form({}, { verify: false }).verify, false);
  // Not sent, it is not in there: what is saved now stays, also from before it was there.
  const sections = { hide: true, order: ["Tents"] };
  assert.ok(!("sections" in form({ name: "Lake", sections }, { phone: "1" })));
}

// ---- What waits for the store: "Needs attention", the number beside Orders and the bell
{
  const now = new Date(2027, 3, 20, 10).getTime(),
    HOUR = 3600000,
    // Sent in an hour ago, with a day to pay in.
    ask = (id, more) =>
      order(id, 1, {
        status: "Requested",
        until: now + 23 * HOUR,
        fee: 0,
        tax: 0,
        discount: 0,
        ...more,
      }),
    shop = (orders, settings, more) => {
      const d = store();
      return {
        ...d,
        orders,
        settings: { ...d.settings, ...settings },
        workspace: { kind: "Owner", connected: true },
        ...more,
      };
    },
    // Whose turn it is: the store's, or its customer's.
    turn = (o, settings, more) => {
      const v = requests(shop([o], settings, more), now);
      assert.equal(v.store.length + v.customer.length, 1);
      return v.store.length ? "store" : "customer";
    },
    itself = { autoReserve: true },
    paid = { paid: 900, until: undefined },
    // The page to pay by card on, which closes then.
    page = (hours) => ({ checkout: { until: now + hours * HOUR } });
  // First where the store confirms each request, then where a payment reserves it.
  for (const [name, o, ...whose] of [
    ["nobody paid yet", {}, "store", "customer"],
    ["it is paid", paid, "store", "store"],
    ["the card page is open", page(0.5), "customer", "customer"],
    [
      "it is open for the rest",
      { ...paid, ...page(0.5) },
      "customer",
      "customer",
    ],
    ["it closed, and Relay asks Stripe how", page(-0.1), "store", "customer"],
    ["Relay never heard how", page(-25), "store", "store"],
    [
      "it is from before Relay kept until when",
      { checkout: {} },
      "store",
      "store",
    ],
    // These do not run out either.
    [
      "the money went back",
      { payments: [{}, {}], until: undefined },
      "store",
      "store",
    ],
    ["a deposit is held", { authorization: "pi_1" }, "store", "store"],
    ["it is not to be paid first", { upfront: 0 }, "store", "store"],
    [
      "it costs nothing",
      { lines: [line({ ...chair, rate: 0 }, 1)] },
      "store",
      "store",
    ],
    [
      "its day has passed",
      { start: "2027-04-18", end: "2027-04-19" },
      "store",
      "customer",
    ],
    // Relay cancels it within a minute.
    ["its time has passed", { until: now - 1 }, "customer", "customer"],
  ])
    assert.deepEqual([turn(ask(1, o)), turn(ask(1, o), itself)], whose, name);
  assert.equal(
    turn(ask(1), itself, { workspace: { connected: false } }),
    "store",
    "the store takes no cards",
  );
  // Another booking of the same customer has used up the code, so this one cannot be paid.
  const v = shop(
    [ask(1, { code: "SPRING" }), order(2, 1, { code: "SPRING" })],
    itself,
  );
  v.coupons[0].once = true;
  assert.deepEqual(
    requests(v, now).store.map((o) => o.id),
    [1],
  );

  // What starts first is first. One that starts at a time comes after one for the whole day.
  const at = (id, day, more) =>
      ask(id, { start: day, end: "2027-06-09", ...more }),
    first = (list) => requests(shop(list), now).store.map((o) => o.id);
  assert.deepEqual(
    first([
      at(5, "2027-06-01"),
      at(4, "2027-05-02", { timed: true, fromTime: "14:00", toTime: "18:00" }),
      at(3, "2027-05-02", { timed: true, fromTime: "09:00", toTime: "18:00" }),
      at(2, "2027-05-02"),
      at(1, "2027-05-02"),
    ]),
    [1, 2, 3, 4, 5],
  );

  // The rows: what each says, and how urgent it is.
  const says = (d) => told(attention(d, now, undefined, { short: [] }));
  assert.deepEqual(
    says(
      shop([
        ask(43, { until: now + 30 * HOUR * 24 }),
        ask(42),
        ask(41, { until: now + 6.5 * HOUR }),
        ask(40, { paid: 12000, until: undefined }),
      ]),
    ),
    [
      "#40 · Booking request | José Muñoz · May 1–2 · paid $120",
      "#41 · Booking request | José Muñoz · May 1–2 · $20 due · runs out 4:30 PM",
      "#42 · Booking request | José Muñoz · May 1–2 · $20 due · runs out tomorrow",
      "#43 · Booking request | José Muñoz · May 1–2 · $20 due",
    ],
  );
  assert.deepEqual(says(shop([ask(1)], itself)), [], "a payment settles it");
  assert.deepEqual(says(shop([ask(1, { status: "Reserved" })])), []);
  assert.deepEqual(says(shop([ask(1, { status: "Canceled" })])), []);
  const late = order(9, 2, { start: "2027-04-18", end: "2027-04-19" }),
    quote = { status: "Draft", asked: "2027-04-19T10:00:00Z" },
    all = shop(
      [
        late,
        order(8, 2, quote),
        order(7, 2, { ...quote, asked: "2027-04-18T10:00:00Z" }),
        order(6, 2, { ...quote, quote: { status: "accepted" } }),
        order(5, 2),
        ask(4),
        ask(3, { paid: 100, until: undefined }),
      ],
      {},
      { expiring: [{ order: 5, expires: "2027-05-01" }] },
    );
  all.workspace.priceless = "Look at it.";
  const list = attention(all, now, undefined, {
    trouble: ["Card payments", "QuickBooks", "Texts"],
    short: [all.orders[4], all.orders[4], late].map((o) => ({ o, have: 0 })),
  });
  assert.deepEqual(told(list), [
    "Card payments need attention | Connections says what is wrong and what to do",
    "QuickBooks needs attention | Connections says what is wrong and what to do",
    "Texts need attention | Connections says what is wrong and what to do",
    "Customers get no delivery price | Look at it.",
    "#6 · Quote accepted | Derek Nolan · May 1–2 · not reserved yet",
    "#5 · Short of stock | Derek Nolan · May 1–2",
    "#3 · Booking request | José Muñoz · May 1–2 · paid $1",
    "#4 · Booking request | José Muñoz · May 1–2 · $20 due · runs out tomorrow",
    "#7 · Quote request | Derek Nolan · May 1–2",
    "#8 · Quote request | Derek Nolan · May 1–2",
    "#9 · Hand-over not marked | Derek Nolan · Pickup was Apr 18",
    "#5 · Certificate runs out | Derek Nolan · May 1, before the rental ends",
  ]);
  // What each opens.
  assert.deepEqual(
    list.map((r) => r.open.tab || r.o.id),
    [...Array(3).fill("Connections"), "Settings", 6, 5, 3, 4, 7, 8, 9, 5],
  );
  // However many requests there are, what is more urgent stands above them.
  const many = shop([
    ...Array.from({ length: 60 }, (_, i) => ask(100 + i)),
    ...all.orders,
  ]);
  assert.deepEqual(
    attention(many, now, undefined, { short: [{ o: all.orders[4], have: 0 }] })
      .slice(0, 4)
      .map((r) => r.o.id),
    [6, 5, 3, 4],
  );
}

// ---- Card refunds that failed: whose money is back on the order, and until when
{
  const now = new Date(2027, 3, 20, 10).getTime(),
    came = (amount, pi = "pi_1", more) => ({
      date: "2027-03-01",
      method: "Stripe",
      amount,
      pi,
      remaining: amount,
      ...more,
    }),
    went = (amount, more) => ({
      date: "2027-04-02",
      method: "Stripe",
      amount: -amount,
      pi: "pi_1",
      remaining: 0,
      refund: "re_1",
      ...more,
    }),
    lost = (amount, more) => went(amount, { reversed: true, ...more }),
    failed = (amount, more) => ({
      date: "2027-04-05",
      method: "Stripe",
      amount,
      pi: "pi_1",
      remaining: 0,
      note: "Refund failed",
      ...more,
    }),
    byHand = (amount, more) => ({
      date: "2027-04-06",
      method: "Cash",
      amount: -amount,
      ...more,
    }),
    held = (payments, more) =>
      order(12, 1, {
        payments,
        paid: payments.reduce((n, p) => n + p.amount, 0),
        cardPaid: payments.reduce((n, p) => n + (p.pi ? p.amount : 0), 0),
        ...more,
      }),
    shop = (...orders) => ({
      ...store(),
      ...{ workspace: { kind: "Owner" }, rules: [], orders },
    }),
    says = (d) =>
      told(
        attention(d, now, undefined, { short: [] }).filter((r) =>
          ["refund", "deposit"].includes(r.kind),
        ),
      ),
    // What Overview says of an order with these payments.
    row = (payments, more) => says(shop(held(payments, more))).join(),
    whole = (sum, day = "Apr 5") =>
      `#12 · Refund needs review | José Muñoz · ${sum} card refund failed on ${day}`,
    part = (sum, day = "Apr 5") =>
      `#12 · Refund needs review | José Muñoz · ${sum} left to give back, a card refund failed on ${day}`,
    once = [came(10000), lost(5000), failed(5000)];
  for (const [name, payments, text, more] of [
    ["it went through", [came(10000), went(5000)], ""],
    ["Stripe has not finished it", [came(10000), went(5000, wait())], ""],
    ["it failed", once, whole("$50")],
    [
      "also after another one that was made before it failed",
      [came(10000), lost(5000), went(3000), failed(5000)],
      whole("$50"),
    ],
    ["refunded again", [...once, went(5000)], ""],
    ["a part of it", [...once, went(2000)], part("$30")],
    ["in two steps", [...once, went(2000), went(3000)], ""],
    ["more than that went back", [...once, went(8000)], ""],
    [
      "that one is on its way: nothing to do, and no reason to press again",
      [...once, went(5000, wait())],
      "",
    ],
    [
      "a part of it is on its way: the rest is left",
      [...once, went(2000, wait())],
      whole("$30"),
    ],
    [
      "that one failed too: the same amount again, and not twice",
      [...once, lost(5000), failed(5000, { date: "2027-04-09" })],
      whole("$50", "Apr 9"),
    ],
    [
      "the second try was for a part",
      [...once, lost(2000), failed(2000, { date: "2027-04-09" })],
      whole("$50", "Apr 9"),
    ],
    [
      "the second try was for more",
      [...once, lost(8000), failed(8000, { date: "2027-04-09" })],
      whole("$80", "Apr 9"),
    ],
    ["given back in cash", [...once, byHand(5000)], ""],
    ["a part of it in cash", [...once, byHand(1500)], part("$35")],
    ["cash, and the rest to the card", [...once, byHand(1500), went(3500)], ""],
    [
      "cash for something else, as staff said",
      [...once, byHand(5000, { apart: true })],
      whole("$50"),
    ],
    [
      "cash that they got before it failed",
      [came(10000), lost(5000), byHand(5000), failed(5000)],
      whole("$50"),
    ],
    [
      "a rain check of it paid for another booking",
      [...once, byHand(10000, { method: "Moved to #14" })],
      "",
    ],
    [
      "two refunds of one payment failed: one row",
      [
        came(10000),
        lost(5000),
        lost(1500, { refund: "re_2" }),
        failed(5000),
        failed(1500, { date: "2027-04-07" }),
      ],
      whole("$65", "Apr 7"),
    ],
    [
      "two payments, and the refunds of both failed: one row as well",
      [
        came(5000),
        came(8000, "pi_2"),
        lost(5000),
        lost(8000, { pi: "pi_2" }),
        failed(5000),
        failed(8000, { pi: "pi_2" }),
      ],
      whole("$130"),
    ],
    // Nobody can know what that one was for. Asked about too long is better than forgotten.
    [
      "only the other payment was refunded since",
      [
        came(5000),
        came(8000, "pi_2"),
        lost(5000),
        failed(5000),
        went(8000, { pi: "pi_2" }),
      ],
      whole("$50"),
    ],
    [
      "a deposit that was kept",
      [came(5000, "pi_1", { deposit: true }), lost(5000), failed(5000)],
      whole("$50"),
      { kept: 5000 },
    ],
    // Whatever became of the order.
    ["canceled", once, whole("$50"), { status: "Canceled" }],
    ["archived", once, whole("$50"), { status: "Archived" }],
    ["a draft again", once, whole("$50"), { status: "Draft" }],
    // Money that is still there when an order is canceled is kept, or a rain check.
    [
      "canceled later, by an older version of Relay",
      once,
      "",
      { status: "Canceled", canceledOn: "2027-04-06" },
    ],
    [
      "canceled before it failed",
      once,
      whole("$50"),
      { status: "Canceled", canceledOn: "2027-04-04" },
    ],
    // Which came first that day is not known.
    [
      "canceled on that day",
      once,
      whole("$50"),
      { status: "Canceled", canceledOn: "2027-04-05" },
    ],
    ["less than that is on the order", once, part("$30"), { paid: 3000 }],
    [
      "cash is for a deposit only once nothing else is open",
      [
        came(5000, "pi_1", { deposit: true }),
        came(8000, "pi_2"),
        { date: "2027-03-01", method: "Cash", amount: 9000 },
        lost(5000),
        lost(8000, { pi: "pi_2" }),
        failed(5000),
        failed(8000, { pi: "pi_2" }),
        byHand(8000),
        went(5000),
      ],
      "",
      { kept: 5000 },
    ],
    // It says which year when it was another one.
    [
      "long ago",
      [came(10000), lost(5000), failed(5000, { date: "2026-10-05" })],
      whole("$50", "Oct 5, 2026"),
    ],
    // What Stripe never did is in no payment: it stands beside them.
    ["never made", [came(10000)], whole("$50", "Apr 4"), undone(1)],
    ["and then made", [came(10000), went(5000)], "", undone(1)],
    [
      "tried again, and declined on the screen",
      once,
      whole("$50", "Apr 9"),
      undone(3, { date: "2027-04-09" }),
    ],
    [
      "tried again for more than is left",
      [...once, byHand(3000)],
      whole("$50", "Apr 9"),
      undone(4, { date: "2027-04-09" }),
    ],
    [
      "nobody will ever know",
      [came(10000)],
      "#12 · Refund needs review | José Muñoz · $50 card refund may have failed on Apr 4",
      undone(1, { unsure: true }),
    ],
    [
      "asked for again, without an answer yet",
      once,
      "",
      { awaiting: { op: "refund", pi: "pi_1", amount: 5000 } },
    ],
    [
      "settled, said the store",
      once,
      "",
      { undone: [{ at: 3, date: "2027-04-06", op: "settled" }] },
    ],
    [
      "but the one that was on its way then failed later",
      [...once, lost(2000), failed(2000, { date: "2027-04-09" })],
      whole("$20", "Apr 9"),
      { undone: [{ at: 4, date: "2027-04-06", op: "settled" }] },
    ],
  ])
    assert.equal(row(payments, more), text, name);
  function wait() {
    return { pending: true };
  }
  function undone(at, more) {
    return {
      undone: [
        {
          at,
          date: "2027-04-04",
          op: "refund",
          pi: "pi_1",
          amount: 5000,
          ...more,
        },
      ],
    };
  }

  // What went back to the card of another payment since may have been for the one that failed, but
  // not what that payment had to give back itself.
  const pi_2 = { pi: "pi_2" },
    since = (...more) =>
      failedRefunds(
        held([
          came(5000),
          came(9000, "pi_2"),
          lost(5000),
          failed(5000),
          ...more,
        ]),
      ).map((v) => [v.pi, v.left, v.other]),
    alike = [lost(8000, pi_2), failed(8000, pi_2)];
  assert.deepEqual(since(went(2000, pi_2)), [["pi_1", 5000, 2000]]);
  assert.deepEqual(since(...alike, went(8000, pi_2)), [["pi_1", 5000, 0]]);
  assert.deepEqual(since(...alike, went(9000, { ...pi_2, ...wait() })), [
    ["pi_1", 5000, 1000],
    ["pi_2", 0, 0],
  ]);

  // The latest one first, below what needs a connection and above every request.
  const late = held(
      [came(10000), lost(5000), failed(5000, { date: "2027-04-09" })],
      { id: 7, c: 2 },
    ),
    ask = order(4, 1, { status: "Requested", until: now + 3600000 * 23 }),
    quote = order(6, 2, { status: "Draft", quote: { status: "accepted" } }),
    all = shop(ask, quote, held(once), late);
  assert.deepEqual(
    attention(all, now, undefined, {
      trouble: ["Stripe"],
      short: [{ o: ask, have: 0 }],
    }).map((r) => r.open.tab || r.o.id),
    ["Connections", 7, 12, 6, 4, 4],
  );
  // It is no request: the number beside Orders and the bell stay as they are.
  assert.deepEqual(
    requests(all, now).store.map((o) => o.id),
    [4],
  );
  // Somebody whose name was erased still waits.
  const erased = shop(held(once));
  erased.people[0] = { id: 1, name: "Removed customer 1", email: "" };
  assert.match(
    says(erased)[0],
    / \| Removed customer 1 · \$50 card refund failed/,
  );
  // Other money, in its own sign.
  const pounds = shop(held(once));
  pounds.settings.currency = "GBP";
  assert.match(says(pounds)[0], / · £50 card refund /);

  // ---- Nothing is to be given back any more: the store says so, and nothing else changes
  const done = shop(held(once)),
    { undone: _, ...before } = structuredClone(done.orders[0]);
  assert.throws(() => operate(shop(order(12, 1)), { op: "noRefund", id: 12 }), {
    message: "No refund that failed is left to give back on this order.",
  });
  operate(done, { op: "noRefund", id: 12, pi: "pi_1" });
  assert.deepEqual(says(done), []);
  {
    const { undone, ...after } = done.orders[0];
    assert.deepEqual(after, before);
    assert.equal(undone.length, 1);
  }
  assert.throws(() => operate(done, { op: "noRefund", id: 12 }), /No refund/);
  // Of two payments it can be one.
  const both = shop(
    held([
      came(5000),
      came(8000, "pi_2"),
      lost(5000),
      lost(8000, { pi: "pi_2" }),
      failed(5000),
      failed(8000, { pi: "pi_2" }),
    ]),
  );
  operate(both, { op: "noRefund", id: 12, pi: "pi_2" });
  assert.deepEqual(says(both), [whole("$50")]);

  // ---- Canceled while they wait: the store chooses what becomes of the money
  for (const keep of ["Keep", "Rain check"]) {
    const v = shop(held(once));
    setStatus(v, v.orders[0], "Canceled", keep);
    assert.deepEqual(says(v), [], keep);
  }

  // ---- A deposit on hold of which Stripe did not do what the store asked
  const hold = (op, more) =>
    order(12, 1, {
      deposit: 5000,
      held: true,
      authorization: "pi_h",
      undone: [{ at: 0, date: "2027-04-04", op, pi: "pi_h" }],
      ...more,
    });
  for (const [o, text] of [
    [
      hold("release"),
      "#12 · Deposit needs review | José Muñoz · $50 deposit was not released on Apr 4",
    ],
    [
      hold("capture"),
      "#12 · Deposit needs review | José Muñoz · $50 deposit was not kept on Apr 4",
    ],
    // The last thing they tried.
    [
      hold("release", {
        undone: ["release", "capture"].map((op) => ({
          at: 0,
          date: "2027-04-04",
          op,
          pi: "pi_h",
        })),
      }),
      "#12 · Deposit needs review | José Muñoz · $50 deposit was not kept on Apr 4",
    ],
    [hold("release", { awaiting: { op: "release", pi: "pi_h" } }), ""],
    // Released, kept or run out since, or it is another hold.
    [hold("release", { held: false, authorization: undefined }), ""],
    [hold("release", { authorization: "pi_i" }), ""],
  ])
    assert.equal(says(shop(o)).join(), text);

  // ---- A store with 5,000 orders, each paid three times and one in ten with such a refund
  const big = shop(
    ...Array.from({ length: 5000 }, (_, i) =>
      held(i % 10 ? [came(1), came(2), came(3)] : once, { id: i + 1 }),
    ),
  );
  attention(big, now, undefined, { short: [] });
  const began = performance.now();
  assert.equal(says(big).length, 500);
  assert.ok(performance.now() - began < 250, "Overview of a large store");
}

// ---- No page writes the sign of one currency: useSign() has the one of the store
for (const f of readdirSync(new URL("app", import.meta.url)))
  if (/\.jsx?$/.test(f))
    assert.doesNotMatch(
      readFileSync(new URL("app/" + f, import.meta.url), "utf8"),
      /\(\$(\)| or)/,
      f,
    );
console.log("desk: all assertions passed");
