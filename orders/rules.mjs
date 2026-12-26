// What holds about the money of an order, whatever anybody presses and in whatever order, for
// orders-test.mjs. `say(rule, text)` is called with what does not.
import * as figures from "../app/figures.js";
import {
  asks,
  billRows,
  comesBack,
  date,
  firstDue,
  missingCharge,
  returnable,
  spared,
  subtotal,
  tax,
  total,
  waived,
} from "../app/lib.js";
import { priceForm } from "../app/ops.js";
import { answerLines, answersOf, readAnswers } from "../app/questions.js";
import { failedRefunds, mostByHand, stillOwed } from "../app/refunds.js";
import { apart, failRefund, holds, named, next } from "./company.mjs";
import { data, db, keep, money, staff } from "./store.mjs";
import { form, offered, steps } from "./steps.mjs";

const sum = (list, of = (v) => v) => list.reduce((n, v) => n + of(v), 0),
  cents = (v) => Math.round(Number(v) * 100),
  due = (o) => total(o) - o.paid,
  order = (id) => data().orders.find((o) => o.id === id),
  // A store as an operation sees it.
  asOf = (d, more) => {
    const today = new Date().toLocaleDateString("sv-SE", {
      timeZone: process.env.TZ,
    });
    return Object.defineProperties(
      { ...d, ...more },
      { today: { value: today }, now: { value: today + "T12:00" } },
    );
  };
// The money of an order, to compare.
const view = (o) => ({
    total: total(o),
    tax: tax(o),
    paid: o.paid,
    discount: o.discount || 0,
    deposit: o.deposit || 0,
    kept: o.kept || 0,
    rate: o.tax,
    lines: JSON.stringify([
      o.lines.map((l) => [l.id, l.qty, l.rate, l.exempt]),
      (o.extras || []).map((l) => [l.name, l.qty * l.amount]),
    ]),
  }),
  changed = (a, b) =>
    Object.keys(a)
      .filter((k) => a[k] !== b[k])
      .map((k) => `${k} ${a[k]} -> ${b[k]}`)
      .join(", ");

// ---- At every moment
export function moment(say) {
  const d = asOf(data());
  for (const o of d.orders) {
    const parts = figures.taxParts(o),
      amounts = {
        total: total(o),
        paid: o.paid,
        tax: tax(o),
        kept: o.kept || 0,
        covered: o.covered || 0,
        deposit: o.deposit || 0,
        discount: o.discount || 0,
        spared: spared(o),
        ...Object.fromEntries(
          parts.pieces.map((p) => ["net of " + p.line.name, p.net]),
        ),
      };
    for (const [k, v] of Object.entries(amounts))
      if (!Number.isSafeInteger(v) || v < 0) say("amounts", `${k} is ${v}`);
    if (sum(billRows(o), (r) => r.amount) !== total(o))
      say("adds up", "the lines are not the total");
    if (sum(o.payments, (p) => p.amount) !== o.paid)
      say("adds up", "the payments are not what is paid");
    let there = 0;
    for (const p of figures.paymentsOf(o))
      if ((there += p.amount) < 0)
        say("days", `on ${p.date} more had gone back than had come in`);
    if (
      sum(parts.pieces, (p) => p.net) +
        parts.tax +
        parts.missing +
        parts.kept !==
      total(o)
    )
      say("adds up", "the parts of the tax report are not the total");
    if (Math.abs(parts.tax - (parts.taxed * o.tax) / 100) > 2)
      say("tax", `${parts.tax} on ${parts.taxed} at ${o.tax}%`);
    if (o.status !== "Canceled") {
      const first = firstDue(d.settings, o);
      if (first > Math.max(0, due(o)))
        say("first", `asks for ${first}, ${due(o)} is left`);
    }
    // Edit order shows what it says, when nobody changed anything.
    if (["Requested", "Reserved"].includes(o.status))
      try {
        const { now } = priceForm(d, structuredClone(o), o),
          other = changed(view(o), view(now));
        if (other) say("form", "opens with " + other);
      } catch (e) {
        say("form", "refuses the order as it is: " + e.message);
      }
    if (o.status !== "Canceled" && mostByHand(o) > o.paid)
      say("card", `${mostByHand(o)} can go back by hand, of ${o.paid}`);
  }
  apart(say);
  // What is still at Stripe or Square can go back to the card, but for what was given back by hand when
  // that had failed.
  const rows = d.orders.flatMap((o) => o.payments);
  let less = 0;
  for (const pi of new Set(rows.flatMap((p) => p.pi || []))) {
    const back = sum(rows, (p) => (p.pi === pi ? p.remaining || 0 : 0));
    less += holds(pi) - back;
    if (back > holds(pi)) say("card", `can get back ${back}, not ${holds(pi)}`);
  }
  if (less !== sum(rows, (p) => p.card || 0))
    say("card", `${less} cannot go back to the card`);
  const { lines, outside } = figures.taxReport(d, { basis: "Rental date" }),
    booked = d.orders.filter(figures.counted);
  if (
    lines.taxable +
      lines.untaxed +
      lines.tax +
      outside.missing +
      outside.deposits +
      outside.canceled !==
    sum(booked, total) +
      sum(d.orders, (o) => (o.status === "Canceled" ? o.paid : 0))
  )
    say("report", "the tax report is not the total of the orders");
  if (lines.tax !== sum(booked, tax))
    say("report", "the tax is not that of the orders");
}

// ---- After a step. `was` is the store before it, `made` the step, `r` the answer, `mails` what
// is on its way since, and `then` the store when the order last took its prices.
export function after({ was, made, r, id, mails, then, say }) {
  const d = data(),
    o0 = was.orders.find((o) => o.id === id),
    o = order(id),
    refused = r && r.status !== 200;
  // As long as nobody knows what became of the money, an order takes nothing else, and Relay says
  // whose answer it waits for.
  const waits =
    o0?.awaiting &&
    r?.error?.startsWith(
      `Relay is waiting for ${named(o0.awaiting.pi)}'s answer about `,
    );
  if (refused && !waits && !made.may?.test(r.error)) say("refused", r.error);
  for (const v of was.orders)
    if ((refused || v.id !== id) && changed(view(v), view(order(v.id))))
      say("others", `order ${v.id}: ${changed(view(v), view(order(v.id)))}`);
  if (refused) return;
  if (o0) {
    const left = due(o),
      before = due(o0),
      owes = (want) =>
        want !== left && say("owes", `${left} is left to pay, not ${want}`);
    if (made.same && total(o) !== total(o0))
      say("owes", `the total went from ${total(o0)} to ${total(o)}`);
    // Relay asks for what comes up, unless it is a refund that may be a gift.
    const gift =
      made.refund &&
      made.owed === undefined &&
      o.payments.at(-1).uncovered === undefined;
    if (
      !["Draft", "Canceled"].includes(o.status) &&
      left > Math.max(0, before) &&
      (before <= 0 || asks(o0)) &&
      !gift &&
      !asks(o)
    )
      say("asks", `not for the ${left} that are left`);
    if (made.paid) owes(before - made.paid);
    if (made.less) owes(before - made.less);
    if (made.refund && made.owed) owes(before + made.refund);
    if (made.refund && made.owed === false)
      owes(before >= 0 ? before : Math.min(0, before + made.refund));
    if (made.charge) {
      const more = total(o) - total(o0) - made.charge;
      // To the cent: those of all later charges are rounded together.
      if (Math.abs(more - (made.charge * o.tax) / 100) > 1)
        say("owes", `a charge of ${made.charge} has ${more} tax`);
    }
    if (made.counts) {
      const more = missingCharge(o) - missingCharge(o0);
      // Pieces carry no tax.
      if (more >= 0 ? tax(o) !== tax(o0) : tax(o) > tax(o0))
        say("owes", `a count takes the tax from ${tax(o0)} to ${tax(o)}`);
      if (!waived(o0) && !o0.kept && total(o) - total(o0) !== more)
        say("owes", `the total ${total(o0)} -> ${total(o)}, pieces ${more}`);
    }
    // Something more on it makes it no cheaper, but for an item without tax. (A percentage of
    // each is rounded to the cent.)
    if (made.more && subtotal(o) - o.discount < subtotal(o0) - o0.discount - 1)
      say("more", `${made.say} makes the order cheaper`);
    // The same change costs the same as before the store changed its settings.
    if (made.b && !made.renewed && then) {
      const answers = readAnswers(then.settings, made.b, [], {
          staff: true,
          old: answersOf(o0, then.settings),
          was: o0,
        }),
        x = {
          ...made.b,
          answers,
          extras: [...answerLines(answers, made.b.lines), ...made.b.extras],
        };
      try {
        const { now } = priceForm(asOf(then, { orders: was.orders }), x, o0);
        if (total(now) !== total(o) || now.deposit !== o.deposit)
          say(
            "booked",
            `${total(o)}, deposit ${o.deposit}. Before the store changed ${total(now)}, deposit ${now.deposit}`,
          );
      } catch (e) {
        say("booked", "refused before the store changed: " + e.message);
      }
    }
  }
  for (const j of mails.filter((j) => j.order === id)) {
    const says = (re) => [...j.body.matchAll(re)].map((m) => cents(m[1]));
    for (const n of says(/Total(?: now)?: USD (\d+\.\d\d)/g))
      if (n !== total(o))
        say("email", `"${j.subject}" has the total ${n}, not ${total(o)}`);
    for (const n of says(/Left to pay: USD (\d+\.\d\d)/g))
      if (n !== due(o))
        say("email", `"${j.subject}" says ${n} is left, not ${due(o)}`);
    if (/Nothing is left to pay/.test(j.body) && due(o) > 0)
      say("email", `"${j.subject}" says nothing is left, not ${due(o)}`);
  }
  if (made.counts) {
    // What the customer was told last about missing pieces is what they are charged.
    let told = 0;
    for (const { body } of db.jobs.filter((j) => j.order === id)) {
      const [, charge] = /\nCharge: USD (\d+\.\d\d)/.exec(body) || [];
      if (charge) told = cents(charge);
      else if (/charge for missing .* was removed/.test(body)) told = 0;
    }
    if (told !== missingCharge(o))
      say("email", `they heard of ${told}, not ${missingCharge(o)}`);
  }
}

// ---- Tried on an order and undone again: a step and the one that takes it back leave what
// was there, and saving what is there changes nothing.
export async function tries(id, say) {
  const o = order(id),
    back = keep(),
    // Another end for an order that is out asks for no other deposit, and the next change does.
    { deposit: _, ...before } = view(o),
    is = (...of) => of.includes(o.status),
    free = !o.checkout && !o.awaiting,
    here = JSON.stringify(o);
  async function round(what, ...list) {
    for (const [i, step] of list.entries()) {
      const { send = staff, ...b } = step(order(id)),
        r = await send(b);
      if (r.status === 200) continue;
      // The first one can be refused for a good reason, and what takes it back cannot.
      if (i || list.length < 2) say("undo", `${what}: ${r.error}`);
      return back();
    }
    const { deposit, ...now } = view(order(id)),
      other = changed(before, now);
    if (other) say("undo", `${what}: ${other}`);
    back();
  }
  if (is("Requested", "Reserved") && free && !o.authorization && due(o) >= 0) {
    await round("saved as it is", (o) => form(o));
    if (is("Reserved"))
      await round(
        "one more and one less",
        (v) =>
          form(v, {
            lines: v.lines.map((l, i) => (i ? l : { ...l, qty: l.qty + 1 })),
          }),
        (v) => form(v, { lines: o.lines }),
      );
  }
  if (is("Out", "Returned") && free)
    await round(
      "a charge and taken back",
      () => ({ op: "charge", id, name: "Fuel", amount: 1234 }),
      (v) => ({ op: "charge", id, drop: v.extras.length - 1 }),
    );
  if (is("Out") && free && returnable(o) && !o.stay && !waived(o)) {
    const longer = { op: "extend", id, end: date(2, o.end), toTime: "" },
      again = () => ({ ...longer, end: o.end });
    if (due(o) >= 0) {
      await round("longer and back", () => longer, again);
      if (o.lines.some((l) => l.basis === "Daily"))
        await round(
          "longer at the same price and back",
          () => ({ ...longer, keep: true }),
          again,
        );
    }
  }
  if (is("Returned") && free && returnable(o)) {
    const rows = (o.missing || []).map(({ id, qty, amount }) => ({
        id,
        qty,
        amount,
      })),
      l = o.lines.find(comesBack),
      count = (missing) => () => ({ op: "count", id, missing }),
      letters = () =>
        db.jobs
          .filter((j) => j.order === id)
          .map((j) => j.kind)
          .sort()
          .join();
    await round("the count as it is", count(rows));
    if (!rows.some((m) => m.id === l.id)) {
      const more = count([...rows, { id: l.id, qty: 1, amount: 2000 }]),
        had = letters();
      await round("a piece missing and found", more, count(rows));
      await staff(more());
      await staff(count(rows)());
      if (letters() !== had)
        say("email", `a wrong count put right: ${letters()}, not ${had}`);
      back();
    }
  }
  const p = o.payments.findLast((p) => p.remaining > 0 && !p.deposit);
  if (free && p && !is("Draft", "Canceled"))
    for (const owed of [true, false])
      await round(
        `a refund that failed, ${owed ? "still" : "not"} owed`,
        () => ({
          send: money,
          op: "refund",
          id,
          amount: Math.ceil(p.remaining / 2),
          pi: p.pi,
          owed,
        }),
        (v) => ({ send: () => failRefund(id, v.payments.at(-1).refund) }),
      );
  // Somebody waits for a refund that failed: another one settles it, and if that fails too they
  // wait for the same amount, as they do when it is declined at once.
  for (const v of free ? failedRefunds(o).filter((v) => v.left) : []) {
    const all = stillOwed(o),
      rest = () => stillOwed(order(id)),
      there = sum(o.payments, (p) => (p.pi === v.pi ? p.remaining || 0 : 0)),
      to = { op: "refund", id, amount: v.left, pi: v.pi },
      waits = (what, want) =>
        rest() !== want && say("waits", `${what}: for ${rest()}, not ${want}`);
    if (there < v.left)
      say("waits", `for ${v.left}, and ${there} can go back to the card`);
    next(v.pi, "failed");
    await money(to);
    next(v.pi, "");
    waits("declined", all);
    if ((await money(to)).status !== 200) say("waits", "cannot be refunded");
    waits("refunded", all - v.left);
    await failRefund(id, order(id).payments.at(-1).refund);
    waits("failed again", all);
    if (!v.deposit) {
      const r = await staff({
        op: "payment",
        id,
        amount: v.left,
        method: "Cash",
        refund: true,
      });
      if (r.status !== 200) say("waits", "cash is refused: " + r.error);
      waits("given back in cash", all - v.left);
      moment(say);
    }
    await staff({ op: "noRefund", id });
    waits("settled", 0);
    back();
  }
  // Every button on the order does something.
  for (const name of ["notOwed", "back", "reserve", "cancel", "keep", "forget"])
    for (const v of offered(name).filter((v) => v.id === id)) {
      const made = steps[name][2](
          { chance: () => 0.9, int: (a) => a, pick: ([v]) => v },
          v,
        ),
        r = await made.send();
      if (r.status !== 200 && !made.may?.test(r.error))
        say("dead", `"${made.say}" is refused: ${r.error}`);
      else if (r.status === 200 && JSON.stringify(order(id)) === here)
        say("dead", `"${made.say}" does nothing`);
      back();
    }
}
