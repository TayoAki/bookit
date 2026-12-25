// The bookings in a customer's account: which come first, and what the card of each says. It is
// worked out here and drawn in MyBookings.jsx. What the server sends of an order is mineOf() in
// app/api/mine.js.
import { clockText, currencyAmount, days, unitText } from "./lib.js";
import { listAmount, momentAt, reach, whenOf } from "./sums.js";
import { words } from "./words.js";

// Over, unless something is left to do for it: a balance is paid after the last day too.
const over = (o, today) =>
  !(o.accept || o.sign || o.pay) &&
  (["Returned", "Archived", "Canceled"].includes(o.status) ||
    (o.status === "Draft" && (o.start < today || o.asking === "Quote ended")));
// {next, past}: what is still ahead, the first day on top, and what is over, the last one on top.
export function sorted(orders, today) {
  const by = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  return {
    next: orders.filter((o) => !over(o, today)).sort(by),
    past: orders.filter((o) => over(o, today)).sort((a, b) => by(b, a)),
  };
}
// "Jan 9 – 10", with the year where it could be another one: half a year away or more.
const datesOf = (o, today) =>
  whenOf(o).short +
  (Math.abs(days(today, o.start)) < 183 ? "" : ", " + o.start.slice(0, 4));
// "Pickup Jan 9 at 10 AM · Return Jan 10 at 4 PM". Of one that is brought it says so and what
// hours it is for, because the crew comes before that.
function waysOf(o) {
  const hour = (time) => clockText(time).replace(":00", ""),
    at = (day, time) =>
      whenOf({ start: day, end: day }).short +
      (o.timed && time ? " at " + hour(time) : "");
  if (o.delivery)
    return (
      "Delivery" +
      (o.timed
        ? " · " +
          (o.start === o.end
            ? hour(o.fromTime)
            : at(o.start, o.fromTime)) +
          " to " +
          (o.start === o.end ? hour(o.toTime) : at(o.end, o.toTime))
        : "")
    );
  return (
    "Pickup " +
    at(o.start, o.fromTime) +
    (o.back ? " · Return " + at(o.end, o.toTime) : "")
  );
}
// "20 × $5", "1 × $125" or, where the amount is no whole number for each, "30 feet".
function many(l, money) {
  const n = l.qty + (l.unit ? " " + unitText(l.qty, l.unit) : "");
  return l.amount == null || l.amount % l.qty
    ? l.unit
      ? n
      : n + " ×"
    : n + " × " + money(l.amount / l.qty);
}
// What the card of one booking says, `today` being the store's day:
//
//   name, title    "Booking #12", and the days
//   line           how it gets there and when
//   items          [{id, name, note, text}], `text` being the amount or ""
//   rows, total    what else is charged, and what it comes to, each {label, text}, or null
//   money          the rows below the total
//   notes          sentences about the money and about what comes next
//   hold           {title, text} until when it is held, or null
//   main           {does, text, href?}: "page" is where to accept, sign and pay, "call" or
//                  "email" reaches the store. Null when there is nothing to do
export function cardOf(d, o, today) {
  const s = d.settings,
    our = words(s),
    currency = s.currency || "USD",
    money = (v) => currencyAmount(v, currency),
    list = (v) => (v < 0 ? "\u2212" : "") + listAmount(Math.abs(v), currency),
    row = (label, amount) => ({ label, text: list(amount) }),
    left = o.total == null ? 0 : o.total - o.paid,
    asked = o.status === "Requested",
    draft = o.status === "Draft",
    // The first part of the price, while nothing is paid.
    part = !o.paid && o.now > 0 && o.now < left,
    store = reach(s),
    contact = store && { ...store, text: `Contact ${s.name}` };
  let rows = [];
  if (o.total != null) {
    if (o.accept)
      rows = [
        o.now > 0
          ? row("Due after acceptance", o.now)
          : { label: "Due after acceptance", text: "Nothing yet" },
        o.now > 0 && left > o.now && row("Remaining", left - o.now),
      ];
    else if (!draft)
      rows = [
        o.paid > 0 && row("Paid", o.paid),
        ...(!o.owes || left <= 0
          ? []
          : part
            ? [
                row("Booking deposit due first", o.now),
                row("Remaining balance", left - o.now),
              ]
            : o.paid > 0
              ? [row("Left to pay", left)]
              : []),
      ];
  }
  const says = {
      Declined: `${s.name} could not take this request.`,
      "Quote requested": "The store still has to send you its price.",
      "The store is changing your quote":
        "The store is changing this quote. You get a new one.",
      "Quote ended": "This quote has ended. Ask the store for a new one.",
      "Quote accepted, the store will confirm":
        "You accepted this quote. The store still has to confirm it.",
      "Quote sent, see your email": o.accept
        ? `Good until ${whenOf({ start: o.good, end: o.good }).short}. Your ${our.items} are not held until you accept.`
        : "Your quote is in your email, and you accept it there.",
    }[o.asking],
    waits = asked && !!o.until;
  const name = `${draft ? "Quote" : asked ? "Request" : "Booking"} #${o.id}`;
  return {
    name,
    title: datesOf(o, today),
    line: waysOf(o),
    pill: o.pill,
    items: o.lines.map((l) => ({
      id: l.id,
      name: l.name,
      note: many(l, money),
      text: l.amount == null ? "" : list(l.amount),
    })),
    rows: o.more.map((v) => row(v.text, v.amount)),
    total: o.total == null ? null : row("Total", o.total),
    money: rows.filter(Boolean),
    notes: [
      o.deposit > 0 &&
        `A separate refundable security deposit of ${money(o.deposit)} is not in this total.`,
      says,
      asked && !waits && `${s.name} still needs to confirm your booking.`,
      o.late && "This is due back. Contact the store if you need longer.",
      o.sign && `Your ${our.booking} agreement is not signed yet.`,
    ].filter(Boolean),
    hold: waits
      ? {
          title: "Hold expires " + momentAt(d.zone, o.until),
          text: o.pay
            ? `Pay before then to keep your ${our.items}.`
            : "Contact the store before then.",
        }
      : null,
    main:
      o.accept || o.sign || o.pay
        ? {
            does: "page",
            text: o.accept
              ? "Review and accept quote"
              : o.sign && o.pay
                ? "Sign and pay"
                : o.sign
                  ? `Sign the ${our.booking} agreement`
                  : "Pay " +
                    money(part ? o.now : left) +
                    (part ? " deposit" : ""),
          }
        : (asked || o.late || (o.owes && left > 0)) && contact
          ? contact
          : null,
  };
}
