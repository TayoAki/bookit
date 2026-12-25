// A cart that travels: in a link of an email (…/#cart=12x1_15x40&start=2027-06-12&end=…) and
// in the carts a visitor asked to be reminded of. Items, amounts, dates and times only: never
// a person or a key, so a forwarded link gives nothing away.
import {
  asksTimes,
  billDays,
  date,
  duration,
  left,
  onlyDelivered,
  restriction,
  shiftStamp,
  terms,
} from "./lib.js";
import { limitProblem } from "./limit.js";
import { words } from "./words.js";
const day = (v) =>
    typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && date(0, v) === v,
  time = (v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
  MOST = 60;
// Clock times for a rental that has none yet, inside the store's opening hours.
export const workday = (s, r = {}) => ({
  fromTime: r.fromTime || (s.opens && s.opens > "10:00" ? s.opens : "10:00"),
  toTime: r.toTime || (s.closes && s.closes < "16:00" ? s.closes : "16:00"),
});
// The first dates a store takes, for a cart that has none yet. `now` is the store's date and
// time: what is left of today is offered while that is an hour at least. `timed` is whether
// customers choose times.
export function firstDates(s, now = date(), timed = !!s.clock) {
  const [today, time] = now.split("T"),
    // With clock times, a one-day rental ends the same day.
    long = (s.minimum || 1) - (timed ? 1 : 0),
    on = (n) => ({
      start: date(n, today),
      end: date(n + long, today),
      ...(timed ? { timed, ...workday(s) } : {}),
    }),
    fits = (r) => !restriction(s, r.start, r.end, r, now),
    soon = time && shiftStamp(now, 15 - (time.slice(3) % 15)).slice(11),
    rest = on(0);
  if (timed && !s.lead && soon > rest.fromTime) {
    rest.fromTime = soon;
    if (duration(rest) < 60) rest.toTime = s.closes || "23:45";
    if (duration(rest) >= 60 && fits(rest)) return rest;
  }
  for (let n = s.lead || 0; n < 400; n++) if (fits(on(n))) return on(n);
  return on(s.lead || 0);
}
// A cart as the store takes it: `must` is whether something in it, or everything in the store,
// is only delivered. What the customer had chosen themselves stays in `chose`, and counts
// again once that item is out of the cart.
export const ownDelivery = (cart) => cart.chose ?? !!cart.delivery;
export const asDelivered = (cart, must) =>
  must
    ? { ...cart, delivery: true, chose: ownDelivery(cart) }
    : { ...cart, delivery: ownDelivery(cart), chose: undefined };
// The lines of a cart with the names and the prices of now, without what is gone.
export const renewed = (lines, products) =>
  lines.flatMap((l) => {
    const p = products.find((p) => p.id === l.id);
    return p ? [{ ...l, ...terms(p), name: p.name }] : [];
  });
// A cart as people send it, down to what Relay keeps of one, or null when it holds nothing
// that `products` still offers. `gone` counts the items it does not.
export function cleanCart(raw, products) {
  const known = new Map(products.map((p) => [p.id, p])),
    lines = new Map();
  let gone = 0;
  for (const l of (Array.isArray(raw?.lines) ? raw.lines : []).slice(0, MOST)) {
    const id = Number(l?.id),
      qty = Number(l?.qty);
    if (!Number.isInteger(id) || !Number.isInteger(qty) || qty < 1) continue;
    if (known.get(id)?.visible)
      lines.set(id, Math.min(9999, (lines.get(id) || 0) + qty));
    else gone++;
  }
  if (!lines.size) return null;
  const timed = !!raw.timed && time(raw.fromTime) && time(raw.toTime);
  return {
    lines: [...lines].map(([id, qty]) => ({ id, qty })),
    start: day(raw.start) ? raw.start : "",
    end: day(raw.end) ? raw.end : "",
    timed,
    fromTime: timed ? raw.fromTime : "",
    toTime: timed ? raw.toTime : "",
    delivery: !!ownDelivery(raw),
    gone,
  };
}
export const cartHash = (r, via) =>
  "#cart=" +
  r.lines.map((l) => l.id + "x" + l.qty).join("_") +
  "&start=" +
  r.start +
  "&end=" +
  r.end +
  (r.timed ? "&from=" + r.fromTime + "&to=" + r.toTime : "") +
  (r.delivery ? "&delivery=1" : "") +
  (via ? "&via=" + via : "");
// What a link holds of the store as it is now, or null: {cart, gone, via, dated}. `gone`
// items are not offered any more. `dated` is false when its dates cannot be used, and the
// cart then has the first ones that can. `now` is the store's date and time.
export function cartFrom(hash, d, now = date()) {
  const q = new URLSearchParams(String(hash).slice(1)),
    s = d.settings,
    kept = cleanCart(
      {
        lines: (q.get("cart") || "")
          .split("_")
          .map((v) => v.match(/^(\d{1,9})x(\d{1,4})$/))
          .filter(Boolean)
          .map(([, id, qty]) => ({ id, qty })),
        start: q.get("start"),
        end: q.get("end"),
        timed: q.has("from"),
        fromTime: q.get("from"),
        toTime: q.get("to"),
        delivery: q.get("delivery") === "1" && s.delivery,
      },
      d.products,
    );
  if (!kept) return null;
  const { gone, ...cart } = kept,
    first = date(s.lead || 0, now.slice(0, 10)),
    dated =
      !!cart.start &&
      !!cart.end &&
      cart.start >= first &&
      duration(cart) > 0 &&
      billDays(cart) <= 365,
    via = q.get("via");
  if (!dated) Object.assign(cart, firstDates(s, now, asksTimes(d)));
  return {
    cart: {
      ...cart,
      lines: cart.lines.map((l) => {
        const p = d.products.find((v) => v.id === l.id);
        return { ...l, name: p.name, ...terms(p) };
      }),
    },
    gone,
    via: ["again", "cart"].includes(via) ? via : "",
    dated,
  };
}
// What to say above a cart that came from a link, or from one that holds nothing any more.
export function cartHint(link, our = words()) {
  if (!link)
    return `The ${our.items} from your email are not offered any more. Here is what we have now.`;
  const { gone, via, dated } = link;
  return [
    via === "again"
      ? `We filled in what you had last time. Check the date and the ${our.items} before you book.`
      : via === "cart"
        ? "Here is the cart you left."
        : "",
    gone &&
      our.count(gone, "thing") +
        (gone === 1 ? " is" : " are") +
        " no longer offered.",
    !dated && "Choose your dates.",
  ]
    .filter(Boolean)
    .join(" ");
}
// Whether a store would still take this cart, before Relay writes to someone about it: the
// lines it could rent out, and why the rental does not fit, or "". `view` is limitView(d),
// made once for all the carts of a store. A store that prices each rental first can say yes
// to what looks taken, so there only the days it does not work count. `now` is the store's
// date, or its date and time.
export function bookable(d, cart, view, now = date()) {
  const s = d.settings,
    quotes = s.quotes === "Instead",
    delivery = (lines) =>
      !!s.deliveryOnly ||
      (!!s.delivery &&
        (!!cart.delivery || onlyDelivered(lines, d.products).length > 0)),
    r = {
      ...cart,
      ...(asksTimes(d) ? { timed: true, ...workday(s, cart) } : {}),
      delivery: delivery(cart.lines),
      rush: false,
    },
    items = new Map(d.products.map((p) => [p.id, p])),
    spoken = {}; // an order can have an item on two lines
  const lines = r.lines.flatMap((l) => {
    const p = items.get(l.id);
    if (!p?.visible || (p.deliveryOnly && !s.delivery)) return [];
    const qty = quotes
      ? l.qty
      : Math.min(
          l.qty,
          left(d, p, r.start, r.end, null, r, now) - (spoken[p.id] || 0),
        );
    spoken[p.id] = (spoken[p.id] || 0) + Math.max(0, qty);
    return qty > 0 ? [{ id: p.id, qty, name: p.name, ...terms(p) }] : [];
  });
  return {
    lines,
    problem: !s.open
      ? "Bookings are paused."
      : restriction(s, r.start, r.end, r, now) ||
        limitProblem(
          quotes && view ? { ...view, full: [], busy: {} } : view,
          // Without the one item that had to be delivered, they can pick the rest up.
          { ...r, lines, delivery: delivery(lines) },
          items,
        ),
  };
}
