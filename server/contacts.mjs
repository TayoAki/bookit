// The people a store may write to: one row per address, with when and where they agreed
// to get offers, whether they unsubscribed and whether email to them bounces. It is the
// only place this is kept, so the store page, the staff pages and the worker agree.
import { one } from "./db.mjs";
import { clock } from "./letters.mjs";
import { offerStop } from "../app/emails.js";
const address = (v) =>
  String(v || "")
    .trim()
    .toLowerCase();
export const contact = (c, space, email) =>
  one(
    c,
    "select * from contacts where space=$1 and email=$2",
    space,
    address(email),
  );
// The row for this address, made if there is none: every offer needs its unsubscribe key.
export async function ensureContact(c, space, email, name = "") {
  await c.query(
    "insert into contacts(space,email,name) values($1,$2,$3) on conflict do nothing",
    [space, address(email), name],
  );
  return contact(c, space, email);
}
export const SPAM = "Marked as spam";
// They agreed to get offers. The first date and wording stay on record while they are
// subscribed. A form anyone can type into does not bring back someone who reported spam.
export async function join(
  c,
  space,
  { email, name = "", source, wording = "", own = false },
) {
  await ensureContact(c, space, email, name);
  await c.query(
    `update contacts set consent=now(),source=$3,wording=$4,unsubscribed=null,via=null,
       name=case when name='' then $5 else name end
     where space=$1 and email=$2 and (consent is null or unsubscribed is not null)
       and ($6 or via is distinct from $7)`,
    [space, address(email), source, wording, name, own, SPAM],
  );
  return contact(c, space, email);
}
export async function leave(c, space, email, via) {
  await ensureContact(c, space, email);
  await c.query(
    "update contacts set unsubscribed=now(),via=$3 where space=$1 and email=$2 and (unsubscribed is null or $3=$4)",
    [space, address(email), via, SPAM],
  );
}
// A customer's address was changed: what they said about offers goes with them, but not
// that the old address bounced.
export async function moveContact(c, space, from, to) {
  if (!address(from) || !address(to) || address(from) === address(to)) return;
  await c.query(
    `insert into contacts(space,email,name,consent,source,wording,unsubscribed,via)
     select space,$3,name,consent,source,wording,unsubscribed,via from contacts where space=$1 and email=$2
     on conflict do nothing`,
    [space, address(from), address(to)],
  );
}
// A store erased a customer. That someone unsubscribed is kept, without their name, or the
// next import would start emailing them again.
export async function forgetContacts(c, space, emails) {
  const list = emails.map(address).filter(Boolean);
  await c.query(
    "delete from contacts where space=$1 and email=any($2::text[]) and unsubscribed is null",
    [space, list],
  );
  await c.query(
    "update contacts set name='',consent=null,source=null,wording=null,note=null where space=$1 and email=any($2::text[])",
    [space, list],
  );
}
// The latest days each address rented something and asked for a quote or booking, which
// some countries let a store go by (offerStop in app/emails.js).
export function standings(d, today) {
  const owner = new Map(d.people.map((p) => [p.id, address(p.email)])),
    all = new Map();
  for (const o of d.orders || []) {
    const email = owner.get(o.c);
    if (!email) continue;
    const v = all.get(email) || { rented: "", asked: "" };
    all.set(email, v);
    if ((o.created || "") > v.asked) v.asked = o.created;
    if (["Draft", "Requested", "Canceled"].includes(o.status)) continue;
    const last = o.end > today ? today : o.end;
    if (last > v.rented) v.rented = last;
  }
  return all;
}
export const standing = (d, email, today) =>
  standings(d, today).get(address(email)) || {};

// Everyone with an address: customers and people on the list, with whether they get offers
// and why (not), whether they said yes themselves (`joined`), and the latest days they
// rented something and asked for a booking.
export async function people(c, w) {
  const known = new Map(
      (await c.query("select * from contacts where space=$1", [w.id])).rows.map(
        (v) => [v.email, v],
      ),
    ),
    { today } = clock(w),
    dealt = standings(w.data, today),
    list = new Map();
  for (const p of w.data.people)
    if (address(p.email))
      list.set(address(p.email), { name: p.name, customer: p.id });
  for (const v of known.values())
    if (!list.has(v.email)) list.set(v.email, { name: v.name, customer: null });
  // Without an address or a paid plan nobody gets offers, which the page says once at the
  // top; each person is judged as if that were settled.
  const ready = {
    ...w,
    plan: "Pro",
    emails: {},
    config: { address: "-", country: w.config.country || "-" },
  };
  return [...list].map(([email, p]) => {
    const v = known.get(email),
      { rented = "", asked = "" } = dealt.get(email) || {},
      stop =
        offerStop(ready, v, { rented, asked }, today) ||
        // Someone who asked for a link to their cart has not dealt with the store yet.
        (p.customer == null && !v?.consent
          ? "They have not signed up for offers."
          : "");
    return {
      email,
      ...p,
      gets: !stop,
      status: v?.bounced
        ? "Bounces"
        : v?.unsubscribed
          ? "Unsubscribed"
          : v?.consent
            ? "Signed up"
            : stop
              ? "Not asked"
              : "Customer",
      joined: !!v?.consent,
      rented,
      asked,
      since: v?.unsubscribed || v?.consent || null,
      source: v?.unsubscribed ? v.via : v?.source || "",
      wording: v?.wording || "",
      note: v?.bounced ? v.note : "",
    };
  });
}
