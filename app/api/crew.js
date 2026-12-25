import { createHash } from "node:crypto";
import { date, handedOver, stillQty, total } from "../lib.js";
import { shortages } from "../ops.js";
import { crewOf, hasLeg, legs } from "../stops.js";
import { answersOf } from "../questions.js";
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
      (o.status === "Out" ||
        (["Requested", "Reserved", "Returned"].includes(o.status) &&
          o.end >= date(-7))) &&
      (!staff?.crew ||
        legs.some(
          ([leg]) =>
            hasLeg(o, leg) && crewOf(d.settings, o, leg) === staff.crew,
        )),
  );
// Whether this login may act on one leg of an order: bring it ("out") or fetch it ("back").
export const crewSees = (d, staff, o, leg) =>
  crewOrders(d, staff).includes(o) &&
  (!staff?.crew || crewOf(d.settings, o, leg) === staff.crew);
// What a crew went by when it did a job. If the office changes any of it meanwhile, the crew
// has to look again before the job counts as done.
export const crewMark = (o) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        o.lines.map((l) => [l.id, stillQty(l)]),
        [o.start, o.end, o.timed, o.fromTime, o.toTime],
        [o.address, o.zip, o.status],
      ]),
    )
    .digest("hex")
    .slice(0, 16);
// Later features each fill a key of their own: `route` is the order of the day's stops,
// `files` the photos of each order and `texts` which customers can be told that somebody is
// on the way, and who was (onwayView in server/text-pages.mjs). Why somebody cannot is not
// for a crew: they text from their own phone then.
export function crewView(d, { workspace, staff, route, files, texts }) {
  const orders = crewOrders(d, staff),
    items = new Set(orders.flatMap((o) => o.lines.map((l) => l.id))),
    customers = new Set(orders.map((o) => o.c)),
    // What cannot be loaded for an order, as it is not there.
    short = shortages(d, undefined, orders);
  return {
    rev: d.rev,
    workspace: pick(workspace, [
      "who",
      "space",
      "email",
      "kind",
      "slug",
      "agreements",
      "crew",
      "postal",
      "tells",
      "zone",
      // Why nothing can be saved any more, once the trial or plan is over.
      "standing",
    ]),
    settings: {
      ...pick(d.settings, [
        "name",
        "email",
        "currency",
        "pickup",
        "times",
        "deliveryOnly",
        "crews",
        "start",
        "words",
      ]),
      // The store's own mark, at the head of their screen.
      logo: d.settings.siteDesign?.logo || undefined,
    },
    route,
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
        "crew",
        "turn",
        "note",
        "counted",
      ]),
      lines: o.lines.map((l) =>
        pick(l, ["id", "qty", "still", "name", "unit", "service", "keep"]),
      ),
      short: short
        .filter((v) => v.o === o)
        .map(({ line, have }) => ({ id: line.id, have })),
      // Without what an answer added to the price.
      answers: answersOf(o, d.settings).map((a) =>
        pick(a, ["q", "ask", "kind", "text", "files", "later"]),
      ),
      fields: (o.fields || []).filter((f) => f.show?.includes("Packing slip")),
      missing: (o.missing || []).map((m) =>
        pick(m, ["id", "name", "unit", "qty"]),
      ),
      // When somebody marked it as brought or fetched.
      when: handedOver(o),
      mark: crewMark(o),
      // Also once it is handed over or back: many crews collect the money last.
      due: Math.max(0, total(o) - o.paid),
      ...(o.agreement ? { agreement: { status: o.agreement.status } } : {}),
    })),
    onway: texts,
    people: d.people
      .filter((p) => customers.has(p.id))
      .map((p) => ({
        ...pick(p, ["id", "name", "phone"]),
        // Whether they get the emails, not where.
        mail: !!p.email,
      })),
    products: d.products
      .filter((p) => items.has(p.id))
      .map((p) =>
        pick(p, [
          "id",
          "name",
          "service",
          "keep",
          "times",
          "photo",
          "photos",
          "art",
        ]),
      ),
    files: pick(
      files || {},
      orders.map((o) => o.id),
    ),
  };
}
