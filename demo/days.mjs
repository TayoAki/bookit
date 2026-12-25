// Relay writes down a booking, a hand-over, a cancellation and an invoice with the day somebody
// records them, and no button gives them another one. The test business records half a year in a
// minute, so this gives each the day it would have had: the van an hour before the guests, a
// cancellation some days before the party. What was paid has its day already, as staff choose it
// (make.mjs). It takes the store's document as the database has it, and changes nothing but days.
import { date, moved, nowIn } from "../app/lib.js";

// `written` has what business.mjs says of each booking, by its number. What came in through the
// store is not in it and keeps today, and so does everything that is still open.
export function asWritten(d, written, zone) {
  // A moment by the store's clock, and some minutes before or after it.
  const moment = (day, time, minutes) => {
    const at = Date.parse(day + "T" + time + "Z"),
      ahead = Date.parse(nowIn(zone, at) + "Z") - at;
    return new Date(at - ahead + minutes * 60000).toISOString();
  };
  function set(o, v) {
    const early = (o.id * 7) % 25;
    o.created = v.made;
    // Relay dates a rain check itself. It paid for the other booking when that was made.
    for (const p of o.payments || []) {
      const [, way, id] = moved.exec(p.method) || [];
      if (way) p.date = way === "Moved to" ? written.get(+id).made : v.made;
    }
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
  }
  for (const o of d.orders) if (written.has(o.id)) set(o, written.get(o.id));
  // An invoice holds its order as it was, and was made once all of it was paid.
  for (const v of d.documents)
    if (written.has(v.order.id)) {
      set(v.order, written.get(v.order.id));
      v.created = v.order.payments.at(-1).date;
    }
  for (const t of d.tasks) {
    const { start, end = start } = written.get(t.order);
    t.created = end;
  }
}
