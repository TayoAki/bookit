import pg from "pg";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
export const pool = (globalThis.relayPool ??= new pg.Pool({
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
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query(out?.status >= 400 ? "rollback" : "commit");
    return out;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
export async function one(c, sql, ...args) {
  const row = (await c.query(sql, args)).rows[0];
  if (row?.data?.__keys && row.id)
    row.data = (
      await c.query(
        "select core_load(id,data) as data from spaces where id=$1",
        [row.id],
      )
    ).rows[0].data;
  return row;
}
export function need(ok, message = "Access denied", status = 403) {
  if (!ok) throw Object.assign(Error(message), { status });
}
// heartbeat rows: when the worker last ran, and Resend's latest verdicts on email.
export const beats = { worker: 1, mailAccepted: 2, mailRejected: 3 };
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
export const session = (c, r) =>
  one(
    c,
    "select s.who,s.space,f.email,r.kind from sessions s join staff f on f.id=s.who join roles r using(space,who) join spaces w on w.id=s.space where token=$1 and expires>now() and (r.kind='Owner' or (not w.suspended and (select count(*) from roles rr where rr.space=s.space and (rr.kind='Owner' or rr.who<=s.who))<=case w.plan when 'Starter' then 2 when 'Growth' then 5 else 15 end)) for share of s,r",
    hash(r.cookies.get("relay")?.value || ""),
  );
export const audit = (c, id, email, op) =>
  c.query("insert into audit(space,actor,action) values($1,$2,$3)", [
    id,
    email,
    op,
  ]);
export const local = () =>
  process.env.RELAY_LOCAL === "1" &&
  /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.RELAY_ORIGIN);
export const mail = (c, id, email, subject, body, key = token()) =>
  email &&
  c.query(
    "insert into jobs(id,space,recipient,subject,body) values($1,$2,$3,$4,$5) on conflict do nothing",
    [key, id, email, subject, body],
  );
export async function guard(req, b) {
  if (req.method !== "POST") return;
  need(
    req.headers.get("origin") === process.env.RELAY_ORIGIN &&
      req.headers.get("content-type")?.startsWith("application/json"),
    "Invalid origin",
  );
  const sensitive = [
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
      req.nextUrl.pathname === "/api"
        ? req.nextUrl.searchParams.get("store") || ""
        : "",
      sensitive && !own ? "" : req.cookies.get("relay")?.value || "",
    ]),
  );
  const row = await one(
    pool,
    "insert into limits values($1,1,now()+interval '5 minutes') on conflict(bucket) do update set hits=case when limits.expires<now() then 1 else limits.hits+1 end,expires=case when limits.expires<now() then excluded.expires else limits.expires end returning hits",
    bucket,
  );
  need(row.hits <= (sensitive ? 12 : 250), "Try again in five minutes.", 429);
  return bucket;
}
export function failure(e) {
  if (!e.status) console.error("Relay operation failed", e.code || e.name);
  return Response.json(
    {
      error: e.status
        ? e.message
        : e.code === "23505"
          ? "That email or store address is already in use."
          : "Operation failed. Try again.",
    },
    { status: e.status || 400 },
  );
}
