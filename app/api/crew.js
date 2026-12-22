import { date, total } from "../lib.js";
// What a Crew member's screen is sent. Everything else about the business stays on the
// server: hiding it in the page alone would still put it in their browser. The one amount
// is what a customer still owes at the door.
const pick = (from, keys) =>
  Object.fromEntries(
    keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]),
  );
// The jobs a crew can see and act on: confirmed or requested ones, from a week ago on, and
// anything still out. `staff` is the session, which says which crew the login belongs to
// (roles.crew), if any.
export const crewOrders = (d, staff) =>
  d.orders.filter(
    (o) =>
      o.status === "Out" ||
      (["Requested", "Reserved", "Returned"].includes(o.status) &&
        o.end >= date(-7)),
  );
// Whether this login may act on one leg of an order: bring it ("out") or fetch it ("back").
export const crewSees = (d, staff, o, leg) => crewOrders(d, staff).includes(o);
// Later features each fill a key of their own: `route` is the order of the day's stops,
// `files` the photos of each order and `texts` who can be sent a text.
export function crewView(d, { workspace, staff, route, files, texts }) {
  const orders = crewOrders(d, staff),
    items = new Set(orders.flatMap((o) => o.lines.map((l) => l.id))),
    customers = new Set(orders.map((o) => o.c));
  return {
    rev: d.rev,
    workspace: pick(workspace, [
      "who",
      "space",
      "email",
      "kind",
      "slug",
      "agreements",
    ]),
    settings: pick(d.settings, [
      "name",
      "email",
      "currency",
      "pickup",
      "times",
      "deliveryOnly",
    ]),
    orders: orders.map((o) => ({
      ...pick(o, [
        "id",
        "c",
        "start",
        "end",
        "timed",
        "fromTime",
        "toTime",
        "status",
        "delivery",
        "address",
        "zip",
        "area",
        "question",
        "answer",
        "note",
        "counted",
      ]),
      lines: o.lines.map((l) =>
        pick(l, ["id", "qty", "name", "unit", "service", "keep"]),
      ),
      fields: (o.fields || []).filter((f) => f.show?.includes("Packing slip")),
      missing: (o.missing || []).map((m) =>
        pick(m, ["id", "name", "unit", "qty"]),
      ),
      // Also once it is handed over or back: many crews collect the money last.
      due: Math.max(0, total(o) - o.paid),
      ...(o.agreement ? { agreement: { status: o.agreement.status } } : {}),
    })),
    people: d.people
      .filter((p) => customers.has(p.id))
      .map((p) => pick(p, ["id", "name", "phone"])),
    products: d.products
      .filter((p) => items.has(p.id))
      .map((p) =>
        pick(p, ["id", "name", "service", "keep", "times", "photo", "art"]),
      ),
  };
}
