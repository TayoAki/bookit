// How far a customer is from the store, from the middle of their postal codes. The table is
// read here on the server and never sent to a browser, and no address leaves Relay.
// server/build-postal.mjs makes the files.
import { readFileSync } from "node:fs";
import path from "node:path";
import { countryName } from "../app/emails.js";
import { postal, postalIn } from "../app/areas.js";
import { date, isLate } from "../app/lib.js";
import { crewOf, hasLeg, roadMiles, waitsOn } from "../app/stops.js";
const five = /^(\d{5})$/,
  four = /^(\d{4})$/;
// The part of a postal code each country's table goes by. Canadian codes in the countryside
// (a 0 in second place) cover hundreds of miles by their first half, so those are whole;
// British ones go down to the sector, "SW1A 1".
export const lands = {
  US: {
    code: /^(\d{5})(?:\d{4})?$/,
    files: ["US", "PR", "VI", "GU", "AS", "MP"],
  },
  CA: {
    code: /^(?:([A-Z][1-9][A-Z])(?:\d[A-Z]\d)?|([A-Z]0[A-Z]\d[A-Z]\d))$/,
    files: ["CA_full.csv"],
  },
  GB: { code: /^([A-Z]{1,2}\d[A-Z\d]?\d)[A-Z]{2}$/, files: ["GB_full.csv"] },
  AU: { code: four },
  AT: { code: four },
  BE: { code: four },
  BG: { code: four },
  CY: { code: four },
  DE: { code: five },
  EE: { code: five },
  ES: { code: five },
  FI: { code: five },
  FR: { code: five },
  HR: { code: five },
  IE: { code: /^([A-Z]\d[\dW])(?:[A-Z\d]{4})?$/ },
  IT: { code: five },
  LT: { code: /^(?:LT)?(\d{5})$/ },
  LU: { code: /^(?:L)?(\d{4})$/ },
  LV: { code: /^(?:LV)?(\d{4})$/ },
  MT: { code: /^([A-Z]{3})(?:\d{2,4})?$/ },
  NL: { code: /^(\d{4})(?:[A-Z]{2})?$/ },
  PT: { code: /^(\d{4})(?:\d{3})?$/ },
  SI: { code: four },
  SK: { code: five },
};
// Every country by its English name, as the list in a customer's address has them.
const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"],
  called = new Intl.DisplayNames("en", { type: "region", fallback: "none" }),
  names = new Map(
    // Old codes share a name with new ones (DD is Germany too), so the table's come last.
    [
      ...letters.flatMap((a) => letters.map((b) => a + b)),
      ...Object.keys(lands),
    ].map((land) => [called.of(land)?.toLowerCase(), land]),
  ),
  byMoney = { USD: "US", CAD: "CA", AUD: "AU", GBP: "GB" };
// The country whose postal codes a store uses: the one in its business profile, where it is
// typed by hand, or the one its money points to. "" when there is no table for it.
export function landOf(w) {
  const name = countryName(w.config?.country)
      .toLowerCase()
      .replace(/^the /, ""),
    land =
      /^(uk|(great )?britain( \(uk\))?|england|scotland|wales|northern ireland)$/.test(
        name,
      )
        ? "GB"
        : lands[name.toUpperCase()]
          ? name.toUpperCase()
          : names.get(name) || byMoney[w.data.settings.currency || "USD"];
  return lands[land] ? land : "";
}
export const unitOf = (land) => (["US", "GB"].includes(land) ? "mi" : "km");
// The same for the settings page: the country, the unit, and why distances do not work here.
export function postalOf(w) {
  const land = landOf(w);
  return {
    land,
    unit: unitOf(land),
    problem: land
      ? ""
      : countryName(w.config?.country)
        ? "We do not have postal codes for your country yet. Use one flat fee or areas."
        : "Choose your country under Business, Business profile first. We need it to know your postal codes.",
  };
}
const tables = {};
function table(land) {
  if (tables[land]) return tables[land];
  const map = (tables[land] = new Map());
  let text = "";
  try {
    text = readFileSync(
      path.join(process.cwd(), "server/postal", land + ".txt"),
      "utf8",
    );
  } catch (e) {
    // Without its table the app still works: no distances, stops in the order of time.
    console.error("Postal code table missing", land, e.message);
  }
  for (const line of text.split("\n")) {
    const [start, n, lat, lng, rest = ""] = line.split(" "),
      size = +n + 6;
    for (let i = 0; i < rest.length; i += size) {
      const num = (j) =>
        parseInt(rest.slice(i + size - j, i + size - j + 3), 36);
      map.set(start + rest.slice(i, i + +n), [
        (+lat + num(6)) / 1000,
        (+lng + num(3)) / 1000,
      ]);
    }
  }
  return map;
}
const key = (land, code) =>
  String(code ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .match(lands[land]?.code)
    ?.slice(1)
    .find(Boolean);
// The middle of a postal code as [latitude, longitude], or null when it is not in the table.
export const placeOf = (land, code) => {
  const k = key(land, code);
  return (k && table(land).get(k)) || null;
};
// Whether an address that ends in the code `said` can have the postal code `zip`: the same
// one, with or without its last part, or two for the same spot in the table.
export function samePlace(land, said, zip) {
  const [a, b] = [said, zip].map(postal),
    k = key(land, a);
  return a.startsWith(b) || b.startsWith(a) || (!!k && k === key(land, b));
}
// Whole miles or kilometers by road between two postal codes, or null.
export function distance(land, from, to) {
  const a = placeOf(land, from),
    b = placeOf(land, to);
  return a && b
    ? Math.round(roadMiles(a, b) * (unitOf(land) === "mi" ? 1 : 1.609344))
    : null;
}
// Where the store's crews start.
export const base = (s) =>
  s.start?.zip || postalIn(s.start?.address || s.pickup);
// Why a store with a price by distance cannot give one, or "". Settings refuses to save
// such a price, but the owner can move to another country afterwards.
export function milesProblem(w) {
  const s = w.data.settings,
    { land, unit, problem } = postalOf(w);
  if (!s.miles || !s.delivery || (s.areas?.length && s.areasOnly)) return "";
  if (!land) return problem;
  if (s.miles.unit !== unit)
    return (
      "The price by distance is in " +
      { mi: "miles", km: "kilometers" }[s.miles.unit] +
      " and your country uses " +
      { mi: "miles", km: "kilometers" }[unit] +
      ". Check the delivery price in Settings and save it again."
    );
  if (!base(s)) return "Enter the postal code your crews start from.";
  return placeOf(land, base(s))
    ? ""
    : "We do not know the postal code " +
        base(s) +
        ". Enter the one your crews start from.";
}
// What the run sheet needs from the server, for the orders this person may see: where each
// one is, and the collections it waits for with the crew that does them.
export function routeFacts(w, d, orders) {
  const land = landOf(w),
    { today } = d,
    since = date(-7, today),
    // Only what is still in the run sheet decides what waits for what.
    current = (o) => o.end >= since || isLate(o, today),
    recent = d.orders.filter(current),
    numbered = new Map(recent.map((o) => [o.id, o])),
    days = {},
    facts = { start: placeOf(land, base(d.settings)) };
  for (const o of orders)
    if (current(o) && hasLeg(o, "out")) {
      const waits = (days[o.start] ??= waitsOn(
        { products: d.products, orders: recent, today },
        o.start,
      )).get(o.id);
      facts[o.id] = {
        at: placeOf(land, o.zip || postalIn(o.address)),
        ...(waits && {
          after: [...waits].map((id) => {
            const x = numbered.get(id);
            return {
              id,
              crew: crewOf(d.settings, x, "back"),
              ...(x.status === "Returned" ? { done: true } : {}),
            };
          }),
        }),
      };
    }
  return facts;
}
