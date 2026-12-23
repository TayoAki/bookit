// What offers brought in: a booking belongs to the last offer its customer got in the 14
// days before it. Relay does not track who opens or clicks.
import { one } from "./db.mjs";
import { total } from "../app/lib.js";
import { counted } from "../app/figures.js";
import { emailKinds } from "../app/emails.js";
const YEAR = 365 * 86400000;

// The offer a booking made now came from, as {kind, id, at}, or null. `id` is the
// announcement's. Asking for a review asks for no booking.
export async function ledBy(c, space, email) {
  const v =
    email &&
    (await one(
      c,
      `select kind,announcement,sent from jobs where space=$1 and lower(recipient)=lower($2) and offer and kind<>'review'
         and state in ('sent','delivered') and sent>now()-interval '14 days' order by sent desc limit 1`,
      space,
      String(email).trim(),
    ));
  return v
    ? {
        kind: v.kind,
        ...(v.announcement ? { id: v.announcement } : {}),
        at: new Date(v.sent).toISOString(),
      }
    : null;
}
// Notes on an order which offer it came from, once: a later change or payment is no new
// booking.
export async function credit(c, w, d, o) {
  if (o.led) return;
  const led = await ledBy(c, w.id, d.people.find((p) => p.id === o.c)?.email);
  if (led) o.led = led;
}

// {kinds: {[kind]: {sent, booked, money}}, news: {[id]: {sent, bad, spam, missed, booked, money}}}:
// the automatic emails of the last 12 months, and every announcement. Bookings are added up
// from the orders as they are now, so a canceled one drops out and a changed one counts at
// its new total. `missed` counts everyone who is on the list of `troubled` letters.
export const troubled =
  "(state in ('bounced','failed','blocked','complained') or (state='queued' and tries>=6))";
export async function results(c, w) {
  const kinds = {},
    news = {},
    since = new Date(Date.now() - YEAR).toISOString(),
    at = (all, k) => (all[k] ??= { sent: 0, booked: 0, money: 0 });
  for (const v of (
    await c.query(
      `select kind,count(*)::int as sent from jobs where space=$1 and kind=any($2::text[]) and sent>$3::timestamptz group by kind`,
      [
        w.id,
        Object.keys(emailKinds).filter((k) => !emailKinds[k].hidden),
        since,
      ],
    )
  ).rows)
    at(kinds, v.kind).sent = v.sent;
  for (const { id, ...v } of (
    await c.query(
      `select announcement as id,count(*) filter(where sent is not null)::int as sent,
         count(*) filter(where state in ('bounced','failed') or (state='queued' and tries>=6))::int as bad,count(*) filter(where state='complained')::int as spam,
         count(*) filter(where ${troubled})::int as missed
       from jobs where space=$1 and announcement is not null group by announcement`,
      [w.id],
    )
  ).rows)
    Object.assign(at(news, id), v);
  for (const o of w.data.orders) {
    if (!o.led || !counted(o)) continue;
    const v =
      o.led.kind === "news"
        ? o.led.id && at(news, o.led.id)
        : o.led.at > since && at(kinds, o.led.kind);
    if (!v) continue;
    v.booked++;
    v.money += total(o);
  }
  return { kinds, news };
}
