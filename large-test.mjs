// A store must not get slower with every order it has ever had. Milliseconds say little on a
// computer that also does other things, so this counts what each change asks of PostgreSQL:
// the bytes that go there and back, and the rows of the store's lists that are read and
// written. Through the app's own request handlers, in a store with 2,000 orders.
//
//   PGDATABASE=relaycoretest RELAY_RUNTIME=1 node large-test.mjs    after the SQL files; part of verify.sh
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import "./orders/imports.mjs";
if (process.env.PGDATABASE !== "relaycoretest" || process.env.DATABASE_URL)
  throw Error("Use the test database");
const origin = (process.env.RELAY_ORIGIN = "http://127.0.0.1:3188");
process.env.RELAY_LOCAL = "1";
const { pool, one, hash } = await import("./server/db.mjs");
const sockets = [],
  names =
    "products people orders kits rules tasks blocks groups coupons rulesets documents templates holds".split(
      " ",
    ),
  table = (name) =>
    ["products", "orders"].includes(name)
      ? name
      : name === "people"
        ? "customers"
        : "r_" + name,
  lists = [
    ...names.map(table),
    "payments",
    "booking_lines",
    "inventory_movements",
    "core_changes",
  ],
  counters = async (c, query) =>
    (
      await query.call(
        c,
        `select sum(n_tup_ins+n_tup_upd+n_tup_del) filter (where relname<>'core_changes')::int as wrote,sum(coalesce(seq_tup_read,0)+coalesce(idx_tup_fetch,0))::int as read
         from pg_stat_xact_user_tables where relname=any($1)`,
        [lists],
      )
    ).rows[0];
let did = { wrote: 0, read: 0 };
pool.on("connect", (c) => {
  const { query } = c;
  let before;
  sockets.push(c.connection.stream);
  // It would rather read all of a table as small as those of a test than look something up.
  // And it makes one plan for all stores of a statement in a function, once that has run a few
  // times, if that looks as good: it depends on the stores there are, and on which came first.
  // This is the plan it may have, whatever was in this database before.
  query.call(
    c,
    "set enable_seqscan=off;set plan_cache_mode=force_generic_plan",
  );
  c.query = async (sql, ...v) => {
    if (sql === "commit") {
      const now = await counters(c, query);
      for (const k in did) did[k] += now[k] - before[k];
    }
    const r = await query.call(c, sql, ...v);
    if (sql === "begin") before = await counters(c, query);
    return r;
  };
});
const route = await import("./app/api/route.js");

const space = randomUUID(),
  slug = "large-" + space.slice(0, 8),
  key = "large" + space,
  ORDERS = 2000,
  day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10),
  // Without the settings above, which make it slow to look for rows in a table without an index.
  owner = new pg.Client(),
  clean = async () => {
    const mine = "(select id from spaces where slug like 'large-%')";
    for (const table of ["jobs", "sessions", "roles", "audit"])
      await owner.query(`delete from ${table} where space in ${mine}`);
    await owner.query("delete from spaces where slug like 'large-%'");
    await owner.query("delete from staff where email like '%@large.example'");
  };
await owner.connect();
await clean();
await pool.query(
  `insert into spaces(id,slug,state,plan,config,prefs,data) values($1,$2,'active','Pro','{"published":true}','{"zone":"UTC"}',$3)`,
  [
    space,
    slug,
    {
      rev: 1,
      settings: { name: "Large", open: true, tax: 7, accounts: "Off" },
      products: Array.from({ length: 200 }, (_, n) => ({
        id: n + 1,
        name: "Chair " + n,
        rate: 500 + n,
        stock: 20,
        visible: true,
        basis: "Day",
      })),
      people: Array.from({ length: 500 }, (_, n) => ({
        id: n + 1,
        name: "Person " + n,
        email: `p${n}@example.com`,
      })),
      orders: Array.from({ length: ORDERS }, (_, n) => ({
        id: ORDERS - n,
        c: (n % 500) + 1,
        status: "Returned",
        start: day(-9 - (n % 700)),
        end: day(-7 - (n % 700)),
        lines: [1, 2, 3].map((id) => ({
          id: ((n + id) % 200) + 1,
          name: "Chair " + ((n + id) % 200),
          qty: 2,
          rate: 500,
          basis: "Day",
        })),
        tax: 7,
        paid: 3210,
        payments: [{ amount: 3210, method: "Cash", date: day(-9) }],
        deposit: 0,
      })),
      tasks: [],
      kits: [],
      rules: [],
      blocks: [],
      groups: [],
      coupons: [],
      documents: [],
    },
  ],
);
// Most stores are small, and PostgreSQL makes its plans for those. One more is large, with rows in
// every list.
const row = (name, n) => ({
    ...(name === "orders"
      ? {
          c: 1,
          status: "Returned",
          start: day(-9),
          end: day(-7),
          payments: [{ amount: 100, method: "Cash", date: day(-9) }],
          lines: [1, 2].map((id) => ({ id, name: "Chair", qty: 1, rate: 50 })),
        }
      : name === "products"
        ? { name: "Chair " + n, rate: 50, stock: 5, lots: [{ qty: 5 }] }
        : { name: name + " " + n }),
    id: ["orders", "people", "products"].includes(name) ? n : "n" + n,
  }),
  all = (rows) => ({
    rev: 1,
    settings: { name: "Other", open: true },
    ...Object.fromEntries(
      names.map((name) => [
        name,
        Array.from({ length: rows }, (_, n) => row(name, n + 1)),
      ]),
    ),
  }),
  other = randomUUID();
await pool.query(
  `insert into spaces(id,slug,data) select case when n=0 then $1::uuid else gen_random_uuid() end,'large-'||n||'-'||$2,case when n=0 then $3::jsonb else $4 end from generate_series(0,300) n`,
  [other, slug.slice(6), all(1000), all(3)],
);
// PostgreSQL does this by itself some time after many new rows, and only its owner can.
// Many changes of the large one are from the same day. Those of other tests are not needed any
// more, and with many of them PostgreSQL would look at each by itself in any case.
await owner.query("delete from core_changes");
await owner.query(
  `insert into core_changes(space,was,lists,ids) select id,gen_random_uuid(),gen_random_uuid(),'{"orders":["1"]}'
   from spaces,generate_series(1,case when id=$1 then 1000 else 2 end) where slug like 'large-%'`,
  [other],
);
await owner.query("analyze " + lists.join());
const who = randomUUID();
await pool.query("insert into staff(id,email,digest) values($1,$2,'x')", [
  who,
  "owner@large.example",
]);
await pool.query("insert into roles(space,who,kind) values($1,$2,'Owner')", [
  space,
  who,
]);
await pool.query("insert into sessions(token,who,space) values($1,$2,$3)", [
  hash(key),
  who,
  space,
]);
const send = async (path, body, cookie) => {
  const r = await route[body ? "POST" : "GET"]({
      method: body ? "POST" : "GET",
      headers: new Headers({
        origin,
        host: "127.0.0.1:3188",
        "content-type": "application/json",
      }),
      cookies: {
        get: (name) => (name === "relay" && cookie ? { value: cookie } : null),
      },
      nextUrl: new URL(origin + path),
      json: async () => structuredClone(body),
    }),
    out = await r.json();
  assert.equal(r.status, 200, out.error);
  return out;
};
const shop = "/api?shop&store=" + slug,
  chair = (await send(shop)).products[0];
let guests = 0;
const book = () =>
    send(shop, {
      op: "request",
      lines: [{ ...chair, qty: 1 }],
      start: day(20 + ++guests * 3),
      end: day(21 + guests * 3),
      name: "Guest " + guests,
      email: `guest${guests}@example.com`,
    }),
  rev = async () =>
    (
      await one(
        pool,
        "select data->'rev' as rev from spaces where id=$1",
        space,
      )
    ).rev,
  staff = async (body) =>
    send("/api", { workspace: space, rev: await rev(), ...body }, key),
  traffic = () => sockets.reduce((n, s) => n + s.bytesRead + s.bytesWritten, 0),
  // Runs one change and says what it took.
  cost = async (fn) => {
    const before = traffic();
    did = { wrote: 0, read: 0 };
    await fn();
    return { kb: Math.round((traffic() - before) / 1000), ...did };
  };
// Changes the first row of one list, or takes the third away.
const edit = async (name, gone) => {
    const { was, data } = await one(
        pool,
        "select lists as was,data-'__keys' as data from spaces where id=$1",
        other,
      ),
      n = gone ? 3 : 1,
      record = { ...row(name, n), note: "Changed" };
    if (name === "orders") record.payments = record.lines = [];
    if (name === "products") record.lots = [];
    const c = await pool.connect();
    await c.query("begin");
    const { now } = (
      await c.query("select core_change($1,$2,$3) as now", [
        other,
        was,
        {
          ...data,
          [name]: gone ? [] : [record],
          __change: {
            was,
            ids: { [name]: [String(record.id)] },
            places: {
              [name]: gone
                ? []
                : [
                    ["orders", "tasks", "documents"].includes(name)
                      ? n - 1001
                      : n,
                  ],
            },
          },
        },
      ])
    ).rows[0];
    await c.query("commit");
    c.release();
    assert.equal(now.rows[name].length, gone ? 0 : 1, name);
    return was;
  },
  each = async (gone) => {
    for (const name of names) await edit(name, gone);
  };
// The first one has to read the store.
await book();
const { orders } = await send("/api", null, key),
  results = [];
assert.equal(orders.length, ORDERS + 1);
for (const [name, fn, wrote, most = 250] of [
  // The order, its line and the customer.
  ["a visitor books", book, 3],
  ["another one books", book, 3],
  // The order and the payment.
  [
    "staff take a payment",
    () =>
      staff({
        op: "payment",
        id: orders[0].id,
        amount: 100,
        method: "Cash",
        date: day(0),
      }),
    2,
  ],
  [
    "staff save a customer",
    () =>
      staff({
        op: "customer",
        id: 7,
        name: "Person",
        email: "new@example.com",
      }),
    1,
  ],
  ["somebody opens the store's page", () => send(shop), 0],
  ["staff open Relay", () => send("/api", null, key), 0],
  // Each row, and a payment, two lines and a lot. What it has to read: these, and the changed
  // ones again for the answer.
  ["one row of each list is changed", () => each(false), 17, 60],
  ["one row of each list goes", () => each(true), 17, 60],
])
  results.push([name, await cost(fn), wrote, most]);
// Another server that has not heard of the last three.
const [was] = [await edit("kits"), await edit("rules"), await edit("blocks")];
results.push([
  "another server hears of three changes",
  await cost(async () => {
    const c = await pool.connect();
    await c.query("begin");
    const { now } = (
      await c.query("select core_read($1,$2) as now", [other, was])
    ).rows[0];
    await c.query("commit");
    c.release();
    assert.deepEqual(Object.keys(now.ids).sort(), ["blocks", "kits", "rules"]);
  }),
  0,
  10,
]);
const saved = (
  await one(
    pool,
    "select core_load(id,data) as d from spaces where id=$1",
    space,
  )
).d;
assert.equal(saved.orders.length, ORDERS + 3);
assert.equal(saved.orders.find((o) => o.id === orders[0].id).paid, 100);
let wrong = 0;
// Whoever saves a store does it with saveStore(), or it takes all of it again.
const whole = ["app", "server"].flatMap((folder) =>
  readdirSync(folder, { recursive: true })
    .map((name) => folder + "/" + name)
    .filter(
      (file) =>
        /\.(js|jsx|mjs)$/.test(file) &&
        file !== "server/lists.mjs" &&
        /update spaces set[^"'`]*\bdata ?=/.test(readFileSync(file, "utf8")),
    ),
);
if (whole.length) wrong++;
console.log(
  whole.length
    ? "FAIL saves a store as a whole: " + whole.join(" ")
    : "PASS every place that saves a store saves only what changed",
);
for (const [name, { kb, read, wrote }, rows, most] of results) {
  // Reading all of it once is more than 800 KB and 10,000 rows. Its 200 items are counted for
  // staff each time.
  const ok = kb < 60 && read < most && wrote <= rows;
  if (!ok) wrong++;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name}: ${kb} KB to and from PostgreSQL, ${read} rows read, ${wrote} written`,
  );
}
await clean();
await owner.end();
await pool.end();
console.log(
  wrong
    ? "Some of this gets slower with every order"
    : `Large store: nothing gets slower with ${ORDERS} orders`,
);
process.exit(wrong ? 1 : 0);
