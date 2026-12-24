// Reserves a booking the way the Reserved button does (stock, store rules, automations,
// customer notice), for payments and signed quotes that arrive without a person pressing it.
import { init, priceOrder, setStatus, trigger } from "../app/ops.js";
import { contractKinds } from "../app/contract.js";
import { total } from "../app/lib.js";
import { words } from "../app/words.js";
import { emailSetup } from "../app/emails.js";
import { invoiceText, mailInvoices, newInvoices, sweep } from "./jobs.mjs";
import {
  clock,
  depositDue,
  leftToPay,
  money,
  nextStep,
  owed,
  send,
} from "./letters.mjs";
import { paidFirst } from "./emails.mjs";
import { credit } from "./results.mjs";
import { noOffers } from "./carts.mjs";
import { confirmText } from "./texts.mjs";

// A broken rule (ops.js) is worded for people. Anything else is a fault in Relay: log it
// and say something the owner can use.
export function reason(e) {
  if (e.status) return e.message;
  console.error("Automatic reservation failed", e);
  return "Relay could not reserve the booking. Reserve it by hand.";
}

// What else happens when a customer sends a booking in, and when a booking is reserved: by
// staff, a payment or an accepted quote. Both run after the customer's email is queued and
// before the store is saved. `b` is what the customer sent. `before` is the booking as it
// was: missing for a new one, and reserved already when staff only changed it.
export async function onRequested(c, w, d, o, { b, req }) {}
export async function onReserved(c, w, d, o, { before }) {
  await confirmText(c, { ...w, data: d }, o, before);
}

// Does `act(data, order)` the way a person's button would, automations included. Returns why
// not, if it cannot. Works on a copy, so a failure part-way leaves nothing behind; `o` stays
// the same object either way, and so do its agreement and quote, which the caller goes on to
// write to.
function attempt(w, o, act) {
  const d = w.data;
  init(d);
  const trial = structuredClone(d),
    booked = trial.orders.find((v) => v.id === o.id);
  if (w.plan === "Starter")
    Object.defineProperty(trial, "automationsDisabled", { value: true });
  Object.defineProperty(trial, "ownContracts", { value: contractKinds(w) });
  const { today, now } = clock(w);
  Object.defineProperties(trial, {
    today: { value: today },
    now: { value: now },
  });
  try {
    act(trial, booked);
  } catch (e) {
    return reason(e);
  }
  Object.assign(o, booked, { agreement: o.agreement, quote: o.quote });
  Object.assign(d, trial, {
    orders: trial.orders.map((v) => (v === booked ? o : v)),
  });
}
const finals = (d) =>
  new Set((d.documents || []).filter((v) => v.final).map((v) => v.id));
const addressOf = (w, o) => w.data.people.find((p) => p.id === o.c)?.email;
// What follows a payment by card, which is there whatever becomes of it: the store's
// "Payment" automations, and one for a request holds the date, if the store reserves on
// payment (Settings). Returns why it could not, if so. Whoever pays for a request gets one
// email here about all of it, and `told` says that any other had one about the payment.
export async function onPaid(c, w, o, amount, told) {
  const asked = o.status === "Requested",
    final = finals(w.data),
    // Whether the email about their request had not left yet.
    waited = (asked || told) && (await paidFirst(c, w, o));
  if (asked) await noOffers(c, w, addressOf(w, o));
  attempt(w, o, (d, paid) => trigger(d, paid, "Payment"));
  if (!asked) return mailInvoices(c, w, w.data, final);
  const paid = { amount, final, waited };
  if (!w.data.settings.autoReserve) return receipt(c, w, o, paid);
  const problem = await reserve(c, w, o, { paid });
  if (problem) await receipt(c, w, o, paid);
  return problem;
}
// The one email about a payment for a request, with the invoices automations made of it. It
// is the first that whoever pays right away gets, so it has what the one about the request
// had. The store can switch off "Booking confirmed" and "Payment received": then the other one
// says it all, or the one about the request, if that has not left. An invoice goes in any case.
async function receipt(c, w, o, { amount, final, waited, confirmed }) {
  const on = (kind) => emailSetup(w, kind).on,
    kind =
      confirmed && on("reserved")
        ? "reserved"
        : waited && !on("paid")
          ? "requested"
          : "paid",
    came = "Payment received: " + money(w, amount),
    { sign, button } = nextStep(w, o),
    sent = await send(c, w, kind, {
      o,
      values: { update: kind === "reserved" ? "Booking confirmed" : came },
      lines: [
        came,
        leftToPay(w, o),
        depositDue(w, o),
        kind !== "reserved" &&
          (confirmed
            ? "Your booking is confirmed."
            : "We still have to confirm your booking."),
        sign,
      ],
      button,
      more: newInvoices(w.data, final).map(
        (v) => `Invoice #${v.id}\n` + invoiceText(w, v, o),
      ),
    });
  if (!sent) await mailInvoices(c, w, w.data, final);
}

// Returns why not, if it cannot. `paid` is the payment that did it, for the customer's email
// (see receipt), and `extra` goes to that email otherwise.
export async function reserve(c, w, o, { paid, ...extra } = {}) {
  const d = w.data,
    before = { ...o },
    final = finals(d),
    problem = attempt(w, o, (d, v) => setStatus(d, v, "Reserved"));
  if (problem) return problem;
  delete o.until;
  if (before.status === "Draft") await credit(c, w, d, o);
  await noOffers(c, w, addressOf(w, o));
  if (paid) await receipt(c, w, o, { ...paid, confirmed: true });
  else {
    // Whoever has not signed yet can pay and sign from this one.
    const { sign, button } = nextStep(w, o);
    await send(c, w, "reserved", {
      o,
      values: { update: "Booking confirmed" },
      ...extra,
      lines: [...(extra.lines || [owed(w, o), depositDue(w, o)]), sign],
      button: sign ? button : extra.button,
    });
  }
  await onReserved(c, w, d, o, { before });
  if (!paid) await mailInvoices(c, w, d, final);
}

// The order priced as reserving it would price it now, without changing the order.
export function reprice(d, o) {
  init(d);
  const priced = structuredClone(o);
  try {
    priceOrder(d, priced);
  } catch (e) {
    priced.problem = reason(e);
  }
  return priced;
}

// Reserves a draft whose quote was accepted, with the same checks and automations as the
// Reserved button, at the price the customer accepted: `quoted` is its total and deposit,
// `outdated` that the draft changed since. Returns why not, if it cannot.
export async function bookQuoted(c, w, o, { quoted, outdated }, extra) {
  const our = words(w.data.settings);
  if (outdated)
    return `The draft changed after this quote was sent, so the ${our.person} accepted the earlier version. Send an updated quote.`;
  await sweep(c, w); // release lapsed requests first, as the Reserved button does
  const priced = reprice(w.data, o),
    deposit = priced.deposit || 0;
  if (priced.problem) return priced.problem;
  if (total(priced) !== quoted.total || deposit !== quoted.deposit)
    return (
      `Prices changed after the quote was sent. The ${our.person} accepted a total of ` +
      money(w, quoted.total) +
      " and a deposit of " +
      money(w, quoted.deposit) +
      "; reserving now would make them " +
      money(w, total(priced)) +
      " and " +
      money(w, deposit) +
      ". Press “Edit order” to choose which of the two it gets and reserve it there, or send an updated quote."
    );
  return reserve(c, w, o, extra);
}
