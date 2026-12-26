// What happened to an order, for "Activity & documents" and its history: rows of {key, icon,
// title, line, at}, the newest first. `at` is a day or a day with its time, at the store. An
// order only keeps some moments, so nothing is said of the others.
import { byCard } from "./cards.js";
import { currencyAmount } from "./lib.js";
import { stampAt } from "./states.js";
import { words } from "./words.js";

export function happened(d, o) {
  const our = words(d.settings),
    money = (v) => currencyAmount(v, d.settings.currency || "USD"),
    list = [],
    said = (...v) => v.filter(Boolean).join(" · "),
    add = (at, icon, title, ...line) =>
      at &&
      list.push({
        key: list.length,
        icon,
        title,
        line: said(...line),
        // A moment is written down in UTC, a day as it was at the store.
        at: at.length > 10 ? stampAt(d, Date.parse(at)) : at,
      }),
    { quote: q, agreement: a } = o;
  if (o.asked)
    add(
      o.asked,
      "FileText",
      "Quote requested",
      "Storefront",
      "Asked at checkout",
    );
  else if (o.online || o.upfront != null)
    add(
      o.created,
      "FileText",
      "Request received",
      "Storefront",
      `Created from ${our.person} checkout`,
    );
  else
    add(o.created, "FileText", "Order created", "Office", "Typed in by staff");
  if (q) {
    add(
      q.sentAt,
      "Send",
      "Quote sent",
      money(q.total || 0),
      !q.emailed && "As a link",
    );
    if (q.status === "accepted")
      add(q.at, "BadgeCheck", "Quote accepted", q.name);
  }
  if (a) {
    const quote = a.kind === "quote";
    add(
      a.sentAt,
      "Send",
      quote ? "Quote sent for signature" : "Agreement sent for signature",
    );
    add(a.signedAt, "PenLine", quote ? "Quote signed" : "Agreement signed");
  }
  for (const p of o.payments || [])
    add(
      p.date,
      p.amount < 0 ? "Undo2" : "Banknote",
      p.amount < 0 ? "Refund recorded" : "Payment recorded",
      money(Math.abs(p.amount)),
      byCard(p) ? "Card" : p.method,
      p.note,
    );
  add(o.holdAsked, "ShieldCheck", "Security deposit asked for");
  if (o.held)
    add(
      o.holding?.date || o.heldAt,
      "ShieldCheck",
      "Security deposit held",
      o.holding?.amount && money(o.holding.amount),
      o.holding?.method,
    );
  for (const h of o.handoffs || [])
    add(
      h.at,
      h.status === "Out" ? (o.delivery ? "Truck" : "PackageCheck") : "Undo2",
      h.status === "Out"
        ? o.delivery
          ? "Delivered"
          : "Checked out"
        : o.delivery
          ? "Collected"
          : "Returned",
      h.late && "Marked once it was over",
    );
  if (o.declined)
    add(
      o.declined.at,
      "Ban",
      "Request declined",
      o.declined.message && "“" + o.declined.message + "”",
    );
  else add(o.canceledOn, "Ban", "Order canceled");
  // What was written down on one day keeps the order it is listed in here.
  return list.sort((a, b) => b.at.localeCompare(a.at) || b.key - a.key);
}
