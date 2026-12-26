// Random bookings for the QuickBooks tests, lived through one event at a time: priced,
// changed, paid in parts, paid back, extended, charged for later, canceled, moved to another
// booking as a rain check.
// Each event does what the app does at that point and is refused when the app refuses it.
import assert from "node:assert/strict";
import { moneyByDay, moneyParts, taxParts } from "./app/figures.js";
import {
  cover,
  date,
  days,
  givenBack,
  lineTotal,
  missingCharge,
  tax,
  total,
  typed,
  unwaive,
  waive,
} from "./app/lib.js";
import { carryPrice, countBack, operate } from "./app/ops.js";
import { bookOf, mark, todo } from "./server/books.mjs";
const sum = (list, of = (v) => v) => list.reduce((n, v) => n + of(v), 0);

// The same numbers for the same seed.
export function dice(seed) {
  const chance = () =>
      (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff,
    int = (a, b) => a + Math.floor(chance() * (b - a + 1)),
    pick = (list) => list[int(0, list.length - 1)];
  return { chance, int, pick };
}
// Every second booking is paid by card at Square, with the mark of app/cards.js.
const squares = (o) => o.id % 2 === 0,
  by = (o) => (squares(o) ? "Square" : "Stripe"),
  there = (o, id) => (squares(o) ? "sq:SHOP/" : "") + id;
const goods = ["White chair", "Tent 20×20", "Żyrandol", "Table: round", "桌子"];
function priced({ chance, int, pick }, o) {
  o.lines = Array.from({ length: int(1, 4) }, (_, i) => ({
    id: i + 1,
    name: pick(goods),
    qty: int(1, 9),
    rate: pick([0, int(1, 40000), int(1, 40000)]),
    exempt: chance() < 0.25,
    basis: pick(["Fixed", "Day"]),
  }));
  o.extras = Array.from({ length: int(0, 2) }, () =>
    chance() < 0.3
      ? { name: "Section", section: true, qty: 0, amount: 0 }
      : { name: "Stairs", qty: int(1, 3), amount: int(0, 5000) },
  );
  o.fee = pick([0, 0, 3500, 7999]);
  o.feeName = pick(["Delivery", "Cleaning"]);
  o.feeExempt = o.fee && o.feeName === "Delivery" ? chance() < 0.5 : false;
  o.discount =
    chance() < 0.4
      ? int(0, o.lines.reduce((n, l) => n + lineTotal(l, o), 0) >> 1)
      : 0;
  o.tax = pick([0, 6, 7.25, 8.875, 8.875, 9.975]);
}
export function born(d, id, start) {
  const o = {
    id,
    c: d.int(1, 6),
    start,
    end: date(1, start),
    status: "Reserved",
    payments: [],
    paid: 0,
    created: start,
  };
  priced(d, o);
  // From before payments were written down one by one.
  if (d.chance() < 0.05) o.paid = d.int(0, total(o));
  // Priced at nothing, with nothing to follow.
  else if (d.chance() < 0.03) {
    Object.assign(o, { extras: [], fee: 0, discount: 0 });
    for (const l of o.lines) l.rate = 0;
  }
  return o;
}
const pay = (o, day, amount, method, more) => {
  o.payments.push({ date: day, method, amount, ...more });
  o.paid += amount;
};
// The store as an operation sees it: of each item there is enough.
const store = (o) => ({
  settings: {},
  people: [],
  products: o.lines.map(({ id }) => ({ id, stock: 99, service: true })),
  coupons: [],
  orders: [o],
});
// Staff give row `i` another day, or the app refuses it.
export function redate({ int }, o, i, day) {
  const was = structuredClone(o.payments);
  try {
    operate(
      { ...store(o), today: day },
      { op: "paidOn", id: o.id, i, date: date(-int(0, 12), day) },
    );
    return true;
  } catch {
    o.payments = was;
    return false;
  }
}
let refunds = 0;
// One random event on `day`. Returns its name, or "" when the app would have refused it.
// `others` are the bookings of the same store, for rain checks.
export function happen(d, o, day, others = []) {
  const { chance, int, pick } = d,
    due = total(o) - o.paid,
    free = o.paid - (o.kept || 0),
    canceled = o.status === "Canceled",
    back = o.payments.find((p) => p.refund && !p.reversed),
    what = pick([
      ...["pay", "pay", "pay", "card", "card", "all", "refund", "back"],
      ...["edit", "edit", "move", "taxed", "typo", "keep"],
      ...["late", "redate", "redate"],
      ...["count", "cancel", "return", "less"],
      ...["charge", "longer", "longer", "drop", "lower"],
      ...(canceled ? ["credit", "credit", "credit"] : []),
      ...(back ? ["fails", "fails", "fails"] : []),
    ]);
  if (what === "pay" || what === "card" || what === "all") {
    if (canceled || due <= 0) return "";
    const amount = what === "all" ? due : int(1, due);
    if (what === "card")
      pay(o, day, amount, by(o), {
        pi: there(o, "pi_" + o.id + "_" + int(1, 1e9)),
      });
    else pay(o, day, amount, pick(["Cash", "Cash", "Check", ""]));
  } else if (what === "refund") {
    if (free <= 0) return "";
    pay(o, day, -int(1, free), pick(["Cash", "Check"]));
    // Not owed again: the price comes down by it. Or the store says that it is, or nothing.
    const says = chance();
    if (says < 0.4) {
      waive(o, o.payments.at(-1));
      return "waived";
    }
    if (says < 0.6) {
      o.payments.at(-1).owed = true;
      return "again";
    }
  } else if (what === "back") {
    if (free <= 0) return "";
    pay(o, day, -(chance() < 0.4 ? free : int(1, free)), by(o), {
      refund: there(o, "re_" + ++refunds),
    });
    const says = chance();
    if (says < 0.4) waive(o, o.payments.at(-1));
    else if (says < 0.6) o.payments.at(-1).owed = true;
  } else if (what === "fails") {
    unwaive(o, back);
    back.reversed = true;
    pay(o, day, -back.amount, by(o), { note: "Refund failed" });
  } else if (what === "edit" || what === "taxed" || what === "less") {
    if (o.status !== "Reserved") return "";
    const was = structuredClone(o);
    if (what === "edit") priced(d, o);
    else if (what === "taxed") o.tax = o.tax ? 0 : 8.875;
    // Something dropped, and the difference given back at once.
    else {
      o.lines = o.lines.slice(0, -1);
      o.discount = 0;
    }
    if (o.lines.length) carryPrice(was, o);
    if (what === "less" && o.lines.length) {
      const over = o.paid - Math.max(0, total(o));
      if (over > 0)
        pay(o, day, -over, by(o), { refund: there(o, "re_" + ++refunds) });
    }
    if (!o.lines.length || total(o) < o.paid)
      return (Object.assign(o, was), "");
  } else if (what === "move") {
    if (o.status !== "Reserved") return "";
    const by = int(-20, 40);
    o.start = date(by, o.start);
    o.end = date(by, o.end);
  } else if (what === "charge") {
    if (canceled) return "";
    o.extras.push({
      name: "Late return",
      qty: 1,
      amount: int(100, 9000),
      after: true,
    });
  } else if (what === "longer") {
    // Another end, at the new price or at the old one.
    if (o.status !== "Reserved") return "";
    try {
      o.status = "Out";
      operate(store(o), {
        op: "extend",
        id: o.id,
        end: date(int(1, 9), o.start),
        keep: chance() < 0.4,
      });
    } catch {
      return "";
    } finally {
      o.status = "Reserved";
    }
  } else if (what === "drop" || what === "lower") {
    // A charge taken back, or something that is left to pay let go of.
    const status = o.status,
      was = structuredClone(o),
      at = o.extras.findIndex((l) => l.after);
    if (canceled || (what === "drop" && at < 0)) return "";
    try {
      o.status = "Out";
      operate(
        store(o),
        what === "drop"
          ? { op: "charge", id: o.id, drop: at }
          : { op: "waive", id: o.id, amount: int(1, Math.max(due, 1)) },
      );
      o.status = status;
    } catch {
      return (Object.assign(o, was), "");
    }
  } else if (what === "typo") {
    if (canceled || due <= 0) return "";
    const amount = int(1, due);
    pay(o, day, amount, "Cash");
    pay(o, day, -amount, "Cash");
    // Both for the same other day, or only the one that was the mistake.
    if (chance() < 0.4) {
      const at = o.payments.length - 2;
      if (redate(d, o, at, day) && chance() < 0.5)
        redate({ int: () => days(o.payments[at].date, day) }, o, at + 1, day);
    }
  } else if (what === "late") {
    // Typed in with the day it was paid, or paid back.
    const out = chance() < 0.4;
    if (out ? free <= 0 : canceled || due <= 0) return "";
    pay(o, day, out ? -int(1, free) : int(1, due), "Check");
    if (!redate(d, o, o.payments.length - 1, day)) {
      o.paid -= o.payments.pop().amount;
      return "";
    }
  } else if (what === "redate") {
    // The day of something typed in is put right later.
    const at = o.payments.flatMap((p, i) => (typed(p) ? [i] : []));
    if (!at.length || !redate(d, o, pick(at), day)) return "";
  } else if (what === "keep") {
    if (canceled || o.kept) return "";
    o.kept = int(500, 9000);
    pay(o, day, o.kept, by(o), { deposit: true, pi: there(o, "dep_" + o.id) });
    cover(o);
  } else if (what === "count") {
    if (o.status !== "Returned") return "";
    const was = structuredClone(o);
    try {
      countBack(
        store(o),
        o,
        chance() < 0.3 ? [] : [{ id: 1, qty: 1, amount: int(100, 9000) }],
        chance() < 0.7,
      );
    } catch {
      return (Object.assign(o, was), "");
    }
  } else if (what === "return") {
    if (o.status !== "Reserved" || missingCharge(o)) return "";
    o.status = "Returned";
  } else if (what === "cancel") {
    if (o.status !== "Reserved") return "";
    o.status = "Canceled";
    // Bookings canceled before the day was written down have none.
    if (chance() < 0.85) o.canceledOn = day;
  } else {
    const to = others.find(
        (v) =>
          v !== o &&
          v.status === "Reserved" &&
          v.start >= o.start &&
          total(v) > v.paid,
      ),
      amount = to && Math.min(free, total(to) - to.paid);
    if (!canceled || !(amount > 0)) return "";
    // Two cards had paid it: two rows of one day and one method.
    const half = amount > 1 && chance() < 0.5 ? amount >> 1 : 0;
    for (const n of half ? [half, amount - half] : [amount])
      pay(to, day, n, "Rain check from #" + o.id, {
        pi: there(o, "pi_" + o.id),
      });
    pay(o, day, -amount, "Moved to #" + to.id);
  }
  return what;
}

// The books of a booking against Relay's own figures, to the cent. `books` is
// {invoice: {total, tax, lines: [{item, cents, taxed}]} or null, payments: {…: cents},
// refunds: {…: {cents, tax, lines}}}, and `days`, the day of each of those, if it is known.
export function compare(o, books, say) {
  const invoice = books.invoice || { total: 0, tax: 0, lines: [] },
    came = sum(Object.values(books.payments)),
    back = Object.values(books.refunds),
    gave = sum(back, (r) => r.cents),
    due = total(o) - o.paid,
    parts = taxParts(o),
    rows = moneyParts(o),
    taxed = (v) => sum(v.lines, (l) => (l.taxed ? l.cents : 0)),
    held = (v) => sum(v.lines, (l) => (l.item === "canceledtax" ? l.cents : 0)),
    netTax = invoice.tax - sum(back, (r) => r.tax),
    netTaxed = taxed(invoice) - sum(back, taxed);
  assert.equal(came - gave, o.paid, say());
  // On every day as much as in Relay's own reports. A refund that failed is not in the books.
  if (books.days) {
    const kept = o.payments.filter(
        (p) => !p.reversed && p.note !== "Refund failed",
      ),
      byDay = (v) => [...v].filter(([, cents]) => cents).sort(),
      there = new Map(),
      put = (day, cents) => there.set(day, (there.get(day) || 0) + cents);
    for (const [i, cents] of Object.entries(books.payments))
      put(books.days[i], cents);
    for (const [i, r] of Object.entries(books.refunds))
      put(books.days[i], -r.cents);
    assert.deepEqual(
      byDay(there),
      byDay(moneyByDay({ orders: [{ ...o, payments: kept }] })),
      say(),
    );
  }
  if (o.status === "Canceled") {
    assert.equal(invoice.total, came, say());
    assert.deepEqual([netTax, netTaxed], [0, 0], say());
    assert.equal(
      held(invoice) - sum(back, held),
      sum(rows, (r) => r.canceledTax),
      say(),
    );
    return "canceled";
  }
  const open = invoice.total - came;
  assert.ok(open >= 0, say());
  if (due <= 0 || open === due) {
    // Nothing was given away: the sale and its tax are Relay's.
    assert.equal(open, Math.max(0, due), say());
    assert.equal(invoice.total - gave, Math.max(total(o), o.paid), say());
    if (due >= 0) {
      assert.equal(netTax, tax(o), say());
      assert.equal(netTaxed, parts.taxed, say());
    }
    return due ? "open" : "paid";
  }
  // Less is open there only for what went back without a word about who owes it: Relay does not
  // ask for that either. It lowered the sale.
  assert.ok(open < due && due - open <= givenBack(o), say());
  // Between what Relay collected so far and what it charged.
  assert.ok(netTax <= tax(o), say());
  assert.ok(netTax >= sum(rows, (r) => r.tax) - 1, say());
  return "given";
}
// Does the steps in a set of books as QuickBooks keeps them: `sent` is Relay's note of it. With
// `old` the note is the one from before staff could choose a day.
export function deliver(o, sent, books, { old, ...options }) {
  const at = ({ i, day }) => {
    (books.days ??= {})[i] = day;
    return old && !o.payments.some((p) => p.entered) ? {} : { day };
  };
  for (let turn = 0; turn < 60; turn++) {
    const book = bookOf(o, { ...options, sent }),
      [step] = todo(book, sent);
    if (!step) return book;
    const { kind, row, i } = step,
      v = book.invoice,
      say = () => JSON.stringify([kind, o, book]);
    if (kind === "void") {
      assert.equal(sum(Object.values(books.payments)), 0, say());
      books.invoice = null;
      sent.invoice.void = true;
    } else if (kind === "invoice" || kind === "change") {
      assert.ok(
        v.lines.length && v.lines.every((l) => l.cents > 0 && l.text),
        say(),
      );
      assert.equal(sum(v.lines, (l) => l.cents) + v.tax, v.total, say());
      assert.ok(v.tax >= 0 && v.total >= sum(Object.values(books.payments)));
      books.invoice = v;
      sent.invoice = {
        id: 1,
        who: v.who,
        total: v.total,
        date: v.date,
        day: v.day,
        hash: mark(v),
      };
    } else if (kind === "payment") {
      assert.ok(!(row.i in books.payments), say());
      books.payments[row.i] = row.cents;
      assert.ok(books.invoice.total >= sum(Object.values(books.payments)));
      sent[row.i] = { id: 1, cents: row.cents, date: row.date, ...at(row) };
    } else if (kind === "refund") {
      assert.ok(!(row.i in books.refunds), say());
      assert.equal(sum(row.lines, (l) => l.cents) + row.tax, row.cents, say());
      assert.ok(
        row.lines.every((l) => l.cents > 0),
        say(),
      );
      books.refunds[row.i] = row;
      sent[row.i] = {
        id: 1,
        cents: row.cents,
        date: row.date,
        split: row.split,
        ...at(row),
      };
    } else if (kind === "date") {
      assert.ok(row.i in books[step.of + "s"], say());
      assert.notEqual(books.days[row.i], row.day, say());
      books.days[row.i] = row.day;
      Object.assign(sent[row.i], { date: row.date, day: row.day });
    } else if (kind === "remove") {
      assert.ok(books.refunds[i], say());
      delete books.refunds[i];
      delete sent[i];
    } else assert.fail(say());
  }
  assert.fail("no end to it");
}
