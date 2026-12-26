// Which requests wait for somebody at the store. The rows of "Needs attention" on Overview
// (attention.js), the number beside Orders and the bell go by the same requests().
import { firstDue, lapse, nowStamp, stamp } from "./lib.js";
import { codeGone } from "./ops.js";
import { waiting } from "./quotes.js";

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
