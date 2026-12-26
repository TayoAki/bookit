// What the page of a payment link says (app/balance): a quote to accept, or a booking with what
// is left to pay. The server tells how it stands (linked in server/cards.mjs), and all the words
// of the page are worked out here, so that nobody reads "reserved" before it is. Nothing is
// drawn. sums.js has the money, and the same for the screen after a request was sent.
import {
  clockText,
  currencyAmount,
  dayText,
  fullDay,
  unitText,
} from "./lib.js";
import {
  holdSaid,
  listAmount,
  NO_CARDS,
  notFound,
  quoteSums,
  unsure,
  whenOf,
} from "./sums.js";
import { keys, words } from "./words.js";

// "Pickup Jan 9 at 10 AM · Return Jan 10 at 4 PM". Whoever has it brought chose the days they
// use it, and not when somebody comes.
export function comesAndGoes(o) {
  if (!o.start) return "";
  const at = (day, time) =>
      dayText(day).replace(/^.*?, /, "") +
      (o.timed && time ? " at " + clockText(time).replace(":00", "") : ""),
    [first, last] = o.delivery ? ["Start", "End"] : ["Pickup", "Return"];
  return `${o.delivery ? "Delivery · " : ""}${first} ${at(o.start, o.fromTime)} · ${last} ${at(o.end, o.toTime)}`;
}
// The items of an order, each with what stands under its name ("20 × $5") and what it costs, and
// the other lines of its price. `d.rows` has the items first (billRows in lib.js).
export function linesOf(d) {
  const items = (d.items || []).map((l, i) => {
    const { amount } = d.rows[i],
      each = amount / l.qty,
      // "20 × $5" is enough where the name says what they are, as in "White folding chair".
      thing = (l.name || "").split(",")[0].split(" ").at(-1),
      named = thing.toLowerCase() === l.unit?.toLowerCase(),
      many = l.qty + (l.unit && !named ? " " + unitText(l.qty, l.unit) : "");
    return {
      ...l,
      amount,
      // Not where the parts do not add up to the whole in cents.
      note: Number.isInteger(each)
        ? `${many} × ${currencyAmount(each, d.currency)}`
        : many,
    };
  });
  return { items, rest: d.rows.slice(items.length) };
}
// What stands on the page, from top to bottom:
//
//   kind     "quote" (open to accept), "asked" (accepted, not reserved), "over" (a quote or a
//            booking there is nothing to do with), "request", "reserved" or "paid"
//   head, eyebrow, title, text   `good` puts a check mark above them: something just went well
//   notice   what came of the card page they were on, or ""
//   pill     {text, tone}, with a tone of the shared pills
//   hold     {title, text} until when a request is held, or null
//   pays     what a card can pay, {amount, text}, the first one as the main button
//   guard    the security deposit to hold on a card: {amount, title, text, button}, or null
//   totals   the sums below the lines of the price, {label, text, whole}: `whole` is the large one
//   owes     what there is to say where something is due and no card can pay it, or ""
//   note     about a security deposit that is still to come, or ""
//
// `back` is how they came back from the card page ("received", "held" or "canceled"), and
// `accepted` whether they accepted the quote on this visit. While nobody knows whether their try to
// pay worked, `d.trying` has it as {amount, hold}, and `nothing` has it once no charge was found.
export function linkPage(
  d,
  { back, accepted, nothing, now = Date.now() } = {},
) {
  const our = words(d),
    money = (v) => currencyAmount(v, d.currency),
    { store, quote: q } = d,
    due = d.total - d.paid,
    closed = ["Canceled", "Draft"].includes(d.status),
    waits = d.status === "Requested",
    options = d.options || [],
    no = `${q ? "Quote" : "Booking"} #${d.id}`,
    row = (label, amount, whole) => ({
      ...{ label, whole },
      text: listAmount(amount, d.currency),
    }),
    sum = row("Total", d.total, true),
    say = (more) => ({
      ...{ head: no, eyebrow: `${no} · ${store}`, good: false, notice: "" },
      ...{ hold: null, pays: [], guard: null, owes: "", note: "" },
      totals: d.rows.length ? [sum] : [],
      ...more,
    });
  if (q?.state === "open") {
    const { total, paid, first, rest, note } = quoteSums(d);
    return say({
      kind: "quote",
      head: "Review quote",
      // A store that has a word of its own for its bookings has it here as well.
      title: keys.some((k) => d.words?.[k])
        ? `Your ${our.booking} quote`
        : "Your party quote",
      text: `Valid until ${fullDay(q.until)}. ${our.Items} are not held until accepted and reserved.`,
      pill: { text: "Quote sent", tone: "warn" },
      totals: [{ ...total, whole: true }, paid, first, rest].filter(Boolean),
      note,
    });
  }
  if (q)
    return say({
      kind: q.state === "accepted" ? "asked" : "over",
      good: q.state === "accepted" && !!accepted,
      ...({
        accepted: {
          title: "Quote accepted",
          text: "Thank you. We will contact you to confirm your booking. Nothing is reserved yet.",
          pill: { text: "Waiting for the store", tone: "warn" },
        },
        ended: {
          title: "This quote has ended",
          text: `It was valid until ${fullDay(q.until)}. Ask the store for a new one.`,
          pill: { text: "Ended", tone: "quiet" },
        },
        changed: {
          title: "This quote has changed",
          text: "The store changed this quote. They will send you the new one.",
          pill: { text: "Out of date", tone: "quiet" },
        },
      }[q.state] || {
        title: "This quote is not open any more",
        text: "Look for a newer one in your email, or ask the store.",
        pill: { text: "Closed", tone: "quiet" },
      }),
    });
  if (closed)
    return say({
      kind: "over",
      title:
        d.status === "Canceled"
          ? "This booking is canceled"
          : "This booking is not open",
      text:
        "This booking is not open for payment." +
        (d.status === "Canceled" ? "" : " Ask the store how it stands."),
      pill: {
        text: d.status === "Canceled" ? "Canceled" : "Not open",
        tone: "quiet",
      },
    });
  // A request that ran out is canceled a moment later.
  if (waits && d.until && d.until <= now)
    return say({
      kind: "over",
      title: "This request has ended",
      text: "Nothing is held for you any more. Ask the store if you still want these dates.",
      pill: { text: "Ended", tone: "quiet" },
    });
  const part = options.length > 1,
    // Stripe says that it is paid a moment before this page knows how much.
    came = back === "received",
    // Until then nobody is asked for the same amount again.
    unheard = came && (!d.paid || !!d.trying),
    // Nor while they are gone from the card page and nobody knows whether their try there worked.
    // Whoever comes back from there with a yes does know.
    trying = came ? null : d.trying,
    pays = (unheard || trying ? [] : options).map((amount, i) => ({
      amount,
      text: i
        ? `Pay all ${money(amount)} now`
        : `Pay ${money(amount)}${part ? " deposit" : ""} by card`,
    })),
    guard =
      d.hold && !d.trying
        ? {
            amount: d.hold,
            title: "Refundable security deposit",
            text: `${store} asks for a refundable security deposit of ${money(d.hold)}. It is held on your card, not charged.`,
            button: `Hold ${money(d.hold)} on my card`,
          }
        : null,
    notice = came
      ? `Thank you. Your payment went through${d.unmailed ? "." : ", and our email about it is on its way."}`
      : back === "held" && d.held
        ? "Thank you. Your security deposit is held on your card. You were not charged."
        : back === "held" && d.hold
          ? "Thank you. It can take a minute until your deposit shows here."
          : nothing && (guard || pays.length)
            ? notFound(nothing.hold)
            : back === "canceled" && (guard || pays.length)
              ? guard
                ? "You were not charged. You can try again."
                : "Your payment was not finished. You can try again."
              : "",
    just = !!accepted && !waits;
  const owed = row("Left to pay", due, true);
  return say({
    kind: waits ? "request" : due > 0 ? "reserved" : "paid",
    head: waits ? "Your request" : "Your booking",
    good: just || (came && due <= 0),
    notice,
    title: just
      ? "Your date is reserved!"
      : trying
        ? unsure(trying.hold).title
        : unheard || (waits && (d.paid || due <= 0 || !pays.length))
          ? d.paid || unheard
            ? "Your payment is in"
            : "Your request is in"
          : due <= 0
            ? "Paid in full"
            : part
              ? "Pay your booking deposit"
              : d.paid || !pays.length
                ? "Left to pay"
                : `Pay for your ${our.booking}`,
    text: just
      ? `${store} has your ${our.booking} for these dates.`
      : trying
        ? unsure(trying.hold).text
        : waits
          ? [
              `${store} still needs to confirm your booking.`,
              !d.paid &&
                pays.length > 0 &&
                (d.confirms
                  ? "Your payment confirms it, if everything is still free."
                  : "Payment alone does not confirm it."),
            ]
              .filter(Boolean)
              .join(" ")
          : due <= 0
            ? "Thank you. Nothing is left to pay."
            : {
                Reserved: "Your date is reserved.",
                Out: `You have your ${our.booking} now.`,
              }[d.status] || `Your ${our.booking} is over.`,
    pill: waits
      ? { text: "Requested", tone: "warn" }
      : due <= 0
        ? { text: "Paid", tone: "good" }
        : {
            text:
              {
                Reserved: "Reserved",
                Out: "Checked out",
              }[d.status] || "Returned",
            tone: d.status === "Reserved" ? "violet" : "quiet",
          },
    hold:
      waits && d.until && !d.paid && !came && !trying
        ? holdSaid(d.zone, d, our, pays.length > 0)
        : null,
    totals: !d.rows.length
      ? [d.paid > 0 && row("Paid", d.paid), due > 0 && owed].filter(Boolean)
      : d.paid > 0 && due > 0
        ? [row("Total", d.total), row("Paid", d.paid), owed]
        : d.paid > 0
          ? [sum, row("Paid", d.paid)]
          : part && !unheard
            ? [
                sum,
                row("Booking deposit due first", options[0]),
                row("Remaining balance", due - options[0]),
              ]
            : [sum],
    pays,
    guard,
    owes:
      due > 0 && !options.length && !came && !trying
        ? due < 50
          ? "An amount this small cannot be paid by card."
          : NO_CARDS
        : "",
    note:
      d.deposit && !d.hold
        ? `Your separate ${money(d.deposit)} refundable security deposit is not included in the ${our.booking} total.`
        : "",
  });
}
// "Jan 9 – 10", the heading of the card with the dates.
export const datesOf = (d) => whenOf(d).short;
