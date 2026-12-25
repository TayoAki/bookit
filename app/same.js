// Several people work in one store at once. A change goes through when what it rests on is as
// the person saw it, whatever else was saved meanwhile. Only when that itself was changed does
// the page ask, and what was typed stays.
import { wholeForm } from "./api/settings.js";
import { personKey } from "./figures.js";
import { joined, terms } from "./lib.js";
import { worded } from "./words.js";
// The same whatever order its fields come in: what a save answers has them in another one
// than what is read later. `key` only tells the rows of a form apart.
export const written = (r) =>
  JSON.stringify(r, (k, v) =>
    k === "key"
      ? undefined
      : v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort())
        : v,
  );
const differ = (a, b, k) => written(a?.[k]) !== written(b?.[k]);
// The list with the record a change is about.
const lists = {
  product: "products",
  customer: "people",
  document: "documents",
  task: "tasks",
  coupons: "coupons",
  kits: "kits",
  groups: "groups",
  blocks: "blocks",
  rules: "rules",
};
// Without what Relay keeps on an order for itself, and which crew goes when: no form of an
// order has them.
const aside = (r) => {
  const { payKeys, led, balanceSent, holdAsked, crew, turn, mark, ...rest } =
    r || {};
  return rest;
};
// What the fields that the form of the settings sends hold in `d`. It sends only what was
// changed in it, so what others changed meanwhile beside that does not matter.
const fieldsOf = (d, { op, only, ...sent }) => {
  const form = wholeForm(d, { only });
  return Object.keys(sent).map((k) =>
    k in form ? form[k] : k in d ? d[k] : d.settings[k],
  );
};
// What `b` rests on in `d`, the store as somebody saw it.
export function restsOn(d, b) {
  const of = (list, id) => d[list]?.find((r) => r.id === id),
    order = (id) => aside(of("orders", id));
  if (b.op === "import") return [];
  if (lists[b.op]) return [b.id && of(lists[b.op], b.id)];
  if (["invite", "access", "cancelInvite"].includes(b.op))
    return [d.clients, d.outbox].map((v) => v?.filter((c) => c.cid === b.id));
  if (b.op === "words") return [d.settings.words];
  if (b.op === "settings")
    return b.only
      ? fieldsOf(d, b)
      : [d.settings, d.templates, d.rulesets, d.mail];
  if (b.op === "erase") {
    const p = of("people", b.id),
      all = p ? d.people.filter((v) => personKey(v) === personKey(p)) : [],
      ids = all.map((v) => v.id);
    return [all, d.orders.filter((o) => ids.includes(o.c)).map(aside)];
  }
  // These also set a price.
  if (["order", "sendQuote"].includes(b.op) || b.status === "Reserved") {
    const r = b.op === "order" ? b : of("orders", b.id),
      // It keeps the prices and the coupon it was booked with (asBooked, priceOrder).
      was = b.op === "order" && b.id && !b.today && of("orders", b.id),
      had = (id) => !!was && was.lines.some((l) => l.id === id);
    return [
      b.id && order(b.id),
      r && of("people", r.c),
      d.settings,
      d.templates,
      d.rulesets,
      r?.lines
        .map((l) => of("products", l.id))
        .map((p) => p && [!had(p.id) && terms(p), p.deposit]),
      r?.code &&
        !(was?.coupon && was.code === r.code) &&
        d.coupons.find((v) => v.name === r.code),
    ];
  }
  if (b.id) return [order(b.id), b.from && order(b.from)];
  // Anything else goes only with the store exactly as it was seen.
  return [d.rev];
}
export const unchanged = (was, now, b) =>
  written(restsOn(was, b)) === written(restsOn(now, b));
// The answer to `b` got lost, sent when the store was `was`. The new record in `now` that it
// made, if it arrived after all. Saving once more would make a second one.
export function madeBy(was, now, b) {
  if (b.id && b.op !== "issue") return;
  const plain = (v) =>
      String(v ?? "")
        .trim()
        .toLowerCase(),
    list =
      { order: "orders", issue: "documents" }[b.op] ||
      lists[b.op === "import" ? b.kind : b.op],
    had = new Set(was[list]?.map((r) => r.id)),
    what = (lines) => written(lines.map((l) => l.id + "×" + l.qty).sort()),
    one = b.op === "import" ? b.rows[0] : b;
  return now[list]?.find(
    (r) =>
      !had.has(r.id) &&
      (b.op === "issue"
        ? r.order.id === b.id && r.kind === b.kind
        : b.op === "order"
          ? r.start === b.start &&
            r.end === b.end &&
            what(r.lines) === what(b.lines) &&
            (r.c === b.c ||
              (!(b.c > 0) &&
                plain(now.people.find((p) => p.id === r.c)?.name) ===
                  plain(b.name)))
          : plain(r.name) === plain(one.name)),
  );
}
// Sends `b`, a change to `d`. When the store was saved by somebody else since `d` was read,
// `reload` reads it again and the change goes once more, unless what it rests on changed:
// then `now` is the store as it is.
export async function post(url, b, d, reload) {
  for (let again = 4; ; again--) {
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...b,
          workspace: d?.workspace?.space,
          rev: d?.rev,
        }),
      }),
      data = await res.json();
    if (!data.changed || !again) return { res, data };
    const now = await reload();
    if (!now || !unchanged(d, now, b)) return { res, data, now };
    d = now;
  }
}
// The fields of orders, items, customers and the rest, for a sentence. What is not here is
// not worth a word.
const called = worded((our) => {
  const all = {
    "the name": "name first last label",
    [`the ${our.person}`]: "c",
    [`the ${our.things}`]: "lines ids counts",
    "the dates and times": "start end timed fromTime toTime",
    "the delivery": "delivery address zip fee feeName area miles",
    "the discount": "discount code coupon off pct fixed fixedMode noDiscount",
    "the notes": "note internal",
    "the tags": "tags",
    "the order information": "fields",
    "the extra lines": "extras",
    "the answers": "given",
    "the payments": "paid payments held holding kept undone",
    "the status": "status handoffs quote agreement declined",
    "what came back": "missing counted",
    "the price":
      "rate basis plan template ruleset unit adjust spared idle stay",
    "the amount": "value minimum kind",
    "the stock": "stock lots",
    "the photos": "photos photo art",
    "the short facts": "brief",
    "the category": "category",
    "the description": "description prep",
    "the codes": "barcode sku",
    "the settings":
      "visible service keep deliveryOnly times exempt deposit replace weight related relatedKits enabled event action text groups more scope once stack limit customerTax customerType customerAmount depositPolicy texts",
    "the email": "email",
    "the phone number": "phone",
    "the addresses": "addresses country",
    "the quantity": "qty",
  };
  return Object.fromEntries(
    Object.entries(all).flatMap(([name, keys]) =>
      keys.split(" ").map((k) => [k, name]),
    ),
  );
});
// Fields of a form that the record has under another name.
const alias = {
  taxable: "exempt",
  eligible: "noDiscount",
  addressBook: "addresses",
  product: "lines",
};
// Somebody else saved the record that a dialog changes: it was `was` and is `now`. What was
// typed goes on top of it, and everything else is theirs. `begin` makes a form of a record,
// `mine` is that form as it was typed in, and `typed` are the changed fields that only the
// page has. `lost` says that a save of this person got no answer, so it may have been theirs.
// `news` says it, or is "" when nothing of this record was changed.
export function meanwhile(
  our,
  { was, now, begin = (r) => r, mine, typed, lost },
) {
  const old = begin(was),
    fresh = begin(now),
    kept = Object.keys({ ...old, ...mine }).filter((k) => differ(old, mine, k)),
    form = { ...fresh, ...Object.fromEntries(kept.map((k) => [k, mine[k]])) },
    names = (keys) => [
      ...new Set(keys.map((k) => called(our)[k]).filter(Boolean)),
    ],
    theirs = names(
      Object.keys({ ...aside(was), ...aside(now) }).filter((k) =>
        differ(was, now, k),
      ),
    ),
    both = [
      ...kept.filter((k) => differ(old, fresh, k) && differ(mine, fresh, k)),
      ...typed.map((k) => alias[k] || k).filter((k) => differ(was, now, k)),
    ],
    // Words can be shown as they are.
    said = (k) =>
      typeof now[k] === "string" && now[k] && !/^\d{4}-\d\d/.test(now[k])
        ? called(our)[k] + " (they wrote “" + now[k].slice(0, 90) + "”)"
        : called(our)[k];
  if (written(aside(was)) === written(aside(now))) return { form, news: "" };
  const clash = [...new Set(both.filter((k) => called(our)[k]).map(said))];
  return {
    form,
    news:
      (lost
        ? "Your save before the connection was lost, or somebody else, changed "
        : "Somebody else changed ") +
      (was.lines && was.c !== undefined
        ? "order #" + was.id
        : "“" + was.name + "”") +
      " meanwhile" +
      (theirs.length ? ": " + joined(theirs) : "") +
      ". " +
      (clash.length
        ? "You both changed " +
          joined(clash) +
          ". What you typed is still here."
        : "What you typed is still here."),
  };
}
// What is typed in the form of an order, without how its list of items is searched and what
// the page works out by itself.
export const typedOrder = ({
  find,
  filter,
  collection,
  bundles,
  pricing,
  area,
  feeKey,
  tax,
  ...x
}) => written(x);
