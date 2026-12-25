// What waits for somebody at the store: the rows of "Needs attention" on Overview (Todo.jsx).
// The number beside Orders and the bell go by the same requests().
import { clockText, currencyAmount, date, firstDue, lapse } from "./lib.js";
import { notHanded, nowStamp, stamp } from "./lib.js";
import { codeGone } from "./ops.js";
import { quoteText, waiting } from "./quotes.js";
import { words } from "./words.js";

// Whether somebody at the store has to do something about a booking request.
function forStore(d, o, now) {
  const { checkout } = o;
  // Until the card page closes nobody can change the order.
  if (checkout?.until > now) return false;
  // Its time is over: Relay cancels it within a minute.
  if (lapse(o) <= now) return false;
  // Where a payment reserves it by itself (Settings), one that still waits for the first
  // payment is left to its customer: it is paid and reserved, or its time runs out.
  return !(
    d.settings.autoReserve &&
    d.workspace.connected &&
    o.until &&
    !o.paid &&
    !o.authorization &&
    // They are asked to pay, and the page takes it.
    firstDue(d.settings, o) >= 50 &&
    !codeGone(d, o) &&
    // For a day Relay asks Stripe how a card page ended (unsettled in server/cards.mjs).
    (!checkout || now - checkout.until < 86400000)
  );
}
const starts = (o) => stamp(o.start, o.timed && o.fromTime);
// The requests of a store: booking requests that wait for the store, those that only wait for
// their customer, and quote requests that nobody answered yet, the oldest first. Of the
// bookings what starts first is first, after those with money on them: the store has it, and
// they have no booking yet.
export function requests(d, now = Date.now()) {
  const today = nowStamp(now).slice(0, 10),
    asked = d.orders
      .filter((o) => o.status === "Requested")
      .sort(
        (a, b) =>
          !a.paid - !b.paid ||
          starts(a).localeCompare(starts(b)) ||
          a.id - b.id,
      ),
    store = asked.filter((o) => forStore(d, o, now));
  return {
    store,
    customer: asked.filter((o) => !store.includes(o)),
    quotes: d.orders
      .filter((o) => waiting(o, today))
      .sort((a, b) => a.asked.localeCompare(b.asked)),
  };
}
// These do not break in two at the end of a line.
const whole = (v) => v.replace(/ /g, "\u00a0"),
  day = (v) =>
    whole(
      new Date(v + "T12:00:00").toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
    ),
  about = (d, o) =>
    `${d.people.find((p) => p.id === o.c).name} · ${day(o.start)}`;
// Whose request it is, for which day, and what about it does not wait: the money that is
// there, or its time, if that runs out today or tomorrow.
export function askedBy(d, o, now = Date.now()) {
  const ends = lapse(o),
    [last, time] = ends < Infinity ? nowStamp(ends).split("T") : [],
    today = nowStamp(now).slice(0, 10),
    more = o.paid
      ? "paid " + currencyAmount(o.paid, d.settings.currency || "USD")
      : o.checkout?.until > now
        ? "card page open"
        : last === today
          ? "runs out " + clockText(time)
          : last === date(1, today)
            ? "runs out tomorrow"
            : "";
  return about(d, o) + (more && " · " + whole(more));
}

// The rows, the most urgent first. Each is {text} with what it opens: a page (`tab`) or an
// order (`o`). `short` is what shortages() says, `trouble` which connections need somebody.
export function todo(d, { short, trouble, now = Date.now() }) {
  const our = words(d.settings),
    at = nowStamp(now),
    today = at.slice(0, 10),
    { store, quotes } = requests(d, now),
    row = (text, o) => ({ text: `${text} · ${about(d, o)}`, o }),
    request = (kind) => (o) => ({
      text: `${kind} request #${o.id} · ${askedBy(d, o, now)}`,
      o,
    });
  return [
    ...trouble.map((n) => ({
      text:
        n +
        (n === "Texts" ? " need" : " needs") +
        " attention. Open Connections.",
      tab: "Connections",
    })),
    ...(d.workspace.priceless
      ? [
          {
            text: `${our.People} get no delivery price. ${d.workspace.priceless}`,
            tab: "Settings",
          },
        ]
      : []),
    // They think they have a booking.
    ...d.orders
      .filter(
        (o) =>
          o.start >= today &&
          quoteText(o, today) === "Quote accepted, not reserved",
      )
      .map((o) => row(`Quote #${o.id} accepted, not reserved`, o)),
    // What nobody will be able to hand over.
    ...[...new Set(short.map((v) => v.o))]
      .filter((o) => !notHanded(o, at))
      .map((o) => row(`Order #${o.id} is short of stock`, o)),
    // Each keeps its items from others, and one that nobody paid runs out.
    ...store.map(request("Booking")),
    ...quotes.map(request("Quote")),
    // What nobody marked, the latest first.
    ...d.orders
      .filter((o) => notHanded(o, at))
      .sort((a, b) => b.start.localeCompare(a.start))
      .map((o) =>
        row(
          `Order #${o.id} was never marked as ` +
            (o.delivery ? "delivered" : "picked up"),
          o,
        ),
      ),
    ...(d.expiring || []).map(({ order, expires }) => ({
      text: `Certificate for #${order} runs out ${day(expires)}, before the ${our.booking} ends. Add a new one.`,
      o: d.orders.find((o) => o.id === order),
    })),
  ];
}
