// Visitor stats without the app: when a day begins, whom a store counts, what a visit may say
// and what the Visitors page makes of the answers. Umami is a stand-in (umami-stand-in.py).
// Runs with verify.sh as the role the app runs under; visitors-qa.sh does the rest.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server.js";
if (process.env.PGDATABASE !== "relaycoretest" || process.env.DATABASE_URL)
  throw Error("Use the test database");
process.env.UMAMI_URL = "http://127.0.0.1:3252/";
process.env.UMAMI_API_KEY = "umami_test_key";
const { pool, one, tx, hash, brief } = await import("./server/db.mjs");
const {
  askFirst,
  dayStart,
  forgetVisits,
  keepSites,
  visitors,
  visitPost,
  visitorsGet,
} = await import("./server/stats.mjs");
const { clock } = await import("./server/letters.mjs");
const { date } = await import("./app/lib.js");
const origin = process.env.RELAY_ORIGIN;

// ---- When a day begins, also where the clocks change that night
const starts = (zone, day) => new Date(dayStart(zone, day)).toISOString();
for (const [zone, day, at] of [
  ["America/New_York", "2026-12-22", "2026-12-22T05:00:00.000Z"],
  ["America/New_York", "2026-03-08", "2026-03-08T05:00:00.000Z"],
  ["America/New_York", "2026-03-09", "2026-03-09T04:00:00.000Z"],
  ["America/New_York", "2026-11-01", "2026-11-01T04:00:00.000Z"],
  ["America/New_York", "2026-11-02", "2026-11-02T05:00:00.000Z"],
  ["Europe/London", "2026-03-29", "2026-03-29T00:00:00.000Z"],
  ["Europe/London", "2026-03-30", "2026-03-29T23:00:00.000Z"],
  ["Pacific/Auckland", "2026-09-27", "2026-09-26T12:00:00.000Z"],
  ["Pacific/Auckland", "2026-09-28", "2026-09-27T11:00:00.000Z"],
  ["Asia/Kolkata", "2026-01-01", "2025-12-31T18:30:00.000Z"],
  ["Pacific/Honolulu", "2026-07-01", "2026-07-01T10:00:00.000Z"],
  ["UTC", "2026-07-01", "2026-07-01T00:00:00.000Z"],
])
  assert.equal(starts(zone, day), at, zone + " " + day);

// ---- Whom a store counts
for (const [country, is] of [
  ["United States", ""],
  ["USA", ""],
  ["united states ", ""],
  ["Canada", ""],
  ["United Kingdom", "law"],
  ["england", "law"],
  ["The Netherlands", "law"],
  ["Germany", "law"],
  ["Britain (UK)", "law"],
  ["Norway", "law"],
  ["Réunion", "law"],
  ["Deutschland", "unknown"],
  ["", "unknown"],
])
  assert.equal(askFirst({ config: { country } }), is, country);

// ---- A store with its visits, against the stand-in
const umami = spawn("python3", ["-I", "umami-stand-in.py", "3252"], {
    stdio: "inherit",
  }),
  there = async (path, body) =>
    (
      await fetch("http://127.0.0.1:3252/__" + path, {
        ...(body && { method: "POST", body: JSON.stringify(body) }),
      })
    ).json();
const id = randomUUID(),
  who = randomUUID(),
  token = "staff-" + id,
  slug = "visits-" + id.slice(0, 8),
  phone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const visit = (body, headers = {}) =>
    visitPost(
      new NextRequest(origin + "/visit", {
        method: "POST",
        headers: {
          origin,
          host: new URL(origin).host,
          "content-type": "application/json",
          "user-agent": phone,
          "x-forwarded-for": "203.0.113.7",
          ...headers,
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    ),
  settled = () => new Promise((done) => setTimeout(done, 150)),
  arrived = async () => (await there("visits")).visits.map((v) => v.payload),
  // Relay does not wait for Umami, so visits right after each other may change places.
  until = async (n) => {
    for (let i = 0; i < 100 && (await arrived()).length < n; i++)
      await new Promise((done) => setTimeout(done, 50));
  };
try {
  for (let i = 0; i < 50; i++)
    if (await there("calls").catch(() => null)) break;
    else await new Promise((done) => setTimeout(done, 100));
  await pool.query(
    `insert into spaces(id,slug,data,plan,state,config,prefs) values($1,$2,$3,'Pro','internal','{"published":true,"country":"USA"}','{"zone":"America/New_York"}')`,
    [
      id,
      slug,
      JSON.stringify({
        settings: { name: "Visits" },
        products: [
          { id: 1, name: "Tent", rate: 100, stock: 1, visible: true },
          { id: 2, name: "Secret", rate: 100, stock: 1, visible: false },
        ],
        people: [],
        orders: [],
        kits: [],
        invoices: [],
        documents: [],
        rev: 1,
        next: 3,
      }),
    ],
  );
  const state = () =>
    one(
      pool,
      "select state,data,tries,due from connections where space=$1 and kind='visitors'",
      id,
    );
  // What an earlier run sent from the same address.
  await pool.query("delete from limits where bucket like 'visit:%'");
  await there("set", { mode: "down" });
  // Twenty stores at a time, and others may be waiting here.
  for (let i = 0; i < 50 && !(await state())?.tries; i++) await keepSites();
  const before = await state();
  assert.equal(before.state, "waiting", "Umami is down: waiting");
  assert.ok(before.tries === 1 && before.due > new Date(), "asked again later");
  await there("set", { mode: "drop" });
  const now = () =>
    pool.query("update connections set due='-infinity' where space=$1", [id]);
  await now();
  await keepSites();
  await there("set", { mode: "ok" });
  await now();
  await keepSites();
  const after = await state(),
    { sites } = await there("visits");
  assert.equal(after.state, "on");
  assert.equal(after.data.site, before.data.site);
  assert.ok(after.data.since, "knows since when it counts");
  assert.equal(
    Object.values(sites).filter((v) => v.name === slug).length,
    1,
    "one website, though the first answer was lost",
  );

  // What goes to Umami, all of it.
  let r = await visit({
    store: slug,
    name: "visit",
    from: "https://l.facebook.com/l.php?u=private&email=a@example.com",
    utm: {},
    email: "dana@example.com",
  });
  assert.equal(r.status, 204);
  await until(1);
  assert.deepEqual(await arrived(), [
    {
      website: before.data.site,
      hostname: "127.0.0.1",
      ip: "203.0.113.7",
      userAgent: phone,
      referrer: "https://l.facebook.com/",
      url: "/",
    },
  ]);
  await visit({
    store: slug,
    name: "visit",
    from: "https://www.instagram.com/p/1",
    utm: { source: "flyer<b>", medium: "qr", campaign: "x".repeat(99) },
  });
  await until(2);
  await visit({ store: slug, name: "item_viewed", item: 1 });
  await until(4);
  await visit({ store: slug, name: "policies" });
  await until(5);
  assert.deepEqual(
    (await arrived()).slice(1).map((v) => [v.url, v.name, v.referrer]),
    [
      [
        "/?utm_source=flyerb&utm_medium=qr&utm_campaign=" + "x".repeat(60),
        undefined,
        "",
      ],
      ["/item/1", undefined, ""],
      ["/item/1", "item_viewed", ""],
      ["/policies", undefined, ""],
    ],
  );

  // Whoever comes back from paying or signing did not find the store there.
  process.env.SIGNUDOC_URL = "https://sign.example/api";
  for (const from of [
    "https://checkout.stripe.com/",
    "https://sign.example/s/1",
    origin + "/balance",
  ])
    await visit({ store: slug, name: "visit", from });
  await until(8);
  assert.deepEqual(
    (await arrived()).slice(5).map((v) => v.referrer),
    ["", "", ""],
  );

  // What never goes there.
  await pool.query("insert into staff(id,email,digest) values($1,$2,'')", [
    who,
    who + "@example.com",
  ]);
  await pool.query("insert into roles(space,who,kind) values($1,$2,'Owner')", [
    id,
    who,
  ]);
  await pool.query(
    "insert into sessions(token,space,who,expires) values($1,$2,$3,now()+interval '1 hour')",
    [hash(token), id, who],
  );
  const seen = (await arrived()).length;
  for (const [why, body, headers] of [
    ["do not track", { name: "visit" }, { dnt: "1" }],
    ["global privacy control", { name: "visit" }, { "sec-gpc": "1" }],
    ["another website", { name: "visit" }, { origin: "https://evil.example" }],
    ["no website", { name: "visit" }, { origin: "" }],
    ["staff", { name: "visit" }, { cookie: "relay=" + token }],
    ["an unknown name", { name: "constructor" }],
    ["a hidden item", { name: "item_viewed", item: 2 }],
    ["no such item", { name: "item_viewed", item: "1/../9" }],
    ["another store", { name: "visit", store: "nobody" }],
    [
      "too much",
      { name: "visit", from: "https://x.example/" + "é".repeat(2000) },
    ],
    ["no JSON", "{"],
    ["nothing", "null"],
  ]) {
    r = await visit(
      typeof body === "string" ? body : { store: slug, ...body },
      headers,
    );
    assert.equal(r.status, 204, why);
    assert.equal(await r.text(), "", why);
  }
  await settled();
  assert.equal((await arrived()).length, seen, "none of these arrive");

  // The page
  const report = async (days) => {
    const r = await visitorsGet(
      new NextRequest(origin + "/visitors?days=" + days, {
        headers: { cookie: "relay=" + token },
      }),
    );
    assert.equal(r.status, 200);
    return r.json();
  };
  const page = await report(7);
  assert.deepEqual(
    [page.visitors, page.booked, page.share, page.now, page.compare],
    [1, 0, null, 1, false],
  );
  assert.equal(page.series.length, 7);
  const { today } = clock({ prefs: { zone: "America/New_York" } });
  assert.deepEqual(page.series.at(-1), {
    day: today,
    visitors: 1,
    bookings: 0,
  });
  assert.deepEqual(page.series[0], { day: date(-6, today) }, "not counted yet");
  assert.deepEqual(page.origins, [
    { name: "Facebook", n: 1 },
    { name: "flyerb", n: 1 },
  ]);
  assert.deepEqual(page.items, [{ name: "Tent", n: 1 }]);
  assert.deepEqual(page.devices, [{ name: "Phone", n: 1 }]);

  // The card says so when a store counts nothing any more.
  const store = await one(
      pool,
      `select ${brief} from spaces s where id=$1`,
      id,
    ),
    standsAt = async (more) => {
      const { state, line } = await visitors.view(
        pool,
        { ...store, ...more },
        await one(
          pool,
          "select * from connections where space=$1 and kind='visitors'",
          id,
        ),
      );
      return [state, line];
    };
  await report(30);
  assert.deepEqual(await standsAt(), ["on", "1 visitor in the last 30 days."]);
  for (const over of [
    { state: "trialing", trial: new Date(0) },
    { suspended: true },
    { config: { ...store.config, published: false } },
  ])
    assert.deepEqual(await standsAt(over), [
      "paused",
      "Relay counts visits while your store is online.",
    ]);

  // Umami is slow, broken or not there: nobody waits, and the page says so.
  for (const mode of ["hang", "down", "page"]) {
    await there("set", { mode });
    const at = performance.now();
    r = await visit({ store: slug, name: "cart_added" });
    assert.equal(r.status, 204);
    assert.ok(performance.now() - at < 500, mode + ": the visitor waits");
  }
  assert.deepEqual((await report(90)).down, true);

  // An Umami that began anew gets the same website again.
  await there("set", { mode: "ok", anew: true });
  await visit({ store: slug, name: "visit" });
  await settled();
  assert.equal((await state()).state, "waiting");
  await now();
  await keepSites();
  assert.equal((await state()).state, "on");
  assert.ok((await there("visits")).sites[before.data.site]);

  // A deleted store's website goes, once, also when the first answer is lost.
  const waits = async () =>
      (
        await one(
          pool,
          "select count(*)::int as n from stats_gone where id=$1",
          before.data.site,
        )
      ).n,
    turn = async () => {
      await pool.query("update stats_gone set due='-infinity' where id=$1", [
        before.data.site,
      ]);
      await keepSites();
    };
  await tx((c) => forgetVisits(c, id));
  await there("set", { mode: "drop" });
  await turn();
  assert.equal(await waits(), 1, "nobody knows whether it went");
  assert.ok(!(await there("visits")).sites[before.data.site], "it had gone");
  await there("set", { mode: "down" });
  await turn();
  assert.equal(await waits(), 1, "an error is not taken for gone");
  await there("set", { mode: "ok" });
  await turn();
  assert.equal(await waits(), 0, "Umami does not have it: done");
  console.log(
    "Verified when a store's day begins, whom a store counts, that a visit carries no name, email or page address, who is never counted, one website whatever fails and none for a deleted store, the numbers of the Visitors page, and that a slow or broken Umami keeps nobody waiting",
  );
} finally {
  await pool.query("delete from sessions where space=$1", [id]);
  await pool.query("delete from roles where space=$1", [id]);
  await pool.query("delete from spaces where id=$1", [id]);
  await pool.query("delete from staff where id=$1", [who]);
  umami.kill();
}
process.exit();
