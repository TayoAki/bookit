// Writes every standard email, text and document of one copy of Relay for a made-up store,
// as the customer gets it, and prints them as JSON: {"email tomorrow": "Subject …"}.
//
//   node wording/render.mjs [folder] ['{"booking":"zorble"}']
//
// wording-test.mjs compares what two copies write, so this runs older code as well: what a
// copy does not have is left out. Nothing is sent, and there is no database.
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [root = ".", chosen] = process.argv.slice(2),
  own = chosen ? JSON.parse(chosen) : undefined,
  file = (name) => path.resolve(root, name);

// One moment for all of it, or tomorrow's copy would say something else.
const Real = Date,
  NOW = Real.UTC(2030, 0, 7, 16);
globalThis.Date = class extends Real {
  constructor(...v) {
    super(...(v.length ? v : [NOW]));
  }
  static now = () => NOW;
};
for (const k of Object.keys(process.env))
  if (/^(PG|DATABASE|RELAY|RESEND|STRIPE|SIGNUDOC|TWILIO)/.test(k))
    delete process.env[k];
Object.assign(process.env, {
  TZ: "UTC",
  RELAY_ORIGIN: "https://relay.example",
  SIGNUDOC_URL: "http://127.0.0.1:1",
  SIGNUDOC_API_KEY: "none",
  SIGNUDOC_WEBHOOK_SECRET: "none",
  RELAY_SECRET_KEY: Buffer.alloc(32).toString("base64"),
});

// The app is built by Next.js, which finds "./lib" without its ending. And a few functions
// that write something are nobody's business but this file's.
const inner = {
  "server/email-pages.mjs": ["preview"],
  "server/emails.mjs": ["due"],
  "server/pdf-writer.mjs": ["PDFDocument"],
};
registerHooks({
  resolve(name, context, next) {
    if (/^\.{1,2}\//.test(name) && context.parentURL?.startsWith("file:")) {
      const to = fileURLToPath(new URL(name, context.parentURL));
      if (!existsSync(to))
        for (const end of [".js", ".jsx", ".mjs"])
          if (existsSync(to + end)) return next(name + end, context);
    }
    return next(name, context);
  },
  load(url, context, next) {
    const wanted = Object.entries(inner).find(
      ([k]) => url === pathToFileURL(file(k)).href,
    );
    if (!wanted) return next(url, context);
    const source = readFileSync(fileURLToPath(url), "utf8");
    return {
      format: "module",
      shortCircuit: true,
      source:
        source +
        wanted[1]
          .filter((k) => source.includes(k))
          .map((k) => `\nexport { ${k} as inner_${k} };`)
          .join(""),
    };
  },
});
const load = async (name) =>
  existsSync(file(name)) ? import(pathToFileURL(file(name)).href) : {};

const { words } = await load("app/words.js"),
  settings = {
    name: "Bright Tents",
    email: "hello@tents.example",
    currency: "USD",
    tax: 7,
    policy: "Product deposits",
    terms: "Be kind to the tents.",
    rainMonths: 12,
    quotes: "Beside",
    areas: [],
    ...(own ? { words: own } : {}),
  },
  our = words?.(settings),
  out = {};
const put = (name, ...said) => {
  const text = said
    .flat()
    .filter((v) => v !== undefined && v !== null && v !== "")
    .join("\n")
    // A link has a new key every time.
    .replace(/([#?&]\S*?[.=])[\w-]{16,}/g, "$1KEY")
    .replace(/(#\d+\.)\w{12,}/g, "$1KEY");
  if (text) out[name] = text;
};
// Every text in a list or object, with where it stands.
const all = (v, at = "") =>
  typeof v === "string"
    ? [at + ": " + v]
    : v && typeof v === "object"
      ? Object.entries(v).flatMap(([k, x]) => all(x, at ? at + "." + k : k))
      : [];
// What has a version in the store's words is taken from there: kindsFor(our), and
// emailKinds from code that is older than the words.
const forStore = (from, made, fixed) => {
  const v = our && from[made] ? from[made](our) : from[fixed];
  return typeof v === "function" ? v() : v;
};

// ---- A store
const line = (id, name, qty, rate) => ({ id, name, qty, rate, basis: "Fixed" }),
  order = (id, more) => ({
    id,
    c: 1,
    created: "2030-01-02",
    status: "Reserved",
    start: "2030-01-12",
    end: "2030-01-13",
    timed: true,
    fromTime: "10:00",
    toTime: "16:00",
    lines: [line(1, "Frame tent", 1, 24000), line(2, "White chair", 40, 250)],
    extras: [{ name: "Ramp", qty: 1, amount: 1500 }],
    fields: [{ label: "Gate code", value: "Ask Dana", show: "Quote,Contract" }],
    tax: 7,
    deposit: 10000,
    paid: 0,
    payments: [],
    handoffs: [],
    ...more,
  }),
  delivery = {
    delivery: true,
    address: "12 Example Street",
    fee: 5000,
    feeName: "Delivery",
  },
  tomorrow = { start: "2030-01-08", end: "2030-01-09" },
  orders = {
    pickup: order(1001),
    delivery: order(1002, delivery),
    "pickup tomorrow": order(1003, { ...tomorrow, paid: 10000 }),
    "delivery tomorrow": order(1004, { ...tomorrow, ...delivery }),
    "pickup back tomorrow": order(1005, {
      status: "Out",
      start: "2030-01-06",
      end: "2030-01-08",
    }),
    "delivery back tomorrow": order(1006, {
      ...delivery,
      status: "Out",
      start: "2030-01-06",
      end: "2030-01-08",
    }),
    late: order(1007, {
      status: "Out",
      start: "2030-01-03",
      end: "2030-01-05",
    }),
    "not paid": order(1008, {
      status: "Requested",
      until: NOW + 3600000,
      upfront: 5000,
    }),
    over: order(1009, {
      status: "Returned",
      start: "2030-01-04",
      end: "2030-01-05",
      paid: 38020,
      extras: [],
    }),
    "rain check": order(1010, {
      status: "Canceled",
      raincheck: "2030-01-20",
      paid: 7500,
      payments: [{ amount: 7500, method: "Cash", date: "2030-01-02" }],
    }),
    quote: order(1011, {
      status: "Draft",
      quote: {
        status: "sent",
        round: 1,
        sentAt: "2030-01-05",
        until: "2030-01-09",
        total: 38020,
      },
    }),
  },
  w = {
    id: "00000000-0000-4000-8000-000000000001",
    slug: "bright-tents",
    plan: "Pro",
    state: "active",
    trial: "2031-01-01",
    paid_until: "2031-01-01",
    config: { published: true, address: "1 Main Street", country: "US" },
    prefs: {
      ready: true,
      agreements: true,
      zone: "America/New_York",
      hours: 24,
    },
    contracts: [],
    data: {
      settings,
      people: [
        {
          id: 1,
          name: "Dana Doe",
          email: "dana@example.com",
          phone: "555 0100",
        },
      ],
      products: [
        {
          id: 1,
          name: "Frame tent",
          stock: 2,
          rate: 24000,
          basis: "Fixed",
          prep: "A flat spot of 20 by 20 feet.",
        },
        { id: 2, name: "White chair", stock: 200, rate: 250, basis: "Fixed" },
      ],
      orders: Object.values(orders),
      coupons: [{ name: "HELLO", kind: "Percent", value: 10, enabled: true }],
    },
  };
const letterText = (v) =>
  [
    "Subject: " + v.subject,
    v.text,
    // The page says the same as the text. What it has of its own is worth a look too.
    v.html
      .replace(/<style.*?<\/style>|<[^>]+>/gs, "\n")
      .replace(/&(\w+|#\d+);/g, "'")
      .split("\n")
      .filter(
        (s) =>
          s.trim() && !(v.subject + v.text).includes(s.trim()) && !/'/.test(s),
      ),
  ].flat();

// ---- Emails
const emails = await load("app/emails.js"),
  kinds = forStore(emails, "kindsFor", "emailKinds");
w.emails = {
  signup: { on: true, coupon: "HELLO" },
  review: "https://reviews.example/tents",
};
w.emails.kinds = Object.fromEntries(
  Object.keys(kinds).map((k) => [k, { on: true }]),
);
const { inner_preview: preview } = await load("server/email-pages.mjs"),
  { letter } = await load("server/letters.mjs"),
  { inner_due: due, welcome, followUpEmail } = await load("server/emails.mjs"),
  { balanceEmail } = await load("server/jobs.mjs");
for (const kind of Object.keys(kinds)) {
  put("email " + kind, letterText(preview(w, { kind })));
  put(
    "email " + kind + ", pickup",
    letterText(preview(w, { kind, order: 1001 })),
  );
}
for (const [name, o] of Object.entries(orders))
  for (const [kind, , make] of due(
    w,
    o,
    { today: "2030-01-07", tomorrow: "2030-01-08" },
    (k) => emails.emailSetup(w, k),
  )) {
    const made = make();
    const was = out["reminder " + kind + ", " + name];
    put(
      "reminder " + kind + ", " + name + (was ? ", again" : ""),
      letterText(
        letter(w, kind, { o, person: w.data.people[0], leave: "#", ...made }),
      ),
    );
  }
// What goes to the database instead of to a customer.
const outbox = (name) => ({
  async query(sql, v = []) {
    if (/^insert into jobs/.test(sql))
      put(name, letterText({ subject: v[3], text: v[4], html: v[5] }));
    return {
      rowCount: 1,
      rows: [
        {
          key: "k",
          email: "dana@example.com",
          name: "Dana Doe",
          consent: new Date(),
        },
      ],
    };
  },
});
await welcome(outbox("welcome"), w, {
  email: "dana@example.com",
  name: "Dana Doe",
  consent: new Date(),
});
await balanceEmail(outbox("balance"), w, orders.pickup, { force: true });
for (const which of ["before", "sign"])
  await followUpEmail?.(
    outbox("follow-up " + which),
    w,
    { ...orders.pickup, agreement: { validUntil: "2030-01-09", round: 1 } },
    which,
  );

// The Emails page: what each one is called and when it goes.
put("emails page", all(kinds));

// ---- Documents
const contract = await load("app/contract.js"),
  { agreementPdf } = await load("server/agreement-pdf.mjs"),
  { inner_PDFDocument: PDF } = await load("server/pdf-writer.mjs"),
  starters = forStore(contract, "startersFor", "contractStarters");
put("contract names", all(forStore(contract, "usesFor", "contractUses")));
put("contract fields", all(forStore(contract, "fieldsFor", "contractFields")));
const page = Object.getPrototypeOf((await PDF.create()).addPage()),
  draw = page.drawText;
let printed = [];
page.drawText = function (text, ...more) {
  printed.push(text);
  return draw.call(this, text, ...more);
};
const print = async (name, ...v) => {
  printed = [];
  await agreementPdf(w, ...v);
  put(name, printed.join(" ").replace(/\s+/g, " "));
};
for (const [name, o] of [
  ["agreement", orders.pickup],
  ["agreement, delivery", orders.delivery],
])
  await print(name, o);
await print("quote", orders.delivery, { days: 14 });
await print("quote on paper", orders.pickup, { days: 14, from: "2030-01-07" });
for (const [k, v] of Object.entries(starters)) {
  put("ready-made contract " + k, v.name);
  if (v.body)
    await print(
      "agreement with the ready-made contract " + k,
      orders.delivery,
      undefined,
      [{ name: v.name, body: v.body }],
    );
}

// ---- Texts to customers. In a copy with the store's words, textKindsFor(our) writes them,
// and the other functions take `our` last.
const texts = await load("app/texts.js"),
  textKinds = forStore(texts, "textKindsFor", "textKinds");
if (textKinds) {
  const sample = texts.textSample({
    store: settings.name,
    phone: "555 0100",
    currency: "USD",
    link: "https://relay.example/b/KEY",
    our,
  });
  for (const kind of Object.keys(textKinds))
    if (kind !== "reply")
      put(
        "text " + kind,
        texts.fillText(kind, texts.textSetup({}, kind, our).text, sample, our),
      );
  put("texts page", all(textKinds));
}
// And as the server writes them about a booking.
const { enqueue } = await load("server/texts.mjs");
for (const [kind, name, leg] of [
  ["confirmed", "pickup"],
  ["tomorrow", "delivery tomorrow"],
  ["onway", "delivery", "out"],
  ["onway", "delivery", "back"],
  ["overdue", "late"],
  ["balance", "pickup"],
])
  await enqueue?.(
    {
      query: async (sql, v) => {
        put(
          "sent " + [kind, leg].filter(Boolean).join(" ") + ", " + name,
          v[6],
        );
        return { rowCount: 1 };
      },
    },
    w,
    { data: { call: "555 0100" } },
    kind,
    kind,
    { o: orders[name], person: w.data.people[0], leg },
  );

// ---- What the store's books call things
const books = await load("server/books.mjs");
put("QuickBooks products", all(forStore(books, "productsFor", "products")));

// A long text takes a pipe more than one go, so this waits for all of it.
process.stdout.write(JSON.stringify(out, null, 1), () => process.exit(0));
