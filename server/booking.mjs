// Reserves a booking the way the Reserved button does (stock, store rules, automations,
// customer notice), for payments and signed quotes that arrive without a person pressing it.
import { init, setStatus } from "../app/ops.js";
import { contractKinds } from "../app/contract.js";
import { mailInvoices } from "./jobs.mjs";
import { owed, send } from "./letters.mjs";

// A broken rule (ops.js) is worded for people. Anything else is a fault in Relay: log it
// and say something the owner can use.
export function reason(e) {
  if (e.status) return e.message;
  console.error("Automatic reservation failed", e);
  return "Relay could not reserve the booking. Reserve it by hand.";
}

// Returns why not, if it cannot. Works on a copy, so a failure part-way leaves nothing
// behind, automations included; `o` stays the same object either way.
export async function reserve(c, w, o) {
  const d = w.data;
  init(d);
  const trial = structuredClone(d),
    booked = trial.orders.find((v) => v.id === o.id);
  if (w.plan === "Starter")
    Object.defineProperty(trial, "automationsDisabled", { value: true });
  Object.defineProperty(trial, "ownContracts", { value: contractKinds(w) });
  try {
    setStatus(trial, booked, "Reserved");
  } catch (e) {
    return reason(e);
  }
  const final = new Set(d.documents.filter((v) => v.final).map((v) => v.id));
  Object.assign(o, booked, { agreement: o.agreement });
  Object.assign(d, trial, {
    orders: trial.orders.map((v) => (v === booked ? o : v)),
  });
  delete o.until;
  // A payment or an accepted quote brought us here, and its own email has the pay button.
  await send(c, w, "reserved", {
    o,
    values: { update: "Booking confirmed" },
    lines: [owed(w, o)],
  });
  await mailInvoices(c, w, d, final);
}
