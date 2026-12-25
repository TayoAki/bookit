// What the pages work out by themselves: whether a change may go again after somebody else
// saved something, what the page says when both changed the same, how orders and customers
// are found, and what an imported file says. No server or database.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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
import { words } from "./app/words.js";
import { wholeForm } from "./app/api/settings.js";
const our = words({});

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
