// What the store page says in few words, worked out from what an owner typed and a visitor
// chose: the dates, what delivery costs, and how to reach the store.
import { clockText, dayText } from "./lib.js";

// "Sat, Jan 2, 9 AM to Sun, Jan 3, 5 PM", and "Sat, Jan 2, 9 AM to 5 PM" for one day.
export function datesText({ start, end, timed, fromTime, toTime }) {
  // "9 AM" and "Jan 2" stay on one line.
  const whole = (text) => text.replace(/ (?=\S+$)/, "\u00a0"),
    time = (v) => whole(clockText(v).replace(":00", "")),
    day = (v) => whole(dayText(v)),
    from = timed && fromTime ? ", " + time(fromTime) : "",
    to = timed && toTime ? time(toTime) : "";
  return start === end
    ? day(start) + from + (to && " to " + to)
    : day(start) + from + " to " + day(end) + (to && ", " + to);
}
// The same without the times, as short as it can be: "Jan 2 to 3" or "Dec 30 to Jan 2".
export function daysText({ start, end }) {
  const [from, to] = [start, end].map((v) => dayText(v).replace(/^.*?, /, ""));
  return start === end
    ? from
    : from +
        " to " +
        (start.slice(0, 7) === end.slice(0, 7) ? to.replace(/^\D+/, "") : to);
}

// What bringing it costs, before anybody typed where to: "Delivery $45 to $85, farther by the
// mile", or "" for a store that does not deliver.
export function deliveryText(s, money) {
  if (!s.delivery) return "";
  const { miles } = s,
    areas = s.areas || [],
    // What it costs outside the areas, unless that depends on how far it is.
    rest = areas.length && s.areasOnly ? [] : [miles?.base ?? s.deliveryFee],
    fees = [...areas.map((a) => a.fee), ...(miles?.each ? [] : rest)].map(
      (v) => v || 0,
    ),
    far = !!miles?.each && rest.length > 0,
    unit = miles?.unit === "km" ? "kilometer" : "mile";
  if (!fees.length)
    return miles.base
      ? `Delivery from ${money(miles.base)}, priced by the ${unit}`
      : `Delivery priced by the ${unit}`;
  const low = Math.min(...fees),
    high = Math.max(...fees);
  return (
    (!high
      ? "Free delivery"
      : low === high
        ? "Delivery " + money(high)
        : low
          ? `Delivery ${money(low)} to ${money(high)}`
          : "Delivery up to " + money(high)) +
    (far ? `, farther by the ${unit}` : "")
  );
}
// "Delivery to Decatur $60, to Marietta $85", for a store with a few areas.
export const areasText = (s, money) =>
  s.delivery && s.areas?.length > 1 && s.areas.length < 9
    ? "Delivery " +
      s.areas
        .map((a) => `to ${a.name} ${a.fee ? money(a.fee) : "free"}`)
        .join(", ")
    : "";

// ---- Contact
const email = String.raw`[\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+`,
  number = String.raw`(?:\+|\(\+?)?\d[\d\s().\u2010-\u2013-]{5,}\d`,
  either = new RegExp(
    `(${email})|(?<![\\w#/.-])(${number})(?![\\w/:]|[.-]\\d)`,
    "gi",
  );
// Long rows of digits that nobody can call: a date, years, or the number of something.
const noPhone = (digits, text, before) =>
  digits.length < 7 ||
  digits.length > 15 ||
  /^\d{4}([-. ])\d\d\1\d\d$|^\d{1,2}([-. ])\d{1,2}\2\d{4}$/.test(text) ||
  /^(19|20)\d\d\s?[\u2010-\u2013-]\s?(19|20)\d\d$/.test(text) ||
  /(\b(vat|ein|tin|abn|acn|gst|iban|id|no|nr|reg|registration|licen[cs]e|permit|insurance|policy|company|number)\b\.?|#)[\s:.]*$/i.test(
    before.replace(/\b(phone|tel|mobile|cell|fax)\W*(no|nr|number)\b\W*$/i, ""),
  );
// What an owner wrote about reaching them, in parts: { text } and, for a phone number or an
// email address, { text, href } as well.
export function contacts(text) {
  const parts = [];
  let at = 0;
  for (const m of String(text || "").matchAll(either)) {
    const [all, mail] = m,
      digits = all.replace(/\D/g, "");
    if (!mail && noPhone(digits, all, text.slice(0, m.index))) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({
      text: all,
      href: mail
        ? "mailto:" + all
        : // "+44 (0)20" is typed for both callers. With the +, the 0 is not dialed.
          "tel:" +
          (/^\W*\+/.test(all)
            ? "+" + all.replace(/\(0\)/, "").replace(/\D/g, "")
            : digits),
    });
    at = m.index + all.length;
  }
  if (at < (text || "").length) parts.push({ text: text.slice(at) });
  return parts;
}
// The number to call, {text, href}: the first one in there that is not a fax.
export const phoneIn = (text) => {
  const parts = contacts(text),
    all = parts.filter(
      (v, i) =>
        v.href?.startsWith("tel:") &&
        !/\bfax\W*$/i.test(parts[i - 1]?.text || ""),
    );
  return all[0];
};

// ---- The headings (until the settings have them)
export function sectionsOf(products, s) {
  const found = new Map(),
    { hide, order = [] } = s.sections || {},
    sort = {
      Name: (a, b) => a.name.localeCompare(b.name),
      Newest: (a, b) => b.id - a.id,
      "Price ascending": (a, b) => a.rate - b.rate,
      "Price descending": (a, b) => b.rate - a.rate,
    }[s.sort];
  const families = new Map();
  for (const p of sort ? [...products].sort(sort) : products) {
    const key = p.family || p.id;
    if (families.has(key)) families.get(key).push(p);
    else families.set(key, [p]);
  }
  for (const items of families.values()) {
    const name = hide ? "" : items[0].category || "";
    if (!found.has(name)) found.set(name, { name, items: [] });
    found.get(name).items.push(...items);
  }
  const place = (v) => order.indexOf(v.name) + 1 || 999;
  return [...found.values()].sort((a, b) => place(a) - place(b));
}
