// Writes the emails a store's customers get and puts them in the queue: the store's own
// wording (app/emails.js), then the booking's details, a button and, on offers, the postal
// address and unsubscribe link. worker.mjs sends them under the store's name.
import { randomInt } from "node:crypto";
import { hash, token } from "./db.mjs";
import {
  comesBack,
  clockText,
  lineText,
  readable,
  returnable,
  asks,
  firstDue,
  spanText,
  total,
} from "../app/lib.js";
import { cardsNow } from "../app/cards.js";
import { place } from "../app/areas.js";
import { answersOf } from "../app/questions.js";
import { quoteState } from "../app/quotes.js";
import { cartHash } from "../app/cart.js";
import {
  emailHtml,
  emailKinds,
  emailSetup,
  emailText,
  escapeHtml as esc,
  firstName,
  HOURS,
  kindsFor,
  noLinks,
  plain,
} from "../app/emails.js";
import { words } from "../app/words.js";
import { ensureContact } from "./contacts.mjs";
import { valid } from "./commercial.mjs";
import { signing } from "./sign.mjs";

const LETTERS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const money = (w, amount) =>
  (w.data.settings.currency || "USD") +
  " " +
  (Math.abs(amount) / 100).toFixed(2);
// What an order costs beside its items, delivery and tax, one line each, so that the lines
// explain the total.
export const charges = (w, o) =>
  (o.extras || [])
    .filter((l) => !l.section && l.amount)
    .map(
      (l) =>
        (l.answer || l.qty === 1 ? "" : l.qty + " × ") +
        l.name +
        " · " +
        money(w, l.qty * l.amount),
    );
// What the customer answered at checkout, for the store's owners, one line each.
export const answerFacts = (w, o) =>
  answersOf(o).map((a) => {
    const line = (o.extras || []).find((l) => l.answer === a.q);
    return a.kind === "Photo"
      ? a.ask +
          " " +
          a.text +
          (a.files?.length ? ", see them in Relay" : "") +
          (a.later && a.files?.length ? ", more will be sent later" : "")
      : a.ask +
          " " +
          a.text +
          (line ? " (" + money(w, line.qty * line.amount) + ")" : "");
  });
// Nothing is booked yet while the customer has only asked or been sent a price.
const called = (o) =>
  o.declined || (o.status === "Draft" && o.asked && !o.quote && !o.agreement)
    ? "Quote request"
    : o.status === "Draft" && (o.quote || o.agreement)
      ? "Quote"
      : "Booking";
// What a booking is, for emails: when, what and where. `back` is for emails about bringing
// things back, which leave out what the customer keeps and what was charged.
export function facts(w, o, back) {
  const s = w.data.settings;
  return [
    called(o) + " #" + o.id,
    spanText(o),
    ...o.lines
      .filter((l) => !back || !returnable(o) || comesBack(l))
      .map(lineText),
    ...(back ? [] : charges(w, o)),
    where(s, o),
  ]
    .filter(Boolean)
    .join("\n");
}
// What the customer's own emails say of a booking: also what they answered, unless it has a
// price and is among the charges, and the total. An estimate and a quote have a line of
// their own for that.
export const sheet = (w, o, back) =>
  [
    facts(w, o, back),
    ...(back
      ? []
      : answersOf(o, w.data.settings)
          .filter((a) => a.text && !o.extras?.some((l) => l.answer === a.q))
          .map((a) => noLinks(a.ask + " " + a.text).replace(/\s+/g, " "))),
    !back &&
      !["Draft", "Canceled"].includes(o.status) &&
      "Total: " + money(w, total(o)),
  ]
    .filter(Boolean)
    .join("\n");
const where = (s, o) =>
  o.delivery
    ? place(o) && "Delivery to " + noLinks(place(o))
    : s.pickup && "Pickup at " + s.pickup;
// A link the customer can pay from at any time until the booking is paid: the page shows
// what is due now and starts a Stripe checkout when they press Pay. It can be used to sign
// the rental agreement too. Earlier links keep working, so an old email is never a dead
// end; that is also why it always opens on Relay's own address, not on the store's domain,
// which can end. Call it only for a message that leaves: an order keeps its last 60 links.
// `short` is for a text message.
export function payLink(w, o, { short } = {}) {
  const key = short
    ? Array.from({ length: 12 }, () => LETTERS[randomInt(62)]).join("")
    : token();
  o.payKeys = [...(o.payKeys || []), hash(key)].slice(-60);
  return (
    process.env.RELAY_ORIGIN +
    "/balance?store=" +
    w.slug +
    "#" +
    o.id +
    "." +
    key
  );
}
// The booking deposit, while it is what holds the date.
export const partDue = (w, first, all) =>
  "Booking deposit due now: " +
  money(w, first) +
  " of " +
  money(w, all) +
  `. The rest is due before the ${words(w.data.settings).booking}.`;
// What is left to pay on a booking, for emails about something else, and a button for it.
// `whole` is for the days before it begins, when all of it is due.
export function owed(w, o, whole) {
  if (!asks(o)) return "";
  const all = total(o) - o.paid,
    first = whole ? all : firstDue(w.data.settings, o) || all;
  return first < all ? partDue(w, first, all) : "Left to pay: " + money(w, all);
}
// The same after a payment, with when it is due.
export function leftToPay(w, o) {
  if (total(o) <= o.paid) return "Nothing is left to pay.";
  const left = owed(w, o);
  return left && left + `, due before the ${words(w.data.settings).booking}`;
}
// The security deposit that comes on top of that, until the store has it.
export const depositDue = (w, o) =>
  o.deposit > 0 &&
  !o.held &&
  !o.kept &&
  "Refundable security deposit, on top of the total: " + money(w, o.deposit);
// The link is made when the email is written, so one that is switched off makes none.
export const payTo = (w, o, label) => {
  let url;
  return {
    label,
    get url() {
      return (url ??= payLink(w, o));
    },
  };
};
// Whether customers can pay by card right now. The page of a pay link takes no money once
// the store's trial or plan is over, so no email may send anybody there for it.
export const takesCards = (w) => !!cardsNow(w.prefs) && valid(w);
export const payButton = (w, o) =>
  takesCards(w) && asks(o) && total(o) - o.paid >= 50 && payTo(w, o, PAY);
// The rental agreement can still be signed from a link: nobody has started one, or it is
// open in the store. One that went out by email is reminded about in agreements.mjs.
export const canSign = (w, o) =>
  !!w.prefs.agreements &&
  valid(w) &&
  signing() &&
  ["Requested", "Reserved"].includes(o.status) &&
  (!o.agreement ||
    (o.agreement.delivery === "embedded" &&
      ["sent", "viewed"].includes(o.agreement.status)));
// A quote that Relay emailed can be read and accepted from a link while it is open.
export const canAccept = (w, o) =>
  !!o.quote &&
  o.status === "Draft" &&
  valid(w) &&
  quoteState(o, clock(w).today) === "open";
// What a customer has yet to do for a booking, for emails about something else: a line about
// the agreement (`sign`) and one button, as the page of a pay link does both.
export function nextStep(w, o) {
  const agreement = words(w.data.settings).booking + " agreement",
    pay = payButton(w, o);
  return canSign(w, o)
    ? {
        sign: `Your ${agreement} is not signed yet.`,
        button: payTo(w, o, pay ? BOTH : `Read and sign the ${agreement}`),
      }
    : { button: pay };
}
const PAY = "Pay by card",
  BOTH = "Sign and pay by card",
  TO_HOLD = "Pay by card to hold your date";
// A request whose date only a payment holds.
const unpaid = (o) => o.status === "Requested" && !o.paid;
// What the email about a request asks for: the booking deposit, the security deposit on top of
// it and a payment by card. Whoever cannot pay by card can still sign from it. It can also be
// written after the store took a payment or confirmed the booking (api/route.js).
export function toHold(w, o) {
  const now = firstDue(w.data.settings, o),
    pays = takesCards(w) && now >= 50 && unpaid(o),
    { sign, button } = pays ? { button: payTo(w, o, TO_HOLD) } : nextStep(w, o);
  return {
    lines: [
      ...(o.paid > 0
        ? ["Already paid: " + money(w, o.paid), leftToPay(w, o)]
        : [now > 0 && now < total(o) && owed(w, o)]),
      depositDue(w, o),
      sign,
    ],
    button: (pays || sign || !unpaid(o)) && button,
  };
}
// When an email may go that asks for a payment the customer can make on the page they are on.
// It waits until `at`, but leaves while the dates are still held for them.
export const afterPaying = (o, at) =>
  new Date(Math.min(at, (o.until || Infinity) - 15 * 60000));
// The buttons of a letter that waited, as its booking is now: none to pay with once nothing is
// left to pay or the store takes no cards any more.
export function rebutton(w, o, { body, html }) {
  const sign =
    canSign(w, o) &&
    `Read and sign the ${words(w.data.settings).booking} agreement`;
  for (const [was, now] of payButton(w, o)
    ? [[TO_HOLD, unpaid(o) ? TO_HOLD : PAY]]
    : [[PAY], [BOTH, sign], [TO_HOLD, sign]]) {
    body = now
      ? body?.replace(`\n\n${was}: `, `\n\n${now}: `)
      : body?.replace(new RegExp(`\\n\\n${was}: \\S+`), "");
    html = now
      ? html?.replace(`>${was}</a>`, `>${now}</a>`)
      : html?.replace(new RegExp(`\\n${BUTTON}.*>${was}</a>.*`), "");
  }
  return { body, html };
}
// Where a store's own pages are, for links that carry no key: its own address while that
// works (domains.mjs sets and clears spaces.domain), or Relay's.
export const own = (w) => !!w.domain && w.plan !== "Starter";
export const home = (w) =>
  own(w) ? "https://" + w.domain : process.env.RELAY_ORIGIN;
// Whether customers can book in the store: a button that leads there is no use while it is
// offline, or while it takes no bookings because its trial or plan is over.
export const online = (w) => w.config.published !== false && valid(w);
export const storeLink = (w) => home(w) + (own(w) ? "/" : "/?store=" + w.slug);
// Opens the store with these items in the cart. `via` is the email it stands in.
export const cartLink = (w, cart, via) => storeLink(w) + cartHash(cart, via);

// The store's clock: its date today and minutes since midnight.
export function clock(w, at = Date.now()) {
  const timeZone = w.prefs.zone || "America/New_York",
    day = (v) => new Intl.DateTimeFormat("sv-SE", { timeZone }).format(v),
    time = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(at),
    [h, m] = time.split(":").map(Number);
  return {
    today: day(at),
    tomorrow: day(at + 86400000),
    minute: h * 60 + m,
    now: day(at) + "T" + time,
  };
}
export const hoursOf = (w) => ({ ...HOURS, ...w.emails?.hours });
// When the store's sending hours next begin, or null when it is in them now. Relay's own
// timing keeps to these hours; an answer to something a customer just did goes at once.
export function opening(w, at = Date.now()) {
  const { from, to } = hoursOf(w),
    { minute } = clock(w, at);
  if (minute >= from * 60 && minute < to * 60) return null;
  return new Date(at + ((from * 60 - minute + 1440) % 1440) * 60000);
}
// The moment it is `hour` o'clock on a day where the store is.
export function momentIn(w, day, hour) {
  const wanted = Date.parse(day + "T00:00:00Z") + hour * 3600000;
  let at = wanted;
  // Twice: the first guess can fall on the other side of a change of the clocks.
  for (let n = 0; n < 2; n++) {
    const { today, minute } = clock(w, at);
    at += wanted - Date.parse(today + "T00:00:00Z") - minute * 60000;
  }
  return new Date(at);
}

const dayText = (v, options) =>
  new Date(v + "T12:00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...options,
  });
export const longDay = (v) =>
  dayText(v, { month: "long", day: "numeric", year: "numeric" });
export const eventDay = (v) =>
  dayText(v, { weekday: "long", month: "long", day: "numeric" });
export function emailValues(w, o, person = {}) {
  const s = w.data.settings;
  const known = {
    customer_name: noLinks(person.name),
    first_name: firstName(person),
    store_name: s.name,
    store_email: s.email,
  };
  if (!o) return known;
  const moment = (day, time) =>
    dayText(day, { weekday: "short", month: "short", day: "numeric" }) +
    (o.timed && time ? ", " + clockText(time) : "");
  return {
    ...known,
    booking_number: String(o.id),
    event_day: eventDay(o.start),
    start: moment(o.start, o.fromTime),
    end: moment(o.end, o.toTime),
    items: o.lines.map(lineText).join(", "),
    place: where(s, o) || "",
    total: money(w, total(o)),
    paid: money(w, o.paid || 0),
    balance: money(w, Math.max(0, total(o) - (o.paid || 0))),
  };
}

const BUTTON =
  '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px">';
// One email, as text and as a page. `lines` are what this email is about (an amount, a
// time), `list` a few points under a title, `details` replaces the booking's details, `more`
// are other details below them, such as an invoice, and `leave` is the unsubscribe link.
export function letter(
  w,
  kind,
  {
    o,
    person,
    values,
    note,
    lines = [],
    list,
    button,
    after,
    details,
    more = [],
    back,
    leave,
    wording,
  },
) {
  const s = w.data.settings,
    our = words(s),
    known = kindsFor(our)[kind],
    { subject, body } = wording || emailSetup(w, kind),
    fill = { ...emailValues(w, o, person), ...values },
    boxes = [details ?? (o ? sheet(w, o, back) : ""), ...more].filter(Boolean),
    said = lines.filter(Boolean).flatMap((v) => v.split("\n")),
    title = plain(subject, fill).replace(/\s+/g, " ").slice(0, 200),
    questions = s.email
      ? "Questions? Reply to this email or write to " + s.email + "."
      : "Questions? Reply to this email.",
    postal = [s.name, w.config?.address, w.config?.country]
      .filter(Boolean)
      .join(", "),
    why =
      known.why ||
      `You get this because you booked with us, asked us about ${our.a("booking")} or signed up for our emails.`;
  const text = [
    emailText(body, fill),
    note,
    said.join("\n"),
    list?.rows.length && [list.title, ...list.rows].join("\n- "),
    button && button.label + ": " + button.url,
    after,
    ...boxes,
    questions,
    known.offer && why + "\nUnsubscribe: " + leave + "\n" + postal,
  ]
    .filter(Boolean)
    .join("\n\n");
  const live = w.config?.live || {},
    accent = readable(live.accent || s.brand || ""),
    logo =
      live.logo &&
      w.config.published === true &&
      process.env.RELAY_ORIGIN + "/files?id=" + live.logo,
    // A word that is too long for a phone breaks, or the whole email gets wider than it.
    font = "font-family:Arial,Helvetica,sans-serif;word-break:break-word;",
    rows = (list) => list.map(esc).join("<br>");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f5f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border:1px solid #dfe4ea;border-radius:12px">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e8ecf1;${font}font-size:18px;line-height:1.3;font-weight:700;color:#17202e">${logo ? `<img src="${esc(logo)}" alt="${esc(s.name)}" height="40" style="display:block;height:40px;max-width:220px;border:0">` : esc(s.name)}</td></tr>
<tr><td style="padding:26px 28px 12px;${font}font-size:16px;line-height:1.55;color:#17202e">
${emailHtml(body, fill)}
${note ? `<p style="margin:0 0 16px">${links(note)}</p>` : ""}
${said.length ? `<p style="margin:0 0 16px;font-weight:700">${rows(said)}</p>` : ""}
${list?.rows.length ? `<p style="margin:0 0 6px;font-weight:700">${esc(list.title)}</p><ul style="margin:0 0 18px;padding-left:22px">${list.rows.map((v) => `<li style="margin:0 0 6px">${esc(v)}</li>`).join("")}</ul>` : ""}
${button ? `${BUTTON}<tr><td style="background:${accent};border-radius:8px"><a href="${esc(button.url)}" style="display:inline-block;padding:13px 22px;${font}font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">${esc(button.label)}</a></td></tr></table>` : ""}
${after ? `<p style="margin:0 0 16px;font-size:14px;color:#51607a">${links(after)}</p>` : ""}
${boxes.map((v) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#f7f9fb;border:1px solid #e3e8ee;border-radius:8px"><tr><td style="padding:14px 16px;${font}font-size:15px;line-height:1.6;color:#17202e">${rows(v.split("\n")).replace(/^(.*?)(<br>|$)/, "<strong>$1</strong>$2")}</td></tr></table>`).join("\n")}
</td></tr>
<tr><td style="padding:0 28px 24px;${font}font-size:14px;line-height:1.5;color:#51607a">${esc(questions)}</td></tr>
</table>
${known.offer ? `<p style="max-width:580px;margin:16px auto 0;${font}font-size:13px;line-height:1.5;color:#51607a">${esc(why)} <a href="${esc(leave)}" style="color:#51607a">Unsubscribe</a><br>${esc(postal)}</p>` : ""}
</td></tr></table></body></html>`;
  return { subject: title, text, html };
}
const links = (v) =>
  esc(v)
    .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`)
    .replaceAll("\n", "<br>");

// Queues one email to a customer, if the store has that kind switched on. `key` makes it
// go out once however often the worker looks, `due` holds it until then, `force` is for
// someone at the store pressing a button and `announcement` for one that goes to many.
// Returns whether it was queued.
export async function send(
  c,
  w,
  kind,
  { o, person, email, key = token(), due, force, announcement, ...rest } = {},
) {
  const known = emailKinds[kind];
  person ??= w.data.people.find((p) => p.id === o?.c);
  email = String(email || person?.email || "")
    .trim()
    .toLowerCase();
  if (!email || !(force || emailSetup(w, kind).on)) return false;
  let leave;
  if (known.offer)
    leave = leaveLink(
      (await ensureContact(c, w.id, email, person?.name || "")).key,
    );
  const { subject, text, html } = letter(w, kind, {
    o,
    person,
    leave,
    ...rest,
  });
  return !!(
    await c.query(
      "insert into jobs(id,space,recipient,subject,body,html,kind,customer,booking,offer,due,announcement,state) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11::timestamptz,now()),$12,'queued') on conflict do nothing",
      [
        key,
        w.id,
        email,
        subject,
        text,
        html,
        kind,
        person?.id ?? null,
        o?.id ?? null,
        !!known.offer,
        due || null,
        announcement || null,
      ],
    )
  ).rowCount;
}
export const leaveLink = (key) =>
  process.env.RELAY_ORIGIN + "/unsubscribe?k=" + key;
