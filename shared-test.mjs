// The shared pieces several features stand on: links and buttons in emails, the address a
// visitor is counted by, time limits for S3, reserving, the worker's store loop and the
// contract of the Connections page. Runs with verify.sh as the role the app runs under.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
if (process.env.PGDATABASE !== "relaycoretest" || process.env.DATABASE_URL)
  throw Error("Use the test database");
const { pool, tx, one, hash, session, visitorIp, originOk } =
  await import("./server/db.mjs");
const { scope } = await import("./server/commercial.mjs");
const { letter, payButton, payLink, payTo, send, storeLink } =
  await import("./server/letters.mjs");
const { bookQuoted, reserve } = await import("./server/booking.mjs");
const { remove, upload } = await import("./server/object.mjs");
const { claim } = await import("./server/media.mjs");
const connections = await import("./server/connections.mjs");
const {
  cards,
  attention,
  connectionsGet,
  connectionsPost,
  put,
  row,
  secretOf,
} = connections;
const origin = process.env.RELAY_ORIGIN;

// ---- Pay links
{
  const w = {
      slug: "shop",
      state: "active",
      prefs: { ready: true },
      config: {},
      data: { settings: { name: "Shop" }, people: [], orders: [] },
    },
    o = {
      id: 7,
      lines: [{ id: 1, qty: 1, name: "Tent", rate: 9000, basis: "Fixed" }],
      start: "2030-01-01",
      end: "2030-01-02",
      tax: 0,
      paid: 0,
    };
  const button = payButton(w, o);
  assert.equal(o.payKeys, undefined, "no link before an email is written");
  const { text, html } = letter(w, "balance", { o, person: {}, button }),
    link = text.match(/http\S+#7\.[0-9a-f]{64}/)[0];
  assert.ok(html.includes(link) && o.payKeys.length === 1);
  assert.equal(o.payKeys[0], hash(link.split("#7.")[1]));
  assert.ok(link.startsWith(origin + "/balance?store=shop#7."));
  // The page behind the link takes no money once the plan is over.
  assert.ok(!payButton({ ...w, state: "canceled" }, o));
  // Nobody to write to, and a kind the store switched off: neither makes a link.
  await send(null, w, "reserved", { o, button: payButton(w, o) });
  w.emails = { kinds: { reserved: { on: false } } };
  await send(null, w, "reserved", {
    o,
    email: "x@example.com",
    button: payTo(w, o, "Pay"),
  });
  assert.equal(o.payKeys.length, 1);
  const short = payLink(w, o, { short: true }).split("#7.")[1];
  assert.match(short, /^[0-9A-Za-z]{12}$/);
  assert.ok(o.payKeys.includes(hash(short)));
  for (let i = 0; i < 70; i++) payLink(w, o);
  assert.equal(o.payKeys.length, 60);
  assert.equal(storeLink(w), origin + "/?store=shop");
}

// ---- A quote reminder worded before Relay emailed quotes itself. It said that the quote
// comes in another email, which is no longer so for all of them.
{
  const old =
      "We have just sent it to you again in a separate email, with a button to accept it.",
    p = (...content) => ({
      type: "paragraph",
      content: content.map((v) =>
        typeof v === "string" ? { type: "text", text: v } : v,
      ),
    }),
    bold = (text) => ({ type: "text", text, marks: [{ type: "bold" }] }),
    name = { type: "field", attrs: { name: "first_name" } },
    write = (kind, ...content) => {
      const w = {
          slug: "shop",
          prefs: {},
          config: {},
          data: { settings: { name: "Shop" }, people: [], orders: [] },
          emails: {
            kinds: {
              [kind]: {
                subject: [{ type: "text", text: "Your quote" }],
                body: { type: "doc", content },
              },
            },
          },
        },
        before = JSON.stringify(w),
        { text, html } = letter(w, kind, {
          person: { name: "Pat Doe" },
          leave: "https://relay.example/leave",
        });
      assert.equal(JSON.stringify(w), before, "what is saved stays");
      return { text: text.split("\n\nQuestions?")[0], html };
    };
  const list = (...items) => ({
    type: "bulletList",
    content: items.map((v) => ({ type: "listItem", content: [v] })),
  });
  for (const [content, text] of [
    [
      [p("Hi ", name, ","), p(old + " Is there a question?"), p("Shop")],
      "Hi Pat,\n\nIs there a question?\n\nShop",
    ],
    [[p("Hi ", name, ". " + old), p("Bye")], "Hi Pat.\n\nBye"],
    // In pieces, as a part of it is bold, with a field on both sides.
    [
      [
        p(
          name,
          ": " + old.slice(0, 20),
          bold(old.slice(20, 60)),
          old.slice(60) + " Yes, ",
          name,
        ),
      ],
      "Pat: Yes, Pat",
    ],
    // On its own, also in a list, it leaves no gap.
    [[p("Hi"), p(old), p("Bye")], "Hi\n\nBye"],
    [[p("Hi"), list(p(old), p("One")), list(p(old))], "Hi\n\n- One"],
    [[p(old)], ""],
    // Other words are the owner's.
    [
      [p("We sent it again in a separate email.")],
      "We sent it again in a separate email.",
    ],
  ]) {
    const v = write("quote", ...content);
    assert.equal(v.text.replace(/^Questions\?[^]*/, ""), text);
    assert.ok(!v.html.replace(/<[^>]+>/g, "").includes(old));
  }
  assert.ok(write("finish", p(old)).text.startsWith(old), "only that email");
}

// ---- Who is asking
{
  const ask = (headers) => ({ headers: new Headers(headers) }),
    from = (v) => ask({ "x-forwarded-for": v });
  assert.equal(visitorIp(from("6.6.6.6, 203.0.113.9")), "203.0.113.9");
  assert.equal(visitorIp(from("::ffff:203.0.113.9")), "203.0.113.9");
  for (const own of ["127.0.0.1", "::1", "::ffff:127.0.0.1", ""])
    assert.equal(visitorIp(from(own)), null, "this computer is nobody");
  process.env.RELAY_IP_HEADER = "x-real-ip";
  assert.equal(
    visitorIp(
      ask({ "x-forwarded-for": "10.0.0.1", "x-real-ip": "2001:db8::1" }),
    ),
    "2001:db8::1",
  );
  delete process.env.RELAY_IP_HEADER;
  delete process.env.RELAY_LOCAL;
  assert.equal(visitorIp(ask({})), "127.0.0.1");
  process.env.RELAY_LOCAL = "1";
  assert.equal(await originOk(ask({ origin })), origin);
  assert.equal(await originOk(ask({ origin: "https://example.com" })), null);
  assert.equal(await originOk(ask({})), null);
}

// ---- S3 that takes the connection and never answers
{
  let tries = 0;
  const silent = createServer(() => tries++);
  await new Promise((r) => silent.listen(0, "127.0.0.1", r));
  Object.assign(process.env, {
    RELAY_S3_ENDPOINT: "http://127.0.0.1:" + silent.address().port,
    RELAY_MEDIA_BUCKET: "fixture",
    AWS_ACCESS_KEY_ID: "x",
    AWS_SECRET_ACCESS_KEY: "x",
  });
  const began = Date.now();
  await assert.rejects(upload("fixture", "a", Buffer.from("a"), "x/y", 400), {
    name: "TimeoutError",
  });
  assert.ok(Date.now() - began < 5000 && tries === 2, "two short tries");
  silent.closeAllConnections();
  await new Promise((r) => silent.close(r));
  await assert.rejects(remove("a"), "nobody listens there any more");
}

// ---- A store with someone in each role
// Also takes away what an earlier run that failed has left.
async function clean() {
  const mine = "in (select id from spaces where slug like 'shared-%')";
  for (const table of ["jobs", "sessions", "roles", "audit"])
    await pool.query("delete from " + table + " where space " + mine);
  await pool.query("delete from limits where bucket like 'connections:%'");
  await pool.query("delete from spaces where slug like 'shared-%'");
  await pool.query("delete from staff where email like '%@shared.example'");
}
await clean();
const mark = randomUUID().slice(0, 8),
  space = randomUUID(),
  day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10),
  order = (id, v) => ({
    id,
    c: 1,
    status: "Draft",
    start: day(5),
    end: day(6),
    lines: [{ id: 1, qty: 1, name: "Tent", rate: 9000, basis: "Fixed" }],
    tax: 0,
    paid: 0,
    deposit: 0,
    ...v,
  });
await pool.query(
  "insert into spaces(id,slug,state,data) values($1,$2,'active',$3)",
  [
    space,
    "shared-" + mark,
    {
      rev: 1,
      settings: { name: "Shared", email: "shop@example.com", tax: 0 },
      products: [{ id: 1, name: "Tent", stock: 3, rate: 9000, visible: true }],
      people: [{ id: 1, name: "Pat", email: "pat@example.com" }],
      orders: [
        order(1, { quote: { status: "sent" }, agreement: { round: 1 } }),
        order(2),
        order(3, { status: "Requested", until: 1 }),
      ],
    },
  ],
);
const cookie = {};
for (const kind of ["Owner", "Manager", "Clerk", "Crew", "Viewer"]) {
  const who = randomUUID();
  cookie[kind] = kind + mark;
  await pool.query("insert into staff(id,email,digest) values($1,$2,'x')", [
    who,
    kind.toLowerCase() + mark + "@shared.example",
  ]);
  await pool.query("insert into roles(space,who,kind) values($1,$2,$3)", [
    space,
    who,
    kind,
  ]);
  await pool.query("insert into sessions(token,who,space) values($1,$2,$3)", [
    hash(cookie[kind]),
    who,
    space,
  ]);
}
await pool.query("update spaces set plan='Pro' where id=$1", [space]);
const load = (c, lock = "") =>
  one(c, "select * from spaces where id=$1" + lock, space);

// ---- Reserving
await tx(async (c) => {
  const w = await load(c, " for update"),
    [o, other] = [1, 2].map((id) => w.data.orders.find((v) => v.id === id)),
    { quote, agreement } = o;
  const button = { label: "See it", url: "https://example.com/see-it" };
  assert.equal(await reserve(c, w, o, { button }), undefined);
  quote.status = agreement.status = "accepted";
  assert.deepEqual(
    [o.status, o.quote.status, o.agreement.status],
    ["Reserved", "accepted", "accepted"],
    "what a caller writes afterwards stays on the order",
  );
  const mail = await one(
    c,
    "select body from jobs where space=$1 and kind='reserved' and booking=1",
    space,
  );
  assert.ok(mail.body.includes("See it: https://example.com/see-it"));
  const quoted = { total: 9000, deposit: 0 };
  assert.match(
    await bookQuoted(c, w, other, { quoted, outdated: true }),
    /changed after this quote was sent/,
  );
  assert.match(
    await bookQuoted(c, w, other, { quoted: { ...quoted, total: 8000 } }),
    /accepted a total of USD 80\.00 .* now would make them USD 90\.00/,
  );
  assert.equal(other.status, "Draft");
  assert.equal(await bookQuoted(c, w, other, { quoted }), undefined);
  assert.equal(other.status, "Reserved");
});

// ---- Photos a customer sent with an answer
{
  const photo = async (purpose = "answer", booking = null) =>
      (
        await one(
          pool,
          "insert into media(space,mime,src,purpose,booking) values($1,'image/jpeg','x',$2,$3) returning id",
          space,
          purpose,
          booking,
        )
      ).id,
    [first, second, waiting, item] = [
      await photo(),
      await photo(),
      await photo(),
      await photo("item"),
    ],
    taken = await photo("answer", 2),
    // As a store page does it: claimed first, and the booking saved after that.
    book = (ids, order, name = " The yard ") =>
      tx(async (c) => {
        await scope(c, space);
        const { data } = await load(c, " for update");
        await claim(c, space, ids, order, name);
        if (!data.orders.some((o) => o.id === order))
          data.orders.push({ ...data.orders[0], id: order });
        await c.query("update spaces set data=$1 where id=$2", [data, space]);
      }),
    kept = async (id) =>
      one(pool, "select booking,name,shared from media where id=$1", id);
  await book([first, second], 4);
  for (const id of [first, second])
    assert.deepEqual(await kept(id), {
      booking: 4,
      name: "The yard",
      shared: true,
    });
  await book([], 5);
  await book(undefined, 5);
  for (const wrong of [
    [first],
    [taken],
    [item],
    [waiting, waiting],
    [waiting, randomUUID()],
    [waiting, "1' or true --"],
    [waiting, first, second, item],
  ])
    await assert.rejects(book(wrong, 6), { status: 409 }, String(wrong));
  assert.equal(
    (await kept(waiting)).booking,
    null,
    "a refused booking takes none",
  );
  assert.equal(
    (
      await one(
        pool,
        "select count(*)::int as n from orders where space=$1 and id=6",
        space,
      )
    ).n,
    0,
  );
  // Tied to a booking that never comes.
  await assert.rejects(
    tx(async (c) => {
      await scope(c, space);
      await claim(c, space, [waiting], 99, "");
    }),
    { code: "23503" },
  );
  const elsewhere = randomUUID();
  await assert.rejects(
    tx(async (c) => {
      await scope(c, elsewhere);
      await claim(c, space, [waiting], 1, "");
    }),
    { status: 409 },
    "another store's page finds nothing",
  );
}

// ---- A Crew login that belongs to one crew
const ask = (kind, body, headers = {}) => ({
  method: body ? "POST" : "GET",
  headers: new Headers({
    origin,
    "content-type": "application/json",
    ...headers,
  }),
  cookies: { get: () => kind && { value: cookie[kind] } },
  nextUrl: new URL(origin + "/connections"),
  json: async () => body,
});
assert.ok(!("crew" in (await session(pool, ask("Crew")))));
await pool.query("update roles set crew='v1' where space=$1 and kind='Crew'", [
  space,
]);
assert.equal((await session(pool, ask("Crew"))).crew, "v1");

// ---- The Connections page
const get = async (kind) => {
    const r = await connectionsGet(ask(kind));
    return [r.status, await r.json()];
  },
  act = async (kind, body, headers) => {
    const r = await connectionsPost(ask(kind, body, headers));
    return [r.status, await r.json()];
  },
  problems = (kind) => tx((c) => attention(c, space, kind));
// The shell alone: texts, domains and visitor stats have suites of their own.
for (const kind of Object.keys(cards)) delete cards[kind];
assert.deepEqual(await get("Owner"), [200, { space, cards: {} }]);
assert.equal(await problems("Owner"), undefined, "no menu item without cards");
Object.assign(cards, {
  fixture: {
    name: "Fixture",
    shown: (w) => w.slug === "shared-" + mark,
    view: async (c, w, r) => ({
      state: r?.state || "off",
      line: r?.problem || "",
      number: r?.data.number,
      shop: w.data.settings.name,
    }),
    ops: {
      connect: async (b, s, lock) => {
        await connections.few(s.space, "fixture");
        await lock(async (c, w, r) => {
          assert.equal(r?.state, undefined);
          await put(c, w.id, "fixture", {
            state: "on",
            data: { number: b.number, sid: "A" },
            secret: "sealed",
          });
        });
        return { message: "Connected." };
      },
      fail: async (b, s, lock) =>
        lock(async (c, w) => {
          await put(c, w.id, "fixture", { state: "off" });
          throw Object.assign(Error("No."), { status: 409 });
        }),
    },
  },
  hidden: { name: "Hidden", shown: () => false, ops: { connect: () => {} } },
  apart: {
    name: "Apart",
    state: async (c, w, kind) =>
      kind === "Manager" || w.plan === "Pro"
        ? { state: "problem", line: "Look at it." }
        : null,
  },
});
const apart = { name: "Apart", state: "problem", line: "Look at it." };
assert.deepEqual(await get("Owner"), [
  200,
  {
    space,
    cards: {
      fixture: { name: "Fixture", state: "off", line: "", shop: "Shared" },
      apart,
    },
  },
]);
assert.deepEqual(await get("Manager"), [200, { space, cards: { apart } }]);
for (const kind of ["Clerk", "Crew", "Viewer"])
  assert.equal((await get(kind))[0], 403, kind);
assert.equal((await get(null))[0], 401);
const connect = { card: "fixture", op: "connect", number: "+1555" };
assert.equal((await act("Manager", connect))[0], 403);
assert.equal((await act("Clerk", connect))[0], 403);
assert.equal(
  (await act("Owner", connect, { origin: "https://x.example" }))[0],
  403,
);
assert.equal((await act("Owner", { ...connect, space: randomUUID() }))[0], 409);
for (const wrong of [
  { card: "toString", op: "call" },
  { card: "fixture", op: "constructor" },
  { card: "apart", op: "state" },
  {},
])
  assert.equal((await act("Owner", wrong))[0], 400, JSON.stringify(wrong));
assert.equal((await act("Owner", { ...connect, card: "hidden" }))[0], 404);
assert.deepEqual(await act("Owner", connect), [
  200,
  {
    message: "Connected.",
    card: {
      name: "Fixture",
      state: "on",
      line: "",
      number: "+1555",
      shop: "Shared",
    },
  },
]);
assert.deepEqual(await act("Owner", { card: "fixture", op: "fail" }), [
  409,
  { error: "No." },
]);
assert.equal((await row(pool, space, "fixture")).state, "on", "rolled back");
const added = await put(pool, space, "fixture", { data: { area: "813" } });
assert.deepEqual(added.data, { number: "+1555", sid: "A", area: "813" });
assert.ok(!("secret" in added));
assert.equal(await secretOf(pool, space, "fixture"), "sealed");
assert.deepEqual(await problems("Owner"), { trouble: ["Apart"] });
await tx(async (c) => {
  const w = await load(c);
  for (const problem of ["The key was refused.", "Still refused."])
    await connections.trouble(c, w, "fixture", problem);
});
assert.deepEqual(await problems("Owner"), { trouble: ["Fixture", "Apart"] });
assert.deepEqual(await problems("Manager"), { trouble: ["Apart"] });
assert.equal(await problems("Clerk"), undefined);
const told = (
  await pool.query(
    "select recipient,subject,body from jobs where space=$1 and subject like '%needs attention'",
    [space],
  )
).rows;
assert.equal(told.length, 1, "the owner hears of it once");
assert.equal(told[0].recipient, "owner" + mark + "@shared.example");
assert.ok(told[0].body.includes("The key was refused."));
assert.equal((await row(pool, space, "fixture")).problem, "Still refused.");
await tx(async (c) => {
  await scope(c, space);
  assert.equal((await row(c, space, "fixture")).state, "problem");
  await assert.rejects(secretOf(c, space, "fixture"), { code: "42501" });
}).catch((e) => assert.equal(e.code, "25P02"));
assert.equal(
  (
    await one(
      pool,
      "select count(*)::int as n from audit where space=$1 and action='Connections: Fixture connect'",
      space,
    )
  ).n,
  1,
);
for (let i = 0; i < 11; i++) await connections.few(space, "fixture");
await assert.rejects(connections.few(space, "fixture"), { status: 429 });

// ---- One broken store does not keep the worker from the others
await pool.query(
  'update spaces set prefs=\'{"zone":"Nowhere/None"}\' where id=$1',
  [space],
);
const good = randomUUID();
await pool.query(
  "insert into spaces(id,slug,state,data) select $1,$2,'active',core_load(id,data)||'{\"rev\":1}' from spaces where id=$3",
  [good, "shared-good-" + mark, space],
);
const round = spawnSync("node", ["server/worker.mjs", "--once"], {
  env: { ...process.env, RELAY_RUNTIME: "1" },
  encoding: "utf8",
});
assert.equal(round.status, 1, "--once says that something failed");
assert.match(round.stderr, new RegExp("Worker store failed: " + space));
assert.match(round.stderr, /Worker step failed: stores/);
const state = (id) =>
  one(
    pool,
    "select core_load(id,data)->'orders'->2->>'status' as status from spaces where id=$1",
    id,
  );
assert.equal((await state(good)).status, "Canceled", "its unpaid hold is over");
assert.ok(
  (
    await one(
      pool,
      "select at>now()-interval '20 seconds' as fresh from heartbeat where id=1",
    )
  ).fresh,
);

await clean();
await pool.end();
console.log(
  "Shared pieces: pay links, visitor addresses, S3 time limits, reserving, customer photos, crew logins, the Connections contract and the worker's steps",
);
