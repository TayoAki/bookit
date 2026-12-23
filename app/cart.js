// A cart that travels: in a link of an email (…/#cart=12x1_15x40&start=2027-06-12&end=…) and
// in the carts a visitor asked to be reminded of. Items, amounts, dates and times only: never
// a person or a key, so a forwarded link gives nothing away.
import { billDays, date, duration, left, restriction, terms } from "./lib.js";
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
    delivery: !!raw.delivery,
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
// cart then has the first ones that can.
export function cartFrom(hash, d) {
  if (!String(hash).startsWith("#cart=")) return null;
  const q = new URLSearchParams(hash.slice(1)),
    s = d.settings,
    kept = cleanCart(
      {
        lines: q
          .get("cart")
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
    first = date(s.lead || 0),
    dated =
      !!cart.start &&
      !!cart.end &&
      cart.start >= first &&
      duration(cart) > 0 &&
      billDays(cart) <= 365,
    via = q.get("via");
  if (!dated)
    Object.assign(cart, {
      start: first,
      end: date((s.lead || 0) + (s.minimum || 1) - (s.clock ? 1 : 0)),
    });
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
// to what looks taken, so there only the days it does not work count. `today` is the store's.
export function bookable(d, cart, view, today) {
  const s = d.settings,
    quotes = s.quotes === "Instead",
    r = {
      ...cart,
      ...(s.clock ? { timed: true, ...workday(s, cart) } : {}),
      delivery: !!s.deliveryOnly || (!!cart.delivery && !!s.delivery),
      rush: false,
    },
    items = new Map(d.products.map((p) => [p.id, p])),
    spoken = {}; // an order can have an item on two lines
  const lines = r.lines.flatMap((l) => {
    const p = items.get(l.id);
    if (!p?.visible) return [];
    const qty = quotes
      ? l.qty
      : Math.min(
          l.qty,
          left(d, p, r.start, r.end, null, r, today) - (spoken[p.id] || 0),
        );
    spoken[p.id] = (spoken[p.id] || 0) + Math.max(0, qty);
    return qty > 0 ? [{ id: p.id, qty, name: p.name, ...terms(p) }] : [];
  });
  return {
    lines,
    problem: !s.open
      ? "Bookings are paused."
      : restriction(s, r.start, r.end, r, today) ||
        limitProblem(
          quotes && view ? { ...view, full: [], busy: {} } : view,
          { ...r, lines },
          items,
        ),
  };
}
