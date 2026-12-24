// Quotes a customer asked for (o.asked) and quotes Relay emailed (o.quote). Quotes signed
// through SignuDoc are in o.agreement. None of this is there on an ordinary draft.
import { date, dueNow, total } from "./lib.js";
export const QUOTE_DAYS = 14;
// How many quote requests a day are confirmed to one address. The page says it (Quotes.jsx).
export const COPIES = 3;
// A quote request the store has not answered yet. Once its day has passed it no longer waits.
export const waiting = (o, today = date()) =>
  o.status === "Draft" &&
  !!o.asked &&
  !o.quote &&
  !o.agreement &&
  o.start >= today;
// Sent, but the store changed the draft since and has to send it again.
const CHANGED = "Quote out of date";
// Where a draft stands with its quote, or "" for a draft that has none.
export function quoteText(o, today = date()) {
  if (o.status !== "Draft" || !(o.asked || o.quote)) return "";
  const sent = o.quote?.status;
  if (sent === "accepted") return "Quote accepted, not reserved";
  if (sent === "sent")
    return o.quote.until < today
      ? "Quote ended"
      : o.quote.outdated
        ? CHANGED
        : "Quote sent";
  if (o.agreement) {
    if (o.agreement.accepted === "unconfirmed")
      return "Quote accepted, not reserved";
    return !["sent", "viewed"].includes(o.agreement.status)
      ? "Quote ended"
      : o.agreement.outdated
        ? CHANGED
        : "Quote sent";
  }
  return sent ? "Quote ended" : "Quote request";
}
// What a customer who opens the link of an emailed quote can do with it: accept it ("open"),
// or not, because its days are over ("ended"), the store edited the draft since ("changed"),
// took it back or stopped ("closed"), or because they did already ("accepted").
export const quoteState = (o, today) =>
  o.quote.status === "accepted"
    ? "accepted"
    : o.quote.status !== "sent"
      ? "closed"
      : o.quote.until < today
        ? "ended"
        : o.quote.outdated
          ? "changed"
          : "open";
// The same for the customer, in their list of bookings: "" for a booking.
export const requestText = (o, today = date()) =>
  o.declined
    ? "Declined"
    : o.status !== "Draft"
      ? ""
      : {
          "Quote sent": "Quote sent, see your email",
          [CHANGED]: "The store is changing your quote",
          "Quote ended": "Quote ended",
          "Quote accepted, not reserved":
            "Quote accepted, the store will confirm",
        }[quoteText(o, today)] || "Quote requested";
// What a customer who accepts a draft as it is now has to pay first. Once something is paid
// the next payment is the rest, as everywhere else.
export const firstPayment = (s, o) => {
  const now = dueNow(s, o);
  return !o.paid ? now : now > o.paid ? total(o) - o.paid : 0;
};
// The last day a quote sent today can be accepted, never after the rental starts.
export const quoteUntil = (o, today = date()) => {
  const until = date(QUOTE_DAYS, today);
  return o.start < until ? o.start : until;
};
