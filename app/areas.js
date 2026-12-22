// Delivery prices by postal code. A store lists areas (settings.areas), each with the
// codes it covers, a fee and the smallest order it will deliver there. "337" covers every
// code that starts with 337, and the longest match wins, so one code can have its own price.
import { lineTotal } from "./lib.js";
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
// The delivery charge for an order going to `zip`: { fee, area }, or { problem } with
// what to tell the customer. `lines` are priced lines; `r` has the rental period.
export function deliveryQuote(s, zip, r) {
  if (!s.delivery) return { problem: "This store does not deliver." };
  if (!s.areas?.length) return { fee: s.deliveryFee || 0, area: "" };
  const code = postal(zip);
  if (code.length < 3)
    return {
      problem: "Enter the postal code of the delivery address.",
      missing: true,
    };
  let match,
    length = 0;
  for (const a of s.areas)
    for (const c of a.codes)
      if (c.length > length && code.startsWith(c)) {
        match = a;
        length = c.length;
      }
  if (!match)
    return s.areasOnly
      ? { problem: "Sorry, we do not deliver to " + String(zip).trim() + "." }
      : { fee: s.deliveryFee || 0, area: "" };
  const goods = r.lines.reduce((n, l) => n + lineTotal(l, r), 0);
  if (goods < match.minimum)
    return {
      fee: match.fee,
      area: match.name,
      problem:
        "Delivery to " +
        match.name +
        " starts at " +
        new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: s.currency || "USD",
        }).format(match.minimum / 100) +
        " of rentals.",
    };
  return { fee: match.fee, area: match.name };
}
