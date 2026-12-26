// What an order or a cart can hold: how many of an item are free on its dates, what one costs,
// and the counter that changes it. The cart of the store and the staff's form of an order both
// use it. `asking` is a cart that asks for a quote, and `storeNow` the date and time at the store,
// as a visitor may be anywhere.
import {
  freeAt,
  lateFree,
  left,
  lineText,
  lineTotal,
  period,
  stillOut,
  terms,
} from "./lib";
import Count from "./Count";

export function lineWork({ d, shop, asking, money, today, storeNow }) {
  const { settings: s, products } = d,
    prod = (id) => products.find((p) => p.id === id);
  // Sets how many of an item an order has. A line keeps its place while its number is typed.
  const add = (r, p, qty) => {
    const row = { id: p.id, name: p.name, ...terms(p), qty },
      had = r.lines.some((l) => l.id === p.id);
    return {
      ...r,
      lines: !qty
        ? r.lines.filter((l) => l.id !== p.id)
        : had
          ? r.lines.map((l) => (l.id === p.id ? row : l))
          : [...r.lines, row],
    };
  };
  // Adds `n` of a bundle on top of what the order already has.
  const addKit = (r, k, n = 1) =>
    k.ids.reduce(
      (v, id) =>
        add(
          v,
          prod(id),
          (v.lines.find((l) => l.id === id)?.qty || 0) +
            n * (k.counts?.[id] || 1),
        ),
      r,
    );
  // A cart of the store as it would be with these items too: some make it a delivery.
  const withMore = (r, ids) => ({
    ...r,
    delivery: r.delivery || ids.some((id) => prod(id)?.deliveryOnly),
    lines: [...r.lines, ...ids.map((id) => ({ id, qty: 1 }))],
  });
  // Nothing worth saying where everything is delivered.
  const alwaysBrought = (p) => p.deliveryOnly && !s.deliveryOnly;
  const kitText = (k) =>
    k.ids
      .map((id) => lineText({ ...prod(id), qty: k.counts?.[id] || 1 }))
      .join(", ");
  // How many of an item an order has, how many it could have, and when the next is free.
  function room(r, p) {
    const max = Math.max(0, left(d, p, r.start, r.end, r.id, r, storeNow)),
      // Free apart from another booking's setup, travel or cleaning time, or from what
      // should have come back by now.
      tight =
        !shop &&
        !p.service &&
        !r.rush &&
        left(d, p, r.start, r.end, r.id, { ...r, rush: true }) > max;
    return {
      qty: r.lines.find((l) => l.id === p.id)?.qty || 0,
      max,
      tight,
      late: (tight && r.start < lateFree(today) && stillOut(d, p)[0]) || null,
      free: !max && !p.service && freeAt(d, p, r, storeNow),
    };
  }
  const priced = (r, p) =>
    p.plan
      ? [
          money(lineTotal({ ...p, qty: 1 }, r)),
          (p.unit ? " / " + p.unit : "") +
            (shop ? " for your dates" : " for these times"),
        ]
      : [money(p.rate), period(p)];
  // `over` hears how many somebody wanted where there are not so many (Count.jsx).
  const steps = (r, p, change, { qty, max }, over) => (
    <Count
      name={p.name}
      unit={p.unit}
      value={qty}
      // The store may still find a way: a quote can be for more than is free.
      max={asking ? 9999 : max}
      over={over}
      set={(n) => change(add(r, p, n))}
    />
  );
  // Items in an order: 12 feet of garland is one item, 12 chairs are twelve.
  const pieces = (r) => r.lines.reduce((n, l) => n + (l.unit ? 1 : l.qty), 0);
  return {
    prod,
    add,
    addKit,
    withMore,
    alwaysBrought,
    kitText,
    room,
    priced,
    steps,
    pieces,
  };
}
