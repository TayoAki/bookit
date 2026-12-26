// What whoever runs Relay would otherwise have to guess: a setting that cannot be right,
// and SQL files of a new version that were not applied. The web service and the worker say
// it in their logs; /health and the worker look for missing tables again every time.
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { beats, pool } from "./db.mjs";
import { target } from "./domains.mjs";

// One sentence for each setting that cannot be right.
export function settingFaults(env = process.env) {
  const list = [];
  let origin;
  try {
    origin = new URL(env.RELAY_ORIGIN).origin;
  } catch {}
  if (!origin || origin !== env.RELAY_ORIGIN)
    list.push(
      "RELAY_ORIGIN must be Relay's own address as browsers write it, like https://relay.example.com: small letters, no slash at the end. Until then every sign-in, booking and change is refused.",
    );
  // The desktop app makes its own key.
  if (
    env.RELAY_LOCAL !== "1" &&
    !/^[0-9a-f]{64}$/i.test(env.RELAY_MFA_KEY || "")
  )
    list.push(
      "RELAY_MFA_KEY must be 64 hexadecimal characters. Until then authenticators, texts, QuickBooks and Square cannot be set up or used.",
    );
  if (env.RELAY_DOMAIN_TARGET && !target(env))
    list.push(
      "RELAY_DOMAIN_TARGET must be a name like stores.example.com. It is ignored.",
    );
  if (
    (env.RELAY_DOMAIN_IP || "")
      .split(",")
      .some((v) => v.trim() && !isIP(v.trim()))
  )
    list.push(
      "RELAY_DOMAIN_IP must be IP addresses with commas between them. What is not one is ignored.",
    );
  return list;
}
// Whether email stands still: one has been tried for more than half an hour, and Resend has
// taken none in that time. Such emails are tried on, so nothing else would tell.
export const mailStuck = `(exists(select from jobs where sent is null and tries>=5 and coalesce(state,'queued')='queued' and created<now()-interval '30 minutes')
  and not exists(select from heartbeat where id=${beats.mailAccepted} and at>now()-interval '30 minutes'))`;
export const saySettings = () => {
  for (const v of settingFaults()) console.error("Relay setting:", v);
};

// Every table and column that the SQL files add, as [table, column or null].
export const added = (sql) =>
  sql
    .replace(/--.*$/gm, "")
    .split(";")
    .flatMap((v) => {
      const made = v.match(/\bcreate table if not exists (\w+)/i),
        [, table, rest] = v.match(/\balter table (\w+)([^]*)/i) || [];
      return [
        ...(made ? [[made[1], null]] : []),
        ...[...(rest || "").matchAll(/\badd column if not exists (\w+)/gi)].map(
          (m) => [table, m[1]],
        ),
      ];
    })
    .map((v) => v.map((name) => name?.toLowerCase() ?? null));
let wanted;
const files = ["schema", "commerce", "core", "recover"];
// What of it this database does not have, like "roles.crew". Without the files there is
// nothing to compare with.
export async function missing(db = pool) {
  try {
    wanted ??= files.flatMap((name) =>
      added(
        readFileSync(path.join(process.cwd(), "server", name + ".sql"), "utf8"),
      ),
    );
  } catch (e) {
    console.error("The SQL files cannot be read", e.message);
    wanted = [];
  }
  const { rows } = await db.query(
    `select distinct concat_ws('.',t,c) as name from unnest($1::text[],$2::text[]) as w(t,c)
     where to_regclass(t) is null or (c is not null and not exists(
       select from pg_attribute where attrelid=to_regclass(t) and attname=c and not attisdropped)) order by 1`,
    [wanted.map((v) => v[0]), wanted.map((v) => v[1])],
  );
  return rows.map((v) => v.name);
}
export const OUTDATED =
  "The SQL files of this version were not applied to this database. See Upgrading in the README";
export const lacks = (names) =>
  "Missing: " +
  names.slice(0, 5).join(", ") +
  (names.length > 5 ? " and " + (names.length - 5) + " more" : "");
