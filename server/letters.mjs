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
  spanText,
  total,
} from "../app/lib.js";
import { place } from "../app/areas.js";
import {
  emailHtml,
  emailKinds,
  emailSetup,
  emailText,
  escapeHtml as esc,
  HOURS,
  plain,
} from "../app/emails.js";
import { ensureContact } from "./contacts.mjs";

const LETTERS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const money = (w, amount) =>
  (w.data.settings.currency || "USD") +
  " " +
  (Math.abs(amount) / 100).toFixed(2);
// What a booking is, for emails: when, what and where. `back` is for emails about bringing
// things back, which leave out what the customer keeps.
export function facts(w, o, back) {
  const s = w.data.settings;
  return [
    "Booking #" + o.id,
    spanText(o),
    ...o.lines
      .filter((l) => !back || !returnable(o) || comesBack(l))
      .map(lineText),
    where(s, o),
  ]
    .filter(Boolean)
    .join("\n");
}
const where = (s, o) =>
  o.delivery
    ? place(o) && "Delivery to " + place(o)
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
// What is left to pay on a booking, for emails about something else, and a button for it.
export const owed = (w, o) =>
  total(o) > o.paid ? "Left to pay: " + money(w, total(o) - o.paid) : "";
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
export const payButton = (w, o) =>
  w.prefs.ready && total(o) - o.paid >= 50 && payTo(w, o, "Pay by card");
// Where a store's own pages are, for links that carry no key: its own address while that
// works (domains.mjs sets and clears spaces.domain), or Relay's.
export const own = (w) => !!w.domain && w.plan !== "Starter";
export const home = (w) =>
  own(w) ? "https://" + w.domain : process.env.RELAY_ORIGIN;
export const storeLink = (w) => home(w) + (own(w) ? "/" : "/?store=" + w.slug);

// The store's clock: its date today and minutes since midnight.
export function clock(w, at = Date.now()) {
  const timeZone = w.prefs.zone || "America/New_York",
    day = (v) => new Intl.DateTimeFormat("sv-SE", { timeZone }).format(v),
    [h, m] = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .format(at)
      .split(":")
      .map(Number);
  return { today: day(at), tomorrow: day(at + 86400000), minute: h * 60 + m };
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

const dayText = (v, options) =>
  new Date(v + "T12:00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...options,
  });
export const longDay = (v) =>
  dayText(v, { month: "long", day: "numeric", year: "numeric" });
export function emailValues(w, o, person = {}) {
  const s = w.data.settings,
    name = String(person.name || "").trim();
  const known = {
    customer_name: name,
    // "Hi Smith," is wrong for Smith Events LLC.
    first_name:
      person.first ||
      (person.customerType === "Company" ? "" : name.split(/\s+/)[0]),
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
    event_day: dayText(o.start, {
      weekday: "long",
      month: "long",
      day: "numeric",
    }),
    start: moment(o.start, o.fromTime),
    end: moment(o.end, o.toTime),
    items: o.lines.map(lineText).join(", "),
    place: where(s, o) || "",
    total: money(w, total(o)),
    paid: money(w, o.paid || 0),
    balance: money(w, Math.max(0, total(o) - (o.paid || 0))),
  };
}

// One email, as text and as a page. `lines` are what this email is about (an amount, a
// time), `list` a few points under a title, `details` replaces the booking's details, and
// `leave` is the unsubscribe link.
export function letter(
  w,
  kind,
  {
    o,
    person,
    values,
    lines = [],
    list,
    button,
    after,
    details,
    back,
    leave,
    wording,
  },
) {
  const s = w.data.settings,
    known = emailKinds[kind],
    { subject, body } = wording || emailSetup(w, kind),
    fill = { ...emailValues(w, o, person), ...values },
    about = (details ?? (o ? facts(w, o, back) : "")) || "",
    said = lines.filter(Boolean).flatMap((v) => v.split("\n")),
    title = plain(subject, fill).replace(/\s+/g, " ").slice(0, 200),
    questions = s.email
      ? "Questions? Reply to this email or write to " + s.email + "."
      : "Questions? Reply to this email.",
    postal = [s.name, w.config?.address, w.config?.country]
      .filter(Boolean)
      .join(", "),
    why =
      "You get this because you rented from us, asked us about a rental or signed up for our emails.";
  const text = [
    emailText(body, fill),
    said.join("\n"),
    list?.rows.length && [list.title, ...list.rows].join("\n- "),
    button && button.label + ": " + button.url,
    after,
    about,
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
    font = "font-family:Arial,Helvetica,sans-serif;",
    rows = (list) => list.map(esc).join("<br>");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f5f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border:1px solid #dfe4ea;border-radius:12px">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e8ecf1;${font}font-size:18px;line-height:1.3;font-weight:700;color:#17202e">${logo ? `<img src="${esc(logo)}" alt="${esc(s.name)}" height="40" style="display:block;height:40px;max-width:220px;border:0">` : esc(s.name)}</td></tr>
<tr><td style="padding:26px 28px 12px;${font}font-size:16px;line-height:1.55;color:#17202e">
${emailHtml(body, fill)}
${said.length ? `<p style="margin:0 0 16px;font-weight:700">${rows(said)}</p>` : ""}
${list?.rows.length ? `<p style="margin:0 0 6px;font-weight:700">${esc(list.title)}</p><ul style="margin:0 0 18px;padding-left:22px">${list.rows.map((v) => `<li style="margin:0 0 6px">${esc(v)}</li>`).join("")}</ul>` : ""}
${button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td style="background:${accent};border-radius:8px"><a href="${esc(button.url)}" style="display:inline-block;padding:13px 22px;${font}font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">${esc(button.label)}</a></td></tr></table>` : ""}
${after ? `<p style="margin:0 0 16px;font-size:14px;color:#51607a">${links(after)}</p>` : ""}
${about ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#f7f9fb;border:1px solid #e3e8ee;border-radius:8px"><tr><td style="padding:14px 16px;${font}font-size:15px;line-height:1.6;color:#17202e">${rows(about.split("\n")).replace(/^(.*?)(<br>|$)/, "<strong>$1</strong>$2")}</td></tr></table>` : ""}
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
// go out once however often the worker looks, `due` holds it until then, and `force` is
// for someone at the store pressing a button. Returns whether it was queued.
export async function send(
  c,
  w,
  kind,
  { o, person, email, key = token(), due, force, ...rest } = {},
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
      "insert into jobs(id,space,recipient,subject,body,html,kind,customer,booking,offer,due,state) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11::timestamptz,now()),'queued') on conflict do nothing",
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
      ],
    )
  ).rowCount;
}
export const leaveLink = (key) =>
  process.env.RELAY_ORIGIN + "/unsubscribe?k=" + key;
