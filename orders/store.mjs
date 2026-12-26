// One store in memory behind the app's own request handlers, for orders-test.mjs: a stand-in
// for PostgreSQL that knows the few questions they ask about a store, one for Stripe
// (stripe.mjs) and a clock that can be moved.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import "./imports.mjs";
import * as square from "./square.mjs";
import * as stripe from "./stripe.mjs";

const origin = "http://127.0.0.1:3188";
Object.assign(process.env, {
  TZ: "America/New_York",
  RELAY_LOCAL: "1",
  RELAY_ORIGIN: origin,
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
});

// Nothing here may ask anybody outside, whatever was loaded before the stand-ins were in place.
Socket.prototype.connect = () => {
  throw Error("A test in memory asks nobody. Is a stand-in missing?");
};

const Real = Date;
let ahead = 0;
globalThis.Date = class extends Real {
  constructor(...v) {
    super(...(v.length ? v : [Real.now() + ahead]));
  }
  static now() {
    return Real.now() + ahead;
  }
};
export const clock = {
  set: (at) => (ahead = Real.parse(at) - Real.now()),
  add: (days) => (ahead += days * 86400000),
};

// The store (`w`), the emails that wait or were sent, what the owners were told and the events of
// Stripe that came.
export const db = { w: null, jobs: [], told: [], events: new Set() };
const copy = (v) => JSON.parse(JSON.stringify(v)),
  photo = () => ({
    w: copy(db.w),
    jobs: [...db.jobs],
    told: [...db.told],
    events: new Set(db.events),
  }),
  mail = (row) => (db.jobs.push(row), [{}]);
// As server/core.sql keeps a store: its row without the lists, and each list as
// [[id, position, row], …]. Every change gives it another `stamp`, one to a list also `lists`.
const change = (more) =>
    Object.assign(db.w, copy(more), {
      stamp: randomUUID(),
      ...(more.data && { lists: randomUUID() }),
    }),
  names =
    "orders people products kits rules tasks blocks groups coupons rulesets documents templates holds",
  placed = (k, list) =>
    list.map((v, n) => [
      v.id ?? v.c,
      ["orders", "tasks", "documents"].includes(k) ? n - list.length : n + 1,
      v,
    ]);
// Some steps change the store by hand, and the database would notice that too.
const known = new Map();
function touch() {
  const { w } = db,
    text = JSON.stringify(w.data);
  if (known.has(w.lists) && known.get(w.lists) !== text)
    Object.assign(w, { stamp: randomUUID(), lists: randomUUID() });
  known.set(w.lists, text);
}
function stored() {
  touch();
  const w = copy(db.w),
    rows = {};
  for (const k of names.split(" "))
    if (w.data[k]) {
      rows[k] = placed(k, w.data[k]);
      delete w.data[k];
    }
  w.data.__keys = Object.keys(rows);
  return { w, rows, now: { lists: w.lists, rows } };
}
// What core_change() does with the rows that saveStore() in server/lists.mjs says were changed.
function changed(was, part) {
  const { w, rows } = stored(),
    { __change, ...data } = copy(part),
    { ids, places } = __change,
    sent = {};
  if (was !== w.lists) return null;
  for (const k of Object.keys(ids)) {
    sent[k] = data[k].map((v, n) => [v.id ?? v.c, places[k][n], v]);
    rows[k] = rows[k]
      .filter(([id]) => !ids[k].includes(String(id)))
      .concat(sent[k])
      .sort((a, b) => a[1] - b[1]);
  }
  for (const [k, all] of Object.entries(rows)) {
    data[k] = all.map(([, , v]) => v);
    assert.deepEqual(all, placed(k, data[k]), "every row is in its place");
  }
  change({ data });
  if (!Object.keys(ids).length) db.w.lists = w.lists;
  known.set(db.w.lists, JSON.stringify(db.w.data));
  return { lists: db.w.lists, ids, rows: sent };
}
let before = null;
const answers = [
  [/^begin/, () => void (before = photo())],
  [/^rollback/, () => void (before && Object.assign(db, before))],
  [
    /^select s\.who/,
    () => [
      {
        who: "u",
        space: db.w.id,
        email: "staff@example.com",
        kind: "Owner",
        stale: false,
      },
    ],
  ],
  [/^select \* from spaces where (id|slug)=\$1/, () => [stored().w]],
  [/^select id from spaces where slug/, () => [{ id: db.w.id }]],
  [/^insert into limits/i, () => [{ hits: 1 }]],
  [
    /^select (s\.\*|lists,data),core_read/,
    () => {
      const { w, now } = stored();
      return [{ ...w, now }];
    },
  ],
  [
    /^select stamp,/,
    () => {
      touch();
      return [{ stamp: db.w.stamp, links: null }];
    },
  ],
  [/^select core_change/, ([, was, part]) => [{ now: changed(was, part) }]],
  [/^update spaces set data=\$1 where/, ([data]) => void change({ data })],
  [/^update spaces set prefs=\$1 where/, ([prefs]) => void change({ prefs })],
  [
    /^insert into jobs\(id,space,recipient,subject,body,html,kind/,
    ([id, , , subject, body, , kind, , order, , due]) =>
      db.jobs.some((j) => j.id === id)
        ? []
        : mail({ id, order, kind, subject, body, due, sent: false }),
  ],
  [
    /^insert into jobs\(id,space,recipient,subject,body,kind,state/,
    ([, , , subject, body]) => void db.told.push({ subject, body }),
  ],
  [
    /^delete from jobs where id=\(select id from jobs where space=\$1 and booking=\$2 and kind=\$3/,
    ([, order, kind, said]) => {
      const j = db.jobs.findLast(
        (j) =>
          j.order === order &&
          j.kind === kind &&
          !j.sent &&
          j.body.includes(said),
      );
      db.jobs = db.jobs.filter((v) => v !== j);
      return j ? [{}] : [];
    },
  ],
  [
    /^select due,body from jobs j where space=\$1 and booking=\$2 and kind='requested'/,
    ([, order]) => {
      const j = db.jobs
        .filter(
          (v) =>
            v.order === order &&
            ["requested", "reserved", "paid", "credit", "link"].includes(
              v.kind,
            ),
        )
        .at(-1);
      return j?.kind === "requested" && !j.sent ? [j] : [];
    },
  ],
  [
    /^select body from jobs where space=\$1 and booking=\$2 and kind in \('requested','reserved'\)/,
    ([, order]) =>
      db.jobs.filter(
        (j) =>
          j.order === order &&
          ["requested", "reserved"].includes(j.kind) &&
          !j.sent,
      ),
  ],
  [
    /^select 1 from jobs where space=\$1 and booking=\$2 and kind='out'/,
    ([, order]) =>
      db.jobs
        .filter((j) => j.order === order && j.kind === "out" && j.sent)
        .slice(0, 1),
  ],
  [/^select f\.email from roles/, () => [{ email: "owner@example.com" }]],
  [
    /^insert into events\(id\)/,
    ([id]) => (db.events.has(id) ? [] : (db.events.add(id), [{ id }])),
  ],
  [/^select 1 from events where id/, ([id]) => (db.events.has(id) ? [{}] : [])],
];
async function query(sql, values = []) {
  const [, of] = answers.find(([asks]) => asks.test(sql.trim())) || [],
    rows = of?.(values) || [];
  return { rows, rowCount: rows.length };
}
globalThis.relayPool = {
  query,
  connect: async () => ({ query, release() {} }),
  on() {},
};
// What the app keeps of a store it has read.
const forget = () => {
  const kept = globalThis.relayShelf;
  kept?.shelf.clear();
  if (kept) kept.used = 0;
};
export function open(data) {
  clock.set("2027-03-01T15:00:00Z");
  for (const map of [stripe.S.sessions, stripe.S.intents, stripe.S.refunds])
    map.clear();
  stripe.S.n = 0;
  square.reset();
  known.clear();
  Object.assign(db, {
    jobs: [],
    told: [],
    events: new Set(),
    w: {
      id: randomUUID(),
      slug: "shop",
      plan: "Pro",
      state: "active",
      trial: null,
      suspended: false,
      domain: null,
      config: { published: true, address: "1 Main St", phone: "555" },
      prefs: {
        ready: true,
        account: "acct_1",
        zone: process.env.TZ,
        hours: 24,
      },
      emails: {},
      stamp: randomUUID(),
      lists: randomUUID(),
      data: copy({ rev: 1, orders: [], ...data }),
    },
  });
  forget();
}
// The whole of it as it is now. Call what this returns to come back to it.
export function keep() {
  const was = photo(),
    held = structuredClone(stripe.S),
    there = structuredClone(square.S);
  return () => {
    Object.assign(db, structuredClone(was));
    Object.assign(stripe.S, structuredClone(held));
    Object.assign(square.S, structuredClone(there));
    forget();
  };
}

const cookies = { get: (name) => name === "relay" && { value: "x" } },
  headers = new Headers({
    origin,
    host: "127.0.0.1:3188",
    "content-type": "application/json",
  }),
  request = (path, body, text) => ({
    method: body || text ? "POST" : "GET",
    headers,
    cookies,
    nextUrl: new URL(origin + path),
    json: async () => structuredClone(body),
    text: async () => text,
    body: text && [Buffer.from(text)],
  }),
  route = await import("../app/api/route.js"),
  cards = await import("../server/cards.mjs"),
  read = async (r) => ({ ...(await r.json()), status: r.status }),
  store = (b) => ({ rev: data().rev, ...b });
export const data = () => db.w.data;
// What the pages of the staff send, what the store page sends, the Stripe buttons and what
// Stripe tells. The first also stands for a page that is loaded again.
export const look = async () => read(await route.GET(request("/api"))),
  staff = async (b) =>
    read(
      await route.POST(request("/api", { workspace: db.w.id, ...store(b) })),
    ),
  visitor = async (b) =>
    read(await route.POST(request("/api?shop=1&store=shop", b))),
  money = async (b) =>
    read(
      await cards.pay(
        request("/pay", { space: db.w.id, slug: db.w.slug, ...store(b) }),
      ),
    ),
  // A page of Square is looked at, as bring() in server/square-pay.mjs does once it knows more.
  brings = async (id) => {
    const o = data().orders.find((o) => o.id === id);
    try {
      await cards.refresh(db.w, o, "Checked Square payment", "Relay");
      return { status: 200 };
    } catch (e) {
      return { status: e.status || 500, error: e.message };
    }
  },
  // The worker, for one order that a company owes an answer about.
  asksAgain = async (id) => {
    await cards.askAgain([{ space: db.w.id, id }]).catch(() => {});
    return { status: 200 };
  },
  // The same of Square, as server/square-news.mjs puts it.
  hears = async (news) =>
    read(await cards.heard({ by: "Square", space: db.w.id, ...news })),
  tells = async (event) =>
    read(await cards.webhook(request("/stripe", null, JSON.stringify(event))));
