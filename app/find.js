// Finding orders and customers by what staff have at hand: "#45" from an email, a phone
// number on a display, a street, a name typed without its accents.
import { place, postalIn } from "./areas.js";
import { personKey } from "./figures.js";
const plain = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    // A phone types O’Brien, and a computer O'Brien.
    .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'")
    .replace(/[\u2010-\u2013]/g, "-")
    .toLowerCase();
// What a record is found by, written once: a list of thousands is searched at every letter.
const kept = new WeakMap(),
  keep = (r, make) => {
    if (!kept.has(r)) kept.set(r, make());
    return kept.get(r);
  };
// Whether every word of `q` is somewhere in `v`.
export const has = (q, ...v) => {
  const text = plain(v.join(" "));
  return plain(q)
    .split(/\s+/)
    .every((w) => text.includes(w));
};
// The digits of a phone number, without what only some people type before it.
const digits = (v) =>
  String(v ?? "")
    .replace(/\(0\)/, "")
    .replace(/\D/g, "")
    .replace(/^0+/, "");
// "+1 231 555 0200", "(231) 555-0200" and "5550200" are one phone.
const samePhone = (typed, phone) => {
  const theirs = digits(phone);
  return (
    theirs.includes(typed) || (theirs.length > 6 && typed.endsWith(theirs))
  );
};
// "SW1A 1AA" and "sw1a1aa" are one postal code, and the first part of it finds it too.
const sameZip = (typed, zip) =>
  typed.length > 2 &&
  plain(zip)
    .replace(/\W/g, "")
    .startsWith(typed.replace(/\W/g, "") || "-");
// `q` as a test for records of { ids, phone, zip, text }.
function asked(q) {
  const typed = plain(q).trim(),
    words = typed.split(/\s+/),
    number = /^#\s*(\d+)$/.exec(typed)?.[1],
    // "2315550200" and "231 555-0200", but not "10 chairs".
    phone = /^[\d\s()+./-]+$/.test(typed) && digits(typed);
  if (!typed) return () => true;
  if (number) return (r) => r.ids.includes(Number(number));
  if (/^\d+$/.test(typed))
    return (r) =>
      r.ids.some((id) => String(id).includes(typed)) ||
      // Two digits are in every other phone number and address.
      (typed.length > 2 &&
        ((typed.length > 3 && samePhone(phone, r.phone)) ||
          sameZip(typed, r.zip) ||
          (" " + r.text).includes(" " + typed)));
  return (r) =>
    (phone?.length > 3 && samePhone(phone, r.phone)) ||
    sameZip(typed, r.zip) ||
    words.every((w) => r.text.includes(w));
}
export const byId = (list) =>
  keep(list, () => new Map(list.map((r) => [r.id, r])));
// The orders of `list` that fit. The one with exactly this number comes first.
export function searchOrders(d, list, q) {
  const id = Number(q.replace("#", "") || NaN);
  return list
    .filter(findOrders(d, q))
    .sort((a, b) => (b.id === id) - (a.id === id));
}
function findOrders(d, q) {
  const people = byId(d.people),
    test = asked(q);
  return (o) =>
    test(
      keep(o, () => {
        const p = people.get(o.c) || {};
        return {
          ids: [o.id],
          phone: p.phone,
          zip: o.zip || postalIn(o.address),
          text: plain(
            [
              p.name,
              p.email,
              p.phone,
              place(o) || p.address,
              o.zip,
              o.area,
              o.tags,
              o.code,
              ...o.lines.map((l) => l.name),
            ].join(" "),
          ),
        };
      }),
    );
}
export function findPeople(q) {
  const test = asked(q);
  return (p) =>
    test(
      keep(p, () => ({
        ids: [],
        phone: p.phone,
        zip: postalIn(p.address),
        text: plain(
          [
            p.name,
            p.email,
            p.phone,
            p.address,
            ...(p.addresses || []).map((a) => a.address),
            p.tags,
          ].join(" "),
        ),
      })),
    );
}
// Everybody once for a list to choose from, by name: guests get a new record with every
// booking, and the latest has what they typed last. Two people who share an email are two.
export function everybody(d) {
  return keep(d, () => {
    const all = new Map();
    for (const p of d.people) {
      const key = personKey(p) + plain(p.name).trim();
      if (!(all.get(key)?.id > p.id)) all.set(key, p);
    }
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
}
// The account of this person when it opens another of their records than `p`, as {on, proven}.
// What the store agrees with them counts there. Only an owner's page knows the accounts.
export function accountElsewhere(d, p) {
  if ((d.settings.accounts || "Off") === "Off") return;
  const key = personKey(p),
    ids = new Set(
      d.people.filter((v) => personKey(v) === key).map((v) => v.id),
    ),
    found = d.clients.filter((c) => c.enabled && ids.has(c.cid)),
    it = found.find((c) => c.email === key) || found[0];
  if (!it || d.clients.some((c) => c.enabled && c.cid === p.id)) return;
  return { on: d.people.find((v) => v.id === it.cid), proven: it.proven };
}
// Documents have a number of their own beside the one of their order.
export function findDocuments(q) {
  const test = asked(q);
  return (v) =>
    test({
      ids: [v.id, v.order.id],
      phone: "",
      text: plain(v.kind + " " + v.name),
    });
}
