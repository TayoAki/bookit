// The texts Relay sends a store's customers about a booking: when each one goes, its standard
// words, and what may be in it. The owner can change the words and switch a kind off on the
// Connections page; server/texts.mjs writes and sends them.
import { currencyAmount, date } from "./lib.js";
import { hasLeg } from "./stops.js";
import { words, worded } from "./words.js";
const booking = {
  first_name: "First name",
  store_name: "Store name",
  booking_number: "Booking number",
  start: "Start",
  end: "End",
  store_phone: "Your phone number",
};
// textKindsFor(our) has them in a store's own words. textKinds is for the rest: which kinds
// there are, their fields and which are hidden.
export const textKindsFor = worded((our) => ({
  confirmed: {
    name: "Booking confirmed",
    when: "When a booking is confirmed, and again when its dates or times change",
    fields: booking,
    text: "{store_name}: booking #{booking_number} is confirmed for {start}.",
  },
  tomorrow: {
    name: "Pickup or delivery tomorrow",
    when: `The day before the ${our.booking} starts`,
    fields: { ...booking, handoff: "Pickup or delivery" },
    text: "{store_name}: your {handoff} is tomorrow, {start}. Questions? Call {store_phone}.",
  },
  onway: {
    name: "On our way",
    when: "When you or your crew press the button on a delivery. It goes at once",
    fields: { ...booking, task: "Set up or collect" },
    text: "{store_name}: we are on our way to {task}.",
  },
  overdue: {
    name: "Late return",
    when: "Once, the day after a pickup order was due back",
    fields: booking,
    text: "{store_name}: booking #{booking_number} was due back {end}. Please bring it back or call {store_phone}.",
  },
  balance: {
    name: "Balance due",
    when: `The number of days before the ${our.booking} that you chose under Settings, or when you press Text the balance`,
    fields: { ...booking, balance: "Balance", pay: "Payment link" },
    text: "{store_name}: {balance} is still due for booking #{booking_number}. {pay}",
  },
  // No switch and no other words: the phone companies ask for the first, the owner sends the
  // second to try things, and the last is what a customer wrote.
  hello: {
    name: "First text",
    hidden: true,
    fields: booking,
    text: "{store_name}: you will get texts about your bookings. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to stop.",
  },
  test: {
    name: "Test",
    hidden: true,
    fields: booking,
    text: "{store_name}: this is a test. Your texts are working.",
  },
  reply: { name: "Their text", hidden: true, fields: {}, text: "" },
}));
export const textKinds = textKindsFor(words());
export const ownKinds = Object.keys(textKinds).filter(
  (k) => !textKinds[k].hidden,
);
// One kind as this store has it. `data` is what its connection keeps. The functions below take
// the store's words last: whoever leaves them out gets Relay's own.
export function textSetup(data, kind, our = words()) {
  const own = data?.own?.[kind] || {};
  return {
    on: own.on ?? true,
    text: own.text || textKindsFor(our)[kind].text,
    edited: !!own.text,
  };
}

// Whether somebody can be on the way for a leg of this order: to bring it, from the day
// before it starts, or to collect it, from its last day on.
export const canOnWay = (o, leg, today) =>
  hasLeg(o, leg) &&
  (leg === "out"
    ? o.status === "Reserved" && date(-1, o.start) <= today && o.end >= today
    : o.status === "Out" && o.end <= today);

// ---- Words
// Curly quotes, long dashes and the like make a text more than twice as long, so they go.
export const straight = (text) =>
  String(text ?? "")
    .replace(/[\u2018-\u201b\u2032]/g, "'")
    .replace(/[\u201c-\u201f\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
export const STOP = "Reply STOP to stop.";
const field = /\{([^{}]*)\}/g;
// The words with the booking's own facts in them. A sentence about something the store or the
// booking does not have is left out; a question belongs to the sentence after it.
export function fillText(kind, wording, values, our = words()) {
  const write = (text) =>
      straight(text)
        .split(/(?<=[.!])\s+/)
        // Without a first name "Hi {first_name}," is still a greeting.
        .map((v) =>
          values.first_name ? v : v.replace(/ ?\{first_name\}/g, ""),
        )
        .filter((v) => [...v.matchAll(field)].every(([, k]) => values[k]))
        .map((v) => v.replace(field, (_, k) => straight(values[k])))
        .join(" ")
        .trim(),
    store = straight(values.store_name),
    said = write(wording) || write(textKindsFor(our)[kind].text);
  return [
    store && !said.toLowerCase().includes(store.toLowerCase()) && store + ":",
    said,
    kind !== "hello" && STOP,
  ]
    .filter(Boolean)
    .join(" ");
}
// The characters every phone network knows. The last nine take the room of two, and one
// character outside them makes the whole text use the long alphabet.
const known =
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
  double = "^{}\\[~]|€";
// How many texts the phone companies count it as, and how many characters it takes.
export function segments(text) {
  const list = [...String(text)],
    long = list.some((c) => !known.includes(c) && !double.includes(c)),
    sizes = list.map((c) => (long ? c.length : double.includes(c) ? 2 : 1)),
    count = sizes.reduce((n, v) => n + v, 0);
  if (count <= (long ? 70 : 160)) return { parts: 1, count, long };
  let parts = 1,
    room = long ? 67 : 153;
  for (const n of sizes) {
    // A character is never cut in two.
    if (n > room) {
      parts++;
      room = long ? 67 : 153;
    }
    room -= n;
  }
  return { parts, count, long };
}
export function countText(text) {
  const { parts, count, long } = segments(text);
  return (
    (parts === 1 ? "1 text" : parts + " texts") +
    ", " +
    count +
    " characters" +
    (long ? ". Emoji and some symbols make texts longer." : "")
  );
}
// Values to show and count a text with. `link` is a payment link of the usual length.
export const textSample = ({
  store,
  phone,
  currency,
  link,
  our = words(),
}) => ({
  first_name: "Dana",
  store_name: store,
  booking_number: "1024",
  start: "Sat, Jan 10 at 10 AM",
  end: "Sun, Jan 11 at 4 PM",
  store_phone: phone,
  handoff: "delivery",
  task: `set up your ${our.booking}`,
  balance: currencyAmount(24000, currency),
  pay: "Pay here: " + link,
});
// Checks an owner's words and returns them, or "" when they are the standard ones.
export function cleanText(kind, text, sample, our = words()) {
  const refuse = (message) => {
      throw Object.assign(Error(message), { status: 400 });
    },
    said = straight(text);
  if (!said) refuse("Write something, or switch this text off.");
  if (said.length > 300) refuse("Keep the words to 300 characters.");
  for (const [all, name] of said.matchAll(field)) {
    if (textKinds[kind].fields[name]) continue;
    refuse(
      Object.values(textKinds).some((v) => v.fields[name])
        ? all + " does not work in this text."
        : all + " is not a field Relay knows.",
    );
  }
  if (/\b(bit\.ly|tinyurl\.com|goo\.gl|t\.co|ow\.ly|is\.gd)\b/i.test(said))
    refuse(
      "Phone companies block short links like this. Use the full address.",
    );
  const { parts } = segments(fillText(kind, said, sample, our));
  if (parts > 3) refuse("Keep it to 3 texts. This one is " + parts + ".");
  return said === textKindsFor(our)[kind].text ? "" : said;
}

// ---- Permission
// What stands beside the box customers tick. `free` is only true where they book.
export const agreeText = "Text me about my booking";
export const agreeNote = (store) =>
  store +
  " sends texts about your bookings, such as a reminder the day before. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to stop.";
export const FREE = "You can book without this.";
// The words kept with their yes.
export const agreed = (store, free) =>
  [agreeText + ".", agreeNote(store), free && FREE].filter(Boolean).join(" ");

// What somebody means who texts the store: "stop" for the words the phone companies act on
// themselves, "asked" for the same in their own words, "start", "yes", "help", or "".
export function meaning(text) {
  const said = straight(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/^(stop|stopall|unsubscribe|cancel|end|revoke|optout|quit)$/.test(said))
    return "stop";
  if (/^(start|unstop)$/.test(said)) return "start";
  if (/^(help|info)$/.test(said)) return "help";
  if (said === "yes") return "yes";
  return /^(please |pls )?(stop|quit|arrêt|arret|no more)( all| it| now| this| please| pls| thanks| thank you)*$/.test(
    said,
  ) ||
    /^(por favor )?(alto|basta|parar?|detener|no m[aá]s)( por favor| ya)*$/.test(
      said,
    ) ||
    /\bno (quiero )?(recibir )?(m[aá]s )?(mensajes|textos)\b|\bno me (manden?|env[ií]en?) (m[aá]s )?(mensajes|textos)\b|\bno me escriban?\b/.test(
      said,
    ) ||
    // Somebody else has this number, or it was typed wrong.
    /\bwrong (number|person|phone)\b(?! of)/.test(said) ||
    /\b(stop(?! (by|in|at|over)\b)|quit)\b.{0,20}\b(text\w*|messag\w*)\b|\bno more (of )?(these |your )?(text|messag)/.test(
      said,
    ) ||
    /\b(do(n'?t| not)|never|stop) (ever )?(text|texting|message|messaging|contact|contacting)\b/.test(
      said,
    ) ||
    /\bunsubscribe\b|\bopt(ing)? (me )?out\b|\b(remove me|take me off|leave me alone)\b/.test(
      said,
    )
    ? "asked"
    : "";
}
