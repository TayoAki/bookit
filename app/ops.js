import {
  active,
  date,
  deposit,
  left,
  subtotal,
  total,
  restriction,
  inStock,
  rainCheck,
  savable,
  comesBack,
  returnable,
  lineText,
  cover,
  untaxedFee,
} from "./lib.js";
import { canGive, crewOf, crewsOf, hasLeg, onDay } from "./stops.js";
import { firstPayment, quoteUntil } from "./quotes.js";
import { limitFull, takeAnyway } from "./limit.js";
import { cash } from "./areas.js";
import { personKey } from "./figures.js";
import { cleanWords, words } from "./words.js";
// A broken rule, worded for whoever pressed the button: status 400 lets it reach them.
function check(v, msg) {
  if (!v) throw Object.assign(Error(msg), { status: 400 });
}
const clean = (s, n = 140) =>
  String(s ?? "")
    .trim()
    .slice(0, n);
function amount(v, max = 10000000) {
  let n = Number(v || 0);
  check(
    Number.isSafeInteger(n) && n >= 0 && n <= max,
    "Check the amount or quantity.",
  );
  return n;
}
const valid = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && date(0, v) === v;
const next = (a) => 1 + Math.max(0, ...a.map((x) => x.id));
// The store's own date (d.today, set by the caller), so that money taken on the evening of
// the 31st counts for that month and not for the next.
const day = (d) => d.today || date();
export function init(d) {
  for (const k of [
    "coupons",
    "blocks",
    "documents",
    "rules",
    "tasks",
    "kits",
    "groups",
  ])
    d[k] ??= [];
}
export function priceOrder(d, r, email, publicOrder) {
  const our = words(d.settings),
    c = d.people.find((c) => c.id === r.c);
  const pct = publicOrder ? 0 : amount(r.pct, 10000);
  let sum = subtotal(r),
    discountable = subtotal({
      ...r,
      lines: r.lines.filter((l) => !l.noDiscount),
    }),
    customerOff =
      !publicOrder && r.fixedMode
        ? Math.min(discountable, amount(r.fixed))
        : Math.round((discountable * (pct || c?.discount || 0)) / 10000);
  let couponOff = 0;
  if (r.code) {
    const v = d.coupons.find((v) => v.name === r.code);
    check(v?.enabled, "Coupon not active.");
    check(
      (!v.start || v.start <= r.start) && (!v.end || r.end <= v.end),
      "These dates are outside the coupon dates.",
    );
    check(sum >= v.minimum, "Minimum spend not reached.");
    check(
      !customerOff || v.stack,
      `This code cannot be combined with ${our.a("person")} discount.`,
    );
    const used = d.orders.filter(
      (o) =>
        o.id !== r.id &&
        o.code === v.name &&
        !["Canceled", "Draft"].includes(o.status),
    );
    check(!v.limit || used.length < v.limit, "Coupon limit reached.");
    const addr = clean(email || c?.email).toLowerCase();
    check(
      !v.once ||
        !used.some(
          (o) =>
            (o.c === r.c && r.c) ||
            (addr && d.people.find((p) => p.id === o.c)?.email === addr),
        ),
      `This ${our.person} already used the code.`,
    );
    const eligible = r.lines
      .filter((l) => !l.noDiscount)
      .filter(
        (l) =>
          v.scope === "All products" ||
          (v.scope === "Specific products"
            ? v.ids.includes(l.id)
            : d.groups.some(
                (g) => v.ids.includes(g.id) && g.ids.includes(l.id),
              )),
      );
    check(eligible.length, "No eligible items for this coupon.");
    const base = subtotal({ ...r, lines: eligible, fee: 0, extras: [] });
    couponOff = Math.min(
      base,
      v.kind === "Percentage" ? Math.round((base * v.value) / 10000) : v.value,
    );
  }
  r.discount = Math.min(discountable, customerOff + couponOff);
  r.tax = c?.customerTax ?? d.settings.tax;
  // Always written: an order saved again must not keep an earlier answer.
  r.feeExempt = untaxedFee(d.settings, r);
  r.deposit = deposit(d.settings, r, d.products, c);
}
function issue(d, o, kind) {
  check(
    ["Invoice", "Quote", "Contract"].includes(kind),
    "Choose a document type.",
  );
  // A store whose own contract covers this kind of document signs that one, so this
  // record of the booking carries no terms to sign (d.ownContracts, like
  // automationsDisabled, is set by the caller and never saved).
  const own = d.ownContracts?.includes(
    { Quote: "quote", Contract: "agreement" }[kind],
  );
  const id = next(d.documents);
  d.documents.unshift({
    id,
    kind,
    ...(own ? { own } : {}),
    created: day(d),
    order: structuredClone(o),
    name: d.people.find((c) => c.id === o.c).name,
    billing: ((c) =>
      c?.address
        ? [[c.first, c.last].filter(Boolean).join(" "), c.address, c.country]
            .filter(Boolean)
            .join("\n")
        : "")(d.people.find((c) => c.id === o.c)),
    business: d.settings.name,
    terms: own ? "" : d.settings.terms || "",
    final: false,
  });
}
export function trigger(d, o, event) {
  if (d.automationsDisabled) return;
  for (const r of d.rules.filter((r) => r.enabled && r.event === event)) {
    const person = d.people.find((p) => p.id === o.c);
    const fields = {
      "Order total": total(o) / 100,
      "Order balance due": (total(o) - o.paid) / 100,
      "Customer orders": d.orders.filter(
        (v) => v.c === o.c && !["Draft", "Canceled"].includes(v.status),
      ).length,
      "Number of items": o.lines.reduce((v, l) => v + l.qty, 0),
      Coupon: o.code,
      "Order tags": o.tags,
      "Customer tags": person.tags,
      Product: o.lines.map((l) => l.name).join(", "),
      "Order status": o.status,
      "Payment status":
        o.paid >= total(o) ? "Paid" : o.paid ? "Partially paid" : "Payment due",
    };
    if (
      r.groups?.length &&
      !r.groups.some((g) =>
        g.every((c) => {
          const a = String(fields[c.field] ?? "").toLowerCase(),
            b = c.value.toLowerCase();
          return c.op === "at least"
            ? +a >= +b
            : c.op === "less than"
              ? +a < +b
              : c.op === "contains"
                ? a.includes(b)
                : c.op === "excludes"
                  ? !a.includes(b)
                  : a === b;
        }),
      )
    )
      continue;
    for (const { action, text } of [r, ...(r.more || [])]) {
      if (action === "Tag customer" || action === "Tag order") {
        const obj = action === "Tag customer" ? person : o;
        obj.tags = [
          ...new Set([...(obj.tags || "").split(", "), text].filter(Boolean)),
        ].join(", ");
      } else if (action === "Finalize invoice") {
        let doc = d.documents.find(
          (x) => x.order.id === o.id && x.kind === "Invoice" && !x.final,
        );
        if (!doc) {
          issue(d, o, "Invoice");
          doc = d.documents[0];
        }
        doc.final = true;
      } else if (action === "Create task")
        d.tasks.unshift({
          id: next(d.tasks),
          name: r.name,
          order: o.id,
          event,
          created: day(d),
          text,
          done: false,
        });
      else issue(d, o, action.slice(7, 8).toUpperCase() + action.slice(8));
    }
  }
}
// What a draft costs is worked out again when it becomes a booking. If the customer was sent
// a price, or accepted it, another one is never booked without a word.
function priceDraft(d, o) {
  const was = structuredClone(o),
    { quote: q, agreement: a } = o,
    quoted =
      (["sent", "accepted"].includes(q?.status) && !q.outdated) ||
      (a?.kind === "quote" &&
        ["sent", "viewed", "signed"].includes(a.status) &&
        !a.outdated),
    say = (v) =>
      cash(d.settings, total(v)) +
      ((was.deposit || 0) === (o.deposit || 0)
        ? ""
        : " with a security deposit of " + cash(d.settings, v.deposit || 0));
  priceOrder(d, o);
  check(
    !quoted ||
      (total(o) === total(was) && (o.deposit || 0) === (was.deposit || 0)),
    `Prices, tax or discounts changed since the ${words(d.settings).person} was sent this quote. It says ` +
      say(was) +
      " and would now be " +
      say(o) +
      ". Edit and save the draft, then confirm it.",
  );
  check(total(o) >= o.paid, "Check paid amount.");
  // What they were told to pay first, whatever the store's rule has become since.
  if (quoted && q) o.upfront = q.now;
}
// Rain checks this customer can still use, from their canceled bookings. Every guest
// checkout makes a record, so they may be under another record of the same person.
export function rainChecks(d, c, today) {
  const key = (id) => personKey(d.people.find((p) => p.id === id) || { id });
  return d.orders.filter((o) => rainCheck(o, today) > 0 && key(o.c) === key(c));
}
// Puts a rain check toward another booking. The money moves with its card payments, so it
// is counted once and can still be refunded to the card from the booking that has it.
function spendCredit(d, o, from) {
  const old = d.orders.find((v) => v.id === from),
    today = day(d);
  check(
    o && ["Draft", "Requested", "Reserved", "Out"].includes(o.status),
    "Choose an open booking.",
  );
  check(
    rainChecks(d, o.c, today).includes(old),
    "This rain check is no longer available.",
  );
  check(
    !old.awaiting,
    "Relay is waiting for Stripe's answer about a refund of this rain check. Try again in a few minutes.",
  );
  const amount = Math.min(rainCheck(old, today), total(o) - o.paid);
  check(amount > 0, "This booking is already paid.");
  let rest = amount;
  o.payments ??= [];
  for (const p of old.payments || []) {
    const part = Math.min(p.remaining || 0, rest);
    if (!p.pi || p.deposit || part <= 0) continue;
    p.remaining -= part;
    rest -= part;
    old.cardPaid -= part;
    o.cardPaid = (o.cardPaid || 0) + part;
    o.payments.push({
      date: today,
      method: "Rain check from #" + old.id,
      amount: part,
      pi: p.pi,
      remaining: part,
    });
  }
  if (rest)
    o.payments.push({
      date: today,
      method: "Rain check from #" + old.id,
      amount: rest,
    });
  old.payments.push({
    date: today,
    method: "Moved to #" + o.id,
    amount: -amount,
  });
  old.paid -= amount;
  o.paid += amount;
  trigger(d, o, "Payment");
}
// Takes `n` pieces out of an item's stock, from the base count first and then from stock
// added later that is not temporary. A negative `n` puts pieces back. Returns how many
// were moved, so the same number can be put back.
function takeStock(p, n, today) {
  if (n <= 0) {
    p.stock -= n;
    return n;
  }
  let rest = n - Math.min(p.stock, n);
  p.stock -= n - rest;
  for (const lot of p.lots || []) {
    if (lot.temporary || lot.start?.slice(0, 10) > today) continue;
    const part = Math.min(lot.qty, rest);
    lot.qty -= part;
    rest -= part;
  }
  p.lots = p.lots?.filter((lot) => lot.qty);
  return n - rest;
}
// Counts a finished rental back in. `rows` says per item how many pieces are missing or
// broken and what to charge for each; items left out all came back. Those pieces leave the
// stock, and go back into it if a later count finds them. A crew member's count
// (`priced` false) sets no charge: that is left for the office to decide.
export function countBack(d, o, rows, priced) {
  check(Array.isArray(rows), "Count the items again.");
  const before = o.missing || [];
  for (const l of o.lines.filter(comesBack)) {
    const row = rows.find((r) => r.id === l.id);
    check(
      !row || amount(row.qty) <= l.qty,
      "Only " + lineText(l) + " went out on this order.",
    );
  }
  o.missing = o.lines.filter(comesBack).flatMap((l) => {
    const row = rows.find((r) => r.id === l.id),
      old = before.find((m) => m.id === l.id),
      qty = amount(row?.qty),
      out =
        (old?.out || 0) +
        takeStock(
          d.products.find((p) => p.id === l.id),
          qty - (old?.out || 0),
          day(d),
        );
    return qty
      ? [
          {
            id: l.id,
            name: l.name,
            unit: l.unit || "",
            qty,
            amount: priced ? amount(row.amount) : (old?.amount ?? null),
            out,
          },
        ]
      : [];
  });
  o.counted = day(d);
  cover(o);
  check(
    total(o) >= o.paid,
    `The ${words(d.settings).person} already paid for these pieces. Refund that first, then change the count.`,
  );
}
// Upcoming orders that need more of these items than the store will have for them.
export const shortages = (d, ids) =>
  d.orders
    .filter((o) => active(o) && o.status !== "Out")
    .flatMap((o) =>
      o.lines
        .filter((l) => ids.includes(l.id) && !l.service)
        .map((line) => ({
          o,
          line,
          have: Math.max(
            0,
            left(
              d,
              d.products.find((p) => p.id === line.id),
              o.start,
              o.end,
              o.id,
              { ...o, rush: true },
            ),
          ),
        }))
        .filter((v) => v.have < v.line.qty),
    );
// The crews a store sends in, checked. A crew keeps its id through a new name, so the orders
// and sign-ins that point to it stay with it.
export function cleanCrews(raw, old = []) {
  check(Array.isArray(raw), "Refresh and try again.");
  check(raw.length <= 12, "Use up to 12 crews.");
  const seen = new Set(),
    known = new Set(old.map((c) => c.id));
  let first;
  return raw.map((c) => {
    const name = clean(c?.name, 60);
    check(name, "Name each crew.");
    check(
      !seen.has(name.toLowerCase()),
      "Two crews are called " + name + ". Give each its own name.",
    );
    seen.add(name.toLowerCase());
    const chosen = !first && !!c.first;
    first ||= chosen;
    return {
      // delete() says whether it was there, so no two crews get the same one.
      id: known.delete(c.id)
        ? c.id
        : globalThis.crypto.randomUUID().slice(0, 8),
      name,
      ...(chosen ? { first: true } : {}),
    };
  });
}
// Stops of a run as sent by the run sheet: which order, and bringing or fetching.
function stopsOf(list) {
  check(
    Array.isArray(list) &&
      list.length <= 200 &&
      list.every((v) => ["out", "back"].includes(v?.leg)) &&
      new Set(list.map((v) => v.leg + v.id)).size === list.length,
    "Refresh and try again.",
  );
  return list;
}
const crewIs = (d, id) =>
  check(
    id === null || crewsOf(d.settings).some((c) => c.id === id),
    "That crew was removed. Choose another one.",
  );
// Gives stops to crews: all of them, or none when one cannot be given.
function assign(d, jobs) {
  check(stopsOf(jobs).length, "Refresh and try again.");
  for (const { id, leg, crew } of jobs) {
    const o = d.orders.find((o) => o.id === id);
    check(
      o && canGive(o, leg),
      "Order #" +
        Number(id) +
        " is not a delivery any more. Refresh to see the day as it is now.",
    );
    crewIs(d, crew);
    o.crew = { out: null, back: null, ...o.crew, [leg]: crew };
    // Its place in the run it leaves means nothing in the next one.
    if (o.turn) delete o.turn[leg];
  }
}
// Puts one crew's run of a day in the order chosen by hand. An empty list goes back to the
// order Relay suggests.
function sequence(d, { day, run, stops }) {
  check(valid(day), "Refresh and try again.");
  crewIs(d, run);
  stopsOf(stops);
  for (const o of d.orders)
    for (const leg of ["out", "back"])
      if (o.turn?.[leg]?.day === day && o.turn[leg].crew === run)
        delete o.turn[leg];
  let n = 0;
  for (const { id, leg } of stops) {
    const o = d.orders.find((o) => o.id === id);
    // Moved to another day or crew in the meantime: it is not in this run any more.
    if (
      o &&
      hasLeg(o, leg) &&
      onDay(o, leg, day, d.today) &&
      crewOf(d.settings, o, leg) === run
    )
      o.turn = { ...o.turn, [leg]: { day, crew: run, n: n++ } };
  }
}
// Puts a price on a draft that the customer can accept from a link. The caller makes the
// link and sends the email. Asking only for a link leaves a quote that still stands as it is.
function sendQuote(d, o, { message, email }) {
  const our = words(d.settings),
    today = day(d),
    q = o?.quote;
  check(o?.status === "Draft", "This order is not a draft any more.");
  check(
    o.start >= today,
    `This ${our.booking} starts in the past. Change its dates first.`,
  );
  check(
    !["sent", "viewed"].includes(o.agreement?.status),
    "A quote is out for signature. Cancel it first.",
  );
  check(!o.askDelivery, "Set the delivery price first.");
  check(
    email === false || d.people.find((p) => p.id === o.c)?.email,
    `This ${our.person} has no email address. Make a link instead.`,
  );
  const priced = structuredClone(o);
  priceOrder(d, priced);
  check(
    total(priced) === total(o) && (priced.deposit || 0) === (o.deposit || 0),
    "Prices, tax or discounts changed since this draft was saved. Edit and save the draft, then send the quote.",
  );
  if (
    email === false &&
    q?.status === "sent" &&
    !q.outdated &&
    q.until >= today &&
    (message === undefined || clean(message, 1000) === q.message)
  )
    return;
  o.quote = {
    status: "sent",
    round: (q?.round || 0) + 1,
    sentAt: today,
    until: quoteUntil(o, today),
    total: total(o),
    deposit: o.deposit || 0,
    // What the customer is told to pay first, whatever the store's rule becomes later.
    now: firstPayment(d.settings, o),
    terms: d.settings.terms || "",
    message: clean(message, 1000),
    ...(email === false ? {} : { emailed: true }),
  };
}
export function operate(d, b) {
  const op = b.op,
    o = d.orders.find((o) => o.id === b.id);
  // The other settings are the owner's alone; a manager may choose the words too.
  if (op === "words") {
    check(b.words, "Refresh and try again.");
    d.settings.words = cleanWords(b.words);
    return true;
  }
  if (op === "sendQuote") {
    sendQuote(d, o, b);
    return true;
  }
  if (op === "declineQuote") {
    check(
      o?.status === "Draft" && o.asked,
      "This quote request is not open any more.",
    );
    setStatus(d, o, "Canceled");
    o.declined.message = clean(b.message, 1000);
    return true;
  }
  if (op === "issue") {
    check(o, "Order missing.");
    issue(d, o, b.kind);
    return true;
  }
  if (op === "deposit") {
    check(o?.deposit && o.status !== "Canceled", "No deposit available.");
    o.held = !o.held;
    // Left another way, or given back: the link of an email does not ask for it any more.
    delete o.holdAsked;
    return true;
  }
  if (op === "credit") {
    spendCredit(d, o, b.from);
    return true;
  }
  if (op === "count") {
    check(
      o?.status === "Returned" && returnable(o),
      "Only a returned order can be counted again.",
    );
    countBack(d, o, b.missing, true);
    return true;
  }
  if (op === "assign") {
    assign(d, b.jobs);
    return true;
  }
  if (op === "sequence") {
    sequence(d, b);
    return true;
  }
  if (op === "task") {
    const t = d.tasks.find((v) => v.id === b.id);
    check(t, "Task unavailable.");
    t.done = !t.done;
    return true;
  }
  if (op === "document") {
    const v = d.documents.find((v) => v.id === b.id);
    check(v && !v.final, "Only draft documents can change.");
    if (b.remove) d.documents = d.documents.filter((x) => x !== v);
    else v.final = true;
    return true;
  }
  if (!["groups", "kits", "blocks", "coupons", "rules"].includes(op))
    return false;
  const list = d[op],
    old = list.find((v) => v.id === b.id);
  check(!b.id || old, "Record missing.");
  if (b.remove) {
    if (op === "groups")
      check(
        !d.coupons.some(
          (c) => c.scope === "Specific collections" && c.ids.includes(b.id),
        ),
        "Remove this collection from coupons first.",
      );
    list.splice(list.indexOf(old), 1);
    return true;
  }
  let r = { name: clean(b.name), id: old?.id || next(list) };
  check(r.name, "Enter a name.");
  if (op === "blocks") {
    const p = d.products.find((p) => p.id === b.product);
    check(
      p && !p.service && valid(b.start) && valid(b.end) && b.start < b.end,
      `Choose ${words(d.settings).things} and valid dates.`,
    );
    let qty = amount(b.qty);
    check(
      qty &&
        qty <=
          left(
            { ...d, blocks: list.filter((x) => x !== old) },
            p,
            b.start,
            b.end,
            undefined,
            { rush: true },
          ),
      "Not enough unreserved stock for downtime.",
    );
    Object.assign(r, {
      start: b.start,
      end: b.end,
      lines: [{ id: p.id, qty }],
    });
  } else if (op === "rules") {
    check(
      [
        "Reserved",
        "Out",
        "Returned",
        "Canceled",
        "Requested",
        "Payment",
      ].includes(b.event) && typeof b.action === "string",
      "Choose a trigger and action.",
    );
    Object.assign(r, {
      description: clean(b.description),
      groups: (b.groups || []).map((g) =>
        g.map((c) => ({
          field: clean(c.field),
          op: clean(c.op),
          value: clean(c.value),
        })),
      ),
      more: (b.more || []).map((a) => ({
        action: clean(a.action),
        text: clean(a.text, 800),
      })),
      event: b.event,
      action: b.action,
      text: clean(b.text, 800),
      enabled: !!b.enabled,
    });
  } else {
    const ids = Array.from(new Set(b.ids || [])),
      scope = op === "coupons" ? b.scope : "Specific products";
    const source = scope === "Specific collections" ? d.groups : d.products;
    check(
      scope === "All products" ||
        (ids.length && ids.every((id) => source.find((x) => x.id === id))),
      "Choose eligible items.",
    );
    r.ids = scope === "All products" ? [] : ids;
    // How many of each item a bundle holds; bundles saved before this hold one of each.
    if (op === "kits")
      r.counts = Object.fromEntries(
        ids.map((id) => {
          const n = amount(b.counts?.[id] ?? 1, 9999);
          check(n, "A bundle needs at least one of each item in it.");
          return [id, n];
        }),
      );
    if (op === "coupons") {
      r.name = r.name.toUpperCase();
      check(
        !list.some((c) => c !== old && c.name === r.name),
        "Code already exists.",
      );
      check(
        ["All products", "Specific products", "Specific collections"].includes(
          scope,
        ),
        "Choose coupon eligibility.",
      );
      check(
        (!b.start || valid(b.start)) &&
          (!b.end || valid(b.end)) &&
          (!b.start || !b.end || b.end > b.start),
        "Check coupon dates.",
      );
      Object.assign(r, {
        enabled: !!b.enabled,
        scope,
        kind: b.kind,
        value: amount(b.value, b.kind === "Percentage" ? 10000 : 10000000),
        minimum: amount(b.minimum),
        start: b.start || "",
        end: b.end || "",
        once: !!b.once,
        stack: !!b.stack,
        limit: amount(b.limit),
      });
      check(r.value, "Enter a positive discount.");
    }
  }
  if (op === "rules")
    for (let a of [r, ...r.more])
      check(
        [
          "Create task",
          "Create contract",
          "Create invoice",
          "Create quote",
          "Tag order",
          "Tag customer",
          "Finalize invoice",
        ].includes(a.action),
        "Unknown action.",
      );
  if (old) Object.assign(old, r);
  else list.unshift(r);
  return true;
}

// Moves an order to a new status with every check the status buttons make (stock,
// store restrictions, deposits, refunds) and runs the store's automations. Used by the
// API and by accepted quotes. `count` is what a returned order is missing (countBack).
export function setStatus(d, o, status, keep, count) {
  const our = words(d.settings),
    { products, orders } = d;
  check(
    (
      {
        Draft: ["Reserved", "Canceled"],
        Requested: ["Reserved", "Canceled"],
        Reserved: ["Out", "Canceled"],
        Out: ["Returned"],
        Returned: ["Archived"],
        Archived: ["Returned"],
      }[o.status] || []
    ).includes(status),
    "This transition is unavailable.",
  );
  if (["Canceled", "Archived"].includes(status))
    check(!o.held, "Release the security deposit first.");
  if (o.status === "Draft" && status === "Reserved") {
    if (d.settings.manual)
      check(
        !restriction(d.settings, o.start, o.end, o, day(d)),
        restriction(d.settings, o.start, o.end, o, day(d)),
      );
    check(!o.askDelivery, "Set the delivery price first.");
    const full = limitFull(d, o, new Map(products.map((p) => [p.id, p])), {
      omit: o.id,
      today: day(d),
    });
    check(!full || o.over, full + " Edit the order and " + takeAnyway(full));
    // Somebody else canceled since: it fits after all.
    if (o.over && !full) o.over = false;
    priceDraft(d, o);
  }
  if (status === "Canceled" && o.paid) {
    // Money already taken is refunded first, or the store decides here to keep it (a
    // non-refundable deposit) or to owe it as a rain check for another booking.
    check(
      ["Keep", "Rain check"].includes(keep),
      "Refund the payment first, or choose to keep it or give a rain check.",
    );
    if (keep === "Rain check") {
      check(
        savable(o) > 0,
        "All that is left of this payment is the security deposit you kept. Choose to keep it.",
      );
      const until = new Date(day(d) + "T12:00:00");
      until.setMonth(until.getMonth() + (d.settings.rainMonths || 12));
      o.raincheck = date(0, until.toISOString().slice(0, 10));
    }
  }
  // The customer is told that the store cannot take it, not that a booking was canceled.
  if (status === "Canceled" && o.status === "Draft" && o.asked)
    o.declined = { at: new Date().toISOString(), message: "" };
  const held = active(o);
  if (status === "Reserved")
    for (let l of o.lines)
      check(
        left(
          d,
          products.find((p) => p.id === l.id),
          o.start,
          o.end,
          o.id,
          // A request already holds its setup and cleaning time.
          held ? { ...o, rush: true } : o,
        ) >= l.qty,
        "Insufficient availability: " + l.name + ".",
      );
  if (status === "Out") {
    // Crews often deliver the evening before.
    check(
      (o.delivery ? date(-1, o.start) : o.start) <= day(d) && o.end >= day(d),
      o.delivery
        ? `Delivery can be marked from the day before the ${our.booking}.`
        : `Pickup must be within the ${our.booking} dates.`,
    );
    for (let l of o.lines.filter((l) => !l.service))
      check(
        orders
          .filter((x) => x.status === "Out")
          .flatMap((x) => x.lines)
          .filter((x) => x.id === l.id && !x.gone)
          .reduce((s, x) => s + x.qty, l.qty) <=
          inStock(
            products.find((p) => p.id === l.id),
            d.now,
          ),
        l.keep
          ? "Not enough " + l.name + " in stock."
          : `Return outstanding ${our.things} first.`,
      );
    // What the customer keeps is handed over for good.
    for (const l of o.lines.filter((l) => l.keep && !l.service)) {
      takeStock(
        products.find((p) => p.id === l.id),
        l.qty,
        day(d),
      );
      l.gone = true;
    }
  }
  if (status === "Returned" && o.status === "Out" && count)
    countBack(d, o, count.rows, count.priced);
  if (["Out", "Returned"].includes(status)) {
    o.handoffs ??= [];
    o.handoffs.push({ at: new Date().toISOString(), status: status });
  }
  o.status = status;
  // Kept money carries no tax from this day on, and earlier periods stay as they were filed.
  if (status === "Canceled") o.canceledOn = day(d);
  // Automations for canceled bookings are not for a quote request the store turned down.
  if (!o.declined) trigger(d, o, status);
  // With nothing to bring back, the order is finished once it is handed over.
  if (status === "Out" && !returnable(o)) {
    o.status = "Returned";
    trigger(d, o, "Returned");
  }
}
