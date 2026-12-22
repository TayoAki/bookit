// When Relay writes to a store's customers by itself: the reminders around a booking and
// the offers after it. The worker calls remind() for every store about twice a minute, so
// each email has a fixed key and goes out once, inside the hours the store chose.
import { hash, one } from "./db.mjs";
import { valid } from "./commercial.mjs";
import { signing } from "./sign.mjs";
import { contact, standing } from "./contacts.mjs";
import { balanceEmail } from "./jobs.mjs";
import {
  clock,
  hoursOf,
  longDay,
  money,
  opening,
  owed,
  payButton,
  payLink,
  send,
  storeLink,
} from "./letters.mjs";
import {
  clockText,
  date,
  dueNow,
  rainCheck,
  returnable,
  total,
} from "../app/lib.js";
import {
  couponText,
  emailKinds,
  emailSetup,
  offerStop,
} from "../app/emails.js";
const HOUR = 3600000;

// Why this address may not get an offer from this store now, or "" when it may. Beyond
// the rules of the store's country, nobody gets more than one offer a week.
export async function offerProblem(c, w, email) {
  if (!valid(w)) return "The store's subscription has ended.";
  const stop = offerStop(
    w,
    await contact(c, w.id, email),
    standing(w.data, email),
  );
  if (stop) return stop;
  const recent = await one(
    c,
    "select 1 as hit from jobs where space=$1 and lower(recipient)=lower($2) and offer and kind<>'welcome' and created>now()-interval '7 days' and state not in ('blocked','failed') limit 1",
    w.id,
    email,
  );
  return recent ? "They got an offer in the last 7 days." : "";
}

// The first email to someone who joined the list, with the coupon the form promised. One
// per address, however often it is typed in.
export async function welcome(c, w, person) {
  if (!person || !valid(w) || offerStop(w, person)) return;
  const code = w.emails?.signup?.coupon,
    offer = couponText(w.data, code);
  await send(c, w, "welcome", {
    email: person.email,
    person: { name: person.name },
    key: [w.id, "welcome", hash(person.email)].join("/"),
    lines: [offer && "Your code: " + code + " (" + offer + ")"],
    button: { label: "See what we rent", url: storeLink(w) },
  });
}

// The rental agreement can still be signed from a link: nobody has started one, or it is
// open in the store. One that went out by email is reminded about in agreements.mjs.
const canSign = (w, o) =>
  !!w.prefs.agreements &&
  signing() &&
  (!o.agreement ||
    (o.agreement.delivery === "embedded" &&
      ["sent", "viewed"].includes(o.agreement.status)));

// Whether to remind about an unpaid hold now: `hours` before it ends, though not before
// half of it has passed. If that moment falls outside the store's hours, it waits for them
// to begin, or, when the hold would be over by then, goes in the last hour before they end.
export function holdNearlyOver(w, o, hours, now = Date.now()) {
  const length = (w.prefs.hours || 24) * HOUR;
  if (now < o.until - length + HOUR || now >= o.until) return false;
  const at = Math.max(o.until - hours * HOUR, o.until - length / 2);
  if (now >= at) return true;
  const next = opening(w, at)?.getTime();
  if (!next || next < o.until - HOUR) return false;
  const { from, to } = hoursOf(w),
    closed = next - (24 - to + from) * HOUR;
  return now >= closed - HOUR;
}

// The day an order was over: when it came back or, with nothing to bring back, its last day.
function finished(w, o) {
  const last = o.handoffs?.findLast(
      (h) => returnable(o) === (h.status !== "Out"),
    ),
    day = last ? clock(w, Date.parse(last.at)).today : o.end;
  return returnable(o) || day > o.end ? day : o.end;
}

// The emails an order is due today, as [kind, key, make], where `make` writes it.
function due(w, o, { today, tomorrow }, setup) {
  const list = [],
    person = w.data.people.find((p) => p.id === o.c),
    key = (...v) => [w.id, o.id, ...v].join("/"),
    add = (kind, id, make) => setup(kind).on && list.push([kind, id, make]);
  if (!person?.email) return list;
  const timing = (kind) => setup(kind).timing,
    pay = () => ({ lines: [owed(w, o)], button: payButton(w, o) });

  if (o.status === "Requested" && o.until && !o.paid) {
    const now = (o.upfront ?? dueNow(w.data.settings, o)) || total(o);
    if (
      w.prefs.ready &&
      now >= 50 &&
      !o.checkout &&
      !o.authorization &&
      holdNearlyOver(w, o, timing("finish").hours)
    )
      add("finish", key("finish", "pay"), () => ({
        values: { update: "Pay to keep your booking" },
        lines: [
          "We are holding your items until " +
            new Intl.DateTimeFormat("en-US", {
              timeZone: w.prefs.zone || "America/New_York",
              weekday: "long",
              month: "long",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })
              .format(o.until)
              .replace(/\s/g, " ") +
            ".",
          (now < total(o) ? "Booking deposit due now: " : "Due now: ") +
            money(w, now),
        ],
        button: { label: "Pay by card to keep it", url: payLink(w, o) },
      }));
  }

  if (o.status === "Reserved" && o.start === tomorrow) {
    const update = o.delivery ? "Delivery tomorrow" : "Pickup tomorrow";
    add("tomorrow", key(update, today), () => ({
      values: { update },
      lines: [o.timed && "Starts at " + clockText(o.fromTime), owed(w, o)],
      button: payButton(w, o),
    }));
  }
  if (
    o.status === "Reserved" &&
    o.start > tomorrow &&
    date(-timing("ready").days, o.start) <= today
  )
    add("ready", key("ready", o.start), () => ({
      ...pay(),
      list: {
        title: "What to get ready",
        rows: o.lines
          .map((l) => [l, w.data.products.find((p) => p.id === l.id)?.prep])
          .filter(([, prep]) => prep)
          .map(([l, prep]) => l.name + ": " + prep),
      },
    }));
  if (
    o.status === "Reserved" &&
    canSign(w, o) &&
    o.start >= today &&
    date(-timing("finish").days, o.start) <= today
  )
    add("finish", key("finish", "sign", o.start), () => ({
      values: { update: "Sign your rental agreement" },
      lines: ["Your rental agreement is not signed yet.", owed(w, o)],
      button: { label: "Read and sign it", url: payLink(w, o) },
    }));

  if (o.status === "Out" && o.end === tomorrow) {
    const update = o.delivery ? "Collection tomorrow" : "Return tomorrow";
    add("back", key(update, today), () => ({
      values: { update },
      lines: [o.timed && "Ends at " + clockText(o.toTime), owed(w, o)],
      button: payButton(w, o),
      back: true,
    }));
  }
  // The store collects what it delivered, so only a pickup order can be late.
  if (o.status === "Out" && o.end < today && !o.delivery)
    add("overdue", key("Return overdue", today), () => ({ back: true }));

  if (
    ["Returned", "Archived"].includes(o.status) &&
    w.emails?.review &&
    total(o) > 0 &&
    o.paid >= total(o) &&
    !o.missing?.some((m) => m.amount == null)
  ) {
    const day = date(timing("review").days, finished(w, o));
    // Not for an order that ended long ago, when the store has just switched this on.
    if (day <= today && today <= date(7, day))
      add("review", key("review"), () => ({
        button: { label: "Leave a review", url: w.emails.review },
      }));
  }

  if (o.status === "Canceled" && rainCheck(o, today) > 0) {
    const months = w.data.settings.rainMonths || 12,
      early = Math.min(timing("rain").days, months * 15);
    if (date(-early, o.raincheck) <= today)
      add("rain", key("rain", o.raincheck), () => ({
        values: {
          rain_amount: money(w, rainCheck(o, today)),
          rain_until: longDay(o.raincheck),
        },
        details: [
          "Rain check from booking #" + o.id,
          "Left to use: " + money(w, rainCheck(o, today)),
          "Good until " + longDay(o.raincheck),
        ].join("\n"),
        button: w.config.published !== false && {
          label: "See open dates",
          url: storeLink(w),
        },
      }));
  }
  return list;
}

export async function remind(c, w) {
  if (opening(w)) return;
  const now = clock(w),
    known = {},
    setup = (kind) => (known[kind] ??= emailSetup(w, kind));
  let dirty = false;
  // The balance falls due a set number of days before the rental (Settings). The order
  // remembers it, because the store can also send it by hand.
  const early = w.data.settings.balanceDays;
  if (early != null && setup("balance").on)
    for (const o of w.data.orders)
      if (
        o.status === "Reserved" &&
        !o.balanceSent &&
        total(o) > o.paid &&
        o.start >= now.today &&
        date(-early, o.start) <= now.today &&
        w.data.people.find((p) => p.id === o.c)?.email
      ) {
        await balanceEmail(c, w, o, { whole: true });
        o.balanceSent = now.today;
        dirty = true;
      }
  const list = w.data.orders.flatMap((o) =>
    due(w, o, now, setup).map((v) => [o, ...v]),
  );
  if (list.length) {
    const sent = new Set(
      (
        await c.query("select id from jobs where id=any($1::text[])", [
          list.map(([, , key]) => key),
        ])
      ).rows.map((v) => v.id),
    );
    for (const [o, kind, key, make] of list) {
      if (sent.has(key)) continue;
      const { email } = w.data.people.find((p) => p.id === o.c);
      if (emailKinds[kind].offer) {
        if (await offerProblem(c, w, email)) continue;
        if (kind === "review" && (await reviewed(c, w, email))) continue;
      }
      await send(c, w, kind, { o, key, ...make() });
      dirty = true;
    }
  }
  // Only links and dates were added, so an order someone has open can still be saved.
  if (dirty)
    await c.query("update spaces set data=$1 where id=$2", [w.data, w.id]);
}
// Asked for a review in the last year.
const reviewed = (c, w, email) =>
  one(
    c,
    "select 1 as hit from jobs where space=$1 and lower(recipient)=lower($2) and kind='review' and created>now()-interval '12 months' and state not in ('blocked','failed') limit 1",
    w.id,
    email,
  );

// A quote or agreement that went out by email and is still waiting: which reminder is due
// now ("after", "before" or "sign"), or "". agreements.mjs has SignuDoc send the document
// again, then writes to the customer.
export function followUp(w, o) {
  const a = o.agreement;
  if (
    !["sent", "viewed"].includes(a?.status) ||
    a.delivery !== "email" ||
    a.outdated ||
    (a.nudgeAt || 0) > Date.now() ||
    opening(w)
  )
    return "";
  const { today } = clock(w),
    done = a.nudged || [];
  if (a.kind === "quote") {
    const { on, timing } = emailSetup(w, "quote");
    if (!on || o.status !== "Draft" || !a.validUntil || today >= a.validUntil)
      return "";
    if (date(-timing.before, a.validUntil) <= today)
      return done.includes("before") ? "" : "before";
    return date(timing.after, a.sentAt) <= today && !done.length ? "after" : "";
  }
  const { on, timing } = emailSetup(w, "finish");
  return on &&
    o.status === "Reserved" &&
    o.start >= today &&
    a.sentAt < today &&
    date(-timing.days, o.start) <= today &&
    !done.includes("sign")
    ? "sign"
    : "";
}
export async function followUpEmail(c, w, o, which) {
  const a = o.agreement;
  a.nudged = [...(a.nudged || []), which];
  const key = [w.id, o.id, "nudge", a.round, which].join("/");
  if (which === "sign")
    await send(c, w, "finish", {
      o,
      key,
      values: { update: "Sign your rental agreement" },
      lines: [
        "Your rental agreement is not signed yet. We have just sent it to you again in a separate email, with a button to sign it.",
        owed(w, o),
      ],
    });
  else
    await send(c, w, "quote", {
      o,
      key,
      values: { quote_until: longDay(a.validUntil) },
      lines: ["Quote total: " + money(w, total(o))],
    });
}
