// Relay writes down a booking, a payment and a hand-over with the day somebody records them.
// The test business records half a year in a minute, so this gives each the day it would have
// had: the cash of a party on its day, a check a few days before, the van an hour before the
// guests. It takes the store's document as the database has it, and changes nothing but days.
import { date, nowIn } from "../app/lib.js";

// `written` has what business.mjs says of each booking, by its number. What came in through the
// store is not in it and keeps today, and so does everything that is still open.
export function asWritten(d, written, today, zone) {
  // A moment by the store's clock, and some minutes before or after it.
  const moment = (day, time, minutes) => {
      const at = Date.parse(day + "T" + time + "Z"),
        ahead = Date.parse(nowIn(zone, at) + "Z") - at;
      return new Date(at - ahead + minutes * 60000).toISOString();
    },
    // A rain check that paid for another booking left the canceled one when that was made.
    moved = (method) => +/^Moved to #(\d+)$/.exec(method)?.[1],
    paidOn = (o, v, p, n) => {
      if (moved(p.method)) return written.get(moved(p.method)).made;
      if (p.method.startsWith("Rain check")) return v.made;
      // What came up when it was back: a few days later.
      if (!v.pay[n]) return date(4, o.end);
      const day = p.method === "Cash" ? o.start : date(-4, o.start);
      return v.pay[n][1] === "all" && day > v.made && day < today
        ? day
        : v.made;
    };
  function set(o, v) {
    const early = (o.id * 7) % 25;
    let n = 0;
    o.created = v.made;
    for (const p of o.payments || [])
      p.date = paidOn(o, v, p, p.method.startsWith("Rain check") ? 0 : n++);
    const last = o.payments?.at(-1)?.date;
    if (o.holding) o.holding.date = last;
    for (const h of o.handoffs || []) {
      h.at =
        h.status === "Out"
          ? moment(o.start, o.fromTime, -(o.delivery ? 45 : 5) - early)
          : moment(o.end, o.toTime, -early);
      delete h.late;
    }
    if (o.counted) o.counted = o.end;
    for (const l of o.extras) if (l.after) l.after = date(1, o.end);
    if (o.canceledOn)
      // A storm is known on the day, a change of plans some days before.
      o.canceledOn = o.raincheck ? o.start : date(-5, o.start);
    if (o.raincheck) {
      const until = new Date(o.canceledOn + "T12:00:00");
      until.setMonth(until.getMonth() + d.settings.rainMonths);
      o.raincheck = until.toLocaleDateString("sv-SE");
    }
    return last;
  }
  for (const o of d.orders) if (written.has(o.id)) set(o, written.get(o.id));
  // An invoice holds its order as it was, with the payments of then.
  for (const v of d.documents)
    if (written.has(v.order.id))
      v.created = set(v.order, written.get(v.order.id));
  for (const t of d.tasks) {
    const { start, end = start } = written.get(t.order);
    t.created = end;
  }
}
