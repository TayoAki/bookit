// The page of a payment link (app/due.js): what it says and offers in every state a quote or a
// booking can be in, so that nobody reads that a date is theirs before it is, is asked for money
// that cannot be paid, or is left without anything to do.
import assert from "node:assert/strict";
import { comesAndGoes, datesOf, linesOf, linkPage } from "./app/due.js";

const NOW = Date.UTC(2027, 0, 7, 12),
  base = {
    ...{ store: "Sunny Rentals", currency: "USD", zone: "America/New_York" },
    ...{ id: 1043, status: "Reserved", start: "2027-01-09", end: "2027-01-10" },
    ...{ timed: true, fromTime: "10:00", toTime: "16:00", delivery: false },
    rows: [
      { text: "1 × Event canopy", amount: 12500 },
      { text: "20 × White folding chair", amount: 10000 },
      { text: "Delivery", amount: 2500 },
    ],
    items: [
      { id: 1, name: "Event canopy", qty: 1 },
      { id: 2, name: "White folding chair", qty: 20 },
    ],
    ...{ total: 25000, paid: 0, options: [], deposit: 0, until: null },
  },
  page = (more, how) => linkPage({ ...base, ...more }, { now: NOW, ...how }),
  sums = (v) => v.totals.map((r) => [r.label, r.text, !!r.whole]),
  // Everything somebody reads on the page.
  said = (v) =>
    JSON.stringify([v.head, v.eyebrow, v.title, v.text, v.notice, v.pill]);

// ---------------------------------------------------------------- The card with the items
assert.equal(datesOf(base), "Jan 9 – 10");
assert.equal(
  comesAndGoes(base),
  "Pickup Jan 9 at 10 AM · Return Jan 10 at 4 PM",
);
// The times are when a customer has it, and not when somebody comes with it.
assert.equal(
  comesAndGoes({ ...base, delivery: true, fromTime: "10:30" }),
  "Delivery · Start Jan 9 at 10:30 AM · End Jan 10 at 4 PM",
);
assert.equal(
  comesAndGoes({ ...base, timed: false }),
  "Pickup Jan 9 · Return Jan 10",
);
assert.equal(comesAndGoes({}), "");
{
  const { items, rest } = linesOf(base);
  assert.deepEqual(
    items.map((l) => [l.name, l.note, l.amount]),
    [
      ["Event canopy", "1 × $125", 12500],
      ["White folding chair", "20 × $5", 10000],
    ],
  );
  assert.deepEqual(rest, [{ text: "Delivery", amount: 2500 }]);
  // Whatever has no even price for one only says how many there are.
  assert.equal(
    linesOf({
      ...base,
      items: [
        { ...base.items[0], unit: "tent" },
        { ...base.items[1], unit: "chair" },
      ],
    }).items[1].note,
    "20 × $5",
  );
  const odd = linesOf({
    ...base,
    rows: [{ text: "", amount: 1000 }],
    items: [{ name: "Garland", qty: 3, unit: "foot" }],
  });
  assert.equal(odd.items[0].note, "3 feet");
  assert.deepEqual(linesOf({ rows: [] }), { items: [], rest: [] });
}

// ---------------------------------------------------------------- A quote
const quote = (state, more) => ({
  status: "Draft",
  quote: { state, until: "2027-01-07", round: 1, total: 25000, ...more },
});
{
  const v = page(quote("open", { now: 5625, deposit: 10000 }));
  assert.deepEqual(
    [v.kind, v.head, v.eyebrow, v.title, v.text, v.pill.text],
    [
      "quote",
      "Review quote",
      "Quote #1043 · Sunny Rentals",
      "Your party quote",
      "Valid until Jan 7, 2027. Items are not held until accepted and reserved.",
      "Quote sent",
    ],
  );
  assert.deepEqual(sums(v), [
    ["Total", "$250.00", true],
    ["Due after acceptance", "$56.25", false],
    ["Remaining", "$193.75", false],
  ]);
  assert.match(v.note, /^A separate refundable security deposit of \$100 /);
  assert.deepEqual([v.pays, v.good, v.hold], [[], false, null]);
  // A store with a word of its own for what is booked.
  assert.equal(
    page({
      ...quote("open", { now: 0 }),
      words: { booking: "event", thing: "piece" },
    }).title,
    "Your event quote",
  );
}
for (const [state, title, tone] of [
  ["accepted", "Quote accepted", "warn"],
  ["ended", "This quote has ended", "quiet"],
  ["changed", "This quote has changed", "quiet"],
  ["closed", "This quote is not open any more", "quiet"],
]) {
  const v = page(quote(state));
  assert.deepEqual(
    [v.title, v.pill.tone, v.pays.length, v.good],
    [title, tone, 0, false],
  );
  assert.ok(!/reserved!|confirmed/.test(said(v)), said(v));
}
{
  // Accepted just now, and the store could not reserve it.
  const v = page(quote("accepted"), { accepted: true });
  assert.deepEqual([v.kind, v.good], ["asked", true]);
  assert.match(v.text, /Nothing is reserved yet\.$/);
}

// ---------------------------------------------------------------- A booking
{
  // Accepted just now, and reserved with it. The booking deposit is next.
  const v = page({ options: [5000, 25000] }, { accepted: true });
  assert.deepEqual(
    [v.good, v.title, v.pill.text, v.pill.tone],
    [true, "Your date is reserved!", "Reserved", "violet"],
  );
  assert.deepEqual(
    v.pays.map((p) => p.text),
    ["Pay $50 deposit by card", "Pay all $250 now"],
  );
  assert.deepEqual(sums(v), [
    ["Total", "$250.00", true],
    ["Booking deposit due first", "$50.00", false],
    ["Remaining balance", "$200.00", false],
  ]);
}
const UNTIL = Date.UTC(2027, 0, 8, 14, 41);
{
  // A request nobody paid: held until then, and not the customer's yet.
  const wait = { status: "Requested", until: UNTIL, options: [5000, 25000] },
    v = page(wait);
  assert.deepEqual(
    [v.kind, v.title, v.pill.text],
    ["request", "Pay your booking deposit", "Requested"],
  );
  assert.equal(
    v.text,
    "Sunny Rentals still needs to confirm your booking. Payment alone does not confirm it.",
  );
  assert.match(
    page({ ...wait, confirms: true }).text,
    /Your payment confirms it, if everything is still free\.$/,
  );
  assert.deepEqual(v.hold, {
    title: "Hold expires Jan 8 at 9:41 AM",
    text: "Pay before then to keep your items.",
  });
  assert.equal(page({ ...wait, until: null }).hold, null);
  // Nobody pays for a rental that started before its hold ends.
  assert.equal(
    page({ ...wait, start: "2027-01-08", fromTime: "08:00" }).hold.title,
    "Hold expires Jan 8 at 8:00 AM",
  );
  // Without cards the store is there to take the money.
  const plain = page({ ...wait, options: [] });
  assert.deepEqual(
    [plain.title, plain.hold.text, plain.owes],
    [
      "Your request is in",
      "Contact the store before expiration.",
      "This store is not taking card payments online right now.",
    ],
  );
  // Paid, and the store has yet to say yes.
  const paid = page({ ...wait, paid: 5000, options: [20000], until: null });
  assert.deepEqual(
    [paid.title, paid.hold, paid.pays[0].text],
    ["Your payment is in", null, "Pay $200 by card"],
  );
  // Its time is up.
  const late = linkPage({ ...base, ...wait }, { now: UNTIL });
  assert.deepEqual(
    [late.kind, late.pays.length, late.hold, late.pill.text],
    ["over", 0, null, "Ended"],
  );
  for (const x of [v, plain, paid, late])
    assert.ok(!/is reserved|Reserved|Paid in full/.test(said(x)), said(x));
}
{
  const v = page({ paid: 5000, options: [20000] });
  assert.deepEqual(
    [v.title, v.text],
    ["Left to pay", "Your date is reserved."],
  );
  assert.deepEqual(sums(v), [
    ["Total", "$250.00", false],
    ["Paid", "$50.00", false],
    ["Left to pay", "$200.00", true],
  ]);
  assert.equal(
    page({ status: "Out", paid: 5000 }).text,
    "You have your rental now.",
  );
  assert.equal(
    page({ status: "Returned", paid: 24970 }).owes,
    "An amount this small cannot be paid by card.",
  );
  // The one sum of a page that gets no lines.
  assert.deepEqual(sums(page({ rows: [], items: [], options: [25000] })), [
    ["Left to pay", "$250.00", true],
  ]);
}
{
  const v = page({ paid: 25000 }, { back: "received" });
  assert.deepEqual(
    [v.kind, v.good, v.title, v.pill.tone, v.owes],
    ["paid", true, "Paid in full", "good", ""],
  );
  assert.equal(
    v.notice,
    "Thank you. Your payment went through, and our email about it is on its way.",
  );
  assert.equal(
    page({ paid: 25000, unmailed: true }, { back: "received" }).notice,
    "Thank you. Your payment went through.",
  );
}
{
  // Back from the card page a moment before the store hears of it: nobody is asked again.
  const v = page(
    { status: "Requested", until: UNTIL, options: [5000, 25000] },
    { back: "received" },
  );
  assert.deepEqual(
    [v.title, v.pays.length, v.hold, v.owes, v.pill.text],
    ["Your payment is in", 0, null, "", "Requested"],
  );
  assert.deepEqual(sums(v), [["Total", "$250.00", true]]);
}
{
  const v = page({ status: "Canceled", options: [25000], paid: 5000 });
  assert.deepEqual(
    [v.kind, v.title, v.pays.length, v.pill.text],
    ["over", "This booking is canceled", 0, "Canceled"],
  );
  assert.equal(page({ status: "Draft" }).title, "This booking is not open");
}

// ---------------------------------------------------------------- The security deposit
{
  const v = page({ paid: 25000, hold: 10000, deposit: 10000 });
  assert.equal(v.guard.button, "Hold $100 on my card");
  assert.match(v.guard.text, /held on your card, not charged\.$/);
  assert.equal(v.note, "");
  assert.match(
    page({ deposit: 10000 }).note,
    /^Your separate \$100 refundable security deposit is not included/,
  );
  // The address stays the same after the store kept it or let it go.
  const back = (more) => page(more, { back: "held" }).notice;
  assert.match(back({ held: true }), /is held on your card\. You were not/);
  assert.match(back({ hold: 10000 }), /^Thank you\. It can take a minute/);
  assert.equal(back({}), "");
  assert.equal(
    page({ hold: 10000 }, { back: "canceled" }).notice,
    "You were not charged. You can try again.",
  );
  assert.equal(
    page({ options: [25000] }, { back: "canceled" }).notice,
    "Your payment was not finished. You can try again.",
  );
}

// ---------------------------------------------------------------- Nobody knows whether it worked
// They left the card page before Square had answered. Nothing to pay with, and nothing that says
// how it ended, until that is known.
for (const [more, hold, title] of [
  [{ options: [5000, 25000] }, false, "whether your payment worked"],
  [{ status: "Requested", options: [25000], until: UNTIL }, false, "payment"],
  [{ paid: 25000, hold: 10000 }, true, "whether your deposit is held"],
]) {
  const v = page({ ...more, trying: { amount: 5000, hold } }),
    after = page(more, { nothing: { amount: 5000, hold } });
  assert.deepEqual([v.pays, v.guard, v.owes, v.hold], [[], null, "", null]);
  assert.match(v.title, /^We do not know yet /);
  assert.ok(v.title.includes(title), v.title);
  assert.match(v.text, /^Please do not (pay|try) again\./);
  assert.doesNotMatch(said(v), /not charged|Thank/);
  // Then it says what was found, and they can go on. Not "you were not charged".
  assert.equal(
    after.notice,
    hold
      ? "We found no hold on your card. You can try again."
      : "We found no charge on your card. You can pay again.",
  );
  assert.ok(after.guard || after.pays.length);
}
// The card page said yes, and the order does not know of it yet: one thing is said, and there is
// nothing to press, also for somebody who paid a part before.
for (const more of [
  { options: [5000, 25000] },
  { paid: 5000, options: [20000] },
]) {
  const v = page(
    { ...more, hold: 10000, trying: { amount: 5000 } },
    { back: "received" },
  );
  assert.match(v.notice, /^Thank you\. Your payment went through/);
  assert.equal(v.title, "Your payment is in");
  assert.deepEqual([v.pays, v.guard], [[], null]);
  assert.doesNotMatch(said(v), /do not know|Please do not pay/);
}
console.log("due: ok");
