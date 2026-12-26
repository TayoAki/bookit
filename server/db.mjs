import pg from "pg";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { hostName, ours } from "./host.mjs";
import { begin, end, fill } from "./lists.mjs";
const connect = (options) => {
  const p = new pg.Pool(options);
  // PostgreSQL ends connections when it restarts or its host moves it. An error on one that
  // nobody listens to ends the whole program; so the pool takes it out and makes a new one.
  p.on("error", (e) =>
    console.error("PostgreSQL ended a connection", e.code || e.name),
  );
  p.on("connect", (c) => c.on("error", () => {}));
  return p;
};
export const pool = (globalThis.relayPool ??= connect({
  connectionString: process.env.DATABASE_URL,
  ...(process.env.RELAY_RUNTIME === "1"
    ? {
        options: "-c role=relay_runtime",
        ...(process.env.RELAY_LOCAL === "1" &&
        !process.env.DATABASE_URL &&
        process.env.PGHOST?.startsWith("/")
          ? { user: "relay_desktop" }
          : {}),
      }
    : {}),
  max: 8,
  connectionTimeoutMillis: 4000,
  statement_timeout: 12000,
  idle_in_transaction_session_timeout: 30000,
}));
export async function tx(fn) {
  const c = await pool.connect();
  let lost, done;
  begin(c);
  try {
    await c.query("begin");
    const out = await fn(c),
      refused = out?.status >= 400;
    await c.query(refused ? "rollback" : "commit");
    done = !refused;
    return out;
  } catch (e) {
    // A connection that is gone cannot roll back, and nobody gets it again. What went wrong
    // is still the first error.
    await c.query("rollback").catch((e) => (lost = e));
    throw e;
  } finally {
    end(c, done);
    c.release(lost);
  }
}
// The first row, or nothing. A store that is read with its data also gets its lists.
export async function one(c, sql, ...args) {
  const row = (await c.query(sql, args)).rows[0];
  return row?.data?.__keys && row.id ? fill(c, row) : row;
}
// The columns of a store, as `s`, for what does not need its items, customers and orders:
// for a store with 5,000 orders those take most of a second to read. It has the settings
// in data and the number of its items. Never write such a store back.
export const brief =
  "s.id,s.slug,s.plan,s.state,s.trial,s.grace,s.suspended,s.domain,s.config,s.prefs,s.emails,jsonb_build_object('settings',s.data->'settings') as data,(select count(*)::int from products p where p.space=s.id) as items";
// `more` goes to the page with the reason.
export function need(ok, message = "Access denied", status = 403, more) {
  if (!ok) throw Object.assign(Error(message), { status, more });
}
// heartbeat rows: when the worker last ran, Resend's latest verdicts on email, and when
// the worker last looked for files, and for addresses and emails, nothing needs any more.
export const beats = {
  worker: 1,
  mailAccepted: 2,
  mailRejected: 3,
  tidy: 4,
  tidyMail: 8,
};
export const beat = (db, id) =>
  db.query(
    "insert into heartbeat values($1,now()) on conflict(id) do update set at=excluded.at",
    [id],
  );
export const hash = (v) => createHash("sha256").update(v).digest("hex"),
  token = () => randomBytes(32).toString("hex");
export async function password(value, known) {
  need(
    typeof value === "string" && value.length >= 12 && value.length <= 128,
    "Use 12–128 characters.",
    400,
  );
  const salt = known ? known.split(".")[0] : token(),
    raw = await promisify(scrypt)(value, salt, 64, {
      N: 32768,
      maxmem: 67108864,
    });
  if (known) {
    need(
      timingSafeEqual(raw, Buffer.from(known.split(".")[1], "hex")),
      "Check your credentials.",
      401,
    );
    return;
  }
  return salt + "." + raw.toString("hex");
}
// Whoever uses Relay stays signed in: for 7 days from their last visit, but no longer than 90
// days after they typed their password. The cookie lasts as long as the longest.
const until = "least(now()+interval '7 days',started+interval '90 days')";
export const staffCookie = (key) =>
  "relay=" +
  key +
  "; HttpOnly; Path=/; SameSite=Lax; Max-Age=" +
  (key ? 90 * 86400 : 0) +
  (local() ? "" : "; Secure");
// Who is signed in, in which store and as what. `crew` is there only for a Crew login that
// belongs to one crew: these fields are sent to the browser as they are.
export async function session(c, r) {
  const s = await one(
    c,
    "select s.who,s.space,f.email,r.kind,r.crew,s.expires<least(now()+interval '167 hours',s.started+interval '90 days') as stale from sessions s join staff f on f.id=s.who join roles r using(space,who) join spaces w on w.id=s.space where token=$1 and expires>now() and (r.kind='Owner' or (not w.suspended and (select count(*) from roles rr where rr.space=s.space and (rr.kind='Owner' or rr.who<=s.who))<=case w.plan when 'Starter' then 2 when 'Growth' then 5 else 15 end)) for share of s,r",
    hash(r.cookies.get("relay")?.value || ""),
  );
  if (!s) return s;
  // Once an hour is enough. Opening a page asks here outside a transaction, so nothing ever
  // waits for this.
  if (s.stale && c === pool)
    await c.query(
      `update sessions set expires=${until} where token=(select token from sessions where token=$1 for update skip locked)`,
      [hash(r.cookies.get("relay").value)],
    );
  delete s.stale;
  if (!s.crew) delete s.crew;
  return s;
}
// Other pages than the main one show this beside what was typed, which stays there.
export const needStaff = (s) =>
  need(
    s,
    "You are signed out. Sign in to Relay in another tab, then try this again.",
    401,
  );
// A new cookie, and perhaps another store, for somebody who is signed in: their session goes
// on. Both keys as hash() makes them.
export const moveSession = (c, from, to, space = null) =>
  c.query(
    `update sessions set token=$2,space=coalesce($3,space),expires=${until} where token=$1`,
    [from, to, space],
  );
// Whoever belongs to no business any more has nothing left to sign in to, so Relay forgets
// their email and password. `ids` are the people who may be such.
export async function forgetStaff(c, ids) {
  const { rows } = await c.query(
      "select id from staff where id=any($1::uuid[]) and not exists(select from roles where who=staff.id)",
      [ids],
    ),
    gone = [rows.map((v) => v.id)];
  await c.query("delete from sessions where who=any($1::uuid[])", gone);
  await c.query("delete from staff where id=any($1::uuid[])", gone);
}
export const audit = (c, id, email, op) =>
  c.query("insert into audit(space,actor,action) values($1,$2,$3)", [
    id,
    email,
    op,
  ]);
export const local = () =>
  process.env.RELAY_LOCAL === "1" &&
  /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.RELAY_ORIGIN);
// Queues an email from Relay itself: to staff, owners or the operator. Emails to a store's
// customers go through send() in letters.mjs. `kind` "account" is a customer's sign-in or
// password email: it leaves under the store's name but is never kept, as it holds a code.
export const mail = (c, id, email, subject, body, key = token(), kind = null) =>
  email &&
  c.query(
    "insert into jobs(id,space,recipient,subject,body,kind,state) values($1,$2,$3,$4,$5,$6,case when $6::text is null then null else 'queued' end) on conflict do nothing",
    [key, id, email, subject, body, kind],
  );
// How often something happened in the last five minutes, counting this time.
export const hits = async (bucket) =>
  (
    await one(
      pool,
      "insert into limits values($1,1,now()+interval '5 minutes') on conflict(bucket) do update set hits=case when limits.expires<now() then 1 else limits.hits+1 end,expires=case when limits.expires<now() then excluded.expires else limits.expires end returning hits",
      bucket,
    )
  ).hits;
// The same within any number of minutes, as part of a transaction: what is refused further
// on is undone and does not count.
export const tries = async (c, bucket, minutes) =>
  (
    await one(
      c,
      "insert into limits values($1,1,now()+$2*interval '1 minute') on conflict(bucket) do update set hits=case when limits.expires<now() then 1 else limits.hits+1 end,expires=case when limits.expires<now() then excluded.expires else limits.expires end returning hits",
      bucket,
      minutes,
    )
  ).hits;
// The visitor's address, for limits: the last one in X-Forwarded-For, which the proxy in
// front of Relay writes, or the header the host names in RELAY_IP_HEADER. Null on the
// desktop app and in tests: Next fills in this computer's own address there, and one limit
// would count everybody.
export function visitorIp(req) {
  const ip = (
    req.headers.get(process.env.RELAY_IP_HEADER || "x-forwarded-for") || ""
  )
    .split(",")
    .pop()
    .trim()
    .replace(/^::ffff:/i, "");
  return local() && ["", "::1", "127.0.0.1"].includes(ip)
    ? null
    : ip || "127.0.0.1";
}
// The id of the store that has proven that this host name is its own (domains.mjs).
export const spaceAt = async (host) =>
  (
    await one(
      pool,
      "select space from store_domains where (host=$1 or other=$1) and proof is not null order by host=$1 desc limit 1",
      hostName(host),
    )
  )?.space;
// The origin a request may come from, or null: Relay's own, or a store's own address when
// the request came to that same address. The browser fills in both, so another website can
// never pass for a store. Whose address it is was proven once (domains.mjs).
export async function originOk(req) {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  if (origin === process.env.RELAY_ORIGIN) return origin;
  const host = hostName(req.headers.get("host"));
  return origin === "https://" + host && !ours(host) && (await spaceAt(host))
    ? origin
    : null;
}
// Whether a store's page to pay on may answer here: on Relay's own address, and on that store's
// own. On the address of another store it would pass for that one, and somebody types their card.
export async function atHome(req, { space, slug }) {
  const at = await spaceAt(req.headers.get("host"));
  return (
    !at ||
    at === space ||
    !!(
      slug &&
      (await one(
        pool,
        "select id from spaces where id=$1 and slug=$2",
        at,
        String(slug),
      ))
    )
  );
}
let told;
// `shop`: a request from a store's own pages, which may also be on the store's domain.
export async function guard(req, b, { shop = false } = {}) {
  if (req.method !== "POST") return;
  const origin = req.headers.get("origin"),
    known =
      origin === process.env.RELAY_ORIGIN || (shop && !!(await originOk(req)));
  // A page that Relay served itself at another address than it thinks it has.
  if (
    !known &&
    !told &&
    /^https?:\/\/(.+)$/.exec(origin)?.[1] === req.headers.get("host")
  ) {
    told = true;
    console.error(
      "Refused a change from",
      origin + ", because RELAY_ORIGIN is",
      process.env.RELAY_ORIGIN,
    );
  }
  need(
    known && req.headers.get("content-type")?.startsWith("application/json"),
    "Invalid origin",
  );
  const named = [
    "recover",
    "verifyRecovery",
    "cancelRecovery",
    "beginRecovery",
    "finishRecovery",
    "approveRecovery",
    "denyRecovery",
    "login",
    "accept",
    "reset",
    "signup",
    "register",
    "signin",
    "forgot",
    "redeem",
    "enable",
    "disable",
    "prepare",
    "password",
    "regenerate",
    "revokeOthers",
    "delete",
    "changeEmail",
  ].includes(b.op);
  // The Emails page saves the sign-up form and a text under two of these names. One count of
  // them would be for the owners of all stores together.
  const sensitive = named && req.nextUrl.pathname !== "/emails";
  const own = [
    "approveRecovery",
    "denyRecovery",
    "enable",
    "disable",
    "prepare",
    "password",
    "regenerate",
    "revokeOthers",
    "delete",
    "changeEmail",
  ].includes(b.op);
  const store = req.nextUrl.searchParams.get("store") || "",
    cookie = req.cookies.get("relay")?.value || "";
  const bucket = hash(
    JSON.stringify([
      req.nextUrl.pathname,
      b.op,
      b.op === "accept"
        ? String(b.key || "")
            .trim()
            .slice(0, 150)
        : own
          ? ""
          : String(b.email || "")
              .trim()
              .toLowerCase()
              .slice(0, 150),
      ...(sensitive
        ? [req.nextUrl.pathname === "/api" ? store : "", own ? cookie : ""]
        : // One visitor can use up only their own tries, and only at one store. Staff behind
          // one address each have theirs; a visitor could make up a cookie for every try.
          [
            store || String(b.slug || "").slice(0, 150),
            (!shop && cookie) || visitorIp(req) || "",
          ]),
    ]),
  );
  need(
    (await hits(bucket)) <= (sensitive ? 12 : 250),
    "Try again in five minutes.",
    429,
  );
  return bucket;
}
// What a forgotten step of the installation looks like to PostgreSQL.
const files =
    "Were the SQL files of this version applied? See Upgrading in the README",
  hints = {
    42703: files,
    42883: files,
    "42P01": files,
    42501: "This login may not do that. Is RELAY_RUNTIME 1? " + files,
  };
export function failure(e) {
  if (!e.status)
    console.error(
      "Relay operation failed",
      [e.code || e.name, hints[e.code]].filter(Boolean).join(". "),
    );
  return Response.json(
    {
      error: e.status
        ? e.message
        : e.code === "23505"
          ? "That email or store address is already in use."
          : "Operation failed. Try again.",
      // What the page needs to go on after this refusal.
      ...(e.status ? e.more : {}),
    },
    { status: e.status || 400 },
  );
}
