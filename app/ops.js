import {
  active,
  date,
  days,
  deposit,
  left,
  subtotal,
  total,
  restriction,
  inStock,
  rainCheck,
} from "./lib.js";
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
  const c = d.people.find((c) => c.id === r.c);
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
      "Rental period outside coupon dates.",
    );
    check(sum >= v.minimum, "Minimum spend not reached.");
    check(
      !customerOff || v.stack,
      "This code cannot be combined with a customer discount.",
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
      "This customer already used the code.",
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
    created: date(),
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
          created: date(),
          text,
          done: false,
        });
      else issue(d, o, action.slice(7, 8).toUpperCase() + action.slice(8));
    }
  }
}
// Puts a rain check toward another booking. The money moves with its card payments, so it
// is counted once and can still be refunded to the card from the booking that has it.
function spendCredit(d, o, from) {
  const old = d.orders.find((v) => v.id === from);
  check(
    o && ["Draft", "Requested", "Reserved", "Out"].includes(o.status),
    "Choose an open booking.",
  );
  check(
    old && old.c === o.c && rainCheck(old) > 0,
    "This rain check is no longer available.",
  );
  const amount = Math.min(rainCheck(old), total(o) - o.paid);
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
      date: date(),
      method: "Rain check from #" + old.id,
      amount: part,
      pi: p.pi,
      remaining: part,
    });
  }
  if (rest)
    o.payments.push({
      date: date(),
      method: "Rain check from #" + old.id,
      amount: rest,
    });
  old.payments.push({
    date: date(),
    method: "Moved to #" + o.id,
    amount: -amount,
  });
  old.paid -= amount;
  o.paid += amount;
  trigger(d, o, "Payment");
}
export function operate(d, b) {
  const op = b.op,
    o = d.orders.find((o) => o.id === b.id);
  if (op === "issue") {
    check(o, "Order missing.");
    issue(d, o, b.kind);
    return true;
  }
  if (op === "deposit") {
    check(o?.deposit && o.status !== "Canceled", "No deposit available.");
    o.held = !o.held;
    return true;
  }
  if (op === "credit") {
    spendCredit(d, o, b.from);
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
      "Choose equipment and valid dates.",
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
// API and by accepted quotes.
export function setStatus(d, o, status, keep) {
  const { products, orders } = d;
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
        !restriction(d.settings, o.start, o.end, o),
        restriction(d.settings, o.start, o.end, o),
      );
    priceOrder(d, o);
    check(total(o) >= o.paid, "Check paid amount.");
  }
  if (status === "Canceled" && o.paid) {
    // Money already taken is refunded first, or the store decides here to keep it (a
    // non-refundable deposit) or to owe it as a rain check for another booking.
    check(
      ["Keep", "Rain check"].includes(keep),
      "Refund the payment first, or choose to keep it or give a rain check.",
    );
    if (keep === "Rain check") {
      const until = new Date(date() + "T12:00:00");
      until.setMonth(until.getMonth() + (d.settings.rainMonths || 12));
      o.raincheck = date(0, until.toISOString().slice(0, 10));
    }
  }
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
      (o.delivery ? date(-1, o.start) : o.start) <= date() && o.end >= date(),
      o.delivery
        ? "Delivery can be marked from the day before the rental."
        : "Pickup must be within the rental dates.",
    );
    for (let l of o.lines.filter((l) => !l.service))
      check(
        orders
          .filter((x) => x.status === "Out")
          .flatMap((x) => x.lines)
          .filter((x) => x.id === l.id)
          .reduce((s, x) => s + x.qty, l.qty) <=
          inStock(products.find((p) => p.id === l.id)),
        "Return outstanding equipment first.",
      );
  }
  if (["Out", "Returned"].includes(status)) {
    o.handoffs ??= [];
    o.handoffs.push({ at: new Date().toISOString(), status: status });
  }
  o.status = status;
  trigger(d, o, status);
}
