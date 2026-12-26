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

// The dates on a button, where the days count most: "Sat, Jan 2 · 10 AM to 4 PM", and for
// several days "Sat, Jan 2 to Sun, Jan 3".
export const shortDates = (r) =>
  r.start === r.end
    ? datesText(r).replace(/, (?=[^,]*$)/, " · ")
    : datesText({ start: r.start, end: r.end });

// What bringing it costs, before anybody typed where to: "Delivery $45 to $85, farther by the
// mile", or "" for a store that does not deliver. In `short` it is "Delivery from $45".
export function deliveryText(s, money, short) {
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
      ? "Delivery from " +
          money(miles.base) +
          (short ? "" : `, priced by the ${unit}`)
      : `Delivery priced by the ${unit}`;
  const low = Math.min(...fees),
    high = Math.max(...fees);
  return (
    (!high
      ? "Free delivery"
      : low === high
        ? "Delivery " + money(high)
        : low
          ? short
            ? "Delivery from " + money(low)
            : `Delivery ${money(low)} to ${money(high)}`
          : "Delivery up to " + money(high)) +
    (far && !short ? `, farther by the ${unit}` : "")
  );
}
// The same in a sentence beside the choice between pickup and delivery.
export const feeText = (s, money) =>
  s.miles || s.areas?.length
    ? "Delivery fees depend on your address."
    : deliveryText(s, money) + ".";
// How somebody gets what they book, on the home screen.
export const waysText = (s) =>
  s.deliveryOnly
    ? "Local delivery"
    : s.delivery
      ? "Local pickup & delivery"
      : "Local pickup";
// The town in an address an owner typed: "Atlanta, GA" of "12 Main Street, Suite 4, Atlanta, GA
// 30318. Ring twice.", or "" where none is to be seen.
export function townIn(address) {
  const [parts] = String(address || "")
      .split(/\n|(?<=[a-z\d]{3})\.\s/)
      .map((v) => v.split(",").map((part) => part.trim().replace(/\.$/, ""))),
    // "GA 30318" and "ON M5V 2T6" go with the town before them.
    state = (v) => v?.match(/^([A-Z]{2,3})(\s+[A-Z\d][A-Z\d -]*)?$/)?.[1],
    at = parts.findIndex(
      (v, i) =>
        (i > 0 || state(parts[1])) &&
        /^\p{Lu}[\p{L} .'\u2019-]+$/u.test(v) &&
        !state(v) &&
        !/^(suite|ste|unit|floor|building|bldg|apt|room)\b/i.test(v),
    );
  if (at < 0) return "";
  const land = state(parts[at + 1]);
  return parts[at] + (land ? ", " + land : "");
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

// ---- The screens of the store on a phone (screens.js)
// The cart and the way to book it are screens too (steps.js has what is in them).
const VIEWS = ["rentals", "menu", "cart", "details", "confirm", "received"];
// Which one an address shows. What nobody knows is the home screen. An item has the address
// that people send to one another, "?item=12", and then its number is there too.
export function screenIn(search) {
  const q = new URLSearchParams(search),
    item = /^\d{1,9}$/.test(q.get("item")) ? Number(q.get("item")) : 0;
  if (item) return { view: "item", category: "", item };
  const view = VIEWS.includes(q.get("view")) ? q.get("view") : "home";
  return { view, category: (view === "rentals" && q.get("category")) || "" };
}
// The address of one, with all else it says: which store this is, or that it is a preview.
export function screenUrl(href, { view, category, item }) {
  const url = new URL(href);
  for (const k of ["view", "category", "item"]) url.searchParams.delete(k);
  if (view === "item") url.searchParams.set("item", item);
  else if (view !== "home") url.searchParams.set("view", view);
  if (category) url.searchParams.set("category", category);
  return url.pathname + url.search;
}
// An amount of these is typed, and one of them is nothing anybody wants: 1 foot of garland.
const measured =
  /^(foot|feet|ft|yards?|yd|inch(es)?|in|met(er|re)s?|m|cm|miles?|mi|km|(square|sq|linear)\b.*)$/i;
export const isMeasured = (p) => measured.test(p.unit || "");
// The lowest price among these items that somebody can book, or 0. A chair for $5 a piece is
// one of them. The price of a foot of garland is no price of a garland: it only counts where
// nothing has a price of its own.
export function lowest(items) {
  const known = items.filter((p) => p.rate > 0 && (p.stock > 0 || p.service)),
    whole = known.filter((p) => !isMeasured(p)),
    all = whole.length ? whole : known;
  return all.length ? Math.min(...all.map((p) => p.rate)) : 0;
}
// The same name with places where a very long word may break, each with a hyphen, for a column
// of a phone: "Hüpfburgenverleih". A browser breaks only words of a language it knows, and the
// names of an owner can be in any. The places are before the consonant that begins a syllable,
// never between letters that are one sound, and nobody sees them where the word fits.
const vowel = "[aeiouyäöüàáâãåæèéêëìíîïòóôõøœùúûýąęůě]",
  consonant = vowel.replace("[", "[^"),
  syllable = new RegExp(
    `(${vowel}${consonant}*?)((?:sch|ch|ck|ph|sh|th|${consonant})(?=${vowel}\\p{L}))`,
    "giu",
  );
export const softly = (name) =>
  String(name || "").replace(/\p{L}{16,}/gu, (word) =>
    word.replace(syllable, (all, end, start, at) =>
      // Fewer than three letters do not stand alone.
      at + end.length < 3 ? all : end + "\u00ad" + start,
    ),
  );
// Every place the store delivers to and what that costs, for a list to look yours up in:
// [{place, price, note}]. `note` is the smallest order, or how it is worked out.
export function placesOf(s, money) {
  if (!s.delivery) return [];
  const { miles, areas = [] } = s,
    price = (fee) => (fee ? money(fee) : "Free"),
    from = (least) => (least ? "for orders from " + money(least) : ""),
    unit = miles?.unit === "km" ? "km" : "mile",
    many = (n) => n + " " + (unit === "km" || n === 1 ? unit : unit + "s"),
    rest = !miles
      ? { price: price(s.deliveryFee) }
      : {
          price: (miles.each ? "from " : "") + price(miles.base),
          note: [
            miles.each > 0 &&
              (miles.free
                ? `${money(miles.each)} for each ${unit} after the first ${miles.free}`
                : `plus ${money(miles.each)} for each ${unit}`),
            miles.most && "up to " + many(miles.most) + " away",
            from(miles.minimum),
          ]
            .filter(Boolean)
            .join(", "),
        };
  return [
    ...areas.map((a) => ({
      place: a.name,
      price: price(a.fee),
      note: from(a.minimum),
    })),
    ...(areas.length && s.areasOnly
      ? []
      : [{ place: areas.length ? "Everywhere else" : "Delivery", ...rest }]),
  ];
}
