// Quotes a customer asked for (o.asked) and quotes Relay emailed (o.quote). Quotes signed
// through SignuDoc are in o.agreement. None of this is there on an ordinary draft.
import { date } from "./lib.js";
export const QUOTE_DAYS = 14;
// A quote request the store has not answered yet. Once its day has passed it no longer waits.
export const waiting = (o, today = date()) =>
  o.status === "Draft" &&
  !!o.asked &&
  !o.quote &&
  !o.agreement &&
  o.start >= today;
// Where a draft stands with its quote, or "" for a draft that has none.
export function quoteText(o, today = date()) {
  if (o.status !== "Draft" || !(o.asked || o.quote)) return "";
  const sent = o.quote?.status;
  if (sent === "accepted") return "Quote accepted, not reserved";
  if (sent === "sent")
    return o.quote.until < today ? "Quote ended" : "Quote sent";
  if (o.agreement) {
    if (o.agreement.accepted === "unconfirmed")
      return "Quote accepted, not reserved";
    return ["sent", "viewed"].includes(o.agreement.status)
      ? "Quote sent"
      : "Quote ended";
  }
  return sent ? "Quote ended" : "Quote request";
}
// The last day a quote sent today can be accepted, never after the rental starts.
export const quoteUntil = (o, today = date()) => {
  const until = date(QUOTE_DAYS, today);
  return o.start < until ? o.start : until;
};
