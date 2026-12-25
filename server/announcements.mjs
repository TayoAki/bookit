// Announcements: one email from a store to a group of the people who signed up for its
// offers. The owner writes it on the Emails page (newsGet, newsPost). The worker queues ten
// at a time and asks each time who may still get it (announce), so stopping it, someone
// unsubscribing and someone signing up all work while it is going out.
import { audit, hash, need, one, tx } from "./db.mjs";
import { valid } from "./commercial.mjs";
import { standing } from "./standing.mjs";
import { people } from "./contacts.mjs";
import { offerGate } from "./emails.mjs";
import { notifyOwners } from "./jobs.mjs";
import {
  clock,
  hoursOf,
  longDay,
  momentIn,
  opening,
  send,
  online,
  storeLink,
} from "./letters.mjs";
import { results, troubled } from "./results.mjs";
import { date, headingKey } from "../app/lib.js";
import { counted, customerValues } from "../app/figures.js";
import {
  audienceText,
  cleanEmail,
  couponText,
  emailSetup,
  emailText,
  plain,
  storeStop,
} from "../app/emails.js";
import { words } from "../app/words.js";
const WAITING = 10,
  DRAFTS = 50,
  WEEK = 7 * 86400000,
  uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  unlinked = "regexp_replace(body,'https?://[^[:space:]]+','[link]','g')";

// What an owner chose, built from known values only: items and categories the store has, or
// that the announcement had already (`had`). Leaving one out because it was renamed since
// would write to far more people than the owner chose.
function cleanAudience(raw, d, had) {
  const list = (v) => (Array.isArray(v) ? v.slice(0, 100) : []),
    months = raw?.months;
  if (raw?.who !== "customers") return { who: "joined" };
  const items = list(raw.items).filter(
      (id) => d.products.some((p) => p.id === id) || had?.items?.includes(id),
    ),
    categories = list(raw.categories).filter(
      (k) =>
        d.products.some((p) => p.category === k) ||
        had?.categories?.includes(k),
    );
  need(
    items.length + categories.length ||
      !(list(raw.items).length + list(raw.categories).length),
    "What you chose under Who booked is not in your store any more. Choose again.",
    409,
  );
  need(
    months == null || (Number.isInteger(months) && months >= 1 && months <= 60),
    "Months ago: choose a number from 1 to 60.",
    400,
  );
  return {
    who: "customers",
    items,
    categories,
    months: months ?? null,
  };
}
// Which addresses a choice covers, before asking who said yes: a function, or null for all.
function covers(w, a) {
  if (a.who !== "customers") return null;
  const d = w.data,
    { today } = clock(w),
    values = customerValues(d, today),
    before = new Date(today + "T12:00:00Z"),
    fit = new Set();
  let day = "";
  if (a.months) {
    before.setUTCMonth(before.getUTCMonth() - a.months);
    day = before.toISOString().slice(0, 10);
  }
  for (const v of values.values())
    if (v.last && (!day || (v.last < day && !v.next))) fit.add(v.key);
  if (a.items?.length || a.categories?.length) {
    const kinds = new Set(a.categories),
      items = new Set([
        ...(a.items || []),
        ...d.products.filter((p) => kinds.has(p.category)).map((p) => p.id),
      ]),
      rented = new Set();
    for (const o of d.orders)
      if (
        counted(o) &&
        o.start <= today &&
        o.lines.some((l) => items.has(l.id))
      )
        rented.add(values.get(o.c)?.key);
    for (const key of fit) if (!rented.has(key)) fit.delete(key);
  }
  return (email) => fit.has(email);
}
// The owner wrote a category another way: "chairs" is `to`, "Chairs", now on all the items that
// had it (app/api/route.js), which were the products `was` before. Announcements keep categories
// as text, so theirs change too, and each goes on finding exactly the people it found before.
export async function sameAudience(c, space, was, to) {
  const under = was.filter((p) => headingKey(p.category) === headingKey(to)),
    ways = [...new Set(under.map((p) => p.category))],
    { rows } = await c.query(
      "select id,audience from announcements where space=$1 and audience->'categories' ?| $2 for update",
      [space, ways],
    );
  for (const { id, audience } of rows) {
    const { items = [], categories } = audience,
      had = ways.filter((k) => categories.includes(k)),
      rest = categories.filter((k) => !ways.includes(k));
    await c.query(
      "update announcements set audience=$3 where space=$1 and id=$2",
      [
        space,
        id,
        had.length === ways.length
          ? { ...audience, categories: [...rest, to] }
          : // Two headings became one, and only one of them was chosen: its items stay chosen.
            {
              ...audience,
              categories: rest,
              items: [
                ...new Set([
                  ...items,
                  ...under
                    .filter((p) => had.includes(p.category))
                    .map((p) => p.id),
                ]),
              ],
            },
      ],
    );
  }
}
// Who gets an announcement that goes out at `at`, and how many are left out and why:
// {list: [{email, name, customer}], out: {unasked, unsubscribed, bounced, recent}}. `had` are
// those who have it already.
export async function audience(c, w, a, at = Date.now(), had = new Set()) {
  const fits = covers(w, a),
    all = (await people(c, w)).filter(
      (v) => !had.has(v.email) && (!fits || fits(v.email)),
    ),
    gate = await offerGate(
      c,
      w,
      all.map((v) => v.email),
      at,
    ),
    list = [],
    out = { unasked: 0, unsubscribed: 0, bounced: 0, recent: 0 };
  for (const v of all)
    if (v.status === "Unsubscribed") out.unsubscribed++;
    else if (!v.joined) out.unasked++;
    else if (v.status === "Bounces") out.bounced++;
    else if (gate.recent(v.email)) out.recent++;
    else list.push(v);
  return {
    list: list.sort((a, b) => (a.email < b.email ? -1 : 1)),
    out,
  };
}
// What Relay adds to the message: the coupon, and the button while the store is online.
export const newsParts = (w, { button, coupon }, today) => {
  const offer = couponText(w.data, coupon, today);
  return {
    lines: [offer && "Your code: " + coupon + " (" + offer + ")"],
    button: online(w) && {
      label:
        String(button || "").trim() ||
        `See our ${words(w.data.settings).things}`,
      url: storeLink(w),
    },
  };
};

// Why nothing goes out now, or "". A plan that ended holds announcements up: they stay as they
// are and go on by themselves within a week of their time, unless somebody stops them.
const holdUp = (w) => (valid(w) ? storeStop(w) : standing(w).title + ".");
const got = async (c, id) =>
  new Set(
    (
      await c.query(
        "select lower(recipient) as email from jobs where announcement=$1",
        [id],
      )
    ).rows.map((v) => v.email),
  );
// ---- The worker's part, inside the round of one store, whose row is locked.
export async function announce(c, w) {
  if (opening(w)) return;
  const a = await one(
    c,
    "select * from announcements where space=$1 and state in ('scheduled','sending') and due<=now() order by due,created limit 1 for update",
    w.id,
  );
  if (!a) return;
  const reason = holdUp(w);
  const end = async (state, note = "", tell = true) => {
    await c.query(
      "update announcements set state=$3,note=$4,ended=now() where space=$1 and id=$2",
      [w.id, a.id, state, note],
    );
    if (state !== "stopped") return;
    await takeBack(c, a.id, "The announcement was stopped.");
    if (tell)
      await notifyOwners(
        c,
        w,
        "An announcement was stopped",
        "“" +
          subjectOf(w, a) +
          "” is not going out any further. " +
          note +
          "\n\nOpen it in Relay under Emails, Announcements: " +
          process.env.RELAY_ORIGIN +
          "/#Emails",
      );
  };
  if (Date.now() - a.due > WEEK)
    return end("stopped", ("It could not go out for a week. " + reason).trim());
  if (reason) return;
  const { today } = clock(w);
  if (a.coupon && !couponText(w.data, a.coupon, today))
    return end("stopped", "The coupon " + a.coupon + " can no longer be used.");
  const seen = await one(
    c,
    `select count(*) filter(where sent is not null)::int as sent,count(*) filter(where state='bounced')::int as bounced,
       count(*) filter(where sent is null and state='queued' and tries<6)::int as waiting from jobs where announcement=$1`,
    a.id,
  );
  if (seen.bounced >= 5 && seen.bounced > seen.sent * 0.04)
    return end(
      "stopped",
      "Too many addresses did not work. Check your list before you send again.",
    );
  const had = await got(c, a.id),
    { list } = await audience(c, w, a.audience, Date.now(), had);
  if (!list.length) {
    if (seen.waiting) return;
    return had.size
      ? end("sent")
      : end("stopped", "Nobody in this group could get it any more.");
  }
  if (a.state === "scheduled")
    await c.query(
      "update announcements set state='sending',started=now() where space=$1 and id=$2",
      [w.id, a.id],
    );
  // The queue holds a few at a time: what is in it still leaves after someone presses Stop
  // or the store's hours end.
  const { n } = await one(
      c,
      "select count(*)::int as n from jobs where space=$1 and offer and sent is null and state='queued' and tries<6",
      w.id,
    ),
    known = new Map(w.data.people.map((p) => [p.id, p]));
  for (const v of list.slice(0, Math.max(0, WAITING - n)))
    await send(c, w, "news", {
      email: v.email,
      person: known.get(v.customer) || { name: v.name },
      // One for each address, however often the worker looks.
      key: [w.id, "news", a.id, hash(v.email)].join("/"),
      force: true,
      announcement: a.id,
      wording: { subject: a.subject, body: a.body },
      ...newsParts(w, a, today),
    });
}
// The letters of an announcement that wait in the queue do not go out. One that is on its
// way right now is left alone rather than waited for.
const takeBack = (c, id, why) =>
  c.query(
    `update jobs set state='blocked',detail=$2,body=${unlinked},html=null where id in(
       select id from jobs where announcement=$1 and sent is null and state='queued' for update skip locked)`,
    [id, why],
  );

// ---- The Announcements tab
const subjectOf = (w, a) =>
  plain((a.subject ? a : emailSetup(w, "news")).subject, {
    first_name: "(first name)",
    store_name: w.data.settings.name,
    store_email: w.data.settings.email,
  });
// One announcement as the page has it. `at`: how many people it would reach then.
async function shown(c, w, a, found) {
  const { [a.id]: figures } = (found || (await results(c, w))).news,
    out = {
      id: a.id,
      title: subjectOf(w, a),
      state: a.state,
      due: a.due,
      ended: a.ended,
      note: a.note,
      sent: 0,
      ...figures,
    };
  if (a.state === "sending") {
    const had = await got(c, a.id),
      { list } = await audience(c, w, a.audience, Date.now(), had);
    out.about = had.size + list.length;
  }
  // Why nothing is leaving now, for one that should be.
  if (["scheduled", "sending"].includes(a.state)) {
    out.stop = holdUp(w);
    out.opens = opening(w, Math.max(Date.now(), +new Date(a.due)));
  }
  return out;
}
async function whole(c, w, a, at) {
  const setup = emailSetup(w, "news");
  // A draft keeps the day chosen for it, also after it was changed back.
  at ||= Math.max(+new Date(a.due), Date.now());
  return {
    ...(await shown(c, w, a)),
    subject: a.subject || setup.subject,
    body: a.body || setup.body,
    written: written(w, a),
    rev: rev(a),
    text: emailText(a.body || setup.body, {
      first_name: "(first name)",
      store_name: w.data.settings.name,
      store_email: w.data.settings.email,
    }),
    button: a.button,
    online: online(w),
    coupon: a.coupon,
    audience: a.audience,
    group: audienceText(w.data, a.audience),
    ...(["draft", "scheduled"].includes(a.state)
      ? { count: await count(c, w, a.audience, at) }
      : {}),
  };
}
async function count(c, w, a, at) {
  const { list, out } = await audience(c, w, a, at);
  return { people: list.length, out };
}
// Names the message as it is now, so that nobody sends another than the one they see.
const rev = (a) =>
  hash(JSON.stringify([a.subject, a.body, a.button, a.coupon])).slice(0, 12);
// Whether the message says anything beyond what a new one starts with.
const written = (w, a) => {
  const said = a.body && emailText(a.body, {}).trim();
  return !!said && said !== emailText(emailSetup(w, "news").body, {}).trim();
};
const find = async (c, w, id, lock = "") => {
  const a =
    uuid.test(id) &&
    (await one(
      c,
      "select * from announcements where space=$1 and id=$2" + lock,
      w.id,
      id,
    ));
  need(a, "This announcement is not in Relay any more.", 404);
  return a;
};
export async function newsGet(c, w, q) {
  if (q.get("news") === "1") {
    const { rows } = await c.query(
        "select * from announcements where space=$1 order by created desc limit 200",
        [w.id],
      ),
      found = await results(c, w),
      list = [];
    for (const a of rows) list.push(await shown(c, w, a, found));
    return { list };
  }
  // What an owner can still stop once the plan is over (app/Going.jsx).
  if (q.get("news") === "going") {
    const { rows } = await c.query(
      "select * from announcements where space=$1 and state in ('scheduled','sending') order by state desc,due,created",
      [w.id],
    );
    if (!rows.length) return { list: [] };
    const found = await results(c, w),
      list = [],
      dayOf = (at) => longDay(clock(w, at).today);
    for (const a of rows)
      list.push({
        ...(await shown(c, w, a, found)),
        day: dayOf(+a.due),
        last: dayOf(+a.due + WEEK),
      });
    return { list };
  }
  const a = await find(c, w, q.get("news"));
  if (!q.has("problems")) return whole(c, w, a);
  return {
    list: (
      await c.query(
        `select id,recipient,state,case when state<>'queued' then detail end as detail,customer from jobs where space=$1 and announcement=$2
           and ${troubled} order by recipient limit 200`,
        [w.id, a.id],
      )
    ).rows,
  };
}
const text = (v, max) =>
  String(v ?? "")
    .replace(/[\p{Cc}]+/gu, " ")
    .trim()
    .slice(0, max);
// What to do about an announcement that is no longer in the state someone sees it in.
const passed = (a) =>
  a.state === "scheduled"
    ? "Change it back to a draft first."
    : a.state === "sending"
      ? "It is going out already. Stop it, then use it again."
      : "It is over. Use it again to write to more people.";
const draft = (a) => need(a.state === "draft", passed(a), 409);
// The time someone chose, where the store is.
function moment(w, b) {
  need(
    /^\d{4}-\d\d-\d\d$/.test(b.day) && date(0, b.day) === b.day,
    "Choose a day.",
    400,
  );
  const hour = Number(b.hour);
  need(
    Number.isInteger(hour) && hour >= 0 && hour <= 23,
    "Choose a time.",
    400,
  );
  return momentIn(w, b.day, hour);
}
async function room(c, w) {
  const { n } = await one(
    c,
    "select count(*)::int as n from announcements where space=$1 and state='draft'",
    w.id,
  );
  need(n < DRAFTS, "You have " + DRAFTS + " drafts. Delete some first.", 409);
}
const ops = {
  async newsSave(c, w, b, s) {
    if (!b.id) {
      // One that nobody has written in yet is as good as new.
      const spare = await one(
        c,
        "select * from announcements where space=$1 and state='draft' and subject is null order by created desc limit 1 for update",
        w.id,
      );
      if (spare) return spare;
      await room(c, w);
      return one(
        c,
        "insert into announcements(space,author) values($1,$2) returning *",
        w.id,
        s.email,
      );
    }
    const a = await find(c, w, b.id, " for update");
    draft(a);
    const { subject, body } = cleanEmail("news", b),
      coupon = text(b.coupon, 60);
    need(
      !coupon ||
        coupon === a.coupon ||
        couponText(w.data, coupon, clock(w).today),
      "That coupon cannot be used now. Choose another.",
      409,
    );
    return one(
      c,
      "update announcements set subject=$3,body=$4,button=$5,coupon=$6 where space=$1 and id=$2 returning *",
      w.id,
      a.id,
      JSON.stringify(subject),
      JSON.stringify(body),
      text(b.button, 30),
      coupon,
    );
  },
  async newsSet(c, w, b) {
    const a = await find(c, w, b.id, " for update");
    draft(a);
    return one(
      c,
      "update announcements set audience=$3,due=$4 where space=$1 and id=$2 returning *",
      w.id,
      a.id,
      cleanAudience(b.audience, w.data, a.audience),
      b.day ? moment(w, b) : null,
    );
  },
  async newsSend(c, w, b, s) {
    const a = await find(c, w, b.id, " for update"),
      due = b.day ? moment(w, b) : new Date();
    // Pressed twice, or pressed again because the answer never came.
    if (
      a.state === "sending" ||
      (a.state === "scheduled" && (!b.day || +a.due === +due))
    )
      return a;
    draft(a);
    need(
      !b.rev || b.rev === rev(a),
      "It was changed in another window. Check it, then send it.",
      409,
    );
    const stop = storeStop(w);
    need(!stop, stop, 409);
    need(written(w, a), "Write your message first.", 409);
    if (b.day) {
      const { from, to } = hoursOf(w),
        hour = Number(b.hour);
      need(
        hour >= from && hour < to,
        "Choose a time inside your sending hours.",
        400,
      );
      need(
        due - Date.now() >= 10 * 60000,
        "Choose a time at least 10 minutes from now.",
        400,
      );
      need(
        due - Date.now() <= 365 * 86400000,
        "Choose a day within the next year.",
        400,
      );
    }
    // It goes out when the sending hours begin, which can be the day after.
    const first = opening(w, +due) || due;
    need(
      !a.coupon || couponText(w.data, a.coupon, clock(w, +first).today),
      "That coupon ends before this goes out.",
      409,
    );
    if (b.audience) a.audience = cleanAudience(b.audience, w.data, a.audience);
    const { people: some } = await count(c, w, a.audience, +due);
    need(some, "Nobody in this group can get it.", 409);
    await audit(
      c,
      w.id,
      s.email,
      "Announcement to about " + some + ": " + subjectOf(w, a).slice(0, 100),
    );
    return one(
      c,
      "update announcements set state='scheduled',due=$3,audience=$4,note='' where space=$1 and id=$2 returning *",
      w.id,
      a.id,
      due,
      a.audience,
    );
  },
  async newsBack(c, w, b) {
    const a = await find(c, w, b.id, " for update");
    if (a.state === "draft") return a;
    need(a.state === "scheduled", passed(a), 409);
    return one(
      c,
      "update announcements set state='draft' where space=$1 and id=$2 returning *",
      w.id,
      a.id,
    );
  },
  async newsStop(c, w, b, s) {
    const a = await find(c, w, b.id, " for update");
    if (["sent", "stopped"].includes(a.state)) return a;
    need(a.state !== "draft", "It is a draft. Nothing is going out.", 409);
    await takeBack(c, a.id, "You stopped this announcement.");
    await audit(c, w.id, s.email, "Stopped an announcement");
    return one(
      c,
      "update announcements set state='stopped',ended=now(),note=$3 where space=$1 and id=$2 returning *",
      w.id,
      a.id,
      a.state === "scheduled" ? "Canceled before it went out." : "",
    );
  },
  async newsCopy(c, w, b, s) {
    const a = await find(c, w, b.id);
    await room(c, w);
    return one(
      c,
      `insert into announcements(space,author,subject,body,button,coupon,audience)
         select space,$3,subject,body,button,coupon,audience from announcements where space=$1 and id=$2 returning *`,
      w.id,
      a.id,
      s.email,
    );
  },
  async newsDelete(c, w, b) {
    const a = await find(c, w, b.id, " for update");
    draft(a);
    await c.query("delete from announcements where space=$1 and id=$2", [
      w.id,
      a.id,
    ]);
  },
};
export const newsOps = [...Object.keys(ops), "newsCount"];
// The store itself is read, not locked: bookings go on while someone writes.
export const newsPost = (b, staff) =>
  tx(async (c) => {
    const s = await staff(c, b.op === "newsCount" ? "desk" : "owner"),
      w = await one(c, "select * from spaces where id=$1", s.space);
    // What goes out in the store's name can be called off whatever became of the plan.
    need(
      valid(w) || ["newsStop", "newsBack"].includes(b.op),
      "Subscription expired. Open Business to restore access.",
      402,
    );
    // Who would get it then: those who had an offer this week may be free by that day.
    const at = b.day ? Math.max(Date.now(), +moment(w, b)) : 0;
    if (b.op === "newsCount")
      return Response.json({
        count: await count(
          c,
          w,
          cleanAudience(b.audience, w.data),
          at || Date.now(),
        ),
      });
    // The store before the announcement, in the worker's order, for those that write in its
    // history.
    if (["newsSend", "newsStop"].includes(b.op))
      await c.query("select from spaces where id=$1 for key share", [w.id]);
    const a = await ops[b.op](c, w, b, s);
    return Response.json(a ? await whole(c, w, a, at) : {});
  });
