// What Overview and Orders say at a glance: the rows of "Needs attention", the four figures on
// both pages, the greeting, today's stops and "To do today". What an order is called and what
// its button opens comes from states.js. Every day here is a day of the store.
import {
  asks,
  clockText,
  firstDue,
  isLate,
  lapse,
  notHanded,
  returnable,
  stillLines,
  total,
} from "./lib.js";
import { byId } from "./find.js";
import { counted } from "./figures.js";
import { shortages } from "./ops.js";
import { quoteText, waiting } from "./quotes.js";
import { failedRefunds, stuckHold, toLook } from "./refunds.js";
import { shortLine } from "./sums.js";
import {
  clockOf,
  datesOf,
  dayOf,
  dueFrom,
  fulfillment,
  near,
  nextAction,
  orderAt,
  partly,
  payment,
  rightsOf,
  say,
  stampAt,
  undecided,
} from "./states.js";
import { crewOf, crewsOf, dayStops } from "./stops.js";
import { requests } from "./waits.js";
import { words } from "./words.js";

const nameOf = (d, o) => byId(d.people).get(o.c)?.name || "",
  // A date and an amount do not break in two at the end of a line.
  whole = (v) => v.replace(/ /g, "\u00a0"),
  line = (...parts) => parts.filter(Boolean).join(" · "),
  // "4 PM", and "4:30 PM".
  hour = (time) => clockText(time).replace(":00 ", " "),
  newest = (day) => (a, b) => day(b).localeCompare(day(a)) || b.id - a.id;
// Who does a leg of an order, or "".
const crewName = (d, o, leg) =>
  (o.delivery &&
    crewsOf(d.settings).find((c) => c.id === crewOf(d.settings, o, leg))
      ?.name) ||
  "";
// What stands below the name in the table of orders: "2 items · Pickup", "1 item · Blue van".
export function under(d, o, at = Date.now()) {
  const our = words(d.settings),
    { today } = clockOf(d, at),
    leg = o.status === "Out" || o.status === "Returned" ? "back" : "out",
    draft = o.status === "Draft" && (quoteText(o, today) ? "Quote" : "Draft");
  return line(
    our.count(o.lines.length, "thing"),
    draft || (o.delivery ? crewName(d, o, leg) || "Delivery" : "Pickup"),
  );
}

// ---- Needs attention
// `short` is what shortages() says. It goes through all bookings, so a page that has it already
// passes it on.
const shorts = new WeakMap();
function shortOf(d, at) {
  const { now, today } = clockOf(d, at),
    kept = shorts.get(d);
  if (kept?.now === now) return kept.list;
  const list = shortages({ ...d, now, today });
  shorts.set(d, { now, list });
  return list;
}
// The rows, the most urgent first:
//   {key, kind, icon, title, line, pill: {text, kind}, urgent, words, open, o}
// `icon` is a name of lucide-react, `words` stand on the button and `open` is where it leads,
// {tab} or the order as in states.js.
export function attention(
  d,
  at = Date.now(),
  rights = rightsOf(d),
  { short, trouble = d.workspace?.connections?.trouble || [] } = {},
) {
  if (!rights.kind || rights.kind === "Crew") return [];
  const our = words(d.settings),
    { now, today } = clockOf(d, at),
    { may, owner, money } = rights,
    act = may("status"),
    rows = [],
    amount = (cents) => whole(say(d, cents)),
    dates = (o) => whole(datesOf(o, today, "–")),
    day = (v) => whole(near(v, today)),
    // `button` is for whoever can do it. Everybody else can look.
    row = (kind, icon, o, title, text, pill, button, place) =>
      rows.push({
        key: kind + "-" + o.id,
        kind,
        icon,
        title: `#${o.id} · ${title}`,
        line: text,
        pill: { text: pill[0], kind: pill[1] },
        urgent: pill[1] === "bad",
        words: act ? button || "Open order" : "View",
        open: orderAt(o, act && button ? place : ""),
        o,
      }),
    page = (kind, icon, title, text, tab) =>
      rows.push({
        key: kind + "-" + title,
        kind,
        icon,
        title,
        line: text,
        pill: { text: "Urgent", kind: "bad" },
        urgent: true,
        words: "Open " + tab,
        open: { tab },
      });

  for (const n of trouble)
    page(
      "connection",
      n === "Card payments" ? "CreditCard" : "Cable",
      n +
        (["Texts", "Card payments"].includes(n) ? " need" : " needs") +
        " attention",
      "Connections says what is wrong and what to do",
      "Connections",
    );
  if (d.workspace.priceless)
    page(
      "price",
      "Truck",
      `${our.People} get no delivery price`,
      d.workspace.priceless,
      "Settings",
    );

  // One look at every order. What there is of each kind is sorted below.
  const all = {
    refund: [],
    look: [],
    deposit: [],
    late: [],
    accepted: [],
    quote: [],
    count: [],
    unmarked: [],
    balance: [],
  };
  for (const o of d.orders) {
    const { status } = o;
    if (o.undone || o.payments?.some((p) => p.note === "Refund failed")) {
      const left = failedRefunds(o).filter((v) => v.left);
      if (left.length) all.refund.push({ o, left });
      if (toLook(o).length) all.look.push(o);
      if (stuckHold(o)) all.deposit.push(o);
    }
    if (status === "Draft") {
      if (o.start < today) continue;
      if (quoteText(o, today) === "Quote accepted, not reserved")
        all.accepted.push(o);
      else if (waiting(o, today)) all.quote.push(o);
      continue;
    }
    if (isLate(o, now)) all.late.push(o);
    if (undecided(o)) all.count.push(o);
    // Whether anything is owed for it is known once somebody says whether it went out.
    if (notHanded(o, now)) all.unmarked.push(o);
    else if (
      money &&
      ["Reserved", "Out", "Returned"].includes(status) &&
      (status !== "Reserved" || today >= dueFrom(d, o)) &&
      o.paid < total(o) &&
      asks(o)
    )
      all.balance.push(o);
  }

  // Somebody waits for their money. One row for an order, also when two refunds failed.
  const failedOn = (v) =>
    v.left
      .map((x) => x.date)
      .sort()
      .at(-1);
  for (const v of all.refund.sort(
    (a, b) => failedOn(b).localeCompare(failedOn(a)) || b.o.id - a.o.id,
  )) {
    const add = (k) => v.left.reduce((n, x) => n + x[k], 0),
      how = v.left.some((x) => x.unsure) ? "may have failed" : "failed",
      on = "on " + whole(dayOf(failedOn(v), today)),
      // A part of it went back since.
      part = add("left") < add("amount") - add("way");
    row(
      "refund",
      "TriangleAlert",
      v.o,
      "Refund needs review",
      line(
        nameOf(d, v.o),
        !money
          ? `card refund ${how} ${on}`
          : part
            ? `${amount(add("left"))} left to give back, a card refund ${how} ${on}`
            : `${amount(add("left"))} card refund ${how} ${on}`,
      ),
      ["Urgent", "bad"],
      may("noRefund") && "Review refund",
      "refund",
    );
  }
  // Square does not let Relay look any more, so only the store can.
  for (const o of all.look.sort(newest((o) => toLook(o).at(-1).date))) {
    const v = toLook(o).at(-1),
      on = whole(dayOf(v.date, today)),
      cents = (n) => (money ? amount(n) + " " : "");
    row(
      "look",
      "TriangleAlert",
      o,
      "Card payment needs a look",
      line(
        nameOf(d, o),
        v.about === "refund"
          ? `${cents(v.amount)}refund may have failed on ${on}`
          : v.took != null
            ? `${cents(v.took)}card payment on ${on} is not on the order`
            : v.about === "hold"
              ? `${cents(v.amount)}deposit was released on ${on} and may still be held`
              : v.hold
                ? `${cents(v.amount)}deposit may be on hold since ${on}`
                : `${cents(v.amount)}card payment on ${on} may have gone through`,
      ),
      ["Urgent", "bad"],
      may("looked") && "Review payment",
      "refund",
    );
  }
  for (const o of all.deposit.sort(newest((o) => stuckHold(o).date))) {
    const v = stuckHold(o);
    row(
      "deposit",
      "ShieldAlert",
      o,
      "Deposit needs review",
      line(
        nameOf(d, o),
        `${money ? amount(o.deposit) + " deposit" : "deposit"} ${v.unsure ? "may not have been" : "was not"} ` +
          `${v.op === "release" ? "released" : "kept"} on ${whole(dayOf(v.date, today))}`,
      ),
      ["Urgent", "bad"],
      owner && "Review deposit",
      "deposit",
    );
  }
  for (const o of all.late.sort(newest((o) => o.end + (o.toTime || ""))))
    row(
      "late",
      "Clock",
      o,
      "Late return",
      line(
        nameOf(d, o),
        "Due " + day(o.end) + (o.timed ? ", " + whole(hour(o.toTime)) : ""),
        partly(o) &&
          stillLines(o).reduce((n, l) => n + l.qty, 0) + "\u00a0still out",
      ),
      ["Overdue", "bad"],
    );
  // They think they have a booking, and nothing is held for them.
  for (const o of all.accepted)
    row(
      "accepted",
      "FileCheck",
      o,
      "Quote accepted",
      line(nameOf(d, o), dates(o), "not reserved yet"),
      ["Not reserved", "bad"],
      "Open quote",
      "quote",
    );
  // What nobody will be able to hand over.
  const lack = new Map();
  for (const v of short || shortOf(d, at))
    lack.set(v.o, [...(lack.get(v.o) || []), v]);
  for (const [o, list] of lack)
    if (!notHanded(o, now))
      row(
        "short",
        "PackageX",
        o,
        "Short of stock",
        line(
          nameOf(d, o),
          dates(o),
          list[0].line &&
            `needs ${shortLine(list[0].line)}, ${list[0].have} left` +
              (list.length > 1 ? `, and ${list.length - 1} more` : ""),
        ),
        ["Short", "bad"],
      );
  // Each keeps its items from others, and one that nobody paid runs out.
  for (const o of requests(d, at).store) {
    const ends = lapse(o),
      [last, time] = ends < Infinity ? stampAt(d, ends).split("T") : [],
      soon = last === today,
      first = money && !o.paid ? firstDue(d.settings, o) : 0;
    row(
      "request",
      "Sheet",
      o,
      "Booking request",
      line(
        nameOf(d, o),
        dates(o),
        money && o.paid
          ? "paid " + amount(o.paid)
          : first > 0 &&
              amount(first) + (first < total(o) ? " deposit due" : " due"),
        soon
          ? whole("runs out " + hour(time))
          : last && last === clockOf(d, at + 86400000).today
            ? whole("runs out tomorrow")
            : "",
      ),
      soon ? ["Ends today", "bad"] : ["Requested", "warn"],
      !o.awaiting && !o.checkout && "Review request",
      "confirm",
    );
  }
  for (const o of all.quote.sort((a, b) => a.asked.localeCompare(b.asked)))
    row(
      "quote",
      "Sheet",
      o,
      "Quote request",
      line(nameOf(d, o), dates(o)),
      ["Requested", "warn"],
      "Open quote",
      "quote",
    );
  for (const o of all.count.sort(newest((o) => o.counted || o.end))) {
    const gone = o.missing.filter((l) => l.amount == null),
      crew = crewName(d, o, "back"),
      next = nextAction(d, o, at, rights);
    row(
      "count",
      "Box",
      o,
      "Count needs a decision",
      line(
        (gone.length > 2
          ? our.count(
              gone.reduce((n, l) => n + l.qty, 0),
              "thing",
            )
          : gone.map(shortLine).join(", ")) + " missing or broken",
        crew ? crew + " collected" : nameOf(d, o),
      ),
      ["Review", "warn"],
      next.open.at === "count" && next.words,
      "count",
    );
  }
  // What nobody marked, the latest first.
  for (const o of all.unmarked.sort(newest((o) => o.start)))
    row(
      "unmarked",
      "PackageOpen",
      o,
      "Hand-over not marked",
      line(
        nameOf(d, o),
        (o.delivery ? "Delivery was " : "Pickup was ") + day(o.start),
      ),
      ["Not marked", "warn"],
    );
  for (const o of all.balance.sort(newest((o) => dueFrom(d, o)))) {
    const from = dueFrom(d, o);
    row(
      "balance",
      "DollarSign",
      o,
      "Balance due",
      line(
        nameOf(d, o),
        `${amount(total(o) - o.paid)} due ${from < today ? "since " : ""}${day(from)}`,
      ),
      ["Unpaid", "warn"],
      may("payment") && !o.awaiting && !o.checkout && "Open balance",
      "payment",
    );
  }
  for (const { order, expires } of d.expiring || []) {
    const o = d.orders.find((o) => o.id === order);
    if (o)
      row(
        "certificate",
        "FileClock",
        o,
        "Certificate runs out",
        line(
          nameOf(d, o),
          `${whole(dayOf(expires, today))}, before the ${our.booking} ends`,
        ),
        ["Add a new one", "warn"],
        "Open order",
        "files",
      );
  }
  return rows;
}
export const urgent = (rows) => rows.filter((r) => r.urgent).length;

// ---- The figures
// What went out and comes back on this day of the store.
export const past = ["Returned", "Archived"],
  goesOut = (o, today) =>
    o.start === today && ["Reserved", "Out", ...past].includes(o.status),
  comesIn = (o, { now, today }) =>
    returnable(o) &&
    // Also what goes out and comes back on one day, before it is out.
    ((o.end === today &&
      (goesOut(o, today) || ["Out", ...past].includes(o.status))) ||
      isLate(o, now));
// What is owed on firm bookings: {cents, orders}. What went back and nobody asks for again is
// not owed.
export function outstanding(d) {
  let cents = 0,
    orders = 0;
  for (const o of d.orders) {
    if (!counted(o)) continue;
    const left = total(o) - o.paid;
    if (left > 0 && asks(o)) {
      cents += left;
      orders++;
    }
  }
  return { cents, orders };
}
// The four figures on Overview: [{key, label, value, line, alert, open}]. `alert` is for one
// that is colored, and `open` is the page with what it counts. `rows` are those of attention().
export function figures(
  d,
  at = Date.now(),
  rights = rightsOf(d),
  rows = attention(d, at, rights),
) {
  const our = words(d.settings),
    s = d.settings,
    clock = clockOf(d, at),
    { today, now } = clock,
    out = d.orders.filter((o) => goesOut(o, today)),
    away = out.filter((o) => o.delivery),
    // Where nothing is delivered, what is picked up stands in its place.
    brings = s.delivery || s.deliveryOnly || away.length > 0,
    first = brings ? away : out,
    picked = out.length - first.length,
    back = d.orders.filter((o) => comesIn(o, clock)),
    late = back.filter((o) => isLate(o, now)).length,
    done = (list, status) => list.filter((o) => status.includes(o.status)),
    of = (list, status) =>
      `${done(list, status).length} of ${list.length} completed`,
    hot = urgent(rows),
    owed = rights.money && outstanding(d),
    with_ = d.orders.filter((o) => o.status === "Out").length;
  return [
    {
      key: "attention",
      label: "Needs attention",
      value: String(rows.length),
      line: hot
        ? hot + " urgent"
        : rows.length
          ? "Nothing urgent"
          : "Nothing is waiting",
      alert: rows.length > 0,
      // The card on the same page has every row. In the list of orders one with two of them
      // stands once, and what is about no order does not stand at all.
      open: { card: "attention" },
    },
    {
      key: "out",
      label: brings ? "Deliveries today" : "Pickups today",
      value: String(first.length),
      line: line(
        first.length > 0 && of(first, ["Out", ...past]),
        picked > 0 && picked + (picked === 1 ? " pickup" : " pickups"),
        !out.length && "Nothing goes out",
      ),
      alert: false,
      open: brings ? { tab: "Delivery run" } : { tab: "Orders", view: "out" },
    },
    {
      key: "back",
      label: s.deliveryOnly ? "Collections today" : "Returns today",
      value: String(back.length),
      // The number has what is back already, Reports only what is still to come.
      line: late
        ? line(
            late + " past due",
            done(back, past).length > 0 &&
              done(back, past).length + " completed",
          )
        : back.length
          ? of(back, past)
          : "Nothing comes back",
      alert: late > 0,
      open: { tab: "Orders", view: "back" },
    },
    owed
      ? {
          key: "owed",
          label: "Outstanding balance",
          value: say(d, owed.cents),
          line: owed.orders
            ? `Across ${owed.orders} ${owed.orders === 1 ? "booking" : "bookings"}`
            : "Everything is paid",
          alert: false,
          open: { tab: "Orders", view: "unpaid" },
        }
      : {
          key: "with",
          label: "Checked out",
          value: String(with_),
          line: `${our.Things} with ${our.people}`,
          alert: false,
          open: { tab: "Orders", status: "Out" },
        },
  ];
}
// The four on Orders, in the same shape. Each opens the list of that status.
export function orderFigures(d, at = Date.now()) {
  const our = words(d.settings),
    n = (status) => d.orders.filter((o) => o.status === status).length,
    asked = n("Requested"),
    store = asked && requests(d, at).store.length;
  return [
    [
      "Requested",
      "Requested",
      !asked || store === asked
        ? "Waiting for office"
        : store
          ? `${store} waiting for office`
          : `Waiting for ${our.people}`,
    ],
    ["Reserved", "Reserved", "Firm bookings"],
    ["Out", "Checked out", `${our.Things} with ${our.people}`],
    ["Returned", "Returned", "Pending settlement or archive"],
  ].map(([status, label, text]) => ({
    key: status,
    label,
    value: String(n(status)),
    line: text,
    alert: false,
    open: { tab: "Orders", status },
  }));
}
// The chips above the table of orders: [{key, label, count, has, only}]. `has` is the test for the
// list. Those with `only` are what a figure on Overview opens, and show while they are open.
export function orderViews(
  d,
  at = Date.now(),
  rights = rightsOf(d),
  rows = attention(d, at, rights),
) {
  const clock = clockOf(d, at),
    waits = new Set(rows.map((r) => r.o).filter(Boolean)),
    s = d.settings;
  return [
    ["all", "All orders", () => true],
    ["attention", "Needs attention", (o) => waits.has(o)],
    [
      "today",
      "Today",
      (o) =>
        goesOut(o, clock.today) ||
        comesIn(o, clock) ||
        (o.status === "Requested" && o.start === clock.today),
    ],
    ["archived", "Archived", (o) => o.status === "Archived"],
    ["out", "Pickups today", (o) => goesOut(o, clock.today), true],
    [
      "back",
      (s.deliveryOnly ? "Collections" : "Returns") + " today",
      (o) => comesIn(o, clock),
      true,
    ],
    ...(rights.money
      ? [
          [
            "unpaid",
            "Not paid",
            (o) => counted(o) && total(o) > o.paid && asks(o),
            true,
          ],
        ]
      : []),
  ].map(([key, label, has, only = false]) => ({
    key,
    label,
    has,
    only,
    count: d.orders.filter(has).length,
  }));
}

// ---- The head of Overview
// {day, title, line}: "Friday, December 25", "Good morning, Jamie." Relay knows staff by their
// email only, so without a `name` nobody is named.
export function greeting(d, at = Date.now(), name = "") {
  const { today, time } = clockOf(d, at),
    h = Number(time.slice(0, 2)),
    part =
      h >= 4 && h < 12
        ? "morning"
        : h >= 12 && h < 17
          ? "afternoon"
          : "evening";
  return {
    day: longDay.format(new Date(today + "T12:00:00Z")),
    title: `Good ${part}${name ? ", " + name.trim().split(/\s+/)[0] : ""}.`,
    line: "Here’s what needs your attention and what’s moving today.",
  };
}
const longDay = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }),
  weekday = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });

// ---- Today
// The card "Today's stops": {line, rows}, what is late first, then by the hour. A row is
//   {key, id, o, leg, time, clock, title, line, pill, done, late, loose, words, open}
// with `time` as "09:00" and `clock` as "9:00 AM", or "" without one. The first one that a crew can
// do is "Next", and one that none has is `loose`.
export function todaysStops(d, at = Date.now(), rights = rightsOf(d)) {
  const { now, today } = clockOf(d, at),
    stops = dayStops({ ...d, today, now }, today),
    time = (v) =>
      v.o.timed && !v.overdue
        ? v.o[v.leg === "out" ? "fromTime" : "toTime"]
        : "",
    crews = new Set(stops.map((v) => v.crew).filter(Boolean)).size,
    list = stops
      .map((v) => ({ ...v, time: time(v) }))
      .sort(
        (a, b) =>
          (b.overdue && !b.done) - (a.overdue && !a.done) ||
          (a.time || "99").localeCompare(b.time || "99") ||
          (a.leg === "back") - (b.leg === "back") ||
          a.o.id - b.o.id,
      );
  let next = false;
  const several = crewsOf(d.settings).length > 0;
  const rows = list.map((v) => {
    const { o, leg, done } = v,
      state = fulfillment(d, o, at);
    let pill;
    if (done)
      pill = { text: leg === "out" ? "Delivered" : "Collected", kind: "good" };
    else if (["bad", "warn"].includes(state.kind) && o.status !== "Out")
      // Not confirmed yet, or nobody marked the hand-over.
      pill = { text: state.text, kind: state.kind };
    else if (isLate(o, now)) pill = { text: "Late return", kind: "bad" };
    else if (!next && (leg === "out" || o.status === "Out")) {
      next = true;
      pill = { text: "Next", kind: "warn" };
    } else
      pill =
        leg === "out"
          ? { text: state.text, kind: state.kind }
          : { text: "Upcoming", kind: "quiet" };
    return {
      key: v.key,
      id: o.id,
      o,
      leg,
      time: v.time,
      clock: clockText(v.time),
      title: line(
        v.overdue && !done ? "Late" : v.time || "Any time",
        crewName(d, o, leg) || (several ? "No crew yet" : "#" + o.id),
      ),
      line: line(leg === "out" ? "Drop-off" : "Collect", nameOf(d, o)),
      pill,
      done,
      late: pill.kind === "bad",
      loose: several && !v.crew,
      words: "View",
      open: orderAt(o),
    };
  });
  return {
    line: line(
      weekday.format(new Date(today + "T12:00:00Z")),
      "Local store time",
      crews > 0 && crews + (crews === 1 ? " crew" : " crews"),
    ),
    rows,
  };
}
// So many of the stops as the card has room for, still in the order of the day: what is late, what
// no crew has yet and what comes next before what is done. The others are on the delivery run.
export function firstStops(rows, most) {
  const need = (r) => (r.done ? 3 : r.late ? 0 : r.loose ? 1 : 2),
    chosen = new Set(
      rows
        .map((r, i) => ({ r, i }))
        .sort(
          (a, b) => need(a.r) - need(b.r) || (a.r.done ? b.i - a.i : a.i - b.i),
        )
        .slice(0, most)
        .map((v) => v.r),
    );
  return rows.filter((r) => chosen.has(r));
}
// The table "To do today": what still has to go out or come back, what is late first. Each is
//   {key, id, o, time, name, action, pill, delivery, open}
// `delivery` rows are stops of todaysStops() too. `time` is what stands in the first column.
export function toDoToday(d, at = Date.now()) {
  const our = words(d.settings),
    { now, today } = clockOf(d, at);
  return d.orders
    .filter((o) =>
      o.status === "Out"
        ? returnable(o) && o.end <= today
        : o.status === "Reserved" && o.start === today,
    )
    .map((o) => {
      const back = o.status === "Out",
        clock = o.timed ? (back ? o.toTime : o.fromTime) : "",
        late = back && o.end < today;
      return {
        key: (back ? "back" : "out") + o.id,
        id: o.id,
        o,
        // What was due before today, and then by the hour.
        sort: (late ? o.end : today) + (clock || "99"),
        time: late
          ? near(o.end, today).replace(/^y/, "Y")
          : clockText(clock) || "Any time",
        name: nameOf(d, o),
        action: back
          ? partly(o)
            ? "Count the rest"
            : o.delivery
              ? "Count and collect"
              : "Return " + our.things
          : o.delivery
            ? "Mark delivered"
            : "Check out",
        pill: fulfillment(d, o, at),
        delivery: !!o.delivery,
        open: orderAt(o),
      };
    })
    .sort((a, b) => a.sort.localeCompare(b.sort) || a.id - b.id)
    .map(({ sort, ...row }) => row);
}
