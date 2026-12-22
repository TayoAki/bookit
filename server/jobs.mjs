import { mail, audit, one } from "./db.mjs";
import { total } from "../app/lib.js";
export async function notice(c, w, o, action, key) {
  const email = w.data.people.find((p) => p.id === o.c)?.email;
  if (email && w.prefs.notify !== false)
    await mail(
      c,
      w.id,
      email,
      w.data.settings.name + " · " + action,
      "Booking #" +
        o.id +
        " · " +
        o.start +
        " – " +
        o.end +
        "\n" +
        action +
        "\nQuestions? " +
        w.data.settings.email,
      key,
    );
}
// Email every owner of a business, e.g. about a payment problem that needs them.
export async function notifyOwners(c, w, subject, body) {
  const { rows } = await c.query(
    "select f.email from roles r join staff f on f.id=r.who where r.space=$1 and r.kind='Owner'",
    [w.id],
  );
  for (const { email } of rows)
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
    const action =
      o.status === "Reserved" && o.start === tomorrow
        ? "Pickup tomorrow"
        : o.status === "Out" && o.end === tomorrow
          ? "Return tomorrow"
          : o.status === "Out" && o.end < today
            ? "Return overdue"
            : null;
    if (action)
      await notice(c, w, o, action, [w.id, o.id, action, today].join("/"));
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
          ...doc.order.lines.map((l) => l.qty + " × " + l.name),
          "Total " + money(total(doc.order)),
          "Paid " + money(doc.order.paid),
          d.settings.email,
        ].join("\n"),
      );
}
