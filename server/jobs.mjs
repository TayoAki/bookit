// What Relay emails around a booking apart from the reminders (server/emails.mjs): the
// balance, final invoices, notices to the owners, and letting unpaid holds go.
import { mail, audit } from "./db.mjs";
import { dueNow, lineText, total } from "../app/lib.js";
import { charges, clock, money, opening, payLink, send } from "./letters.mjs";
// Emails the customer what they owe, with a way to pay it by card when the store takes
// cards: the balance or, before anything is paid, the booking deposit that holds the date
// (unless `whole`, once the balance itself is due). `force` is for someone at the store
// asking for it. Returns the link, or "" without one.
export async function balanceEmail(c, w, o, { whole = false, force } = {}) {
  const due = total(o) - o.paid,
    first =
      whole || o.paid ? due : (o.upfront ?? dueNow(w.data.settings, o)) || due,
    link = w.prefs.ready && due >= 50 ? payLink(w, o) : "";
  await send(c, w, "balance", {
    o,
    force,
    values: { update: first < due ? "Booking deposit due" : "Balance due" },
    lines: [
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
    ],
    button: link && { label: "Pay by card", url: link },
  });
  return link;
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
// Lets go of what ran out of time: items held in a cart and requests nobody paid for.
export async function sweep(c, w) {
  let dirty = false;
  if (w.data.holds?.some((h) => h.until <= Date.now())) {
    w.data.holds = w.data.holds.filter((h) => h.until > Date.now());
    dirty = true;
  }
  for (const o of w.data.orders)
    if (
      o.status === "Requested" &&
      o.until &&
      o.until <= Date.now() &&
      !o.paid &&
      !o.checkout &&
      !o.authorization
    ) {
      o.status = "Canceled";
      o.canceledOn = clock(w).today;
      dirty = true;
      await send(c, w, "lapsed", { o, due: opening(w) });
      await audit(c, w.id, "Relay", "Expired hold #" + o.id);
    }
  if (dirty) {
    w.data.rev++;
    await c.query("update spaces set data=$1 where id=$2", [w.data, w.id]);
  }
}

// Emails the customer each invoice that became final (say, by a "Finalize invoice"
// automation) since `finalBefore`, the ids of the invoices that were already final.
export async function mailInvoices(c, w, d, finalBefore) {
  for (const doc of d.documents || [])
    if (doc.kind === "Invoice" && doc.final && !finalBefore.has(doc.id))
      await send(c, { ...w, data: d }, "invoice", {
        o: doc.order,
        values: { update: "Invoice #" + doc.id },
        details: [
          doc.name,
          ...doc.order.lines.map(lineText),
          ...charges(w, doc.order),
          ...(doc.order.missing || [])
            .filter((m) => m.amount)
            .map(
              (m) =>
                "Missing or broken: " +
                lineText(m) +
                " · " +
                money(w, m.qty * m.amount),
            ),
          "Total " + money(w, total(doc.order)),
          "Paid " + money(w, doc.order.paid),
        ].join("\n"),
      });
}
