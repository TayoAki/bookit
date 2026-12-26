import { pool, tx, one } from "./server/db.mjs";
import { scope } from "./server/commercial.mjs";
import assert from "node:assert/strict";
if (process.env.PGDATABASE !== "relaycoretest" || process.env.DATABASE_URL)
  throw Error("Use test database");
const {
  rows: [a, b],
} = await pool.query(
  "select id from spaces where jsonb_array_length(core_load(id,data)->'products')>0 limit 2",
);
// Rows of another store to look for in the tables no suite has filled yet.
for (const s of [a, b]) {
  await pool.query(
    "insert into carts(space,email,cart) values($1,'boundary@example.com','{}') on conflict do nothing",
    [s.id],
  );
  await pool.query(
    "insert into texts(id,space,phone,kind,body) values($1,$2,'+15555550100','test','Test') on conflict do nothing",
    ["boundary/" + s.id, s.id],
  );
  await pool.query(
    "insert into text_consents(space,phone) values($1,'+15555550100') on conflict do nothing",
    [s.id],
  );
  await pool.query(
    "insert into core_changes(space,was,lists,ids) values($1,gen_random_uuid(),gen_random_uuid(),'{}')",
    [s.id],
  );
  await pool.query(
    "insert into connections(space,kind,secret) values($1,'boundary','sealed') on conflict do nothing",
    [s.id],
  );
}
const tables = [
  "spaces",
  "products",
  "orders",
  "customers",
  "inventory_movements",
  "payments",
  "media",
  "jobs",
  "support",
  "invoices",
  "clients",
  "membership",
  "visitors",
  "maildetail",
  "messages",
  "booking_lines",
  "contacts",
  "carts",
  "texts",
  "text_consents",
  "core_changes",
  ...[
    "kits",
    "rules",
    "tasks",
    "blocks",
    "groups",
    "coupons",
    "rulesets",
    "documents",
    "templates",
    "holds",
  ].map((k) => "r_" + k),
];
const closed = [
  "square_pages",
  "quickbooks",
  "quickbooks_bookings",
  "announcements",
  "store_domains",
  "media_trash",
  "senders_gone",
  "stats_gone",
];
await tx(async (c) => {
  await scope(c, a.id);
  for (const table of tables) {
    const field = table === "spaces" ? "id" : "space";
    assert.equal(
      (
        await c.query("select * from " + table + " where " + field + "<>$1", [
          a.id,
        ])
      ).rowCount,
      0,
      table,
    );
  }
  for (const table of ["carts", "texts", "text_consents", "core_changes"])
    assert.ok((await c.query("select * from " + table)).rowCount > 0, table);
  assert.deepEqual(
    [
      ...new Set(
        (await c.query("select space from connections")).rows.map(
          (v) => v.space,
        ),
      ),
    ],
    [a.id],
  );
  const refused = async (sql) => {
    await c.query("savepoint s");
    await assert.rejects(c.query(sql), { code: "42501" }, sql);
    await c.query("rollback to savepoint s");
  };
  await refused("select secret from connections");
  await refused("update connections set state='on'");
  for (const table of closed) await refused("select * from " + table);
  // Writing: nothing for another store, and only what a store page has to change of its own.
  await refused(
    `insert into media(space,mime,src) values('${b.id}','image/png','x')`,
  );
  await refused(
    `insert into carts(space,email,cart) values('${b.id}','other@example.com','{}')`,
  );
  await refused(
    `insert into texts(id,space,phone,kind,body) values('boundary/other','${b.id}','+15555550100','test','Test')`,
  );
  await refused(
    `insert into text_consents(space,phone) values('${b.id}','+15555550101')`,
  );
  await refused(`update carts set space='${b.id}'`);
  await refused("update media set purpose='brand'");
  await refused("update texts set state='sent'");
  await refused("update spaces set emails='{}'");
  await refused(
    "insert into store_domains(space,host) values('" +
      a.id +
      "','boundary.example.com')",
  );
  for (const table of [
    "carts",
    "texts",
    "text_consents",
    "media",
    "core_changes",
  ])
    assert.equal(
      (await c.query("delete from " + table + " where space=$1", [b.id]))
        .rowCount,
      0,
      table,
    );
  assert.equal(
    (await c.query("update spaces set data=data where id=$1", [b.id])).rowCount,
    0,
  );
  assert.equal((await c.query("select * from spaces")).rowCount, 1);
  console.log(
    "Scoped PostgreSQL role blocked foreign rows in " +
      (tables.length + 1) +
      " tables and a cross-business update, and may not read " +
      closed.length +
      " tables or a connection's secret",
  );
});
await pool.query("delete from carts where email='boundary@example.com'");
await pool.query("delete from texts where id like 'boundary/%'");
await pool.query("delete from text_consents where phone='+15555550100'");
await pool.query("delete from connections where kind='boundary'");
await pool.query("delete from core_changes where ids='{}'");
await pool.end();
