// What Relay emails around a booking apart from the reminders (server/emails.mjs): the
// balance, final invoices, notices to the owners, and letting unpaid holds go.
import { mail, audit } from "./db.mjs";
import { saveStore } from "./lists.mjs";
import {
  billRows,
  cover,
  firstDue,
  missingCharge,
  settleBack,
  total,
} from "../app/lib.js";
import { noLinks } from "../app/emails.js";
import { papers } from "../app/papers.js";
import {
  clock,
  money,
  opening,
  partDue,
  payButton,
  payLink,
  send,
  takesCards,
} from "./letters.mjs";
// Every Stripe money movement on an order goes through this ledger, on the store's own date.
export function ledger(w, o, entry) {
  o.paid += entry.amount;
  o.cardPaid = (o.cardPaid || 0) + entry.amount;
  (o.payments ??= []).push({
    date: clock(w).today,
    method: "Stripe",
    ...entry,
  });
  // A request that was paid once does not run out by itself any more.
  delete o.until;
}
// A refund counts on the order as soon as Stripe has taken it on. Until Stripe is done with
// it the row is `pending`: that money is on its way out, so it can be neither promised nor
// spent again. `deposit` is for one taken from a kept security deposit.
export function refundRow(w, o, { id, pi, amount, deposit, pending }) {
  settleBack(o);
  ledger(w, o, {
    amount: -amount,
    pi,
    remaining: 0,
    refund: id,
    ...(pending ? { pending: true } : {}),
  });
  if (deposit) {
    const had = o.covered || 0;
    o.kept -= amount;
    // What it had paid of missing pieces is left to pay again.
    cover(o, 0);
    Object.assign(o.payments.at(-1), {
      uncovered: had - o.covered,
      missing: missingCharge(o),
    });
  }
}
// What is due now: the balance or, before anything is paid, the booking deposit that holds
// the date (unless `whole`, once the balance itself is due).
export function dueLine(w, o, whole) {
  const due = total(o) - o.paid,
    first = whole ? due : firstDue(w.data.settings, o) || due;
  return first < due
    ? partDue(w, first, due)
    : "Balance due: " +
        money(w, due) +
        (o.paid
          ? " (" + money(w, o.paid) + " of " + money(w, total(o)) + " paid)"
          : "");
}
// Emails the customer what they owe, with a way to pay it by card when the store takes
// cards. `force` is for someone at the store asking for it. Returns the link, or "" without
// one.
export async function balanceEmail(c, w, o, { whole = false, force } = {}) {
  const line = dueLine(w, o, whole),
    link = takesCards(w) && total(o) - o.paid >= 50 ? payLink(w, o) : "";
  await send(c, w, "balance", {
    o,
    force,
    // Relay's own reminder can be told from one the store asked for (stale in emails.mjs).
    key: whole ? [w.id, o.id, "balance", clock(w).today].join("/") : undefined,
    values: { update: line.split(/( now)?:/)[0] },
    lines: [line],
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
// When an unpaid request runs out of time.
const lapse = (o) =>
  o.status === "Requested" &&
  o.until &&
  !o.paid &&
  !o.checkout &&
  !o.authorization
    ? o.until
    : Infinity;
// When sweep() has something to do.
export const lapses = (d) =>
  Math.min(
    ...(d.holds || []).map((h) => h.until),
    d.orders.reduce(
      (at, o) => Math.min(at, o.pendingRefunds ? 0 : lapse(o)),
      Infinity,
    ),
  );
// Lets go of what ran out of time: items held in a cart and requests nobody paid for.
export async function sweep(c, w) {
  let dirty = false;
  if (w.data.holds?.some((h) => h.until <= Date.now())) {
    w.data.holds = w.data.holds.filter((h) => h.until > Date.now());
    dirty = true;
  }
  for (const o of w.data.orders) {
    // Where refunds waited for Stripe before they counted at once.
    if (o.pendingRefunds) dirty = true;
    for (const [id, v] of Object.entries(o.pendingRefunds || {}))
      refundRow(w, o, { ...v, id, pending: true });
    delete o.pendingRefunds;
    if (lapse(o) <= Date.now()) {
      o.status = "Canceled";
      o.canceledOn = clock(w).today;
      dirty = true;
      await send(c, w, "lapsed", { o, due: opening(w) });
      await audit(c, w.id, "Relay", "Expired hold #" + o.id);
    }
  }
  if (dirty) {
    w.data.rev++;
    await saveStore(c, w);
  }
}

// The invoices that became final (say, by a "Finalize invoice" automation) since
// `finalBefore`, the ids of the invoices that were already final.
export const newInvoices = (d, finalBefore) =>
  (d.documents || []).filter(
    (v) => v.kind === "Invoice" && v.final && !finalBefore.has(v.id),
  );
// What an invoice says, for an email. `o` is its order as it is now.
export const invoiceText = (w, doc, o) =>
  [
    noLinks(doc.name),
    ...billRows(doc.order).map(
      (r) => r.text + " · " + (r.amount < 0 ? "-" : "") + money(w, r.amount),
    ),
    "Total " + money(w, total(doc.order)),
    "Paid " + money(w, o.paid),
  ].join("\n");
// Those in an email about this booking that waits and that another one is about to replace.
export async function waitingInvoices(c, w, o) {
  const { rows } = await c.query(
    "select body from jobs where space=$1 and booking=$2 and kind in ('requested','reserved') and sent is null and state='queued'",
    [w.id, o.id],
  );
  return newInvoices(w.data, new Set())
    .filter(
      (v) =>
        v.order.id === o.id &&
        v.order.c === o.c &&
        rows.some((m) => m.body.includes(`\n\nInvoice #${v.id}\n`)),
    )
    .map((v) => `Invoice #${v.id}\n` + invoiceText(w, v, o));
}
// Emails the customer each of those invoices.
export async function mailInvoices(c, w, d, finalBefore) {
  for (const doc of newInvoices(d, finalBefore)) {
    const { o, due } = papers(d)(doc),
      button = due > 0 && payButton(w, o);
    await send(c, { ...w, data: d }, "invoice", {
      o,
      values: { update: "Invoice #" + doc.id },
      lines: [due > 0 && "Left to pay: " + money(w, due)],
      button,
      after: due > 0 && !button && "Reply to this email to ask how to pay.",
      details: invoiceText(w, doc, o),
    });
  }
}
