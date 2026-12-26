// The search in the head of the office: orders, customers and items for what somebody types,
// the best first. How a number, a phone or a name without its accents is read is in find.js.
import { byId, everybody, findPeople, has, searchOrders } from "./find.js";
import { active, inStock } from "./lib.js";
import { clockOf, datesOf, fulfillment, orderAt, rightsOf } from "./states.js";
import { words } from "./words.js";

const fold = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
// How well a name fits: all of it, its beginning, the beginning of a word in it, or else
// somewhere in it or in what is written beside it.
const fits = (name, q) => {
  const v = fold(name);
  return v === q
    ? 0
    : v.startsWith(q)
      ? 1
      : (" " + v).includes(" " + q)
        ? 2
        : v.includes(q)
          ? 3
          : 4;
};
const best = (list, most) =>
  list
    .sort((a, b) => a.rank - b.rank || a.after(b))
    .slice(0, most)
    .map((v) => v.r);

// {groups: [{key, label, count, rows}], none}, the group with the best hit first. `count` is
// how many there are and `rows` the first `most` of them:
//   {key, title, line, pill, open} and the record as `o` or `p`
// `open` is an order as in states.js, {person: id} or {item: id}. A crew finds its own jobs.
export function find(d, text, rights = rightsOf(d), at = Date.now(), most = 5) {
  const typed = fold(text),
    found = (key, label, list, row) => ({
      key,
      label,
      count: list.length,
      rank: Math.min(...list.map((v) => v.rank)),
      rows: best(list, most).map(row),
    });
  if (!typed) return { groups: [], none: false };
  const our = words(d.settings),
    { now, today } = clockOf(d, at),
    crew = !rights.kind || rights.kind === "Crew",
    // "#45" is an order and nothing else, and "45" may be the beginning of its number.
    [, mark, number] = /^(#?)\s*(\d+)$/.exec(typed) || [],
    people = byId(d.people),
    theirs = mark ? () => false : findPeople(text),
    named = new Map();
  for (const p of d.people)
    if (theirs(p)) named.set(p.id, 3 + fits(p.name, typed));

  const orders = [];
  // What still goes on is looked for more often than what is over.
  const after = (a) => (b) =>
      active(b.r) - active(a) ||
      b.r.start.localeCompare(a.start) ||
      b.r.id - a.id,
    hit = (r, rank) => orders.push({ r, rank, after: after(r) });
  for (const o of d.orders) {
    const id = String(o.id),
      rank = !number
        ? named.get(o.c)
        : id === String(Number(number))
          ? 0
          : mark
            ? undefined
            : id.startsWith(number)
              ? 1
              : named.get(o.c);
    if (rank !== undefined) hit(o, rank);
  }
  const persons = crew
      ? []
      : everybody(d)
          .filter((p) => named.has(p.id))
          .map((p) => ({
            r: p,
            rank: named.get(p.id),
            after: (b) => p.name.localeCompare(b.r.name),
          })),
    items =
      crew || mark
        ? []
        : d.products
            .filter((p) => has(text, p.name, p.category, p.barcode, p.sku))
            .map((p) => ({
              r: p,
              rank: 3 + (fold(p.barcode) === typed ? -1 : fits(p.name, typed)),
              after: (b) => p.name.localeCompare(b.r.name),
            }));
  // A street, a town or a tag: what the list of orders finds too.
  if (!orders.length && !persons.length && !items.length && !mark)
    for (const o of searchOrders(d, d.orders, text)) hit(o, 7);

  // The list of orders looks at more than names and numbers, such as streets and items. What
  // leads there says how many it shows then.
  const listed = orders.length
    ? Math.max(orders.length, searchOrders(d, d.orders, text).length)
    : 0;
  const groups = [
    found("orders", "Orders", orders, (o) => ({
      key: "order-" + o.id,
      title: `#${o.id} · ${people.get(o.c)?.name || ""}`,
      line:
        datesOf(o, today, "–") + " · " + (o.delivery ? "Delivery" : "Pickup"),
      pill: fulfillment(d, o, at),
      open: orderAt(o),
      o,
    })),
    found("people", our.People, persons, (p) => ({
      key: "person-" + p.id,
      title: p.name,
      line:
        [p.email, p.phone].filter(Boolean).join(" · ") || "No email or phone",
      pill: null,
      open: { person: p.id },
      p,
    })),
    found("items", "Inventory", items, (p) => ({
      key: "item-" + p.id,
      title: p.name,
      line: [p.category, !p.service && inStock(p, now) + " in stock"]
        .filter(Boolean)
        .join(" · "),
      pill: null,
      open: { item: p.id },
      p,
    })),
  ]
    .filter((g) => g.count)
    .map((g) => (g.key === "orders" ? { ...g, count: listed } : g))
    .sort((a, b) => a.rank - b.rank)
    .map(({ rank, ...g }) => g);
  return { groups, none: !groups.length };
}
