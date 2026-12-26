// What the page with Square's card field says (page.jsx), and what it hands to Square. The server
// tells how the page stands (server/card-page.mjs), and all the words are worked out here, because
// one rule holds for each of them: "You were not charged" is only said while nothing was sent, or
// after a clear no. Nothing is drawn.
import { currencyAmount } from "../../lib.js";
import { words } from "../../words.js";

export const LOST = "This card page is not valid. Open your booking to pay.",
  OFFLINE = "No connection. Check your internet and try again.",
  NO_FIELD =
    "The card field did not load. Check your connection and try again.",
  // The answer to a press got lost, and the page can be paid as before: the server never heard of
  // it, or its clear no is what got lost. The press may still be on its way, so this does not say
  // "not charged". Nobody pays twice then, as a page is only paid once. `fresh`: Square's field is a
  // new one and empty, as the page looked for a while.
  unheard = ({ hold }, fresh) =>
    `The connection was lost for a moment. We found no ${hold ? "hold" : "charge"} on your card. ${fresh ? "Enter it once more." : `You can ${hold ? "try" : "pay"} again.`}`;
// How long, in ms: until the field counts as not loaded, until somebody who waits for their bank
// is offered a new start, until the server counts as not answering (it answers within 22 seconds),
// between two looks, and until looking takes longer than usual.
export const WAITS = {
  field: 20000,
  bank: 90000,
  answer: 40000,
  look: 5000,
  usual: 300000,
};

// Which page it is, from what stands behind "#", or "".
export const pageOf = (hash) =>
  /^#[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(hash)
    ? hash.slice(1)
    : "";
// Where a press leads back to the booking. `card` is what it says there (due.js, sums.js).
export const backTo = (d, card) =>
  d.back + (card ? (d.back.includes("?") ? "&" : "?") + "card=" + card : "");

// What stands on the page, from top to bottom:
//
//   kind     "open", "asking", "done" or "ended"
//   eyebrow, title, text     `good` puts a check mark above them
//   amount   the large sum, or ""
//   pays, busy               the words of the button, and while it is at work
//   leads    {text, href}: a button to somewhere else instead, or null
//
// `long` is whether it takes longer than usual to find out how a try to pay ended, and `error`
// what the last one said.
export function cardPage(d, { long, error } = {}) {
  const our = words(d),
    { hold } = d,
    sum = currencyAmount(d.amount, d.currency, true),
    number = d.name.match(/ (#\d+)$/)?.[1],
    say = (more) => ({
      ...{ kind: d.state, good: false, text: "", amount: "", pays: "" },
      ...{ busy: "", leads: null, eyebrow: number ? "Booking " + number : "" },
      ...more,
    }),
    back = (text) => ({ text, href: backTo(d) });
  if (d.state === "asking")
    return say({
      title: "We do not know yet whether that worked",
      text: long
        ? "Please do not pay again. It takes longer than usual. You can close this page: we go on looking, and your booking shows what became of it."
        : "Please do not pay again. This page looks again by itself. It takes about two minutes.",
      busy: "Looking…",
      leads: long ? back("Open your booking") : null,
    });
  if (d.state === "done")
    return say({
      good: true,
      title: hold
        ? "Your security deposit is held. Thank you."
        : "Payment received. Thank you.",
      leads: { text: "Open your booking", href: d.to || backTo(d) },
    });
  if (d.state === "ended")
    return say(
      // Nothing was found, and Square never says that this is final.
      d.sure === false
        ? {
            title: hold
              ? "We found no hold on your card"
              : "We found no charge on your card",
            text: hold
              ? "You can try again. If a hold still shows up, the store hears of it and can release it."
              : "You can pay again. If a charge still shows up, the store hears of it and can refund it.",
            leads: back(hold ? "Try again" : "Pay again"),
          }
        : {
            title: "This card page has ended",
            text:
              error || "Nothing was charged here. Open your booking to pay.",
            leads: back("Open your booking"),
          },
    );
  return say({
    title: hold
      ? "Allow a hold for your security deposit"
      : /^Booking deposit #/.test(d.name)
        ? "Pay your booking deposit"
        : `Pay for your ${our.booking}`,
    text: hold
      ? `It is held on your card, not charged. The store releases it after your ${our.booking}, or tells you what it keeps and why.`
      : "",
    amount: sum,
    pays: hold ? `Hold ${sum} on my card` : `Pay ${sum}`,
    busy: hold ? "Holding…" : "Paying…",
  });
}

// What Square's field wants to know before it hands out the card's stand-in, with which the store
// can take this payment and nothing else. With the name on the card a bank asks fewer questions
// and declines less. It goes to Square with the card, and not to Relay.
export function asked(d, name) {
  const all = name.trim().split(/\s+/),
    family = all.length > 1 ? all.pop() : "";
  return {
    amount: (d.amount / 100).toFixed(2),
    currencyCode: d.currency,
    // Also for a hold: "STORE" would keep the card.
    intent: "CHARGE",
    customerInitiated: true,
    sellerKeyedIn: false,
    billingContact: {
      givenName: all.join(" "),
      ...(family && { familyName: family }),
      ...(d.country && { countryCode: d.country }),
    },
  };
}
// What came of that, when it was not the stand-in. Nothing was sent to the store then.
export function refused(r) {
  if (["Abort", "Cancel"].includes(r?.status))
    return "Your bank's question was not answered. You were not charged. Try again.";
  if (
    r?.status === "Invalid" ||
    r?.errors?.some((e) => e.type === "VALIDATION_ERROR")
  )
    return "Something in the card details is not right. You were not charged. Look at the number, the date, the code and the postal code.";
  return "Your card could not be read. You were not charged. Try again, or use another card.";
}

// The field in the colors of the store. These are all the names Square takes; it refuses a field
// with any other, and letters larger than 16px. Its own page has no Inter.
export function fieldStyle(value) {
  const [card, ink, muted, line, accent, bad] = [
      ...["--card", "--ink", "--muted", "--field", "--accent", "--bad"],
    ].map(value),
    message = (color) => ({ color });
  return {
    input: {
      backgroundColor: card,
      color: ink,
      fontFamily: "helvetica neue, sans-serif",
      // Safari zooms in on a field whose text is smaller.
      fontSize: "16px",
    },
    "input::placeholder": message(muted),
    "input.is-error": message(bad),
    ".input-container": {
      borderColor: line,
      borderRadius: value("--field-r"),
    },
    ".input-container.is-focus": { borderColor: accent },
    ".input-container.is-error": { borderColor: bad },
    ".message-text": message(muted),
    ".message-icon": message(muted),
    ".message-text.is-error": message(bad),
    ".message-icon.is-error": message(bad),
  };
}
