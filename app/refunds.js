import { total } from "./lib.js";
// Refunds to a card that failed. Their money is back on the order and somebody still waits for
// it, until it went back in another way or the store says that it stays. That is worked out from
// the payments of the order each time, so it ends by itself, whoever settles it and wherever.
//
// What left no payment there is in o.undone, with how many payments there were at that time:
//   {at, date, op, pi, amount, unsure}   Stripe did not do what the store asked for (`op` as in
//                                        server/cards.mjs), or nobody can know (`unsure`)
//   {at, date, op: "settled", pi}        nothing is to be given back any more, or, without `pi`,
//                                        nothing of any payment
export const note = (o, date, v) =>
  (o.undone ??= []).push({ at: o.payments?.length || 0, date, ...v });
const sum = (list) => list.reduce((n, v) => n + v, 0);

// The refunds that failed and are not settled, one for each card payment they were taken from:
//   {pi, deposit, amount, left, way, date, unsure, other}
// `amount` failed, the last of it on `date`. Of that, `left` is still to be given back and `way`
// is on its way to the card again. `deposit` says that it is of a deposit the store had kept, and
// `other` what went back to the card of another payment since, beyond what that one had to give
// back itself: that may have been for this one, and nobody but the store can know.
export function failedRefunds(o) {
  const rows = o.payments || [];
  if (!o.undone && !rows.some((p) => p.note === "Refund failed")) return [];
  const open = new Map(),
    // Takes `cents` off what is left, of one payment or else of the oldest first, and returns what
    // of them was for nothing here. What was typed in is never for a deposit while anything else
    // is open (see byHand).
    less = (pi, cents, also) => {
      for (const v of [...open.values()].sort(
        (a, b) => a.deposit - b.deposit,
      )) {
        if (pi && v.pi !== pi) continue;
        const n = Math.min(v.left, cents);
        v.left -= n;
        cents -= n;
        also?.(v, n);
        if (!v.left && !v.way) open.delete(v.pi);
      }
      return cents;
    },
    // One that was tried again and failed again is the same money, not more.
    tried = (pi, cents) => less(pi, cents, (v, n) => (v.amount -= n)),
    sent = (pi, cents) => less(pi, cents, (v, n) => (v.way += n)),
    failed = (pi, cents, date, unsure = false) => {
      const v = open.get(pi) || {
        pi,
        deposit: rows.some((p) => p.deposit && p.pi === pi),
        amount: 0,
        left: 0,
        way: 0,
        other: 0,
      };
      v.amount += cents;
      v.left += cents;
      open.set(pi, Object.assign(v, { date, unsure }));
    },
    told = [...(o.undone || [])],
    until = (i) => {
      while (told[0]?.at <= i) {
        const { op, pi, amount, date, unsure } = told.shift();
        if (op === "settled") pi ? open.delete(pi) : open.clear();
        if (op !== "refund") continue;
        tried(pi, amount);
        failed(pi, amount, date, unsure);
      }
    };
  rows.forEach((p, i) => {
    let over = 0;
    until(i);
    if (p.note === "Refund failed") {
      // Whoever cancels an order with money on it chooses to keep that or to give a rain check.
      // Orders from before that was noted only say on which day.
      if (!(o.status === "Canceled" && p.date < o.canceledOn))
        failed(p.pi, p.amount, p.date);
    } else if (p.reversed) tried(p.pi, -p.amount);
    else if (p.pending) over = sent(p.pi, -p.amount);
    else if (p.amount < 0 && !p.apart) over = less(p.pi, -p.amount);
    if (p.refund)
      for (const v of open.values()) if (v.pi !== p.pi) v.other += over;
  });
  until(rows.length);
  if (o.awaiting?.op === "refund") sent(o.awaiting.pi, o.awaiting.amount);
  // Nobody waits for more than there is on the order.
  const all = sum([...open.values()].map((v) => v.left));
  less(null, Math.max(0, all - (o.paid || 0)));
  return [...open.values()];
}
// What is still to be given back of them.
export const stillOwed = (o) => sum(failedRefunds(o).map((v) => v.left));

// What came by card goes back to the card, unless that failed: then it can be given back by hand.
// What was kept of a deposit cannot, because only a refund to the card makes the bill smaller too.
// Returns [payment, cents] for the payments it is taken from.
function byHand(o, cents) {
  const from = [];
  for (const { pi, deposit, left } of failedRefunds(o)) {
    let rest = deposit ? 0 : left;
    for (const p of o.payments) {
      const n = p.pi === pi ? Math.min(p.remaining || 0, rest, cents) : 0;
      if (n <= 0) continue;
      rest -= n;
      cents -= n;
      from.push([p, n]);
    }
  }
  return from;
}
// The most that staff can type in as given back. `apart` is for money that has nothing to do
// with a refund that failed.
export const mostByHand = (o, apart) =>
  o.paid -
  (o.cardPaid || 0) +
  (apart ? 0 : sum(byHand(o, Infinity).map(([, n]) => n)));
// Before `cents` that were given back by hand go on the order: what of it was card money cannot
// go back to the card as well. Returns how much that is.
export function takeFromCard(o, cents) {
  const from = byHand(o, cents),
    all = sum(from.map(([, n]) => n));
  for (const [p, n] of from) p.remaining -= n;
  if (all) o.cardPaid -= all;
  return all;
}

// What was paid beyond the price. A canceled order has none: there the store said what becomes of
// the money (setStatus in ops.js).
export const paidTooMuch = (o) =>
  o.status === "Canceled" ? 0 : Math.max(0, (o.paid || 0) - total(o));
// The next refund to a card, for one payment (`pi`) or for the one that most can go back to:
// {pi, max, start, deposit}, or nothing. It starts with what failed, or else with what was paid
// too much, or else with all of it.
export function toCard(o, pi) {
  const [p] = (o.payments || [])
      .filter((p) => p.remaining > 0 && (!pi || p.pi === pi))
      .sort((a, b) => b.remaining - a.remaining),
    failed = failedRefunds(o).find((v) => v.pi === p?.pi)?.left;
  return (
    p && {
      pi: p.pi,
      max: p.remaining,
      start: Math.min(p.remaining, failed || paidTooMuch(o) || Infinity),
      deposit: p.deposit,
    }
  );
}

// The deposit on hold with which Stripe did not do what the store asked last, or nothing. It ends
// when the hold is released, kept or runs out.
export const stuckHold = (o) =>
  o.authorization &&
  !o.awaiting &&
  o.undone?.findLast((v) => v.op !== "refund" && v.pi === o.authorization);
