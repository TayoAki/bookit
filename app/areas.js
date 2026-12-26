// Delivery prices by postal code. A store lists areas (settings.areas), each with the
// codes it covers, a fee and the smallest order it will deliver there. "337" covers every
// code that starts with 337, and the longest match wins, so one code can have its own price.
import { currencyAmount, deliveryOnlyText, lineTotal } from "./lib.js";
import { words } from "./words.js";
const plain = (v) =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
export const postal = (v) => plain(v).slice(0, 12);
// The postal code at the end of a US, Canadian, British or Australian address, to save
// typing it again. Four digits count only after an Australian state: "Suite 2000" is not
// one, and neither is "Unit B2 2nd".
export const postalIn = (address) => {
  const end = String(address || "").match(
    /(?:\b(NSW|VIC|QLD|SA|WA|TAS|ACT|NT),? )?\b(\d{4}|\d{5}(?:-\d{4})?|[A-Z]\d[A-Z] ?\d[A-Z]\d|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})[\s,.]*(?:USA?|United States|Canada|UK|United Kingdom|Great Britain|England|Scotland|Wales|Northern Ireland|Australia)?[\s.]*$/i,
  );
  return !end ||
    (end[2].length === 4 && /^\d+$/.test(end[2]) && !end[1]) ||
    /\d(st|nd|rd|th)$/.test(end[2])
    ? ""
    : end[2];
};
// The town in an address, where a small line has room for no more: "Atlanta" of
// "2190 Foundry Way NW, Atlanta, GA 30318". It stands before the state and the postal code, or
// beside the code. Nothing when that is not clear.
export const townIn = (address) => {
  const code =
      /\b(\d{5}(?:-\d{4})?|\d{4}|[A-Z]\d[A-Z] ?\d[A-Z]\d|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})\b/i,
    parts = String(address || "")
      .split(/[,\n]/)
      .map((v) => v.trim())
      .filter(Boolean),
    at = parts.findLastIndex(
      (v, i) =>
        i > 0 &&
        (/^[A-Z]{2,3}$/.test(v) ||
          code.test(v.replace(/^(suite|unit|apt|floor)\b.*/i, ""))),
    ),
    beside = (parts[at] || "").replace(code, "").trim(),
    // A code on its own can have the state before it, and the town before that.
    before =
      parts[at - (!beside && /^[A-Z]{2,3}$/.test(parts[at - 1]) ? 2 : 1)] || "",
    // "Springfield, Illinois 62701" and "Atlanta 30318" differ by what stands before.
    town =
      (beside && /^\d/.test(parts[at] || "")) ||
      (beside.length > 3 && /\d/.test(before))
        ? beside.replace(/(?<=\w{3,}) [A-Z]{2}$/, "")
        : before;
  return /^[^\d]{2,40}$/.test(town) ? town : "";
};
// The street and the town, where the state and the code would only take a second line: "124
// Sample Lane, Atlanta" of "124 Sample Lane, Atlanta, GA 30306". All of it when that is not
// clear, or when more than that follows.
export const streetIn = (address) => {
  const all = String(address || "")
      .trim()
      .replace(/,?\s*\n\s*/g, ", "),
    town = townIn(all),
    at = town ? all.lastIndexOf(town) : 0,
    rest = all.slice(at + town.length);
  return at > 0 && /^[\s,]*([A-Z]{2,3}[\s,]*)?\d{4,5}(-\d{4})?$/.test(rest)
    ? all.slice(0, at + town.length)
    : all;
};
// The postal code of a customer's address: the one in it or, as the store asks for the two
// apart, the one their latest order to that address had.
export const zipOf = (person, orders) => {
  const same = (v) => String(v || "").trim();
  return (
    postalIn(person?.address) ||
    (same(person?.address) &&
      orders.find(
        (o) =>
          o.c === person.id &&
          o.zip &&
          same(o.address) === same(person.address),
      )?.zip) ||
    ""
  );
};
// Where an order goes once another customer is chosen for it: to the address this one has.
// An address somebody typed for the order stays; the one of the customer who was chosen
// before does not. Null when nothing changes.
export const movedTo = (x, was, person, orders) => {
  const theirs =
    was?.address && was.id !== person?.id && x.address === was.address;
  return theirs || (x.delivery && !x.address && person?.address)
    ? { address: person?.address || "", zip: zipOf(person, orders) }
    : null;
};
// The same while somebody types: the number they start with is a house, not a postal code,
// until there is more to the address ("11200" becomes "11200 Park Blvd").
export const typedCode = (address) => {
  const code = postalIn(address);
  return code === String(address || "").trim() ? "" : code;
};
// What to say when an address ends in one postal code and the field beside it has another.
export const twoCodes = (said, zip) =>
  "The address says " +
  said +
  " but the postal code is " +
  String(zip).trim() +
  ". Correct one of them.";
// For staff: the customer gave only a postal code, and nothing shows that the address is
// there (o.checkPlace, set when a customer books and cleared once staff save the order).
export const placeNote = (o) =>
  o.checkPlace
    ? "Delivery priced for postal code " +
      o.zip +
      (o.distance ? ", about " + farText(o.distance.n, o.distance.unit) : "") +
      ". Check that the address is there."
    : "";
// Where a delivered order goes, with the postal code unless the address already has it.
export const place = (o) =>
  !o.delivery
    ? ""
    : [
        String(o.address || "").trim(),
        !plain(o.address).includes(plain(o.zip)) && o.zip,
      ]
        .filter(Boolean)
        .join(" ");
const fail = (msg) => {
  throw Object.assign(Error(msg), { status: 400 });
};
const cents = (v) => {
  const n = Number(v || 0);
  if (!Number.isSafeInteger(n) || n < 0 || n > 10000000)
    fail("Check the delivery fees and minimum orders.");
  return n;
};
export function cleanAreas(raw) {
  if (!Array.isArray(raw) || raw.length > 40)
    fail("Use up to 40 delivery areas.");
  const seen = new Map();
  return raw.map((a) => {
    const name = String(a?.name ?? "")
        .trim()
        .slice(0, 60),
      codes = [
        ...new Set(
          String(a?.codes ?? "")
            .split(/[\s,;]+/)
            .map(postal)
            .filter(Boolean),
        ),
      ];
    if (!name) fail("Name each delivery area.");
    if (!codes.length || codes.length > 500)
      fail("List the postal codes " + name + " covers.");
    for (const c of codes) {
      if (c.length < 2) fail(c + " is too short for a postal code.");
      if (seen.has(c))
        fail(c + " is in both " + seen.get(c) + " and " + name + ".");
      seen.set(c, name);
    }
    return {
      name,
      codes,
      fee: cents(a.fee),
      minimum: cents(a.minimum),
    };
  });
}
// The price by distance a store sends in, checked. Amounts in cents, distances whole.
export function cleanMiles(raw, unit) {
  if (!raw) return null;
  const whole = (v) => {
    const n = Number(v || 0);
    if (!Number.isInteger(n) || n < 0 || n > 1000)
      fail(
        "Use whole " +
          (unit === "mi" ? "miles" : "kilometers") +
          ", up to 1,000.",
      );
    return n;
  };
  const most = whole(raw.most) || null,
    free = whole(raw.free);
  if (most && most < free)
    fail(
      "The farthest you deliver is less than the distance the base fee covers.",
    );
  return {
    unit,
    base: cents(raw.base),
    free,
    each: cents(raw.each),
    most,
    minimum: cents(raw.minimum),
  };
}
export const farText = (n, unit) =>
  n + " " + { mi: n === 1 ? "mile" : "miles", km: "km" }[unit];
export const cash = (s, cents) => currencyAmount(cents, s.currency || "USD");
// Whether a delivery price can depend on the postal code, so checkout has to ask for it.
export const byPlace = (s) => !!(s.areas?.length || s.miles);
// The delivery charge for an order going to `zip`: { fee, area }, or { problem } with
// what to tell the customer, `beyond` when the store does not go there. `lines` are priced lines; `r` has the rental period. `far` is
// the distance there in whole miles or kilometers, null when the postal code is not known,
// false when the store itself has no place to measure from any more (milesProblem in
// server/places.mjs), and undefined while it is still being looked up ({ waiting }).
export function deliveryQuote(s, zip, r, far) {
  if (!s.delivery) return { problem: "This store does not deliver." };
  const flat = { fee: s.deliveryFee || 0, area: "" };
  if (!byPlace(s)) return flat;
  const code = postal(zip);
  if (code.length < 3)
    return {
      problem: "Enter the postal code of the delivery address.",
      missing: true,
    };
  let match,
    length = 0;
  for (const a of s.areas || [])
    for (const c of a.codes)
      if (c.length > length && code.startsWith(c)) {
        match = a;
        length = c.length;
      }
  const shown = String(zip).trim();
  if (!match && s.areas?.length && s.areasOnly)
    return {
      problem: "Sorry, we do not deliver to " + shown + ".",
      ask: true,
      beyond: true,
    };
  const goods = r.lines.reduce((n, l) => n + lineTotal(l, r), 0),
    least = (minimum, where) =>
      goods < minimum && {
        problem:
          "Delivery to " +
          where +
          " starts at " +
          cash(s, minimum) +
          ` of ${words(s).things}.`,
      };
  if (match)
    return {
      fee: match.fee,
      area: match.name,
      ...least(match.minimum, match.name),
    };
  if (!s.miles) return flat;
  if (far === undefined) return { waiting: true };
  if (far === false)
    return {
      problem:
        "We cannot work out the delivery price right now. Contact us for one.",
      ask: true,
    };
  if (far === null)
    return {
      problem:
        "We do not know the postal code " +
        shown +
        ". Check it, or contact us for a delivery price.",
      ask: true,
    };
  const { unit, base, free, each, most, minimum } = s.miles;
  // Staff may still deliver farther or for less, so the price is there with the problem.
  return {
    fee: base + each * Math.max(0, far - free),
    area: "",
    far,
    ...(most && far > most
      ? {
          problem:
            "Sorry, we deliver up to " +
            farText(most, unit) +
            " away. " +
            shown +
            " is about " +
            farText(far, unit) +
            " away.",
          ask: true,
          beyond: true,
        }
      : least(minimum, shown)),
  };
}
// The problem of a delivery as a customer reads it. `names` are the items that are only
// delivered: where the store does not go, picking those up is no way out.
export const noTrip = ({ problem, beyond }, names) =>
  problem +
  (beyond && names.length
    ? ` ${deliveryOnlyText(names)}, so you cannot book ${names.length > 1 ? "them" : "it"} there.`
    : "");
