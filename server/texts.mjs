// Text messages to a store's customers, through the store's own Twilio account: who agreed to
// get them, what they say and when one is due. Rows in `texts` are both the queue and the
// history, and `text_consents` says for each store and number whether it may be texted.
// text-send.mjs sends what is queued here, text-account.mjs knows the store's account,
// text-card.mjs is its card on the Connections page and text-pages.mjs the rest of the staff
// pages and what Twilio calls.
import { hash, mail, need, one, pool, tries, visitorIp } from "./db.mjs";
import { valid } from "./commercial.mjs";
import { row } from "./connections.mjs";
import { ownerEmails } from "./jobs.mjs";
import { clock, hoursOf, opening, payLink } from "./letters.mjs";
import {
  asks,
  clockText,
  currencyAmount,
  date,
  markedLate,
  total,
} from "../app/lib.js";
import { cardsNow } from "../app/cards.js";
import { firstName } from "../app/emails.js";
import { atHome, e164, knownCountry, startsOf } from "../app/phone.js";
import {
  agreed,
  agreeNote,
  agreeText,
  fillText,
  FREE,
  textKinds,
  textSetup,
} from "../app/texts.js";
import { words } from "../app/words.js";

// ---- The store
// Where its customers' numbers are from: its country or, without one, that of its money.
export const countryOf = (w) =>
  String(w.config?.country || "").trim() ||
  { USD: "United States", CAD: "Canada", AUD: "Australia", GBP: "UK" }[
    w.data.settings.currency || "USD"
  ] ||
  "?";
export const numberOf = (w, phone) => e164(phone, countryOf(w));
// The same as the list in a customer's address spells it, or "" when Relay does not know it.
export const homeOf = (w) => knownCountry(countryOf(w));
// Texts keep to the hours of the Emails page, but never go before 8 or after 21.
export function textHours(w) {
  const { from, to } = hoursOf(w),
    hours = { from: Math.max(8, from), to: Math.min(21, to) };
  return hours.from < hours.to ? hours : { from: 8, to: 21 };
}
// When those hours next begin, or null when it is in them now.
export function textOpening(w, at = Date.now()) {
  const hours = textHours(w),
    next = opening({ ...w, emails: { hours } }, at);
  // The night the clocks change is an hour shorter or longer.
  const off = next && hours.from * 60 - clock(w, next.getTime()).minute;
  return off && Math.abs(off) <= 120
    ? new Date(next.getTime() + off * 60000)
    : next;
}
// What customers read beside the box, or null when this store does not ask about texts.
export const asksTexts = (w, r) =>
  !!r && !["off", "paused"].includes(r.state) && !!startsOf(countryOf(w));
export const consentWords = (w, r) =>
  asksTexts(w, r)
    ? { label: agreeText, note: agreeNote(w.data.settings.name), free: FREE }
    : null;

// ---- Permission: by number, not by customer. A number that changes needs a new yes, and
// two customers who share a phone share the answer. But anyone can type any number, so `said`
// keeps who gave which answer: a customer sees and takes back their own, never another's.
// The phone company blocks a number that replied STOP until it texts START, so nothing
// anyone ticks can bring it back.
export const STOPPED = "Replied STOP";
export const consentOf = (c, space, phone) =>
  one(
    c,
    "select * from text_consents where space=$1 and phone=$2",
    space,
    phone,
  );
// Whether this number may be texted about the bookings of this customer.
export const mayText = (v, customer) =>
  !!v?.consent && !v.stopped && !v.said?.[customer]?.no;
export const whyNoTexts = (v, customer) =>
  v?.stopped && v.via === STOPPED
    ? "They replied STOP."
    : v?.stopped || v?.said?.[customer]?.no
      ? "They do not want texts."
      : "They have not agreed to texts.";
// The first date and words stay on record while the yes stands. `customers` are the records
// of whoever says it.
export async function agree(
  c,
  space,
  { phone, source, wording, by = null, customers },
) {
  await c.query(
    `insert into text_consents(space,phone,consent,source,wording,by) values($1,$2,now(),$3,$4,$5)
     on conflict(space,phone) do update set consent=now(),source=excluded.source,wording=excluded.wording,by=excluded.by,stopped=null,via=null
     where (text_consents.consent is null or text_consents.stopped is not null) and text_consents.via is distinct from $6`,
    [space, phone, source, wording, by, STOPPED],
  );
  return one(
    c,
    `update text_consents set said=said||(select jsonb_object_agg(id,case
         when consent=now() or not said ? id or said->id ? 'no' then jsonb_build_object('at',now()) else said->id end)
       from unnest($3::text[]) id)
     where space=$1 and phone=$2 returning *`,
    space,
    phone,
    customers.map(String),
  );
}
// The same for many customers at once: `numbers` has the number of each.
export async function whoMay(c, space, numbers) {
  const { rows } = await c.query(
      "select * from text_consents where space=$1 and consent is not null and stopped is null and phone=any($2::text[])",
      [space, [...numbers.values()].filter(Boolean)],
    ),
    said = new Map(rows.map((v) => [v.phone, v]));
  return (id) => mayText(said.get(numbers.get(id)), id);
}
export const refuse = (c, space, phone, via) =>
  c.query(
    `insert into text_consents(space,phone,stopped,via) values($1,$2,now(),$3)
     on conflict(space,phone) do update set stopped=now(),via=excluded.via
     where text_consents.stopped is null or (excluded.via=$4 and text_consents.via is distinct from $4)`,
    [space, phone, via, STOPPED],
  );
// Somebody signed in takes back the yes they gave. The number itself is left alone while
// another customer's yes stands, or when it agreed in another way than through them.
export const withdraw = (c, space, phone, customers, via) =>
  c.query(
    `with v as (select phone,stopped is null
         and exists(select from jsonb_each(said) s where (s.value->>'at')::timestamptz=consent)
         and not exists(select from jsonb_each(said) s where s.key<>all($3) and not s.value ? 'no') as last
       from text_consents where space=$1 and phone=$2
         and exists(select from jsonb_each(said) s where s.key=any($3) and not s.value ? 'no'))
     update text_consents t set stopped=case when last then now() else t.stopped end,via=case when last then $4 else t.via end,
       said=said||(select jsonb_object_agg(id,coalesce(said->id,'{}')||jsonb_build_object('no',now())) from unnest($3::text[]) id)
     from v where t.space=$1 and t.phone=v.phone`,
    [space, phone, customers.map(String), via],
  );
// What the box in "My bookings" says. A number that had already replied STOP when they
// ticked it reads like any other: they may not be the one who has that phone.
export function ownAnswer(v, customers) {
  const yes = customers
      .map((id) => v?.said?.[id])
      .filter((said) => said && !said.no),
    heard =
      !!v?.stopped &&
      yes.some((said) => !said.at || new Date(said.at) < v.stopped);
  return { on: !!yes.length && !heard, stopped: heard && v.via === STOPPED };
}
// A store erased a customer. That a number wants no texts is kept, without anything else
// about it, or the next booking would text it again. So is the yes of another customer who
// has the same phone.
export async function forgetTexts(c, w, { ids, orders, phones }) {
  const numbers = phones.map((v) => numberOf(w, v)).filter(Boolean);
  await c.query(
    "delete from texts where space=$1 and (phone=any($2::text[]) or customer=any($3::int[]) or booking=any($4::int[]))",
    [w.id, numbers, ids, orders.map((o) => o.id)],
  );
  const theirs = [w.id, ids.map(String)];
  await c.query(
    `update text_consents set source=null,wording=null,by=null where space=$1
       and exists(select from jsonb_each(said) s where s.key=any($2) and (s.value->>'at')::timestamptz=consent)`,
    theirs,
  );
  await c.query(
    "update text_consents set said=said-$2::text[] where space=$1 and said ?| $2::text[]",
    theirs,
  );
  const alone =
    "space=$1 and phone=any($2::text[]) and not exists(select from jsonb_each(said) s where not s.value ? 'no')";
  await c.query(
    "delete from text_consents where stopped is null and " + alone,
    [w.id, numbers],
  );
  await c.query(
    "update text_consents set consent=null,source=null,wording=null,by=null,said='{}' where " +
      alone,
    [w.id, numbers],
  );
}
// What a visitor of the store ticked: "" or the number to keep it for. Anyone can type a
// number there, so only numbers of the store's own country count.
export function tickedNumber(w, r, phone) {
  if (!asksTexts(w, r)) return "";
  const number = numberOf(w, phone);
  need(number, "Check your phone number, or untick texts.", 400, {
    at: "texts",
  });
  need(
    atHome(number, countryOf(w)),
    "Check your phone number. We only text numbers of our own country, so untick texts if yours is from another one.",
    400,
    { at: "texts" },
  );
  return number;
}
// A yes from the store page. Returns whether it is the first word about this number, for
// typedNumber().
export async function agreeOnline(c, w, { phone, source, customers }) {
  const known = await consentOf(c, w.id, phone);
  await agree(c, w.id, {
    phone,
    source,
    customers,
    wording: agreed(w.data.settings.name, source === "Checkout"),
  });
  return !known;
}
// One visitor who types number after number gets no first texts sent to them; the store's own
// confirmations still need a booking the store accepted. Comes after the booking is saved:
// what holds the store's row must not wait for a second connection, or eight customers at
// once stop the whole server.
export async function typedNumber(req, space, phone, customer) {
  const ip = visitorIp(req);
  if (ip && (await tries(pool, "hello:" + hash(ip), 1440)) > 3)
    await pool.query(
      "insert into texts(id,space,phone,customer,kind,body,state,detail) values($1,$2,$3,$4,'hello','','skipped','One visitor typed many numbers that day.') on conflict do nothing",
      [helloId(space, phone), space, phone, customer ?? null],
    );
}

// ---- Writing one
const dayText = (day, time) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }) + (time ? " at " + clockText(time).replace(":00", "") : "");
const owesNow = (o) => Math.max(0, total(o) - (o.paid || 0));
export const balanceNow = (w, o) =>
  currencyAmount(owesNow(o), w.data.settings.currency || "USD");
function textValues(w, r, { o, person, leg }) {
  const s = w.data.settings,
    our = words(s),
    values = {
      first_name: firstName(person),
      store_name: s.name,
      store_phone: r.data.call,
    };
  if (!o) return values;
  const owes = owesNow(o);
  return {
    ...values,
    booking_number: String(o.id),
    start: dayText(o.start, o.timed && o.fromTime),
    end: dayText(o.end, o.timed && o.toTime),
    balance: balanceNow(w, o),
    handoff: o.delivery ? "delivery" : "pickup",
    task:
      leg === "back"
        ? `collect the ${our.things}`
        : `set up your ${our.booking}`,
    // Each link is a new key on the order, so it is made only for words that have one.
    get pay() {
      const link =
        cardsNow(w.prefs) && owes >= 50
          ? "Pay here: " + payLink(w, o, { short: true })
          : "";
      Object.defineProperty(this, "pay", { value: link });
      return link;
    },
  };
}
export const enqueue = async (
  c,
  w,
  r,
  kind,
  id,
  { o, person, phone, leg, about, due },
) => {
  const our = words(w.data.settings);
  return !!(
    await c.query(
      "insert into texts(id,space,phone,customer,booking,kind,body,about,due) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing",
      [
        id,
        w.id,
        phone,
        person?.id ?? null,
        o?.id ?? null,
        kind,
        fillText(
          kind,
          textSetup(r.data, kind, our).text,
          textValues(w, r, { o, person, leg }),
          our,
        ),
        about ?? (kind === "balance" ? balanceNow(w, o) : null),
        due || new Date(),
      ],
    )
  ).rowCount;
};
export const known = (c, id) => one(c, "select * from texts where id=$1", id);
const today = (w) => clock(w).today;
export const textId = {
  onway: (w, o, leg, day = today(w)) =>
    [w.id, o.id, "onway", leg, day].join("/"),
  balance: (w, o) => [w.id, o.id, "balance", "hand", today(w)].join("/"),
};
const helloId = (space, phone) => [space, "hello", hash(phone)].join("/");

// Why this customer cannot get this kind of text now, or "" when they can.
export async function whyNot(c, w, r, kind, person) {
  if (!r || r.state === "off") return "Texts are not set up.";
  if (r.state !== "on")
    return (
      {
        paused: "Texts are paused in Connections.",
        waiting: "Texts are not on yet. Open Connections.",
      }[r.state] || "Texts need attention. Open Connections."
    );
  if (!textSetup(r.data, kind).on)
    return "“" + textKinds[kind].name + "” is switched off in Connections.";
  const name = person?.name || `This ${words(w.data.settings).person}`,
    number = numberOf(w, person?.phone);
  if (!String(person?.phone || "").trim())
    return name + " has no phone number.";
  if (!number) return "Relay cannot read the phone number of " + name + ".";
  const v = await consentOf(c, w.id, number);
  return mayText(v, person.id)
    ? ""
    : whyNoTexts(v, person.id)
        .replace("They have", name + " has")
        .replace("They do", name + " does")
        .replace("They", name);
}
// One text that a person asked for with a button. Returns its id: pressing twice, or two
// people at once, is still one text. `w` needs the settings only, not the store's orders.
export async function textNow(c, w, r, kind, { o, person, leg }) {
  const id = textId[kind](w, o, leg);
  if (!(await known(c, id)))
    await enqueue(c, w, r, kind, id, {
      o,
      person,
      leg,
      phone: numberOf(w, person.phone),
    });
  return id;
}

// ---- The first text to a number says what it agreed to, as the phone companies ask.
const HELLOS = 50;
const A_ROUND = 100;
const hellos = async (c, space) =>
  HELLOS -
  (
    await one(
      c,
      "select count(*)::int as n from texts where space=$1 and kind='hello' and state<>'skipped' and created>now()-interval '1 day'",
      space,
    )
  ).n;
// For a number that agreed. Never twice, and not more than 50 a day for one store: nobody
// may use a store to text strangers.
async function hello(c, w, r, { phone, person, since }) {
  const id = helloId(w.id, phone),
    before = await known(c, id);
  // One that never went, because they said no first, goes after a new yes.
  if (before?.state === "skipped" && since > before.created)
    await c.query("delete from texts where id=$1 and state='skipped'", [id]);
  else if (before) return;
  if ((await hellos(c, w.id)) <= 0) return;
  await enqueue(c, w, r, "hello", id, { person, phone, due: textOpening(w) });
}
// Staff wrote down that a customer agreed.
export async function agreeByStaff(c, w, { phone, person, wording, by }) {
  const v = await agree(c, w.id, {
      phone,
      source: "Added by staff",
      wording,
      by,
      customers: [person.id],
    }),
    r = await row(c, w.id, "texts");
  if (r?.state === "on" && mayText(v, person.id))
    await hello(c, w, r, { phone, person, since: v.consent });
  return v;
}

// ---- What is due
export const datesOf = (o) =>
  [o.start, o.timed && o.fromTime, o.end, o.timed && o.toTime]
    .map((v) => v || "")
    .join("/");
// A booking was confirmed, or changed after that. `before` is how it was.
export async function confirmText(c, w, o, before) {
  if (o.status !== "Reserved" || o.start < today(w)) return;
  const r = await row(c, w.id, "texts");
  if (r?.state !== "on") return;
  const person = w.data.people.find((p) => p.id === o.c),
    phone = numberOf(w, person?.phone),
    v = phone && (await consentOf(c, w.id, phone));
  if (!mayText(v, o.c)) return;
  await hello(c, w, r, { phone, person, since: v.consent });
  if (!textSetup(r.data, "confirmed").on) return;
  const about = datesOf(o),
    { rows } = await c.query(
      "select id,phone,state,about from texts where space=$1 and booking=$2 and kind='confirmed' order by created desc,length(id) desc,id desc",
      [w.id, o.id],
    ),
    waiting = rows.find((v) => v.state === "queued");
  if (waiting?.about === about && waiting.phone === phone) return;
  // One that still waits says the wrong day by now, or to the wrong person.
  const gone =
      waiting &&
      (
        await c.query("delete from texts where id=$1 and state='queued'", [
          waiting.id,
        ])
      ).rowCount,
    told = rows.find(
      (v) => v.phone === phone && !["queued", "skipped"].includes(v.state),
    );
  if (told?.about === about) return;
  // Confirmed long ago, and only something else about it was changed.
  if (
    !told &&
    !waiting &&
    before?.status === "Reserved" &&
    before.c === o.c &&
    datesOf(before) === about
  )
    return;
  const last = rows
    .filter((v) => !gone || v !== waiting)
    .map((v) => Number(v.id.split("/").pop()));
  await enqueue(
    c,
    w,
    r,
    "confirmed",
    [w.id, o.id, "confirmed", Math.max(-1, ...last) + 1].join("/"),
    { o, person, phone, about, due: textOpening(w) },
  );
}
// Everything else that goes by itself. The worker asks for every store about twice a
// minute. Returns whether an order got a payment link, and so has to be saved.
export async function textsDue(c, w, now) {
  // A store that has ended or is suspended cannot say any more that a rental came back or
  // was moved, so its texts would be wrong.
  if (!valid(w)) return false;
  const r = await row(c, w.id, "texts");
  if (r?.state !== "on" || textOpening(w)) return false;
  const people = new Map(w.data.people.map((p) => [p.id, p])),
    list = [],
    greet = new Map(),
    early = w.data.settings.balanceDays,
    on = (kind) => textSetup(r.data, kind).on,
    add = (o, kind, ...key) =>
      on(kind) && list.push([o, kind, [w.id, o.id, kind, ...key].join("/")]);
  for (const o of w.data.orders) {
    if (
      (["Reserved", "Out"].includes(o.status) ||
        (o.status === "Requested" && o.paid > 0)) &&
      (o.end >= now.today || o.status === "Out")
    )
      greet.set(o.c, o);
    if (o.status === "Reserved" && o.start === now.tomorrow)
      add(o, "tomorrow", o.start);
    // The store collects what it delivered, so only a pickup order can be late. Not one
    // that was forgotten long before texts were switched on.
    if (
      o.status === "Out" &&
      !o.delivery &&
      !markedLate(o) &&
      o.end < now.today &&
      o.end >= date(-7, now.today)
    )
      add(o, "overdue", o.end);
    if (
      early != null &&
      o.status === "Reserved" &&
      o.start >= now.today &&
      date(-early, o.start) <= now.today &&
      asks(o)
    )
      add(o, "balance", o.start);
  }
  // Nobody is asked about who has not agreed: this is read again for every one of them.
  const numbers = new Map();
  for (const id of new Set([...greet.keys(), ...list.map(([o]) => o.c)])) {
    const phone = numberOf(w, people.get(id)?.phone);
    if (phone) numbers.set(id, phone);
  }
  if (!numbers.size) return false;
  const can = await whoMay(c, w.id, numbers),
    first = [...greet.keys()].filter(can),
    due = list.filter(([o]) => can(o.c)),
    done = new Set(
      (
        await c.query("select id from texts where id=any($1::text[])", [
          [
            ...first.map((id) => helloId(w.id, numbers.get(id))),
            ...due.map(([, , id]) => id),
          ],
        ])
      ).rows.map((v) => v.id),
    );
  const fresh = first.filter((id) => !done.has(helloId(w.id, numbers.get(id))));
  if (fresh.length) {
    const room = Math.max(0, await hellos(c, w.id));
    if (fresh.length > room) await tellFull(c, w, now);
    for (const id of fresh.slice(0, room))
      await hello(c, w, r, { phone: numbers.get(id), person: people.get(id) });
  }
  let dirty = false;
  // The store is locked meanwhile, so what is left waits for the next round.
  for (const [o, kind, id] of due
    .filter(([, , id]) => !done.has(id))
    .slice(0, A_ROUND)) {
    const keys = o.payKeys;
    await enqueue(c, w, r, kind, id, {
      o,
      person: people.get(o.c),
      phone: numbers.get(o.c),
    });
    dirty ||= o.payKeys !== keys;
  }
  return dirty;
}
async function tellFull(c, w, now) {
  for (const email of await ownerEmails(c, w.id))
    await mail(
      c,
      w.id,
      email,
      w.data.settings.name + " · Many people agreed to texts today",
      HELLOS +
        " people got their first text in a day. Relay stops there, so that nobody can use your store to text strangers, and goes on tomorrow.\n\nLook at your newest bookings and make sure you know them: " +
        process.env.RELAY_ORIGIN +
        "/#Orders",
      [w.id, "hellos", now.today, email].join("/"),
    );
}

// ---- One order and its customer, without loading the store's others
export const orderOf = async (c, space, id) =>
  (
    await one(
      c,
      `select o.record||jsonb_strip_nulls(jsonb_build_object('status',o.f_status,'start',o.f_start,'end',o.f_end,'paid',o.f_paid,'tax',o.f_tax,'deposit',o.f_deposit,'held',o.f_held,'discount',o.f_discount))||jsonb_build_object('id',o.id,'c',o.customer,'lines',
         coalesce((select jsonb_agg(l.record||jsonb_strip_nulls(jsonb_build_object('qty',l.f_qty,'rate',l.f_rate,'name',l.f_name))||jsonb_build_object('id',l.product) order by seq) from booking_lines l where l.space=o.space and l.booking=o.id),'[]'),'payments',
         coalesce((select jsonb_agg(p.record order by seq) from payments p where p.space=o.space and p.booking=o.id),'[]')) as o
         from orders o where o.space=$1 and o.id=$2`,
      space,
      id,
    )
  )?.o;
export const personOf = async (c, space, id) =>
  (
    await one(
      c,
      "select record||jsonb_strip_nulls(jsonb_build_object('name',f_name,'email',f_email,'phone',f_phone))||jsonb_build_object('id',id) as p from customers where space=$1 and id=$2",
      space,
      id,
    )
  )?.p;
