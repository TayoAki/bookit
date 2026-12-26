// What Relay tells whoever runs it: settings that cannot be right, keys that do not fit, a
// page served at another address than RELAY_ORIGIN says, and what pg_dump is told.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
if (process.env.PGDATABASE !== "relaycoretest" || process.env.DATABASE_URL)
  throw Error("Use the test database");
const { missing, settingFaults } = await import("./server/checks.mjs"),
  { target } = await import("./server/domains.mjs"),
  { failure, guard, pool } = await import("./server/db.mjs"),
  { canSeal, reveal, seal } = await import("./server/secrets.mjs"),
  // The two files with the card "Card payments" import each other, and this one comes first.
  { cardPayments } = await import("./server/connections.mjs").then(
    () => import("./server/square-card.mjs"),
  ),
  { backup } = await import("./server/backup.mjs");

const right = {
  RELAY_ORIGIN: "https://relay.example.com",
  RELAY_MFA_KEY: "0f".repeat(32),
};
assert.deepEqual(settingFaults(right), []);
assert.deepEqual(
  settingFaults({ RELAY_LOCAL: "1", RELAY_ORIGIN: "http://127.0.0.1:3177" }),
  [],
  "the desktop app makes its own key",
);
for (const [change, name] of [
  [{ RELAY_ORIGIN: undefined }, "RELAY_ORIGIN"],
  [{ RELAY_ORIGIN: "relay.example.com" }, "RELAY_ORIGIN"],
  [{ RELAY_ORIGIN: "https://relay.example.com/" }, "RELAY_ORIGIN"],
  [{ RELAY_ORIGIN: "https://Relay.example.com" }, "RELAY_ORIGIN"],
  [{ RELAY_ORIGIN: "https://relay.example.com:443" }, "RELAY_ORIGIN"],
  [{ RELAY_MFA_KEY: "" }, "RELAY_MFA_KEY"],
  [{ RELAY_MFA_KEY: "0f0f" }, "RELAY_MFA_KEY"],
  [{ RELAY_DOMAIN_TARGET: "stores example" }, "RELAY_DOMAIN_TARGET"],
  [{ RELAY_DOMAIN_TARGET: "203.0.113.10" }, "RELAY_DOMAIN_TARGET"],
  [{ RELAY_DOMAIN_IP: "203.0.113.10, 203.0.113" }, "RELAY_DOMAIN_IP"],
  [{ RELAY_DOMAIN_IP: "stores.example.com" }, "RELAY_DOMAIN_IP"],
]) {
  const said = settingFaults({ ...right, ...change });
  assert.equal(said.length, 1, JSON.stringify(change));
  assert.ok(said[0].startsWith(name + " must be"), said[0]);
}
assert.deepEqual(
  settingFaults({
    ...right,
    RELAY_DOMAIN_TARGET: "",
    RELAY_DOMAIN_IP: "203.0.113.10, 2001:db8::10",
  }),
  [],
);

// ---- The name owners are told to enter as a CNAME record
for (const [set, name] of [
  ["stores.example.com", "stores.example.com"],
  [" Stores.Example.com. ", "stores.example.com"],
  ["https://stores.example.com/", "stores.example.com"],
  ["stores.example.com:443", "stores.example.com"],
  ["stores example.com", ""],
  ["stores", ""],
  ["203.0.113.10", ""],
  ["", ""],
  [undefined, ""],
])
  assert.equal(target({ RELAY_DOMAIN_TARGET: set }), name, String(set));

// ---- What the log says
const log = console.error,
  said = [];
// Node's own warnings come this way too.
console.error = (...v) => /^\(node/.test(v[0]) || said.push(v.join(" "));
const last = () => said.splice(0).join("\n");
try {
  process.env.RELAY_MFA_KEY = right.RELAY_MFA_KEY;
  assert.ok(canSeal());
  const locked = seal("a", "secret");
  assert.equal(reveal("a", locked), "secret");
  process.env.RELAY_MFA_KEY = "f0".repeat(32);
  assert.throws(() => reveal("a", locked), { code: "OTHER_RELAY_MFA_KEY" });
  process.env.RELAY_MFA_KEY = "short";
  let fault;
  try {
    seal("a", "secret");
  } catch (e) {
    fault = e;
  }
  // Nobody copies a key at Square for nothing, nor is Square asked about one.
  assert.ok(!canSeal());
  await assert.rejects(cardPayments.ops.connect({ key: "x" }, {}), {
    status: 503,
    message: /RELAY_MFA_KEY is missing\. Whoever runs this Relay has to add it/,
  });
  const r = failure(fault);
  assert.equal(last(), "Relay operation failed NO_RELAY_MFA_KEY");
  assert.deepEqual(
    await r.json(),
    { error: "Operation failed. Try again." },
    "nobody else reads which setting is wrong",
  );
  failure(await pool.query("select crews from roles").catch((e) => e));
  assert.match(last(), /^Relay operation failed 42703\. Were the SQL files/);
  failure(Object.assign(Error("No"), { status: 403 }));
  assert.equal(last(), "");

  // ---- A page at another address than RELAY_ORIGIN
  const post = (origin, host) =>
    guard(
      new Request("http://x/", {
        method: "POST",
        headers: { origin, host, "content-type": "application/json" },
      }),
      { op: "login" },
    );
  const refused = { message: "Invalid origin", status: 403 };
  await assert.rejects(
    post("https://evil.example", "relay.example.com"),
    refused,
  );
  assert.equal(last(), "", "another website is no setting");
  for (let n = 0; n < 3; n++)
    await assert.rejects(
      post("https://www.example.com", "www.example.com"),
      refused,
    );
  assert.equal(
    last(),
    "Refused a change from https://www.example.com, because RELAY_ORIGIN is " +
      process.env.RELAY_ORIGIN,
    "said once",
  );
} finally {
  console.error = log;
}

// ---- pg_dump connects as DATABASE_URL says
{
  const dir = mkdtempSync(path.join(tmpdir(), "relay-dump-")),
    { PATH, RELAY_BACKUPS } = process.env;
  writeFileSync(
    dir + "/pg_dump",
    '#!/bin/sh\necho "$PGHOST $PGPORT $PGUSER $PGPASSWORD $PGDATABASE $PGSSLMODE $PGSSLROOTCERT" >&2\nexit 1\n',
    { mode: 0o755 },
  );
  Object.assign(process.env, {
    PATH: dir + ":" + PATH,
    RELAY_BACKUPS: dir + "/dumps",
  });
  for (const [query, tls] of [
    ["", "verify-full "],
    ["?sslmode=disable", "disable "],
    ["?sslmode=no-verify", "require "],
    [
      "?sslmode=verify-full&sslrootcert=/etc/db%20ca.pem",
      "verify-full /etc/db ca.pem",
    ],
  ]) {
    process.env.DATABASE_URL =
      "postgresql://owner:p%40ss@db.example.net/relay" + query;
    await assert.rejects(backup(), (e) => {
      assert.equal(
        e.stderr,
        "db.example.net 5432 owner p@ss relay " + tls + "\n",
      );
      return true;
    });
    assert.deepEqual(readdirSync(dir + "/dumps"), []);
  }
  delete process.env.DATABASE_URL;
  delete process.env.RELAY_BACKUPS;
  Object.assign(process.env, { PATH }, RELAY_BACKUPS && { RELAY_BACKUPS });
  rmSync(dir, { recursive: true });
}

// ---- The tables of this version, and that the web service looks at its settings at all
assert.deepEqual(await missing(), []);
assert.ok(existsSync(".next/server/instrumentation.js"));
await pool.end();
console.log(
  "Passed wrong settings, keys that do not fit, a wrong address and the tables of this version",
);
