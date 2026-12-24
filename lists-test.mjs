// A store is saved row by row (server/lists.mjs, core_change() in server/core.sql), and what it
// was read as is kept in memory. Is that always what a save of the whole document writes, and
// what a fresh reading gives? Two stores get the same random changes, one through the app's way
// of saving and one as whole documents. After each change every value of every table has to be
// the same in both, and what is in memory the same as in the tables. Then with rollbacks,
// changes by hand and several processes that change one store in turn.
//
//   PGDATABASE=relaycoretest RELAY_RUNTIME=1 node lists-test.mjs    after the SQL files; part of verify.sh
//   SEED=7 STEPS=5000 … node lists-test.mjs    other changes, and more of them
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
if (process.env.PGDATABASE !== "relaycoretest" || process.env.DATABASE_URL)
  throw Error("Use the test database");
const { pool, one, tx } = await import("./server/db.mjs");
const { scope } = await import("./server/commercial.mjs");
const { keep, reading, renew, saveStore, lend } =
  await import("./server/lists.mjs");
const { look } = await import("./server/shelf.mjs");
const { dice } = await import("./books-life.mjs");
const SEED = Number(process.env.SEED) || 1,
  STEPS = Number(process.env.STEPS) || 300,
  names =
    "orders people products kits rules tasks blocks groups coupons rulesets documents templates holds".split(
      " ",
    ),
  others = names.slice(3),
  tables = [
    ["orders", "id"],
    ["customers", "id"],
    ["products", "id"],
    ["payments", "booking,seq"],
    ["booking_lines", "booking,seq"],
    ["inventory_movements", "product,seq"],
    ...others.map((name) => ["r_" + name, 'id collate "C"']),
  ];

// How often a store was saved row by row.
let byRow = 0;
pool.on("connect", (c) => {
  const { query } = c;
  c.query = async (sql, ...v) => {
    const r = await query.call(c, sql, ...v);
    if (/^select core_change/.test(sql) && r?.rows[0].now) byRow++;
    return r;
  };
});

// ---- What is in the database
const whole = async (id, db = pool) =>
    (
      await db.query("select core_load(id,data) as d from spaces where id=$1", [
        id,
      ])
    ).rows[0].d,
  // Every value of every row, as text: 1.50 and 1.5 are not the same there. Returns the names
  // of the tables where two stores differ.
  rowsOf = (table, by, id) =>
    `(select string_agg((to_jsonb(t)-'space')::text,chr(10) order by ${by}) from ${table} t where space=${id})`,
  differ = async (...ids) =>
    (
      await pool.query(
        `select name,one,other from (values ('spaces',(select data::text from spaces where id=$1),(select data::text from spaces where id=$2)),${tables
          .map(
            ([table, by]) =>
              `('${table}',${rowsOf(table, by, "$1")},${rowsOf(table, by, "$2")})`,
          )
          .join()}) v(name,one,other) where one is distinct from other`,
        ids,
      )
    ).rows,
  load = (c, id, lock = " for update") =>
    one(c, "select * from spaces where id=$1" + lock, id);
// What is in memory about a store is what a server that knows nothing would read.
async function sameAsRead(id, say) {
  const fresh = (await pool.query("select core_read($1,null) as now", [id]))
    .rows[0].now;
  if (reading(id)?.lists === fresh.lists)
    assert.deepEqual(reading(id), renew(undefined, fresh), say);
  const w = await load(pool, id, "");
  assert.deepEqual(w.data, await whole(id), say);
  assert.equal(reading(id).lists, fresh.lists, say);
}
// What the app does with a store. `scoped` as a store's own page does it.
const change = (id, fn, scoped) =>
  tx(async (c) => {
    if (scoped) await scope(c, id);
    const w = await load(c, id),
      d = lend(w);
    await fn(d);
    await saveStore(c, w, d);
  });
async function create(data) {
  const id = randomUUID();
  await pool.query("insert into spaces(id,slug,data) values($1,$2,$3)", [
    id,
    "lists-" + id,
    data,
  ]);
  return id;
}
const clean = () => pool.query("delete from spaces where slug like 'lists-%'");

// ---- Random changes
const { int, pick, chance } = dice(SEED * 104729),
  some = (p) => chance() < p,
  text = () =>
    pick([
      "",
      "Tent",
      "Zoë Łuk'asz",
      "桌子 🎈",
      'a "b" \\ c',
      "$1 <b>&amp;</b>",
      "line\nline\ttab",
      "\u2028\u0007é",
      "x".repeat(int(1, 3000)),
      "null",
      "0",
    ]),
  number = () =>
    pick([
      0,
      1,
      -1,
      7,
      1.5,
      0.1,
      1e21,
      1e-7,
      12345678901234567000,
      int(0, 99999),
    ]),
  value = (deep = 0) =>
    some(0.25) && deep < 3
      ? some(0.5)
        ? Array.from({ length: int(0, 3) }, () => value(deep + 1))
        : Object.fromEntries(
            Array.from({ length: int(0, 4) }, () => [
              pick(["a", "id", "c", "", "ä", "__lines", "rate", "10", "9"]),
              value(deep + 1),
            ]),
          )
      : pick([null, true, false, text(), number(), undefined]),
  // Mostly what belongs there. The columns of their own only take one kind of value.
  field = (kind) => (some(0.85) ? (kind === "n" ? number() : text()) : value()),
  fill = (row, fields) => {
    for (const [name, kind] of Object.entries(fields)) {
      if (some(0.7)) continue;
      if (some(0.2)) delete row[name];
      else
        row[name] = name === "visible" && some(0.8) ? some(0.5) : field(kind);
    }
    if (some(0.3))
      row[pick(["note", "answers", "x y", "__payments", "position", "0"])] =
        value();
    return row;
  },
  person = { name: "s", email: "s", phone: "s" },
  item = {
    name: "s",
    sku: "s",
    rate: "n",
    stock: "n",
    visible: "b",
    deposit: "n",
    category: "s",
    barcode: "s",
  },
  booking = {
    status: "s",
    start: "s",
    end: "s",
    paid: "n",
    tax: "n",
    deposit: "n",
    held: "n",
    discount: "n",
  },
  rows = (n, make) => Array.from({ length: int(0, n) }, make),
  next = (list) => Math.max(0, ...list.map((v) => v.id)) + int(1, 3);
const makers = {
  people: (d) => fill({ id: next(d.people) }, person),
  products: (d) => {
    const p = fill({ id: next(d.products) }, item);
    if (some(0.3)) p.lots = rows(3, () => ({ qty: number(), at: text() }));
    return p;
  },
  orders: (d) => details(d, fill({ id: next(d.orders) }, booking)),
};
function details(d, o) {
  if (some(0.8) || !("c" in o))
    o.c = d.people.length ? pick(d.people).id : null;
  if (some(0.5))
    o.lines = rows(4, () =>
      fill(
        { ...(d.products.length && some(0.9) && { id: pick(d.products).id }) },
        { qty: "n", rate: "n", name: "s" },
      ),
    );
  else if (some(0.2)) delete o.lines;
  if (some(0.4))
    o.payments = rows(3, () =>
      fill({ amount: int(-500, 9000) }, { method: "s", date: "s" }),
    );
  else if (some(0.2)) delete o.payments;
  return o;
}
let count = 0;
for (const name of others)
  makers[name] = () => {
    count++;
    const row = { v: value(), n: count };
    if (name === "holds") row.c = count;
    else row.id = pick([count, "k-" + count, Date.now() * 100 + count]);
    return row;
  };
function shuffle(list) {
  for (let i = list.length; i > 1;) {
    const j = int(0, --i);
    [list[i], list[j]] = [list[j], list[i]];
  }
}
// One change of a document, as an op of the app might make it, or as none would.
const changes = [
  [6, (d, name) => d[name].unshift(makers[name](d))],
  [2, (d, name) => d[name].push(makers[name](d))],
  [
    1,
    (d, name) =>
      d[name].splice(
        int(0, d[name].length),
        0,
        makers[name](d),
        makers[name](d),
      ),
  ],
  [
    6,
    (d, name) => {
      const row = d[name].length && pick(d[name]);
      if (!row) return;
      if (name === "orders") details(d, fill(row, booking));
      else if (name === "people") fill(row, person);
      else if (name === "products") {
        fill(row, item);
        if (some(0.4)) row.lots = rows(3, () => ({ qty: number() }));
      } else row.v = value();
    },
  ],
  [
    3,
    (d, name) => {
      const n = int(0, d[name].length),
        [gone] = d[name].splice(n, 1);
      if (!gone) return;
      if (name === "people")
        for (const o of d.orders) if (o.c === gone.id) o.c = null;
      if (name === "products")
        for (const o of d.orders)
          o.lines = o.lines?.filter((l) => l.id !== gone.id);
    },
  ],
  [1, (d, name) => some(0.3) && shuffle(d[name])],
  [0.3, (d, name) => others.includes(name) && (d[name] = [])],
  // The keys of a row in another order are the same row.
  [
    0.5,
    (d, name) =>
      (d[name] = d[name].map((v) =>
        some(0.1) ? Object.fromEntries(Object.entries(v).reverse()) : v,
      )),
  ],
  [2, (d) => (d.settings = value())],
  [1, (d) => (d[pick(["mail", "next", "ä"])] = value())],
  [1, () => {}],
  // The app only ever adds the lists a store does not have yet.
  [0.1, (d) => delete d[pick(others)]],
];
function mutate(d) {
  d.rev++;
  for (const name of names) d[name] ??= some(0.5) ? [] : undefined;
  for (let n = int(1, 4); n--;) {
    let at = chance() * changes.reduce((n, [weight]) => n + weight, 0);
    const [, fn] = changes.find(([weight]) => (at -= weight) < 0),
      have = names.filter((name) => d[name]);
    fn(d, some(0.5) ? pick(have.slice(0, 3)) : pick(have));
  }
}

// ---- One process that changes a store when it is told to (below)
if (process.argv[2]) {
  const [, , id, name, times] = process.argv;
  for (let n = 0; n < Number(times); n++)
    await tx(async (c) => {
      const w = await load(c, id);
      assert.deepEqual(w.data, await whole(id, c), name + " " + n);
      const d = lend(w);
      d.count++;
      d.orders.unshift({ id: d.count, c: null, by: name });
      if (n % 3 === 0) d.orders.at(-1).seen = name + n;
      if (n % 5 === 0) d.orders.splice(2, 1);
      await saveStore(c, w, d);
    });
  await pool.end();
  process.exit();
}

await clean();
const start = {
    rev: 0,
    settings: {},
    orders: [],
    people: [{ id: 1, name: "Pat" }],
    products: [{ id: 1, name: "Tent", rate: 100 }],
  },
  [a, b] = [await create(start), await create(start)];
let refused = 0;
for (let n = 1; n <= STEPS; n++) {
  const say = `SEED=${SEED}, change ${n}`,
    now = await whole(a);
  let sent;
  const saved = await change(
      a,
      (d) => {
        assert.deepEqual(d, now, say);
        mutate(d);
        sent = JSON.stringify(d);
        if (some(0.03))
          throw Object.assign(Error("undone"), { code: "undone" });
      },
      some(0.5),
    ).then(
      () => "saved",
      (e) => {
        if (e.code === "ERR_ASSERTION") throw e;
        return e.code;
      },
    ),
    asWhole =
      saved === "undone"
        ? saved
        : await pool
            .query("update spaces set data=$1 where id=$2", [sent, b])
            .then(
              () => "saved",
              (e) => e.code,
            );
  assert.equal(saved, asWhole, say + " " + sent.slice(0, 2000));
  if (saved !== "saved") refused++;
  assert.deepEqual(await differ(a, b), [], say);
  await sameAsRead(a, say);
  if (n % 10 === 0) {
    const seen = await look(a);
    assert.deepEqual(seen.data, await whole(a), say);
    // What somebody does with their copy is theirs.
    seen.data.orders.push({ id: 0 });
    delete seen.data.settings;
  }
}
assert.ok(byRow > STEPS * 0.7, "most changes are saved row by row");
console.log(
  `Lists: ${STEPS} random changes are the same row by row (${byRow}) as in one piece, and in memory as in the tables; ${refused} were refused or undone`,
);

// ---- What is not saved in the end is not kept either
const id = await create({
    ...start,
    ...Object.fromEntries(others.map((name) => [name, []])),
    orders: [1, 2, 3].map((id) => ({ id, c: 1, paid: 100 * id })),
    tasks: [{ id: 1, text: "Call" }],
    count: 0,
  }),
  right = async (say) => {
    await sameAsRead(id, say);
    assert.deepEqual((await look(id)).data, await whole(id), say);
  };
await right("a new store");
for (const [say, more, end, error] of [
  [
    "an error after saving",
    {},
    () => {
      throw Error("later");
    },
    /later/,
  ],
  ["a refusal after saving", {}, () => ({ status: 409 })],
  // PostgreSQL looks at these links only when the transaction ends.
  ["a customer nobody knows", { c: 999 }, () => {}, /link_customer/],
]) {
  const was = [await whole(id), reading(id)],
    now = tx(async (c) => {
      const w = await load(c, id);
      w.data.orders.unshift({ id: 50, c: 1, ...more });
      w.data.orders[1].paid = 5;
      await saveStore(c, w);
      // Whoever reads it again in there finds it, and may save it once more.
      const again = await load(c, id);
      assert.equal(again.data.orders[0].id, 50, say);
      again.data.orders[0].note = "twice";
      await saveStore(c, again);
      return end();
    });
  await (error ? assert.rejects(now, error) : now);
  assert.equal(reading(id), was[1], say + " leaves what was read before");
  assert.deepEqual(await whole(id), was[0], say);
  await right(say);
}
// Back to a savepoint, as the worker does it when an announcement cannot go on.
await tx(async (c) => {
  const w = await load(c, id);
  w.data.count++;
  w.data.orders[0].note = "stays";
  await saveStore(c, w);
  await c.query("savepoint s");
  w.data.orders[0].note = "goes";
  await saveStore(c, w);
  await c.query("rollback to savepoint s");
});
assert.equal((await whole(id)).orders[0].note, "stays");
await right("a savepoint");

// ---- By hand, between two saves
const hand = new pg.Client();
await hand.connect();
for (const [say, sql, seen] of [
  [
    "an order",
    "update orders set f_paid=777 where space=$1 and id=2",
    (d) => d.orders.find((o) => o.id === 2).paid === 777,
  ],
  [
    "a payment",
    "insert into payments(space,booking,seq,cents,record) values($1,3,1,5,'{\"amount\":5}')",
    // The order had none, and says so.
    (d) => !d.orders.find((o) => o.id === 3).payments,
  ],
  [
    "a customer",
    "update customers set f_name='By hand' where space=$1",
    (d) => d.people[0].name === "By hand",
  ],
  ["a task", "delete from r_tasks where space=$1", (d) => !d.tasks.length],
  [
    "a setting",
    "update spaces set data=jsonb_set(data,'{settings,tax}','19') where id=$1",
    (d) => d.settings.tax === 19,
  ],
  [
    "the whole document",
    "update spaces set data=jsonb_set(core_load(id,data),'{products,0,name}','\"Hall\"') where id=$1",
    (d) => d.products[0].name === "Hall",
  ],
  [
    "which lists there are",
    "update spaces set data=jsonb_set(data,'{__keys}',(data->'__keys')-'holds') where id=$1",
    (d) => !("holds" in d),
  ],
]) {
  await right(say);
  await hand.query(sql, [id]);
  const d = (await look(id)).data;
  assert.ok(seen(d), say + " changed by hand is seen");
  await change(id, (d) => {
    assert.ok(seen(d), say + " changed by hand is there for the next one");
    d.count++;
    d.orders[0].note = say;
  });
  assert.ok(seen(await whole(id)), say + " is still there after the next save");
  await right(say);
}
{
  const lists = async () =>
      (await hand.query("select lists from spaces where id=$1", [id])).rows[0]
        .lists,
    was = await lists();
  for (const [say, sql] of [
    ["emptying a table", "truncate r_holds"],
    [
      "a document without any list",
      `update spaces set data='{"settings":{}}' where id='${id}'`,
    ],
  ]) {
    await hand.query("begin");
    await hand.query(sql);
    assert.notEqual(await lists(), was, say + " is a change too");
    await hand.query("rollback");
  }
}
// The trigger of an earlier version would take a few of the orders for all there are.
await hand.query("begin");
await hand.query(`create or replace function core_save() returns trigger language plpgsql as $$
  begin
    delete from orders where space=new.id;
    update spaces set data=new.data-'orders'||'{"__keys":["orders"]}' where id=new.id;
    return new;
  end $$;
  create or replace trigger core_write after insert or update of data on spaces for each row
    when (new.data ?| array['orders','products','people']) execute function core_save()`);
await assert.rejects(
  hand.query("select core_change($1,$2,$3)", [
    id,
    reading(id).lists,
    { orders: [], __change: { ids: { orders: ["2"] } } },
  ]),
  /SQL files of this version were not applied/,
);
await hand.query("rollback");
// Only core_change() may send a few of the rows, and only from the lists as they are.
await assert.rejects(
  pool.query(
    `update spaces set data='{"orders":[],"__change":{"ids":{"orders":[]}}}' where id=$1`,
    [id],
  ),
  /Only core_change/,
);
assert.equal(
  (
    await pool.query("select core_change($1,$2,$3) as now", [
      id,
      randomUUID(),
      { __change: { ids: {} } },
    ])
  ).rows[0].now,
  null,
);
// Nor can a store's own page save another store.
await tx(async (c) => {
  await scope(c, a);
  const { lists } = reading(id);
  assert.deepEqual(
    (
      await c.query(
        "select core_change($1,$2,$3) as now,(select count(*)::int from core_changes where space<>$4) as others",
        [id, lists, { __change: { was: lists, ids: {} } }, a],
      )
    ).rows[0],
    { now: null, others: 0 },
  );
});
await right("and nothing changed");

// ---- Behind by a few changes, or by too many
for (const [times, few] of [
  [30, true],
  [520, false],
]) {
  const was = reading(id);
  for (let n = 0; n < times; n++)
    await change(id, (d) => {
      d.count++;
      if (n % 7 === 0) d.orders.unshift({ id: next(d.orders), c: 1 });
      else if (n % 11 === 0) d.orders.splice(1, 1);
      else pick(d.orders).note = n;
    });
  const now = (
    await pool.query("select core_read($1,$2) as now", [id, was.lists])
  ).rows[0].now;
  assert.equal(!!now.ids, few);
  assert.deepEqual(renew(was, now), reading(id), times + " changes behind");
}

// Behind by 300 changes of 1,000 rows each, as whoever takes a customer away moves all those
// after it. Going through every one of them would take longer than reading the store.
{
  const behind = randomUUID();
  await hand.query("begin");
  await hand.query(
    `insert into core_changes(space,was,lists,ids)
     select $1,coalesce(lag(v) over (order by n),$2),v,(select jsonb_build_object('orders',jsonb_agg(i::text)) from generate_series(1,1000) i)
     from (select n,case n when 300 then $3 else gen_random_uuid() end as v from generate_series(1,300) n) c`,
    [id, behind, reading(id).lists],
  );
  await hand.query("set local statement_timeout='5s'");
  const { now } = (
    await hand.query("select core_read($1,$2) as now", [id, behind])
  ).rows[0];
  assert.deepEqual(renew({ lists: behind, rows: {} }, now), reading(id));
  await hand.query("rollback");
}

// The row of a store as a backup had it, beside what was logged since then.
{
  const { lists } = reading(id);
  await change(id, (d) => d.count++);
  await change(id, (d) => (d.orders[0].note = "since"));
  await hand.query("update spaces set lists=$2 where id=$1", [id, lists]);
  await change(id, (d) => (d.orders[0].note = "restored"));
  await right("after a restore");
}

// ---- No room for all of them
{
  const { shelf } = globalThis.relayShelf,
    fits = () => {
      let size = 0;
      for (const v of shelf.values()) size += v.size;
      assert.equal(globalThis.relayShelf.used, size);
      assert.ok(size <= 32e6);
    };
  fits();
  await look(id);
  const kept = reading(id);
  keep("one that fills it", { rows: {}, size: 32e6 - kept.size });
  assert.deepEqual([...shelf.keys()], [id, "one that fills it"]);
  await right("still there");
  keep("another one", { rows: {}, size: 1 });
  assert.deepEqual([...shelf.keys()], [id, "another one"]);
  // One that never fits sends nobody else away.
  keep("too large", { rows: {}, size: 33e6 });
  assert.deepEqual([...shelf.keys()], [id, "another one"]);
  keep("another one", { rows: {}, size: 33e6 });
  assert.deepEqual([...shelf.keys()], [id]);
  fits();
  shelf.clear();
  globalThis.relayShelf.used = 0;
  await change(id, (d) => d.count++);
  await right("read again");
  fits();
}

// ---- By hand, in more than one store or in the store's own row
// Orders that are moved to another store are gone from the first.
{
  const [from, to] = [
    await create({ ...start, orders: [{ id: 7, c: 1 }] }),
    await create({ ...start, people: [], products: [] }),
  ];
  for (const id of [from, to]) await sameAsRead(id, "before they are moved");
  await hand.query("begin");
  for (const table of ["orders", "customers"])
    await hand.query(`update ${table} set space=$2 where space=$1`, [from, to]);
  await hand.query("commit");
  for (const id of [from, to]) await sameAsRead(id, "moved to another store");
  await change(from, (d) => assert.deepEqual([d.orders, d.people], [[], []]));
}
// The row of a store is put back from a backup, and its lists are not as they were then.
for (const back of [
  "update spaces s set data=b.data,lists=b.lists from backup b where s.id=b.id",
  "delete from spaces where id=(select id from backup); insert into spaces select * from backup",
]) {
  const id = await create({ ...start, orders: [{ id: 7, c: 1 }] });
  await sameAsRead(id, "before the backup");
  await hand.query(
    `create temp table backup as select * from spaces where id='${id}'`,
  );
  await hand.query("update orders set f_paid=5 where space=$1", [id]);
  await hand.query(back);
  await sameAsRead(id, back);
  await hand.query("drop table backup");
}

// ---- Three processes in turn, while somebody changes things by hand and others look
{
  const before = await whole(id),
    times = 40,
    doing = ["x", "y", "z"].map((name) =>
      fork(process.argv[1], [id, name, String(times)], {
        execArgv: ["--no-warnings"],
      }),
    ),
    ends = doing.map(
      (p) => new Promise((r) => p.on("exit", (code) => r(code))),
    );
  let busy = true,
    looks = 0;
  Promise.all(ends).then(() => (busy = false));
  for (let n = 0; busy; n++) {
    await hand.query(
      "update customers set record=record||jsonb_build_object('hand',$2::int) where space=$1",
      [id, n],
    );
    const { data } = await look(id);
    assert.ok(data.count >= before.count && data.people[0].hand === n);
    looks++;
    await change(id, (d) => (d.count++, (d.settings.looks = looks)));
  }
  assert.deepEqual(await Promise.all(ends), [0, 0, 0]);
  const after = await whole(id);
  assert.equal(after.count, before.count + 3 * times + looks);
  await right("after all of them");
  console.log(
    `Lists: 3 processes made ${3 * times} changes in turn beside ${looks} others, and none is lost`,
  );
}
await clean();
await hand.end();
await pool.end();
