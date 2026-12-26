// The emails a store's customers get, shared by the Emails page (Emails.jsx), the server
// that sends them (server/letters.mjs) and the worker that decides who is due one
// (server/emails.mjs). An owner can switch each one off, change its timing and rewrite its
// subject and message. Relay always adds the booking details, the button and, on offers,
// the postal address and the unsubscribe link, so no wording can lose them.
import { cleanDocument, inline, p } from "./contract.js";
import { date, dayText } from "./lib.js";
import { words, worded } from "./words.js";

// Blanks Relay fills in.
const blanks = worded((our) => ({
  first_name: "First name",
  customer_name: `${our.Person} name`,
  store_name: "Store name",
  store_email: "Store email",
  booking_number: "Booking number",
  event_day: "Event day",
  start: "Start",
  end: "End",
  items: our.Items,
  place: "Delivery address or pickup",
  total: "Total",
  paid: "Paid so far",
  balance: "Left to pay",
}));
const happened = { update: "What happened" };
export const emailGroups = [
  "Before they book",
  "The booking",
  "The event",
  "Afterwards",
  "If plans change",
];
const days = (value, min, max, text) => ({
  value,
  min,
  max,
  unit: "days",
  text,
});

// In the order a customer gets them. `offer` marks the ones that ask for business: they
// start off, need permission in some countries and carry an unsubscribe link. Those with
// `joined` go only to people who said yes to offers themselves, in every country: the
// company that sends Relay's email asks for that, and all stores share one account there.
// `why` tells someone why they got it, where the usual sentence is not true.
//
// kindsFor(our) has the texts in a store's own words. emailKinds is for the rest: which
// kinds there are, their fields, timing and rules.
export const kindsFor = worded((our, booking = blanks(our)) => ({
  welcome: {
    name: "Welcome",
    group: 0,
    offer: true,
    when: "Right after someone joins your email list",
    fields: {
      first_name: booking.first_name,
      store_name: booking.store_name,
      store_email: booking.store_email,
    },
    subject: "Welcome to {store_name}",
    body: [
      "Hi {first_name},",
      `Thank you for joining our list. We will write when there is something worth knowing: new ${our.items}, open dates and offers.`,
    ],
  },
  asked: {
    name: "Quote request received",
    group: 0,
    when: `When ${our.a("person")} asks for a quote`,
    fields: booking,
    subject: "We got your quote request",
    body: [
      "Hi {first_name},",
      "Thank you for asking {store_name} for a quote. We will check your dates and write back with a price. Nothing is booked yet.",
    ],
  },
  cart: {
    name: "Unfinished booking",
    group: 0,
    offer: true,
    when: "To someone who asked at checkout for a link to their cart and did not book",
    timing: {
      hours: {
        value: 3,
        min: 1,
        max: 48,
        unit: "hours",
        text: "after they leave",
      },
    },
    fields: {
      first_name: booking.first_name,
      store_name: booking.store_name,
      store_email: booking.store_email,
      event_day: booking.event_day,
      items: booking.items,
    },
    why: "You get this because you ticked the box at checkout to be sent your cart.",
    hint: `While this email is on, checkout shows a box your ${our.person} can tick to get it. Relay keeps nothing about people who do not tick it.`,
    subject: "Your cart at {store_name}",
    body: [
      "Hi {first_name},",
      "You asked us to send you the cart you were filling. Nothing is booked or held for you yet.",
    ],
  },
  quote: {
    name: "Quote follow-up",
    group: 0,
    offer: true,
    when: "While a quote is waiting for an answer",
    timing: {
      after: days(2, 1, 14, "after you send it"),
      before: days(2, 1, 10, "before it runs out"),
    },
    fields: { ...booking, quote_until: "Quote open until" },
    subject: "Your quote for {event_day}",
    body: [
      "Hi {first_name},",
      "We are checking in about your quote. It is open until {quote_until}.",
      "Is there a question, or something to change? Reply to this email.",
    ],
  },
  requested: {
    name: "Booking request received",
    group: 1,
    when: `When ${our.a("person")} books in your store and does not pay by card right away`,
    hint: "Whoever can pay by card on the page has ten minutes for it, or until the card page closes. If they pay, this email does not go out: the one about the payment says it all. While you have that one switched off, this one says what was paid.",
    fields: booking,
    subject: "We got your booking request #{booking_number}",
    body: [
      "Hi {first_name},",
      "Thank you for your booking request with {store_name}. Here is what you asked for.",
    ],
  },
  finish: {
    name: "Finish your booking",
    group: 1,
    when: "When a payment or a signature is still missing",
    timing: {
      hours: {
        value: 6,
        min: 1,
        max: 48,
        unit: "hours",
        text: "before an unpaid hold ends",
      },
      days: days(5, 1, 30, "before the event, if the agreement is not signed"),
    },
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: [
      "Hi {first_name},",
      "Your booking with {store_name} still needs one step from you.",
    ],
  },
  reserved: {
    name: "Booking confirmed",
    group: 1,
    when: "When a booking is confirmed, by you or by a payment, or changed after that",
    hint: "If a payment by card confirms the booking, this is the only email about it. It then also says what was paid, and has the invoice if an automation made one. While this email is off, Payment received goes out instead.",
    fields: { ...booking, ...happened },
    subject: "{update}: {event_day}",
    body: ["Hi {first_name},", "{update}. Here is what we have down for you."],
  },
  paid: {
    name: "Payment received",
    group: 1,
    when: "When a payment comes in, unless Booking confirmed already says so",
    hint: "If a payment by card also confirms the booking, only Booking confirmed goes out, with the payment in it. While that email is off, this one says that the booking is confirmed.",
    fields: { ...booking, ...happened },
    subject: "{update}",
    body: ["Hi {first_name},", "Thank you. We received your payment."],
  },
  balance: {
    name: "Balance due",
    group: 1,
    when: `The number of days before the ${our.booking} that you chose under Settings, or when you press Email the balance`,
    fields: { ...booking, ...happened },
    subject: "{update} for booking #{booking_number}",
    body: ["Hi {first_name},", "Here is what is left to pay for your booking."],
  },
  ready: {
    name: "Get ready",
    group: 2,
    when: `Before the event, with what each ${our.thing} needs`,
    timing: { days: days(3, 2, 14, "before the event") },
    fields: booking,
    subject: `Your ${our.booking} is coming up on {event_day}`,
    body: [
      "Hi {first_name},",
      "Your booking is almost here. Please check the details below, and reply if anything has changed.",
    ],
  },
  tomorrow: {
    name: "Pickup or delivery tomorrow",
    group: 2,
    when: `The day before the ${our.booking} starts`,
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: ["Hi {first_name},", "See you tomorrow. Here are the details."],
  },
  out: {
    name: "Picked up or delivered",
    group: 2,
    when: "When you hand the order over",
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: [
      "Hi {first_name},",
      "Your order is with you now. We hope it goes well.",
    ],
  },
  extended: {
    name: "Return changed",
    group: 2,
    when: `When you change the end of ${our.a("booking")} that is out`,
    fields: { ...booking, ...happened },
    subject: "{update}: {end}",
    body: ["Hi {first_name},", `Your ${our.booking} now ends {end}.`],
  },
  back: {
    name: "Return or collection tomorrow",
    group: 2,
    when: `The day before the ${our.booking} ends`,
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: [
      "Hi {first_name},",
      `Your ${our.booking} ends tomorrow. Please have everything ready.`,
    ],
  },
  overdue: {
    name: "Return overdue",
    group: 2,
    when: "Every day until a late pickup order is back",
    fields: booking,
    subject: "Return overdue: booking #{booking_number}",
    body: [
      "Hi {first_name},",
      "Your return was due on {end}. Please bring everything back today, or reply to tell us when you can.",
    ],
  },
  returned: {
    name: "Returned or collected",
    group: 3,
    when: "When the order is back with you",
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: ["Hi {first_name},", `Thank you for ${our.doing} with {store_name}.`],
  },
  missing: {
    name: `Missing or broken ${our.items}`,
    group: 3,
    when: "When you set or change a charge for them",
    fields: booking,
    subject: `Missing or broken ${our.items}: booking #{booking_number}`,
    body: [
      "Hi {first_name},",
      `Here is an update on the ${our.items} you returned.`,
    ],
  },
  charge: {
    name: "Charge added",
    group: 3,
    when: "When you add a charge to an order that is out or back, take one back or lower its price",
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: ["Hi {first_name},", "There is a change to what your booking costs."],
  },
  review: {
    name: "Thank you, please review us",
    group: 3,
    offer: true,
    when: "Once everything is back and paid",
    timing: { days: days(1, 1, 7, "after everything is back") },
    fields: booking,
    subject: "How was it, {first_name}?",
    body: [
      "Hi {first_name},",
      `Thank you for ${our.doing} with {store_name}. Would you leave us a short review? It helps other people find us.`,
    ],
  },
  rain: {
    name: "Rain check ending",
    group: 3,
    when: "Before an unused rain check runs out",
    timing: { days: days(30, 7, 90, "before it runs out") },
    fields: {
      ...booking,
      rain_amount: "Rain check left",
      rain_until: "Rain check ends",
    },
    subject: "Your rain check ends on {rain_until}",
    body: [
      "Hi {first_name},",
      "You still have {rain_amount} to use with {store_name}. Choose a new date before {rain_until}.",
    ],
  },
  again: {
    name: "Book again",
    group: 3,
    offer: true,
    joined: true,
    when: "Before the same time next year, to people on your email list who have not booked yet",
    timing: {
      weeks: {
        value: 6,
        min: 2,
        max: 20,
        unit: "weeks",
        text: "before the same date a year later",
      },
    },
    // Events that come once.
    skip: "wedding, funeral, memorial service, celebration of life, baby shower, gender reveal",
    fields: {
      first_name: booking.first_name,
      customer_name: booking.customer_name,
      store_name: booking.store_name,
      store_email: booking.store_email,
      items: booking.items,
      last_event: "Last year’s day",
      next_event: "Same day this year",
    },
    subject: "Is {last_event} coming around again?",
    body: [
      "Hi {first_name},",
      `Last year you booked with {store_name}. If you are planning it again, now is a good time to book: {next_event} is still open for the ${our.items} below.`,
    ],
  },
  canceled: {
    name: "Booking canceled",
    group: 4,
    when: "When a booking is canceled",
    fields: booking,
    subject: "Booking #{booking_number} is canceled",
    body: ["Hi {first_name},", "Your booking has been canceled."],
  },
  refused: {
    name: "Quote request declined",
    group: 4,
    when: "When you decline a quote request",
    fields: booking,
    subject: "About your request for {event_day}",
    body: [
      "Hi {first_name},",
      "Thank you for asking us. We cannot take this one.",
    ],
  },
  lapsed: {
    name: "Hold ended",
    group: 4,
    when: "When an unpaid request runs out of time",
    fields: booking,
    subject: "Your hold for {event_day} has ended",
    body: [
      "Hi {first_name},",
      `We could not keep holding booking #{booking_number}, so its ${our.items} are open to other ${our.people} again. Still want them? Reply and we will see what we can do.`,
    ],
  },
  refund: {
    name: "Refund",
    group: 4,
    when: "When you refund a payment",
    fields: { ...booking, ...happened },
    subject: "{update}",
    body: ["Hi {first_name},", "We have refunded you."],
  },
  credit: {
    name: "Rain check used",
    group: 4,
    when: "When you use a rain check for a booking",
    fields: booking,
    subject: "Rain check applied to booking #{booking_number}",
    body: ["Hi {first_name},", "We used your rain check for this booking."],
  },
  // One email to many people, written on the Announcements tab.
  news: {
    name: "Announcement",
    hidden: true,
    offer: true,
    joined: true,
    when: "One email to people on your list",
    fields: {
      first_name: booking.first_name,
      store_name: booking.store_name,
      store_email: booking.store_email,
    },
    why: "You get this because you signed up for our emails.",
    subject: "News from {store_name}",
    body: ["Hi {first_name},", ""],
  },
  // Not on the Emails page: these answer something a person just did, so they have no
  // switch, and the store follows up the last one in person.
  quoted: {
    name: "Quote",
    hidden: true,
    always: true,
    fields: booking,
    subject: "Your quote for {event_day}",
    body: [
      "Hi {first_name},",
      "Here is your quote. Look it over and accept it with the button below.",
    ],
  },
  link: {
    name: "Payment link",
    hidden: true,
    always: true,
    fields: booking,
    subject: "Payment link for booking #{booking_number}",
    body: ["Hi {first_name},", "You can pay by card with the button below."],
  },
  hold: {
    name: "Security deposit request",
    hidden: true,
    always: true,
    fields: booking,
    subject: "Security deposit for booking #{booking_number}",
    body: [
      "Hi {first_name},",
      "Please allow a hold on your card for the security deposit, with the button below. It is not a payment: nothing is charged now.",
    ],
  },
  invoice: {
    name: "Invoice",
    hidden: true,
    always: true,
    fields: { ...booking, ...happened },
    subject: "{update} from {store_name}",
    body: ["Hi {first_name},", "Here is your invoice."],
  },
  kept: {
    name: "Security deposit kept",
    hidden: true,
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: [
      "Hi {first_name},",
      "We kept this amount from your security deposit. Reply to this email if you have a question about it.",
    ],
  },
  released: {
    name: "Security deposit released",
    hidden: true,
    fields: { ...booking, ...happened },
    subject: "{update}: booking #{booking_number}",
    body: [
      "Hi {first_name},",
      "We let go of the hold on your card for the security deposit. Nothing was charged. Your bank may need a few days to show that.",
    ],
  },
  // Takes back the "Picked up or delivered" email.
  undone: {
    name: "Not handed over yet",
    hidden: true,
    fields: booking,
    subject: "Correction: booking #{booking_number}",
    body: [
      "Hi {first_name},",
      "We wrote that your order is with you. That was a mistake, and we are sorry. Your booking stands as it was.",
    ],
  },
  accepted: {
    name: "Quote accepted, not confirmed",
    hidden: true,
    fields: booking,
    subject:
      "Quote accepted: the store will contact you to confirm your booking",
    body: [
      "Hi {first_name},",
      "Thank you for accepting our quote. We will contact you to confirm your booking.",
    ],
  },
}));
export const emailKinds = kindsFor(words());
const defaults = (known) => ({
  subject: inline([known.subject]),
  body: { type: "doc", content: known.body.map((v) => p(v)) },
});

export const HOURS = { from: 9, to: 18 };
export const SIGNUP = {
  title: "Hear about open dates and offers",
  text: "Join our email list. We write now and then, and you can leave at any time.",
  button: "Sign me up",
  delay: 15,
};
// "2 days after you send it, and 2 days before it runs out".
export const timingText = (kind, timing) =>
  Object.entries(emailKinds[kind].timing || {})
    .map(([k, { unit, text }]) => {
      const n = timing[k];
      return n + " " + (n === 1 ? unit.replace(/s$/, "") : unit) + " " + text;
    })
    .join(", and ");
// The quote reminder used to say this in its own words, so wording that was saved then
// still does. A quote that Relay emails itself is not sent again, and for the others
// followUpEmail() adds the sentence.
const RESENT =
  "We have just sent it to you again in a separate email, with a button to accept it.";
// The same wording without a sentence, which bold or italics may have cut into pieces.
function without(doc, sentence) {
  const cut = (n) => {
    if (!["paragraph", "heading"].includes(n.type)) {
      const content = n.content?.map(cut).filter(Boolean);
      return content?.length === 0 ? null : { ...n, content };
    }
    const said = (n.content || [])
        .map((v) => (v.type === "text" ? v.text : "\u0000"))
        .join(""),
      from = said.indexOf(sentence);
    if (from < 0) return n;
    let to = from + sentence.length,
      at = 0;
    if (said[to] === " ") to++;
    const content = n.content.flatMap((v) => {
      const start = at;
      at += v.type === "text" ? v.text.length : 1;
      if (v.type !== "text") return [v];
      const text =
        v.text.slice(0, Math.max(0, from - start)) +
        v.text.slice(Math.max(0, to - start));
      return text ? [{ ...v, text }] : [];
    });
    return content.length ? { ...n, content } : null;
  };
  return cut(doc) || { type: "doc", content: [{ type: "paragraph" }] };
}
// One email as this store has it: Relay's own version with the owner's changes over it.
export function emailSetup(w, kind) {
  const known = kindsFor(words(w.data?.settings))[kind],
    own = w.emails?.kinds?.[kind] || {},
    timing = Object.fromEntries(
      Object.entries(known.timing || {}).map(([k, v]) => [
        k,
        own.timing?.[k] ?? v.value,
      ]),
    );
  return {
    ...defaults(known),
    ...(own.subject ? { subject: own.subject, body: own.body } : {}),
    edited: !!own.subject,
    timing,
    ...(kind === "quote" && own.body
      ? { body: without(own.body, RESENT) }
      : {}),
    ...(known.skip ? { skip: own.skip ?? known.skip } : {}),
    on: known.offer
      ? !!own.on
      : !!known.always || (w.prefs?.notify !== false && (own.on ?? true)),
  };
}

const LIMITS = { characters: 5000, nodes: 600, depth: 8 };
const blocks = ["paragraph", "heading", "bulletList", "orderedList"];
const inlines = ["text", "hardBreak", "field"];
const holds = {
  doc: blocks,
  paragraph: inlines,
  heading: inlines,
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: ["paragraph", "bulletList", "orderedList"],
};
// Checks an owner's wording and returns it built from known pieces only.
export function cleanEmail(kind, { subject, body }, coupons = []) {
  const refuse = (message) => {
    throw Object.assign(Error(message), { status: 400 });
  };
  const { fields, name } = emailKinds[kind],
    noun = "message";
  const clean = {
    subject: cleanDocument(
      { type: "doc", content: [{ type: "paragraph", content: subject }] },
      {
        noun: "subject",
        fields,
        limits: { characters: 150, nodes: 60, depth: 4 },
        holds: { doc: ["paragraph"], paragraph: ["text", "field"] },
      },
    ).content[0].content.map(({ marks, ...v }) =>
      v.type === "text" ? { ...v, text: v.text.replace(/\s+/g, " ") } : v,
    ),
    body: cleanDocument(body, { noun, fields, limits: LIMITS, holds }),
  };
  // Google takes down reviews that were given for a reward, and can act against the store.
  if (kind === "review") {
    const said = (
      plain(clean.subject, {}) +
      " " +
      emailText(clean.body, {})
    ).toLowerCase();
    if (
      /\b(coupon|discount|voucher|gift card|promo code)\b|% off/.test(said) ||
      coupons.some((c) =>
        said.split(/[^\p{L}\p{N}_-]+/u).includes(String(c).toLowerCase()),
      )
    )
      refuse(
        "“" +
          name +
          "” cannot offer a coupon or discount. Google removes reviews that were given for a reward.",
      );
  }
  return clean;
}

// ---- What people type about themselves. Anybody can book under the email address of
// somebody else, so a name or an address must not bring a link into an email or a text.
// Mail programs also make a link of "example.com": a space after the dot stops that.
export const noLinks = (v) =>
  String(v ?? "")
    .replace(/\p{L}[\w+.-]*:[\\/]{2}\S*|\bwww\.\S*/giu, "")
    .replace(/(?<=\S)[.。．｡](?=\p{L}{2})/gu, "$& ")
    .replace(/ {2,}/g, " ")
    .trim();
// What to call somebody, or "" when that is a link or goes on and on. "Hi Smith," is wrong
// for Smith Events LLC.
export function firstName({ first, customerType, name } = {}) {
  const said =
    first ||
    (customerType === "Company"
      ? ""
      : String(name || "")
          .trim()
          .split(/\s+/)[0]);
  return said.length > 30 || /[/@:\\]|\.[^.]{2}/.test(said) ? "" : said;
}

// Text with its fields filled in. A field with nothing in it takes the space before it
// along, so "Hi {first_name}," reads "Hi," when the name is not known.
export const plain = (nodes, values) =>
  (nodes || [])
    .map((n) =>
      n.type === "text"
        ? n.text
        : n.type === "hardBreak"
          ? "\n"
          : (values[n.attrs.name] ?? "") || "\u0000",
    )
    .join("")
    .replace(/ ?\u0000/g, "")
    .trim();
export function emailText(doc, values) {
  const block = (n, indent = "") => {
    if (n.type === "bulletList" || n.type === "orderedList")
      return n.content
        .map(
          (item, i) =>
            indent +
            (n.type === "orderedList"
              ? (n.attrs?.start ?? 1) + i + ". "
              : "- ") +
            item.content
              .map((v) => block(v, indent + "  "))
              .join("\n")
              .trimStart(),
        )
        .join("\n");
    return indent + plain(n.content, values);
  };
  return doc.content.map((n) => block(n)).join("\n\n");
}
const escape = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export { escape as escapeHtml };
export function emailHtml(doc, values) {
  const tags = { bold: "strong", italic: "em", underline: "u", strike: "s" };
  const run = (nodes) =>
    (nodes || [])
      .map((n) => {
        const text =
          n.type === "hardBreak"
            ? "<br>"
            : n.type === "field"
              ? escape(values[n.attrs.name] || "\u0000")
              : escape(n.text);
        return (n.marks || []).reduce(
          (v, m) =>
            tags[m.type] ? `<${tags[m.type]}>${v}</${tags[m.type]}>` : v,
          text,
        );
      })
      .join("")
      .replace(/ ?((?:<[^>]+>)*)\u0000/g, "$1");
  const block = (n) => {
    const align = n.attrs?.textAlign ? `text-align:${n.attrs.textAlign};` : "";
    if (n.type === "heading")
      return `<p style="margin:0 0 12px;font-size:19px;line-height:1.35;font-weight:700;${align}">${run(n.content)}</p>`;
    if (n.type === "paragraph")
      return `<p style="margin:0 0 14px;${align}">${run(n.content)}</p>`;
    const tag = n.type === "orderedList" ? "ol" : "ul";
    return `<${tag}${n.attrs?.start > 1 ? ` start="${n.attrs.start}"` : ""} style="margin:0 0 14px;padding-left:22px">${n.content
      .map((item) => `<li>${item.content.map(block).join("")}</li>`)
      .join("")}</${tag}>`;
  };
  return doc.content.map(block).join("");
}

// ---- Offers: who may get them, by the country the store is in.
// Sources: the FTC's CAN-SPAM guide; Canada's Act S.C. 2010, c. 23, sections 6 and 10
// (a purchase or lease within two years, an inquiry within six months); the ICO's guide
// to electronic mail marketing. Everywhere else only people who agreed.
export const offerRules = {
  "United States": "anyone who has not unsubscribed",
  Canada:
    "people who signed up, people who booked in the last two years, and people who asked for a quote in the last six months",
};
// The country as the list above spells it: a business may have typed "USA".
export const countryName = (v) => {
  const name = String(v || "").trim();
  return /^(u\.?s\.?(a\.?)?|united states of america|america)$/i.test(name)
    ? "United States"
    : /^(ca|can)$/i.test(name)
      ? "Canada"
      : name;
};
export const offerRule = (country) =>
  offerRules[countryName(country)] || "people who signed up";
// Why this store cannot send any offer now, or "".
export const storeStop = (w) =>
  w.plan === "Starter"
    ? "Offers need the Growth or Pro plan."
    : !w.config?.address || !w.config?.country
      ? "Add your postal address and country first."
      : w.emails?.paused
        ? "Relay paused this store's offers after spam reports."
        : "";
// Why this address may not get an offer now, or "" when it may. `rented` and `asked` are
// the latest days they rented something and asked for a quote.
export function offerStop(w, contact, { rented, asked } = {}, today = date()) {
  const stop = storeStop(w);
  if (stop) return stop;
  if (contact?.unsubscribed) return "They unsubscribed.";
  if (contact?.bounced) return "Email to this address bounces.";
  const country = countryName(w.config.country);
  if (contact?.consent || country === "United States") return "";
  const months = (n) => {
    const d = new Date(today + "T12:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - n);
    return d.toISOString().slice(0, 10);
  };
  if (
    country === "Canada" &&
    ((rented && rented > months(24)) || (asked && asked > months(6)))
  )
    return "";
  return "They have not signed up for offers.";
}

// ---- The sign-up form in the store.
// What a store's coupon gives, in words, or "" when it cannot be used now.
export function couponText(d, code, today = date()) {
  const v = (d.coupons || []).find((c) => c.name === code);
  if (
    !code ||
    !v?.enabled ||
    d.settings.noCodes ||
    (v.end && v.end < today) ||
    (v.limit &&
      d.orders?.filter(
        (o) => o.code === code && !["Canceled", "Draft"].includes(o.status),
      ).length >= v.limit)
  )
    return "";
  const sum = (cents) =>
    (d.settings.currency || "USD") +
    " " +
    (cents / 100).toFixed(cents % 100 ? 2 : 0);
  return [
    (v.kind === "Percentage" ? v.value / 100 + "%" : sum(v.value)) +
      " off" +
      (v.minimum ? " orders from " + sum(v.minimum) : ""),
    v.scope?.startsWith("Specific") && `on some ${words(d.settings).things}`,
    v.end && "for dates until " + dayText(v.end),
  ]
    .filter(Boolean)
    .join(", ");
}
// What sits beside the box people tick at checkout or on their account.
export const offersText = (store) =>
  "Email me offers and news from " + store + ". I can unsubscribe any time.";
// Whether this address gets offers as things stand, for the box on a customer's account.
export const getsOffers = (w, contact, standing, today) =>
  contact?.consent && !contact.unsubscribed
    ? true
    : offerStop(w, contact, standing, today) === "";
export const consentText = (store) =>
  "By signing up you agree to get offers and news from " +
  store +
  " by email. You can unsubscribe at any time.";
// What the public store page shows, or null when the store does not collect sign-ups.
export function signupView(w, today) {
  const s = w.emails?.signup;
  if (!s || (!s.popup && !s.footer) || storeStop(w)) return null;
  const { title, text, button, delay } = { ...SIGNUP, ...s };
  return {
    popup: !!s.popup,
    footer: !!s.footer,
    title,
    text,
    button,
    delay,
    offer: couponText(w.data, s.coupon, today),
    consent: consentText(w.data.settings.name),
  };
}
// Hours a store can choose, as people say them.
export const hourText = (h) =>
  h % 24 === 0
    ? "midnight"
    : h === 12
      ? "noon"
      : (h % 12) + (h < 12 ? " AM" : " PM");
// Who an announcement goes to, in words. Everyone in it signed up for offers.
export function audienceText(d, a) {
  if (a?.who !== "customers") return "Everyone who signed up";
  const things = [
    ...(a.items || [])
      .map((id) => d.products.find((p) => p.id === id)?.name)
      .filter(Boolean),
    ...(a.categories || []),
  ];
  return (
    `Past ${words(d.settings).people} who signed up` +
    (things.length ? ", who booked " + things.join(" or ") : "") +
    (a.months
      ? ", with no booking for " +
        a.months +
        (a.months === 1 ? " month" : " months")
      : "")
  );
}
// The box at checkout to be sent a link to this cart, or null when the store does not send
// one. `from` is who writes, which Canada wants said with the address.
export function cartView(w) {
  const { on, timing } = emailSetup(w, "cart");
  if (!on || storeStop(w)) return null;
  return {
    hours: timing.hours,
    from:
      w.data.settings.name +
      (countryName(w.config.country) === "Canada"
        ? ", " + w.config.address
        : ""),
  };
}
export const cartText = "If I do not finish, email me a link to this cart";
export const validEmail = (v) =>
  typeof v === "string" &&
  v.length <= 150 &&
  /^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(v);
