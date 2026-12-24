// Reserves a booking the way the Reserved button does (stock, store rules, automations,
// customer notice), for payments and signed quotes that arrive without a person pressing it.
import { init, priceOrder, setStatus, trigger } from "../app/ops.js";
import { contractKinds } from "../app/contract.js";
import { total } from "../app/lib.js";
import { words } from "../app/words.js";
import { mailInvoices, sweep } from "./jobs.mjs";
import { clock, depositDue, money, nextStep, owed, send } from "./letters.mjs";
import { credit } from "./results.mjs";
import { booked as stopAsking } from "./carts.mjs";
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
// The store's "Payment" automations, for money that came by card. It is there whatever
// becomes of them.
export async function onPaid(c, w, o) {
  const final = finals(w.data);
  attempt(w, o, (d, paid) => trigger(d, paid, "Payment"));
  await mailInvoices(c, w, w.data, final);
}

// Returns why not, if it cannot. `extra` goes to the customer's email.
export async function reserve(c, w, o, extra = {}) {
  const d = w.data,
    before = { ...o },
    final = finals(d),
    problem = attempt(w, o, (d, v) => setStatus(d, v, "Reserved"));
  if (problem) return problem;
  delete o.until;
  if (before.status === "Draft") {
    await credit(c, w, d, o);
    await stopAsking(c, w, d.people.find((p) => p.id === o.c)?.email);
  }
  // A payment or an accepted quote brought us here, and its own email has the pay button.
  // Whoever has not signed yet can do both from this one.
  const { sign, button } = nextStep(w, o);
  await send(c, w, "reserved", {
    o,
    values: { update: "Booking confirmed" },
    ...extra,
    lines: [...(extra.lines || [owed(w, o), depositDue(w, o)]), sign],
    button: sign ? button : extra.button,
  });
  await onReserved(c, w, d, o, { before });
  await mailInvoices(c, w, d, final);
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
