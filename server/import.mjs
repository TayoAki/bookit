import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { tx, pool, one, local, password, audit } from "./db.mjs";
if (!local()) throw Error("Desktop migration requires loopback configuration");
const dir =
  process.env.RELAY_DATA_DIR ||
  process.env.HOME + "/Library/Application Support/Relay";
const db = new DatabaseSync(dir + "/relay.sqlite", { readOnly: true });
db.exec("begin");
const data = JSON.parse(
  db.prepare("select data from desk where id=1").get().data,
);
const customers = {};
for (const k of ["clients", "membership"])
  if (
    db
      .prepare("select name from sqlite_master where type='table' and name=?")
      .get(k)
  )
    customers[k] = db.prepare("select * from " + k).all();
db.close();
await tx(async (c) => {
  if (await one(c, "select id from spaces limit 1"))
    throw Error("Requires an empty destination");
  const digest = await password(fs.readFileSync(dir + "/owner", "utf8").trim());
  const owner = await one(
    c,
    "insert into staff(email,digest) values('owner@relay.local',$1) returning id",
    digest,
  );
  const space = await one(
    c,
    "insert into spaces(slug,data) values('studio',$1) returning id",
    data,
  );
  for (const table of ["clients", "membership"])
    for (const row of customers[table] || [])
      await c.query(
        `insert into ${table} select * from jsonb_populate_record(null::${table},$1::jsonb)`,
        [{ ...row, space: space.id }],
      );
  await c.query("insert into roles values($1,$2,'Owner')", [
    space.id,
    owner.id,
  ]);
  await audit(c, space.id, "Desktop", "Imported local workspace");
  console.log(
    "Migrated",
    data.products.length,
    "products,",
    data.orders.length,
    "orders and",
    data.people.length,
    "customers. No sessions imported.",
  );
});
await pool.end();
