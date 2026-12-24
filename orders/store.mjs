// One store in memory behind the app's own request handlers, for orders-test.mjs: a stand-in
// for PostgreSQL that knows the few questions they ask about a store, one for Stripe
// (stripe.mjs) and a clock that can be moved.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as stripe from "./stripe.mjs";

const root = new URL("..", import.meta.url).href,
  origin = "http://127.0.0.1:3188";
Object.assign(process.env, {
  TZ: "America/New_York",
  RELAY_LOCAL: "1",
  RELAY_ORIGIN: origin,
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
});
// The build finds these without their ending.
registerHooks({
  resolve(name, from, next) {
    if (name === "stripe")
      return {
        url: new URL("stripe.mjs", import.meta.url).href,
        shortCircuit: true,
      };
    const own =
      from.parentURL?.startsWith(root) &&
      !from.parentURL.includes("node_modules");
    if (own && /^\.\.?\//.test(name)) {
      const path = fileURLToPath(new URL(name, from.parentURL));
      if (!/\.m?js$/.test(path) && existsSync(path + ".js"))
        return { url: pathToFileURL(path + ".js").href, shortCircuit: true };
    }
    return next(name, from);
  },
});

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

// The store (`w`), the emails that wait or were sent, and the events of Stripe that came.
export const db = { w: null, jobs: [], events: new Set() };
const copy = (v) => JSON.parse(JSON.stringify(v)),
  photo = () => ({
    w: copy(db.w),
    jobs: [...db.jobs],
    events: new Set(db.events),
  }),
  mail = (row) => (db.jobs.push(row), [{}]);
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
  [/^select \* from spaces where (id|slug)=\$1/, () => [copy(db.w)]],
  [/^select id from spaces where slug/, () => [{ id: db.w.id }]],
  [/^insert into limits/i, () => [{ hits: 1 }]],
  [
    /^select s\.\*,.*core_load/s,
    () => {
      const { data, ...w } = copy(db.w);
      return [{ ...w, version: "v" + data.rev, text: JSON.stringify(data) }];
    },
  ],
  [
    /^select s\.xmin.*links/s,
    () => [{ version: "v" + db.w.data.rev, links: null }],
  ],
  [
    /^update spaces set data=\$1,prefs=\$2/,
    ([data, prefs]) => void Object.assign(db.w, copy({ data, prefs })),
  ],
  [/^update spaces set data=\$1/, ([data]) => void (db.w.data = copy(data))],
  [
    /^insert into jobs\(id,space,recipient,subject,body,html,kind/,
    ([id, , , subject, body, , kind, , order]) =>
      db.jobs.some((j) => j.id === id)
        ? []
        : mail({ id, order, kind, subject, body, sent: false }),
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
  Object.assign(db, {
    jobs: [],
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
      data: copy({ rev: 1, orders: [], ...data }),
    },
  });
  forget();
}
// The whole of it as it is now. Call what this returns to come back to it.
export function keep() {
  const was = photo(),
    held = structuredClone(stripe.S);
  return () => {
    Object.assign(db, structuredClone(was));
    Object.assign(stripe.S, structuredClone(held));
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
  tells = async (event) =>
    read(await cards.webhook(request("/stripe", null, JSON.stringify(event))));
