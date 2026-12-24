// What the store's documents say about money. A document keeps the order as it was that day;
// what was paid is always as of now.
import { asks, total } from "./lib.js";
// What the customer still has to pay of `all`. What was refunded is not asked for again
// (asks in lib.js), and a canceled order owes nothing.
export const stillDue = (o, all = total(o)) =>
  o.status === "Canceled" || !asks(o) ? 0 : Math.max(0, all - (o.paid || 0));
export function papers(d) {
  const orders = new Map(d.orders.map((o) => [o.id, o])),
    // The invoice that counts for each order: the last final one, or else the last draft.
    counts = new Map();
  for (const v of d.documents) {
    if (v.kind !== "Invoice") continue;
    const old = counts.get(v.order.id);
    if (!old || (v.final === old.final ? v.id > old.id : v.final))
      counts.set(v.order.id, v);
  }
  return (v) => {
    const o = orders.get(v.order.id) || v.order,
      last = v.kind === "Invoice" && counts.get(v.order.id),
      all = total(v.order),
      less = o.status === "Canceled" ? 0 : Math.max(0, all - total(o));
    return {
      o,
      total: all,
      paid: o.paid || 0,
      // Never more than the order owes: its price can have come down since by this much.
      due: stillDue(o, all - less),
      less,
      counts: last?.id === v.id,
      // The number of the final invoice that took the place of this one. A draft made after
      // it is the next one.
      by:
        last?.final && (v.final ? last.id !== v.id : v.id < last.id)
          ? last.id
          : 0,
      // The order was changed since and comes to something else.
      now: total(o) === all ? null : total(o),
    };
  };
}
