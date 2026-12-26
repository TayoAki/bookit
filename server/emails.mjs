// When Relay writes to a store's customers by itself: the reminders around a booking and
// the offers after it. The worker calls remind() for every store about twice a minute, so
// each email has a fixed key and goes out once, inside the hours the store chose.
import { hash } from "./db.mjs";
import { cartJob, isAsked } from "./carts.mjs";
import { valid } from "./commercial.mjs";
import { holders, standings } from "./contacts.mjs";
import { balanceEmail, dueLine } from "./jobs.mjs";
import { saveStore } from "./lists.mjs";
import { textsDue } from "./texts.mjs";
import {
  afterPaying,
  canSign,
  cartLink,
  clock,
  eventDay,
  hoursOf,
  longDay,
  money,
  opening,
  owed,
  partDue,
  payButton,
  payLink,
  rebutton,
  send,
  takesCards,
  online,
  storeLink,
} from "./letters.mjs";
import {
  active,
  asks,
  billDays,
  clockText,
  date,
  firstDue,
  lineText,
  markedLate,
  rainCheck,
  returnable,
  spanText,
  total,
} from "../app/lib.js";
import { cardsOf } from "../app/cards.js";
import {
  couponText,
  emailKinds,
  emailSetup,
  offerStop,
  storeStop,
} from "../app/emails.js";
import { bookable } from "../app/cart.js";
import { counted } from "../app/figures.js";
import { limitView } from "../app/limit.js";
import { answerWords } from "../app/questions.js";
import { quoteState } from "../app/quotes.js";
import { words } from "../app/words.js";
const HOUR = 3600000,
  address = (v) =>
    String(v || "")
      .trim()
      .toLowerCase();

// Who of these addresses may get an offer from this store: `why(email, kind)` is the reason
// not to write to someone now, or "", `recent(email)` whether they got one in the week
// before `at`, when this one would go out, and `gave(email)` notes that one was just written.
// Beyond the rules of the store's country, nobody gets more than one offer a week (the
// Welcome email and the reminder of a cart were asked for and do not count), and some kinds
// need the person's own yes everywhere.
export async function offerGate(c, w, emails, at = Date.now()) {
  const list = [...new Set(emails.map(address))],
    rows = async (sql, ...more) => (await c.query(sql, [w.id, ...more])).rows,
    known = new Map(
      (
        await rows(
          "select email,consent,unsubscribed,bounced from contacts where space=$1 and email=any($2::text[])",
          list,
        )
      ).map((v) => [v.email, v]),
    ),
    recent = new Set(
      (
        await rows(
          `select distinct lower(recipient) as email from jobs where space=$1 and offer and kind not in ('welcome','cart')
             and created>$2::timestamptz-interval '7 days' and state not in ('blocked','failed','dropped')`,
          new Date(at),
        )
      ).map((v) => v.email),
    ),
    { today } = clock(w, at),
    dealt = standings(w.data, today),
    stop = valid(w) ? storeStop(w) : "The store's subscription has ended.";
  return {
    why(v, kind) {
      const email = address(v),
        person = known.get(email);
      return (
        stop ||
        offerStop(w, person, dealt.get(email), today) ||
        (emailKinds[kind]?.joined && !person?.consent
          ? "They have not signed up for offers."
          : recent.has(email)
            ? "They got an offer in the last 7 days."
            : "")
      );
    },
    recent: (email) => recent.has(address(email)),
    gave: (email) => recent.add(address(email)),
  };
}
// Why this address may not get an offer from this store now, or "" when it may.
export const offerProblem = async (c, w, email) =>
  (await offerGate(c, w, [email])).why(email);

// The first email to someone who joined the list, with the coupon the form promised. One
// per address, however often it is typed in.
export async function welcome(c, w, person) {
  const { today } = clock(w);
  if (!person || !valid(w) || offerStop(w, person, {}, today)) return;
  const code = w.emails?.signup?.coupon,
    offer = couponText(w.data, code, today);
  await send(c, w, "welcome", {
    email: person.email,
    person: { name: person.name },
    key: [w.id, "welcome", hash(person.email)].join("/"),
    lines: [offer && "Your code: " + code + " (" + offer + ")"],
    button: {
      label: `See our ${words(w.data.settings).things}`,
      url: storeLink(w),
    },
  });
}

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
    key = (...v) => [w.id, o.id, ...v].join("/"),
    add = (kind, id, make) => setup(kind).on && list.push([kind, id, make]),
    our = words(w.data.settings);
  const timing = (kind) => setup(kind).timing,
    pay = () => ({ lines: [owed(w, o, true)], button: payButton(w, o) });

  // A quote Relay emailed itself. One that went out through SignuDoc is in followUp().
  const q = o.quote;
  if (
    o.status === "Draft" &&
    q?.status === "sent" &&
    !q.outdated &&
    q.sentAt < today &&
    today < q.until &&
    // Nobody can accept one, or change it, once the store's trial or plan is over.
    valid(w)
  ) {
    const { after, before } = timing("quote"),
      which =
        date(-before, q.until) <= today
          ? "before"
          : date(after, q.sentAt) <= today && "after";
    if (which)
      add("quote", key("quoted", q.round, which), () => ({
        values: { quote_until: longDay(q.until) },
        lines: ["Quote total: " + money(w, q.total)],
        button: { label: "See and accept your quote", url: payLink(w, o) },
      }));
  }

  if (o.status === "Requested" && o.until && !o.paid) {
    const now = firstDue(w.data.settings, o) || total(o);
    if (
      takesCards(w) &&
      now >= 50 &&
      !o.checkout &&
      !o.authorization &&
      holdNearlyOver(w, o, timing("finish").hours)
    )
      add("finish", key("finish", "pay"), () => ({
        values: { update: "Pay to keep your booking" },
        lines: [
          `We are holding your ${our.items} until ` +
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
          now < total(o)
            ? partDue(w, now, total(o))
            : "Due now: " + money(w, now),
        ],
        button: { label: "Pay by card to keep it", url: payLink(w, o) },
      }));
  }

  if (o.status === "Reserved" && o.start === tomorrow) {
    const update = o.delivery ? "Delivery tomorrow" : "Pickup tomorrow";
    add("tomorrow", key(update, today), () => ({
      values: { update },
      lines: [
        o.timed && "Starts at " + clockText(o.fromTime),
        owed(w, o, true),
      ],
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
      values: { update: `Sign your ${our.booking} agreement` },
      lines: [`Your ${our.booking} agreement is not signed yet.`, owed(w, o)],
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
  // The store collects what it delivered, so only a pickup order can be late. A store whose
  // trial or plan is over cannot say that it came back.
  if (
    o.status === "Out" &&
    o.end < today &&
    !o.delivery &&
    !markedLate(o) &&
    valid(w)
  )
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
        button: online(w) && {
          label: "See open dates",
          url: storeLink(w),
        },
      }));
  }
  return list;
}

// ---- An email can wait for hours when Resend does not answer. So what it says of its booking
// is looked at again before it leaves: `o` is the booking as it is now.
const reminders = [
  "quote",
  "finish",
  "tomorrow",
  "ready",
  "back",
  "overdue",
  "review",
  "rain",
];
// The one reason below that leaves somebody without an email they should have had.
export const MISSED = "It could not go out on its day.";
// Whoever pays for a request right away gets one email, about the payment.
const PAID = "The booking was paid first.";
// Why an email that waited is not true any more, or "". A reminder is true as long as it would
// be written again. News of what happened, such as a payment, stays news. `m.newer` says that
// another one of its kind was written about the booking since or, for the one about a request,
// one that confirms it, thanks for a payment or has a link of the store's to pay.
export function stale(m, w, o) {
  if (!o) return "The booking is gone.";
  const { kind } = m,
    now = clock(w),
    [, , what, round] = m.id.split("/"),
    a = o.agreement,
    // Not one the store asked for.
    own = reminders.includes(kind) || what === "balance",
    says = (v) => !!v && m.body.includes(v),
    still = {
      asked: () => o.status === "Draft" && !o.declined,
      quoted: () => o.status === "Draft" && quoteState(o, now.today) === "open",
      requested: () => ["Requested", "Reserved"].includes(o.status),
      reserved: () => true,
      balance: () =>
        (own
          ? o.status === "Reserved" && o.start >= now.today && asks(o)
          : total(o) > o.paid) &&
        (says("Balance due: ") || says(dueLine(w, o))),
      // The second link in the email about an accepted quote works until all is paid.
      link: () =>
        says(o.checkout?.url) ||
        (says("/balance?store=") &&
          asks(o) &&
          says(money(w, firstDue(w.data.settings, o)))),
      hold: () =>
        active(o) && o.holdAsked && !o.held && says(money(w, o.deposit)),
      out: () => o.status === "Out" || !returnable(o),
      extended: () => o.status === "Out",
      missing: () => true,
      canceled: () => o.status === "Canceled",
      lapsed: () => o.status === "Canceled",
    }[kind],
    // SignuDoc sent the document again (followUpEmail).
    open = () =>
      ["sent", "viewed"].includes(a?.status) &&
      !a.outdated &&
      String(a.round) === round &&
      (a.kind === "quote"
        ? o.status === "Draft" && now.today < a.validUntil
        : o.status === "Reserved" && o.start >= now.today);
  if (!still && !own) return "";
  if (still && m.newer)
    return kind === "requested" && o.paid
      ? PAID
      : "A newer email took its place.";
  if (o.status === "Canceled" && !["canceled", "lapsed", "rain"].includes(kind))
    return "The booking was canceled first.";
  if (still && !says(spanText(o))) return "The dates changed first.";
  if (
    still
      ? still()
      : what === "nudge"
        ? open()
        : due(w, o, now, (kind) => emailSetup(w, kind)).some(
            ([, key]) => key === m.id,
          )
  )
    return "";
  return own && clock(w, +m.created).today !== now.today
    ? MISSED
    : "The booking changed first.";
}
// The email about a request waits while the customer is on the card page: until when, or
// nothing when it can go.
export function waits(m, o) {
  if (m.kind !== "requested" || !o?.checkout?.until || o.checkout.hold) return;
  const { id, until } = o.checkout,
    at = afterPaying(o, until + 60000),
    now = Date.now();
  if (at > now) return at;
  // Somebody's try to pay with Square may have no answer yet, and this email asks to pay.
  if (cardsOf(id) === "square" && now < until + 2 * 3600000) return now + 60000;
}
// What waits to ask for a payment that has now come needs to go to nobody. Returns whether the
// email about the request was among it.
export async function paidFirst(c, w, o) {
  const { rows } = await c.query(
    `update jobs set state='dropped',detail=$3,body=regexp_replace(body,'https?://[^[:space:]]+','[link]','g'),html=null where id in(
       select id from jobs where space=$1 and booking=$2 and sent is null and state='queued'
         and (kind='requested' or kind='link' and tries=0 and due>now()) for update skip locked) returning kind`,
    [w.id, o.id, PAID],
  );
  return rows.some((v) => v.kind === "requested");
}
// Its text and page with the total and what is left to pay as of now.
export function fresh(m, w, o) {
  // Of a refund that may be a gift only the store says anything, so that line goes.
  const left = (whole) =>
      o.status === "Canceled" || total(o) <= o.paid
        ? "Nothing is left to pay."
        : owed(w, o, whole),
    line = (said, before = "", after = "") =>
      said ? before + said + after : before && after,
    [first] = dueLine(w, o).split(". "),
    now = (v) =>
      v
        ?.replace(
          /(<br>|\n)?(?:Left to pay: [A-Z]{3} \d+\.\d\d(, due before [^\n<]*)?|Nothing is left to pay\.)(<br>|\n)?/g,
          (_, before, when = "", after) => {
            const said = left(true);
            return line(
              said.startsWith("Left") ? said + when : said,
              before,
              after,
            );
          },
        )
        .replace(
          /(<br>|\n)?(Booking deposit due now: [A-Z]{3} \d+\.\d\d of [^\n<]*)(<br>|\n)?/g,
          (all, before, was, after) =>
            was.startsWith(first + ". ") ? all : line(left(), before, after),
        )
        .replace(/Balance due: [A-Z]{3} \d+\.\d\d( \([^)<]*\))?/g, (was) =>
          m.kind === "balance" ? dueLine(w, o, true) : was,
        )
        .replace(
          /Total( now)?: [A-Z]{3} \d+\.\d\d/g,
          (_, now = "") => "Total" + now + ": " + money(w, total(o)),
        )
        .replace(
          /Already paid: [A-Z]{3} \d+\.\d\d/g,
          "Already paid: " + money(w, o.paid),
        );
  return rebutton(w, o, { body: now(m.body), html: now(m.html) });
}

// ---- Book again: last year's bookings whose day comes around in `weeks` weeks. The same
// weekday 52 weeks later matters more to a Saturday party than the date does.
const YEAR = 364,
  plainWords = (v) =>
    " " +
    String(v || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .join(" ") +
    " ";
// Whether an order speaks of an event that does not come back every year. Whole words only,
// so that "memorial service" leaves a Memorial Day party alone.
export function mentions(o, skip) {
  const words = String(skip || "")
    .split(",")
    .map(plainWords)
    .filter((v) => v.trim());
  if (!words.length) return false;
  const said = [
    o.tags,
    o.note,
    ...answerWords(o),
    ...(o.fields || []).map((f) => f.value),
  ].map(plainWords);
  return words.some((word) => said.some((v) => v.includes(word)));
}
function again(w, { today }, { on, timing, skip }, known) {
  if (!on || !online(w)) return [];
  // Two weeks to write in: someone who may not get an offer this week has another chance,
  // and switching this on does not write to everyone of last year at once.
  const ahead = YEAR - 7 * timing.weeks,
    from = date(-ahead - 14, today),
    to = date(-ahead, today),
    list = w.data.orders.filter(
      (o) =>
        o.start >= from &&
        o.start <= to &&
        ["Returned", "Archived"].includes(o.status) &&
        known.email(o) &&
        total(o) > 0 &&
        billDays(o) <= 14 &&
        !mentions(o, skip),
    );
  if (!list.length) return [];
  const lately = date(-60, today),
    year = date(-365, today);
  return list
    .filter((o) => {
      const theirs = known.orders(known.email(o));
      return (
        // They know where to find the store: a booking ahead, or one made not long ago,
        // canceled ones too. What was only asked for may be somebody else's doing.
        !theirs.some(
          (v) =>
            !isAsked(v) &&
            ((v.start >= today && (v.status === "Draft" || active(v))) ||
              (v.created || "") >= lately),
        ) &&
        // A regular needs no reminder.
        theirs.filter((v) => counted(v) && v.start > year && v.start <= today)
          .length <= 6
      );
    })
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((o) => [
      o,
      "again",
      [w.id, o.id, "again"].join("/"),
      () => bookAgain(w, o, known),
    ]);
}
// The email itself, or null while the store could not take the booking.
function bookAgain(w, o, known) {
  const cart = {
      ...o,
      start: date(YEAR, o.start),
      end: date(YEAR, o.end),
      lines: o.lines,
    },
    { lines, problem } = bookable(
      known.data(),
      cart,
      known.view(),
      clock(w).now,
    );
  if (problem || !lines.length) return null;
  const whole =
    lines.length === o.lines.length &&
    lines.every((l, i) => l.qty === o.lines[i].qty);
  return {
    values: {
      last_event: eventDay(o.start),
      next_event: eventDay(cart.start),
      items: lines.map(lineText).join(", "),
    },
    details: [
      whole ? "What you had last year" : "From last year, still free",
      ...lines.map(lineText),
    ].join("\n"),
    button: {
      label: "Book it again",
      url: cartLink(w, { ...cart, lines }, "again"),
    },
    after: `Prices may have changed. You can change the date and the ${words(w.data.settings).items} before you book.`,
  };
}

// ---- Unfinished booking: carts whose owner ticked the box at checkout. Each is written
// about once or not at all, and deleted here either way. An address with several hears of
// the newest one that is due.
async function unfinished(c, w, { on, timing }, known) {
  if (!on || !valid(w) || storeStop(w)) return;
  const due = "space=$1 and changed<now()-$2*interval '1 hour'",
    carts = (
      await c.query(
        `delete from carts where space=$1 and id in(select id from carts where ${due} and email in(
           select email from carts where ${due} group by email order by min(changed) limit 10) for update skip locked)
         returning *`,
        [w.id, timing.hours],
      )
    ).rows.sort((a, b) => b.changed - a.changed);
  if (!carts.length) return;
  const emails = carts.map((v) => v.email),
    had = await sentTo(c, w, "cart", "30 days", emails);
  for (const { id, email, cart, created } of carts) {
    // An order's day is the store's (route.js), so the cart's has to be too.
    const day = clock(w, Date.parse(created)).today;
    if (
      had.has(email) ||
      // Booked with this very cart, and the last save of the page came after that.
      w.data.orders.some((o) => o.cartId === id) ||
      known.orders(email).some((o) => !isAsked(o) && (o.created || "") >= day)
    )
      continue;
    const { lines, problem } = bookable(
      known.data(),
      cart,
      known.view(),
      clock(w).now,
    );
    if (problem || !lines.length || !online(w)) continue;
    // Whoever unsubscribed, or cannot be reached, gets nothing: the tick was for one email,
    // and it does not take that back.
    const row = (
      await c.query(
        "select unsubscribed,bounced from contacts where space=$1 and email=$2",
        [w.id, email],
      )
    ).rows[0];
    if (row?.unsubscribed || row?.bounced) continue;
    const person = known.person(email);
    had.add(email);
    await send(c, w, "cart", {
      email,
      person: person || {},
      key: cartJob(w, id),
      values: {
        event_day: eventDay(cart.start),
        items: lines.map(lineText).join(", "),
      },
      details: ["Your cart", spanText(cart), ...lines.map(lineText)].join("\n"),
      button: {
        label:
          w.data.settings.quotes === "Instead"
            ? "Go back to your cart"
            : "Finish your booking",
        url: cartLink(w, { ...cart, lines }, "cart"),
      },
    });
  }
}

// Which of these addresses got an email of one kind within `time`.
const sentTo = async (c, w, kind, time, emails) =>
  new Set(
    (
      await c.query(
        `select distinct lower(recipient) as email from jobs where space=$1 and kind=$2 and lower(recipient)=any($3::text[])
           and created>now()-$4::interval and state not in ('blocked','failed','dropped')`,
        [w.id, kind, emails.map(address), time],
      )
    ).rows.map((v) => v.email),
  );
// What the emails below look up about a store. Each is made once, and only when something
// asks for it: a store can have thousands of orders, and the worker looks twice a minute.
function lookups(w) {
  const once = (make) => {
      let v;
      return () => (v ??= { is: make() }).is;
    },
    people = new Map(w.data.people.map((p) => [p.id, p])),
    email = (o) => address(people.get(o.c)?.email),
    byEmail = once(() => {
      const all = new Map();
      for (const o of w.data.orders) {
        const k = email(o);
        if (k) all.has(k) ? all.get(k).push(o) : all.set(k, [o]);
      }
      return all;
    }),
    named = once(() => holders(w.data));
  return {
    email,
    orders: (v) => byEmail().get(address(v)) || [],
    // Nobody, where a stranger may have typed the address.
    person: (v) => {
      const known = named().get(address(v));
      return known?.sure ? known.person : null;
    },
    view: once(() => limitView(w.data, { today: clock(w).today })),
    // Only bookings under way or ahead can be in the way of a new one.
    data: once(() => ({ ...w.data, orders: w.data.orders.filter(active) })),
  };
}

// Offers that go to one address at most once in a while, whichever booking they are about.
const SELDOM = { review: "12 months", again: "300 days" };
export async function remind(c, w) {
  const now = clock(w);
  // Texts have hours of their own.
  let dirty = await textsDue(c, w, now);
  if (!opening(w)) dirty = (await emailsDue(c, w, now)) || dirty;
  // Only links and dates were added, so an order someone has open can still be saved.
  if (dirty) await saveStore(c, w);
}
// Returns whether an order was changed.
async function emailsDue(c, w, now) {
  const setups = {},
    setup = (kind) => (setups[kind] ??= emailSetup(w, kind)),
    known = lookups(w);
  let dirty = false;
  // The balance falls due a set number of days before the rental (Settings). The order
  // remembers it, because the store can also send it by hand. The day somebody books, the
  // emails about that say what is left to pay.
  const early = w.data.settings.balanceDays;
  if (early != null && setup("balance").on)
    for (const o of w.data.orders)
      if (
        o.status === "Reserved" &&
        !o.balanceSent &&
        o.created !== now.today &&
        o.start >= now.today &&
        asks(o) &&
        date(-early, o.start) <= now.today &&
        known.email(o)
      ) {
        await balanceEmail(c, w, o, { whole: true });
        o.balanceSent = now.today;
        dirty = true;
      }
  let list = [
    ...w.data.orders.flatMap((o) =>
      known.email(o) ? due(w, o, now, setup).map((v) => [o, ...v]) : [],
    ),
    ...again(w, now, setup("again"), known),
  ];
  if (list.length) {
    const sent = new Set(
      (
        await c.query("select id from jobs where id=any($1::text[])", [
          list.map(([, , key]) => key),
        ])
      ).rows.map((v) => v.id),
    );
    list = list.filter(([, , key]) => !sent.has(key));
  }
  if (list.length) {
    const offers = list.filter(([, kind]) => emailKinds[kind].offer),
      emails = offers.map(([o]) => known.email(o)),
      gate = offers.length && (await offerGate(c, w, emails)),
      had = {};
    for (const kind of Object.keys(SELDOM))
      if (offers.some(([, k]) => k === kind))
        had[kind] = await sentTo(c, w, kind, SELDOM[kind], emails);
    for (const [o, kind, key, make] of list) {
      const email = known.email(o),
        offer = emailKinds[kind].offer;
      if (offer && (gate.why(email, kind) || had[kind]?.has(email))) continue;
      const links = o.payKeys?.at(-1),
        written = make();
      if (!written) continue;
      if (await send(c, w, kind, { o, key, ...written })) {
        if (offer) gate.gave(email);
        had[kind]?.add(email);
      }
      // Saving a store with thousands of orders takes a while: only when a payment link was
      // added to one.
      if (o.payKeys?.at(-1) !== links) dirty = true;
    }
  }
  await unfinished(c, w, setup("cart"), known);
  return dirty;
}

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
  const a = o.agreement,
    our = words(w.data.settings);
  a.nudged = [...(a.nudged || []), which];
  const key = [w.id, o.id, "nudge", a.round, which].join("/");
  if (which === "sign")
    await send(c, w, "finish", {
      o,
      key,
      values: { update: `Sign your ${our.booking} agreement` },
      lines: [
        `Your ${our.booking} agreement is not signed yet. We have just sent it to you again in a separate email, with a button to sign it.`,
        owed(w, o),
      ],
    });
  else
    await send(c, w, "quote", {
      o,
      key,
      values: { quote_until: longDay(a.validUntil) },
      lines: [
        "We have just sent it to you again in a separate email, with a button to accept it.",
        "Quote total: " + money(w, total(o)),
      ],
    });
}
