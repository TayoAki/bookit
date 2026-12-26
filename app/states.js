// Where an order stands, for the pills, the button beside it and the five steps on its page.
// Every screen of the office takes them from here, so an order is never "Reserved" in one list
// and "Hand-over not marked" in another. `at` is a moment (Date.now()), and the day and hour
// are the store's own, wherever staff are.
import { cardsBy } from "./cards.js";
import {
  afterCancel,
  asks,
  clockText,
  currencyAmount,
  date,
  days,
  dayText,
  firstDue,
  isLate,
  lapse,
  lateBy,
  mayDo,
  notHanded,
  nowStamp,
  rainCheck,
  returnable,
  stillLines,
  total,
} from "./lib.js";
import { setStatus } from "./ops.js";
import { quoteText, waiting } from "./quotes.js";
import { failedRefunds, mostByHand, stuckHold, toLook } from "./refunds.js";
import { requests } from "./waits.js";
import { words } from "./words.js";

// ---- The store's clock
const zones = new Map();
// A moment as "2026-12-25T09:12" where the store is. One formatter for each zone: a list asks
// thousands of times.
export function stampAt(d, at) {
  const zone = d.workspace?.zone || d.zone;
  if (!zone) return nowStamp(at);
  if (!zones.has(zone))
    zones.set(
      zone,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        dateStyle: "short",
        timeStyle: "short",
      }),
    );
  return zones.get(zone).format(at).replace(" ", "T");
}
let last = {};
// {now, today, time} at the store. The same minute is not worked out twice.
export function clockOf(d, at = Date.now()) {
  const zone = d.workspace?.zone || d.zone || "",
    minute = Math.floor(at / 60000);
  if (last.zone !== zone || last.minute !== minute) {
    const now = stampAt(d, at);
    last = {
      zone,
      minute,
      v: { now, today: now.slice(0, 10), time: now.slice(11) },
    };
  }
  return last.v;
}

// What this person may do and see. `may` goes by the server's own list (mayDo), so nothing is
// offered that it would refuse. A crew is not sent any prices.
export function rightsOf(d) {
  const { kind, standing } = d.workspace || {};
  return {
    kind,
    owner: kind === "Owner",
    money: !!kind && kind !== "Crew",
    may: (op) => !standing?.over && mayDo(kind, op),
  };
}
export const say = (d, cents) =>
  currencyAmount(cents, d.settings.currency || "USD");

// ---- Days for people
// One formatter for all: to make it takes longer than all the rest of a row.
const written = (more) => {
    const form = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
      ...more,
    });
    return (v) => form.format(new Date(v + "T12:00:00Z"));
  },
  shortDay = written(),
  longDay = written({ year: "numeric" });
// "Dec 24", and "Dec 24, 2025" where that could be another year: half a year away or more.
export const dayOf = (v, today) =>
  Math.abs(days(today, v)) < 183 ? shortDay(v) : longDay(v);
// "today", "yesterday", "tomorrow" or the day.
export const near = (v, today) =>
  v === today
    ? "today"
    : v === date(-1, today)
      ? "yesterday"
      : v === date(1, today)
        ? "tomorrow"
        : dayOf(v, today);
// "Dec 24", "Jan 9 – 10" or "Dec 30 – Jan 2". `dash` is "–" where there is little room.
export function datesOf(o, today, dash = " – ") {
  if (o.start === o.end) return dayOf(o.start, today);
  const to = dayOf(o.end, today);
  return (
    shortDay(o.start) +
    dash +
    (o.start.slice(0, 7) === o.end.slice(0, 7) ? to.replace(/^\S+ /, "") : to)
  );
}

// ---- What an order waits for
// A crew counted pieces missing, and nobody has decided on a charge yet.
export const undecided = (o) =>
  ["Out", "Returned"].includes(o.status) &&
  !!o.missing?.some((l) => l.amount == null);
// Some of it was counted back in, and the rest is still with the customer.
export const partly = (o) =>
  o.status === "Out" && o.lines.some((l) => l.still !== undefined);
// The day from which all of the price is due: as many days before the start as the store
// chose for its balance reminder, or the day itself.
export const dueFrom = (d, o) =>
  d.settings.balanceDays ? date(-d.settings.balanceDays, o.start) : o.start;
// The money of an order at Stripe or Square: until that is settled the server takes no change that could
// contradict it (app/api/route.js).
const open = (o) => !!(o.awaiting || o.checkout);
const untouched = (o) => !open(o) && !o.authorization;
const canCount = (o, { may }) =>
  o.status === "Returned"
    ? may("count") && !open(o)
    : o.status === "Out" && may("status") && !o.awaiting && !o.checkout?.hold;
const asking = new WeakMap();
// Whether a request waits for the store, and not only for its customer (waits.js). A list asks
// for each row, so they are looked through once.
export function forOffice(d, o, at = Date.now()) {
  if (o.status !== "Requested") return false;
  let v = asking.get(d);
  if (!v || Math.abs(at - v.at) > 5000)
    asking.set(d, (v = { at, store: new Set(requests(d, at).store) }));
  return v.store.has(o);
}

// ---- The two pills
const first = ([v, ...rest]) => ({ ...v, also: rest.map((r) => r.text) });
// {text, kind, also}: `kind` is the color, good, warn, bad, quiet or violet, and `also` what is
// true besides, for the page of the order.
export function fulfillment(d, o, at = Date.now()) {
  const { now, today } = clockOf(d, at),
    list = [],
    add = (when, text, kind) => when && list.push({ text, kind }),
    { status } = o;
  if (status === "Draft") {
    const quote = quoteText(o, today);
    add(quote === "Quote accepted, not reserved", "Quote accepted", "warn");
    add(quote === "Quote sent", "Quote sent", "violet");
    add(quote === "Quote out of date", quote, "warn");
    add(quote === "Quote ended", quote, "quiet");
    // Once its day has passed nobody waits for an answer.
    add(quote === "Quote request", quote, waiting(o, today) ? "warn" : "quiet");
    add(!quote, "Draft", "quiet");
  }
  add(status === "Requested", "Requested", "warn");
  add(notHanded(o, now), "Hand-over not marked", "warn");
  add(status === "Reserved", "Reserved", "violet");
  add(isLate(o, now), "Late return", "bad");
  add(undecided(o), "Count pending", "warn");
  add(partly(o), "Partly returned", "warn");
  add(status === "Out", "Checked out", "warn");
  // With nothing to bring back an order is done once it is handed over.
  add(status === "Returned", returnable(o) ? "Returned" : "Done", "good");
  add(status === "Archived", "Archived", "quiet");
  add(status === "Canceled", o.declined ? "Declined" : "Canceled", "quiet");
  return first(list);
}

// Back at the store, or filed away.
export const isPast = (o) => ["Returned", "Archived"].includes(o.status);
// What there is to say of the security deposit, or null without one: {text, kind}.
export function deposit(d, o, at = Date.now(), rights = rightsOf(d)) {
  if (!rights.money) return null;
  const { today } = clockOf(d, at),
    stuck = stuckHold(o),
    pill = (text, kind) => ({ text, kind });
  if (stuck)
    return pill(
      stuck.unsure
        ? "Deposit unclear"
        : stuck.op === "release"
          ? "Deposit not released"
          : "Deposit not kept",
      "bad",
    );
  if (o.kept) return pill("Kept " + say(d, o.kept), "quiet");
  if (!o.deposit || o.status === "Canceled") return null;
  if (o.authorization) return pill("Held on card", "good");
  if (o.held)
    return pill(
      o.holding?.amount < o.deposit
        ? say(d, o.holding.amount) + " held"
        : "Held",
      "good",
    );
  if (o.checkout?.hold) return pill("Card page open", "violet");
  if (o.status === "Reserved" && o.start <= today)
    return pill("Deposit due", "warn");
  if (o.holdLapsed) return pill("Hold ran out", "warn");
  // Whether it was given back or never taken: Relay does not keep that.
  return isPast(o) ? pill("Not held", "quiet") : pill("Not recorded", "quiet");
}

// {text, kind, also, word, due, left}, or null for who sees no money. `word` says it without
// the amount, where that stands beside it. `due` is what the customer is asked for now, and
// `left` all that is not paid.
export function payment(d, o, at = Date.now(), rights = rightsOf(d)) {
  if (!rights.money) return null;
  const { today } = clockOf(d, at),
    { status } = o,
    paid = o.paid || 0,
    list = [],
    add = (text, kind, word = text) => list.push({ text, kind, word }),
    held = deposit(d, o, at, rights),
    refunds = failedRefunds(o).filter((v) => v.left),
    doubts = toLook(o);
  let due = 0,
    left = 0;
  if (refunds.length)
    add(
      refunds.every((v) => v.unsure) ? "Refund unclear" : "Refund failed",
      "bad",
    );
  if (doubts.length) {
    const about = (what) => doubts.every((v) => v.about === what);
    add(
      about("refund")
        ? "Refund unclear"
        : about("hold")
          ? "Deposit unclear"
          : "Payment unclear",
      "bad",
    );
  }
  if (held?.kind === "bad") list.push({ ...held, word: held.text });
  if (o.awaiting) add("Waiting for " + cardsBy(o.awaiting.pi), "warn");
  if (status === "Canceled") {
    const rain = rainCheck(o, today),
      back = o.payments?.filter((p) => p.amount < 0 && !p.reversed) || [];
    if (rain) add("Rain check " + say(d, rain), "quiet", "Rain check");
    else if (paid > 0) add("Kept " + say(d, paid), "quiet", "Kept");
    else if (back.some((p) => /^Moved to #/.test(p.method)))
      add("Rain check used", "quiet");
    else add(back.length ? "Refunded" : "Not due", "quiet");
  } else {
    const all = total(o),
      rest = all - paid,
      draft = status === "Draft";
    if (rest < 0) add("Overpaid", "warn");
    else if (!rest) all ? add("Paid", "good") : add("Not due", "quiet");
    else if (draft)
      paid
        ? add(say(d, paid) + " paid", "quiet", "Partly paid")
        : add("Not due", "quiet");
    else if (!asks(o))
      // What went back is open again, and nobody said that it is owed.
      add(paid ? "Partly refunded" : "Refunded", "quiet");
    else {
      left = rest;
      // A request is asked for its first part, however soon it starts.
      due =
        status !== "Requested" &&
        (status !== "Reserved" || today >= dueFrom(d, o))
          ? rest
          : paid
            ? 0
            : firstDue(d.settings, o);
      const word = paid ? "Partly paid" : due ? "Unpaid" : "Not due";
      if (due) add(say(d, due) + " due", "warn", word);
      else if (paid) add(say(d, rest) + " left", "quiet", word);
      else add(word, "quiet");
    }
  }
  if (o.checkout?.until > at) add("Card page open", "violet");
  // It is needed at the hand-over, and given back before an order is filed away.
  const more =
    held?.text === "Deposit due"
      ? held
      : o.held && !list.some((v) => v.kind === "bad")
        ? {
            text: "Deposit held",
            kind: ["Returned", "Archived"].includes(status) ? "warn" : "good",
          }
        : null;
  if (more)
    list.splice(
      more.kind === "warn" && ["good", "quiet"].includes(list[0].kind) ? 0 : 1,
      0,
      { ...more, word: more.text },
    );
  return { ...first(list), due, left };
}

// ---- The next step
// Where a button leads: the page of an order at a place of it (`at`), or a dialog. `title` is
// what app/page.jsx opens it with (show).
export const orderAt = (o, at = "") => ({
  order: o.id,
  at,
  title:
    at === "count"
      ? "Count back in #" + o.id
      : at === "edit"
        ? "Edit order"
        : "Order #" + o.id,
});
// The button of an order in a list: {words, main, open}. `main` is for what waits for an answer
// of the store. It only offers what this person can do and the order takes now.
export function nextAction(d, o, at = Date.now(), rights = rightsOf(d)) {
  const { may, owner } = rights,
    { today } = clockOf(d, at),
    step = (words, place, main = false) => ({
      words,
      main,
      open: orderAt(o, place),
    });
  if (!may("status")) return step("View");
  if (rights.money) {
    if (may("looked") && toLook(o).length)
      return step("Review payment", "refund");
    if (may("noRefund") && !o.awaiting && failedRefunds(o).some((v) => v.left))
      return step("Review refund", "refund");
    if (owner && stuckHold(o)) return step("Review deposit", "deposit");
  }
  if (["Archived", "Canceled"].includes(o.status)) return step("View");
  if (o.status === "Requested")
    return forOffice(d, o, at) && !open(o)
      ? step("Review request", "confirm", true)
      : step("Open order");
  if (o.status === "Draft")
    return quoteText(o, today)
      ? step("Open quote", "quote")
      : may("order") && untouched(o)
        ? step("Continue draft", "edit")
        : step("Open order");
  if (undecided(o) && canCount(o, rights)) return step("Review count", "count");
  if (
    o.status === "Returned" &&
    may("payment") &&
    !open(o) &&
    payment(d, o, at, rights)?.due
  )
    return step("Open balance", "payment");
  return step("Open order");
}

// The five steps on the page of an order: [{text, state}], done, now or later. The one that is
// `now` is what comes next. A canceled one has none.
export function steps(d, o, at = Date.now()) {
  const { status } = o,
    quote = quoteText(o, clockOf(d, at).today),
    been = {
      Draft: 1,
      Requested: 1,
      Reserved: 2,
      Out: 3,
      Returned: 4,
      Archived: 5,
      Canceled: 1,
    }[status];
  return [
    // What the store wrote down itself was never requested.
    quote || o.asked
      ? "Quote"
      : status === "Draft"
        ? "Draft"
        : status === "Requested" || o.upfront != null
          ? "Requested"
          : "Created",
    "Reserved",
    "Checked out",
    returnable(o) ? "Returned" : "Done",
    "Archived",
  ].map((text, i) => ({
    text,
    state:
      i < been ? "done" : i === been && status !== "Canceled" ? "now" : "later",
  }));
}

// Why the store's own rules would refuse this status now, or "". They are asked, not copied:
// the change is made on a copy of the order that is thrown away.
export function refusal(d, o, status, at = Date.now()) {
  const { today, now } = clockOf(d, at),
    copy = structuredClone(o);
  try {
    setStatus(
      {
        ...d,
        today,
        now,
        rules: [],
        products: structuredClone(d.products),
        orders: d.orders.map((v) => (v.id === o.id ? copy : v)),
      },
      copy,
      status,
    );
    return "";
  } catch (e) {
    return e.message;
  }
}
// The card "Next action" on the page of an order:
//   {text, words, icon, main, why, send, open, edit, cancel}
// `text` says what to do, `words` stand on the button ("" without one). A press sends `send`
// at once or opens `open`. `why` is what is in the way: then the button is off. `edit` and
// `cancel` are whether the order can still be changed or called off.
export function nextStep(d, o, at = Date.now(), rights = rightsOf(d)) {
  const our = words(d.settings),
    { may, owner } = rights,
    { now, today } = clockOf(d, at),
    { status } = o,
    before = ["Draft", "Requested", "Reserved"].includes(status),
    free = before && untouched(o),
    also = {
      edit: free && may("order"),
      // A quote request is declined instead (Quotes.jsx).
      cancel:
        free && may("status") && !(o.asked && status === "Draft" && !o.paid),
    },
    step = (words, text, more) => ({
      text,
      words,
      icon: "ArrowRight",
      main: true,
      why: "",
      ...also,
      ...more,
    }),
    goes = (next) => ({
      send: { op: "status", id: o.id, status: next },
      why: refusal(d, o, next, at),
    }),
    opens = (title) => ({ open: { order: o.id, at: "", title } }),
    money = (cents) => say(d, cents);
  if (status === "Canceled")
    return step("", rights.money ? afterCancel(o, money, today) : "");
  // A plan that ended is nobody's role.
  if (d.workspace?.standing?.over)
    return step(
      "",
      d.workspace.standing.title + ". " + d.workspace.standing.text,
    );
  if (!may("status"))
    return step("", "You can look at this. Your role cannot change it.");
  if (o.awaiting)
    return step(
      "",
      `Relay is waiting for ${cardsBy(o.awaiting.pi)}'s answer about this order. Try again in a few minutes.`,
    );
  const pay = payment(d, o, at, rights),
    page = "A card page is open for this order. ",
    owed = pay?.due > 0 && `${money(pay.due)} is still to pay.`,
    ranOut =
      rights.money &&
      deposit(d, o, at, rights)?.text === "Hold ran out" &&
      `The card let go of the security deposit on ${dayOf(o.holdLapsed, today)}.`;
  if (["Requested", "Draft"].includes(status)) {
    if (o.checkout)
      return step("", page + "It can be confirmed once that has ended.");
    if (status === "Draft" && o.askDelivery)
      return step("Edit order", "Set the delivery price first.", {
        icon: "Pencil",
        open: orderAt(o, "edit"),
        ...(!free && { why: "Release or keep the deposit first." }),
      });
    const quote = quoteText(o, today);
    return step(
      "Confirm reservation",
      quote === "Quote accepted, not reserved"
        ? `The ${our.person} accepted this quote. Nothing is held for them until you confirm the reservation.`
        : quote === "Quote sent"
          ? `The quote is with the ${our.person}. Confirm the reservation yourself if they already said yes.`
          : quote === "Quote ended"
            ? `The quote has ended. Send it again, or confirm the reservation if the ${our.person} said yes.`
            : quote
              ? "Send the quote first, or confirm the reservation if everything is agreed."
              : status === "Draft"
                ? `Nothing is held yet. Confirm the reservation when the details are correct.`
                : "Confirm reservation when the details are correct. " +
                  (d.settings.autoReserve && d.workspace?.connected
                    ? "A card payment confirms it automatically."
                    : "Payment does not confirm it automatically."),
      {
        icon: "Check",
        main: !["Quote request", "Quote out of date"].includes(quote),
        ...goes("Reserved"),
      },
    );
  }
  if (status === "Reserved") {
    const due = deposit(d, o, at, rights)?.text === "Deposit due";
    return step(
      o.delivery ? "Mark delivered" : "Check out",
      [
        notHanded(o, now)
          ? "Nobody marked the hand-over. Do it now, also when it is back already."
          : o.delivery
            ? `Mark it once it is with the ${our.person}.`
            : `Do this when the ${our.person} picks it up.`,
        // Everything is due at the hand-over at the latest, also where it is asked for later.
        pay?.left > 0 && `${money(pay.left)} is still to pay.`,
        due && `Security deposit of ${money(o.deposit)} not taken yet.`,
      ]
        .filter(Boolean)
        .join(" "),
      {
        icon: o.delivery ? "Truck" : "PackageCheck",
        ...opens((o.delivery ? "Mark delivered #" : "Check out #") + o.id),
        why: refusal(d, o, "Out", at),
      },
    );
  }
  const count = (label, text) =>
    step(label, text, {
      icon: "PackageCheck",
      open: orderAt(o, "count"),
      ...(!canCount(o, rights) && {
        why: page + "It can be counted after that.",
      }),
    });
  if (undecided(o))
    return count(
      "Set the charge",
      "Some of this order did not come back. Decide what to charge for it.",
    );
  if (status === "Out") {
    const over = isLate(o, now) && lateBy(o, now);
    return count(
      partly(o) ? "Count the rest" : "Return " + our.things,
      [
        over && `Still out, ${over} late.`,
        partly(o)
          ? `${stillLines(o).reduce((n, l) => n + l.qty, 0)} still to come back.`
          : "Count everything when it comes back.",
        owed,
        ranOut,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }
  if (status === "Archived")
    return step("Restore", "This order is filed away.", {
      icon: "ArchiveRestore",
      main: false,
      ...goes("Returned"),
      ...(open(o) && { why: page }),
    });
  // It is over: what is left is money, and then it can be filed away.
  if (rights.money && toLook(o).length)
    return step(
      "Review payment",
      toLook(o).every((v) => v.about === "hold")
        ? "The security deposit was released here and may still be held."
        : "Only the store can find out how a card payment ended.",
      { icon: "TriangleAlert", open: orderAt(o, "refund") },
    );
  if (rights.money && failedRefunds(o).some((v) => v.left))
    return step(
      "Review refund",
      `The ${our.person} still waits for a refund.`,
      {
        icon: "TriangleAlert",
        open: orderAt(o, "refund"),
      },
    );
  if (o.checkout)
    return step("", page + "The order can be filed away once that has ended.");
  if (pay?.due && may("payment"))
    return step("Add payment", owed, { icon: "Plus", ...opens("Payment") });
  if (rights.money && o.paid > total(o)) {
    const much = `The ${our.person} paid ${money(o.paid - total(o))} too much.`;
    if (mostByHand(o) > 0 && may("payment"))
      return step("Record a refund", much, {
        icon: "Undo2",
        ...opens("Refund"),
      });
    // What came by card goes back to the card, and only the owner moves money at Stripe.
    if (o.payments?.some((p) => p.remaining > 0))
      return owner
        ? step("Refund to the card", much, {
            icon: "Undo2",
            open: orderAt(o, "card"),
          })
        : step("", much + " The owner can refund it to the card.");
  }
  if (o.authorization)
    return owner
      ? step(
          "Release or keep the deposit",
          `It is held on the ${our.whose("person")} card.`,
          { icon: "ShieldCheck", open: orderAt(o, "deposit") },
        )
      : step(
          "",
          `The deposit is held on the ${our.whose("person")} card. The owner has to release it.`,
        );
  if (o.held)
    return may("deposit")
      ? step("Release deposit", "Give the security deposit back.", {
          icon: "ShieldCheck",
          send: { op: "deposit", id: o.id },
        })
      : step("", "The owner or a manager has to release the security deposit.");
  return step(
    "Archive",
    ranOut
      ? ranOut + " Take it again if you still need it, or file this order away."
      : "Nothing is left to do. File this order away.",
    { icon: "Archive", ...goes("Archived") },
  );
}

// The note on top of the page of an order, or null: {kind, icon, title, text, pill}.
export function notice(d, o, at = Date.now()) {
  const our = words(d.settings),
    { now, today } = clockOf(d, at);
  if (o.status === "Requested") {
    const ends = lapse(o),
      stamp = ends < Infinity && stampAt(d, ends);
    return {
      kind: "warn",
      icon: "Clock",
      title: "Requested · not yet reserved",
      text:
        (stamp
          ? `Held until ${dayText(stamp.slice(0, 10))}, ${clockText(stamp.slice(11))}. `
          : "Held until you confirm or cancel it. ") +
        (d.settings.autoReserve && d.workspace?.connected
          ? "A card payment confirms this booking."
          : "Recording payment alone does not confirm this booking."),
      pill: forOffice(d, o, at) ? "Confirm or decline" : "",
    };
  }
  if (isLate(o, now))
    return {
      kind: "bad",
      icon: "Clock",
      title: "Late return",
      text: `Still out, ${lateBy(o, now) || "and due back"} late. Until you count it back in, nobody can book it for today or tomorrow. Later days stay open.`,
      pill: "",
    };
  if (notHanded(o, now))
    return {
      kind: "warn",
      icon: "Clock",
      title: `Nobody marked this as ${o.delivery ? "delivered" : "picked up"}`,
      text: `If it was handed over, press ${o.delivery ? "Mark delivered" : "Check out"} now, also when it is back already. If not, call the ${our.person} or cancel the order.`,
      pill: "",
    };
  if (quoteText(o, today) === "Quote accepted, not reserved")
    return {
      kind: "warn",
      icon: "BadgeCheck",
      title: "Quote accepted · not yet reserved",
      text: `A quote does not hold ${our.things}. Confirm the reservation, so that nobody else can book it.`,
      pill: "",
    };
  return null;
}
