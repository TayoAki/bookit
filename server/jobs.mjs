import { mail, audit, hash, token } from "./db.mjs";
import {
  comesBack,
  date,
  dueNow,
  lineText,
  returnable,
  spanText,
  total,
} from "../app/lib.js";
import { place } from "../app/areas.js";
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
    o.delivery
      ? place(o) && "Delivery to " + place(o)
      : s.pickup && "Pickup at " + s.pickup,
  ]
    .filter(Boolean)
    .join("\n");
}
// A link the customer can pay from at any time until the booking is paid: the page shows
// what is due now and starts a Stripe checkout when they press Pay. Earlier links keep
// working, so an old email is never a dead end.
export function payLink(w, o) {
  const key = token();
  o.payKeys = [...(o.payKeys || []), hash(key)].slice(-6);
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
// Emails the customer what they owe, with a way to pay it by card when the store takes
// cards: the balance or, before anything is paid, the booking deposit that holds the date
// (unless `whole`, once the balance itself is due). Returns the link, or "" without one.
export async function balanceEmail(c, w, o, whole = false) {
  const email = w.data.people.find((p) => p.id === o.c)?.email,
    due = total(o) - o.paid,
    first =
      whole || o.paid ? due : (o.upfront ?? dueNow(w.data.settings, o)) || due,
    link = w.prefs.ready && due >= 50 ? payLink(w, o) : "";
  if (email)
    await mail(
      c,
      w.id,
      email,
      (first < due ? "Booking deposit" : "Balance due") +
        " · " +
        w.data.settings.name,
      [
        facts(w, o),
        "",
        first < due
          ? "Booking deposit due now: " +
            money(w, first) +
            " of " +
            money(w, due) +
            ". The rest is due before the rental."
          : "Balance due: " +
            money(w, due) +
            (o.paid
              ? " (" + money(w, o.paid) + " of " + money(w, total(o)) + " paid)"
              : ""),
        ...(link ? ["Pay by card: " + link] : []),
        "Questions? " + w.data.settings.email,
      ].join("\n"),
    );
  return link;
}
export async function notice(c, w, o, action, key, extra) {
  const email = w.data.people.find((p) => p.id === o.c)?.email;
  if (email && w.prefs.notify !== false)
    await mail(
      c,
      w.id,
      email,
      w.data.settings.name + " · " + action,
      [
        action,
        extra || null,
        "",
        facts(w, o, /^(Return|Collect)/.test(action)),
        "",
        "Questions? " + w.data.settings.email,
      ]
        .filter((v) => v !== null)
        .join("\n"),
      key,
    );
}
// The owners' addresses. A public store's requests run under a database role that cannot
// read staff, so those look this up first and pass it to notifyOwners.
export const ownerEmails = async (c, space) =>
  (
    await c.query(
      "select f.email from roles r join staff f on f.id=r.who where r.space=$1 and r.kind='Owner'",
      [space],
    )
  ).rows.map((v) => v.email);
// Email every owner of a business, e.g. about a payment problem that needs them.
export async function notifyOwners(c, w, subject, body, owners) {
  for (const email of owners || (await ownerEmails(c, w.id)))
    await mail(c, w.id, email, w.data.settings.name + " · " + subject, body);
}
export async function sweep(c, w, remind = false) {
  let dirty = false;
  if (w.data.holds?.some((h) => h.until <= Date.now())) {
    w.data.holds = w.data.holds.filter((h) => h.until > Date.now());
    dirty = true;
  }
  const zone = w.prefs.zone || "America/New_York";
  const day = (dt) =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(dt);
  const today = day(Date.now()),
    tomorrow = day(Date.now() + 86400000);
  for (const o of w.data.orders) {
    if (
      o.status === "Requested" &&
      o.until &&
      o.until <= Date.now() &&
      !o.paid &&
      !o.checkout &&
      !o.authorization
    ) {
      o.status = "Canceled";
      dirty = true;
      await notice(c, w, o, "Reservation hold expired");
      await audit(c, w.id, "Relay", "Expired hold #" + o.id);
    }
    if (!remind) continue;
    // The balance falls due a set number of days before the rental (Settings).
    const early = w.data.settings.balanceDays,
      due = total(o) - o.paid;
    if (
      o.status === "Reserved" &&
      early != null &&
      !o.balanceSent &&
      due > 0 &&
      o.start >= today &&
      date(-early, o.start) <= today &&
      w.prefs.notify !== false &&
      w.data.people.find((p) => p.id === o.c)?.email
    ) {
      await balanceEmail(c, w, o, true);
      o.balanceSent = today;
      await audit(c, w.id, "Relay", "Sent balance due #" + o.id);
      dirty = true;
    }
    const action =
      o.status === "Reserved" && o.start === tomorrow
        ? o.delivery
          ? "Delivery tomorrow"
          : "Pickup tomorrow"
        : o.status === "Out" && o.end === tomorrow
          ? o.delivery
            ? "Collection tomorrow"
            : "Return tomorrow"
          : o.status === "Out" && o.end < today
            ? "Return overdue"
            : null;
    if (action)
      await notice(
        c,
        w,
        o,
        action,
        [w.id, o.id, action, today].join("/"),
        [
          o.timed &&
            (action.endsWith("overdue")
              ? ""
              : o.status === "Out"
                ? "Ends at " + o.toTime
                : "Starts at " + o.fromTime),
          o.status === "Reserved" &&
            due > 0 &&
            "Balance still due: " + money(w, due),
        ]
          .filter(Boolean)
          .join("\n"),
      );
  }
  if (dirty) {
    w.data.rev++;
    await c.query("update spaces set data=$1 where id=$2", [w.data, w.id]);
  }
}

// Emails the customer each invoice that became final (say, by a "Finalize invoice"
// automation) since `finalBefore`, the ids of the invoices that were already final.
export async function mailInvoices(c, w, d, finalBefore) {
  const money = (v) =>
    (d.settings.currency || "USD") + " " + (v / 100).toFixed(2);
  for (const doc of d.documents || [])
    if (doc.kind === "Invoice" && doc.final && !finalBefore.has(doc.id))
      await mail(
        c,
        w.id,
        d.people.find((p) => p.id === doc.order.c)?.email,
        "Invoice #" + doc.id + " · " + d.settings.name,
        [
          doc.name,
          ...doc.order.lines.map(lineText),
          ...(doc.order.missing || [])
            .filter((m) => m.amount)
            .map(
              (m) =>
                "Missing or broken: " +
                lineText(m) +
                " · " +
                money(m.qty * m.amount),
            ),
          "Total " + money(total(doc.order)),
          "Paid " + money(doc.order.paid),
          d.settings.email,
        ].join("\n"),
      );
}
