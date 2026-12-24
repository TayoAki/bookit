// The people a store may write to: one row per address, with when and where they agreed
// to get offers, whether they unsubscribed and whether email to them bounces. It is the
// only place this is kept, so the store page, the staff pages and the worker agree.
import { one } from "./db.mjs";
import { isAsked } from "./carts.mjs";
import { clock } from "./letters.mjs";
import { getsOffers, offersText, offerStop } from "../app/emails.js";
import { words } from "../app/words.js";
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
// Whose name goes with each address: that of its newest customer record. A record that only
// came with requests which nobody paid and the store has not taken stands behind any other,
// and is not `sure`: somebody else may have typed the address.
export function holders(d) {
  const asked = new Map(),
    all = new Map();
  for (const o of d.orders || [])
    asked.set(o.c, asked.get(o.c) !== false && isAsked(o));
  for (const p of d.people) {
    const email = address(p.email),
      sure = !asked.get(p.id);
    if (email && (sure || !all.get(email)?.sure))
      all.set(email, { person: p, sure });
  }
  return all;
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

// The box for offers on a customer's account. Whoever never opened a link we sent to the
// address may have typed somebody else's: they see and take back what they said themselves,
// and what the store or that person did is not told. `login` is their row in clients.
const others = (d, user) =>
  d.people.some(
    (p) => p.id !== user.id && address(p.email) === address(user.email),
  );
export async function accountOffers(c, w, { user, login }) {
  const { today } = clock(w),
    { data } = w;
  return login.proven
    ? getsOffers(
        w,
        await contact(c, w.id, user.email),
        standing(data, user.email, today),
        today,
      )
    : getsOffers(
        w,
        login.offers,
        standing({ ...data, people: [user] }, user.email, today),
        today,
      );
}
export async function answerOffers(c, w, { user, login }, yes) {
  // Saved unchanged, it says nothing new.
  if (yes === (await accountOffers(c, w, { user, login }))) return;
  const { email, name } = user,
    source = "Customer account",
    before = await contact(c, w.id, email),
    ask = {
      email,
      name,
      source,
      wording: offersText(w.data.settings.name),
      own: login.proven,
    };
  if (login.proven)
    return yes ? join(c, w.id, ask) : leave(c, w.id, email, source);
  if (yes) {
    const { consent } = await join(c, w.id, ask),
      stood = before?.consent && !before.unsubscribed;
    // An address that marked an email as spam gets none, and has no such day: that is not
    // told either.
    login.offers = { consent: stood || !consent ? new Date() : consent };
  } else {
    const own =
      !before?.consent || +before.consent === +new Date(login.offers?.consent);
    if (own && !others(w.data, user)) await leave(c, w.id, email, source);
    login.offers = { unsubscribed: new Date() };
  }
  await c.query("update clients set offers=$3 where space=$1 and cid=$2", [
    w.id,
    login.cid,
    login.offers,
  ]);
}
// Where somebody agreed or unsubscribed. The record keeps one name for good.
const where = (v, our) =>
  v === "Customer account" ? `${our.Person} account` : v || "";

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
    our = words(w.data.settings),
    dealt = standings(w.data, today),
    list = new Map();
  for (const [email, { person }] of holders(w.data))
    list.set(email, { name: person.name, customer: person.id });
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
      source: where(v?.unsubscribed ? v.via : v?.source, our),
      wording: v?.wording || "",
      note: v?.bounced ? v.note : "",
    };
  });
}
