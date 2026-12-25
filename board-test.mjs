// The dispatch board of the office (app/board.js): who has which stop, the line and the pill
// of each, and what needs a look. No server needed; runs with the core suite (verify.sh).
import assert from "node:assert/strict";
import {
  boardOf,
  dayLine,
  fewWords,
  hourOf,
  inOrder,
  loadText,
  remarks,
  stopPill,
  subLine,
  timing,
  unmarked,
} from "./app/board.js";
import { shortages } from "./app/ops.js";
const day = "2027-05-15",
  next = "2027-05-16",
  before = "2027-05-14",
  // Ten in the morning at the store.
  at = Date.parse("2027-05-15T14:00:00Z"),
  crews = [
    { id: "b", name: "Blue van" },
    { id: "g", name: "Green van" },
  ],
  castle = { id: 1, name: "Castle", qty: 1, price: 100 },
  chair = { id: 2, name: "Chair", qty: 10, price: 2 },
  table = { id: 3, name: "Table", qty: 2, price: 8 };
let last = 0;
const order = (more) => ({
    id: ++last,
    c: 1,
    status: "Reserved",
    delivery: true,
    start: day,
    end: next,
    timed: true,
    fromTime: "09:00",
    toTime: "11:00",
    lines: [castle],
    address: "1 Oak St, Atlanta, GA 30318",
    paid: 0,
    ...more,
  }),
  world = (orders, settings = {}, more = {}) => ({
    settings: { crews, times: {}, ...settings },
    workspace: { kind: "Owner", zone: "America/New_York", postal: {} },
    products: [castle, chair, table].map((p) => ({ ...p, stock: 50 })),
    people: [{ id: 1, name: "Emma Williams" }],
    today: day,
    now: day + "T10:00",
    orders,
    ...more,
  }),
  keys = (r) => r.run.stops.map((v) => v.key),
  pill = (d, board, id) => {
    const v = board.list.find((v) => v.o.id === id);
    return stopPill(d, v, board.next, at).text;
  };

// Each crew has its own stops, what nobody has stands apart, and the numbers fit together.
const done = order({ status: "Out", fromTime: "08:00", crew: { out: "b" } }),
  first = order({
    status: "Out",
    start: before,
    end: day,
    toTime: "11:30",
    crew: { back: "b" },
    lines: [chair, table],
  }),
  later = order({
    status: "Out",
    start: before,
    end: day,
    toTime: "14:00",
    crew: { back: "b" },
  }),
  green = order({
    fromTime: "13:00",
    crew: { out: "g" },
    lines: [castle, chair, table],
  }),
  nobody = order({ fromTime: "16:00" }),
  other = order({ start: next, end: next, crew: { out: "b" } }),
  d = world([done, first, later, green, nobody, other]),
  board = boardOf(d, day);
assert.deepEqual(
  board.runs.map((r) => [r.name, keys(r)]),
  [
    ["Blue van", ["out" + done.id, "back" + first.id, "back" + later.id]],
    ["Green van", ["out" + green.id]],
  ],
);
assert.deepEqual(keys(board.free), ["out" + nobody.id]);
assert.deepEqual([board.out, board.back, board.list.length], [3, 2, 5]);
assert.equal(
  dayLine(d, day, board),
  "Saturday, May 15 · 4 assigned stops · 1 unassigned · 2 crews · Store-local times",
);
// One stop of the day comes next: the earliest that a crew still has to do.
assert.equal(board.next, "back" + first.id);
assert.deepEqual(
  [done, first, later, green, nobody].map((o) => pill(d, board, o.id)),
  ["Done", "Next", "Upcoming", "Reserved", "Reserved"],
);
// On another day nobody is on the way.
const tomorrow = boardOf(d, next);
assert.equal(tomorrow.next, "");
assert.equal(pill(d, tomorrow, other.id), "Reserved");
// What an order lacks comes before what a crew does next, and what should have been collected
// yesterday is late.
const asked = order({ status: "Requested", crew: { out: "g" } }),
  old = order({
    status: "Out",
    start: "2027-05-12",
    end: before,
    crew: { back: "g" },
  }),
  lacking = world([asked, old]),
  view = boardOf(lacking, day);
assert.deepEqual(
  [asked, old].map((o) => pill(lacking, view, o.id)),
  ["Requested", "Late return"],
);
assert.equal(hourOf(view.list.find((v) => v.o.id === old.id)), "");

// What is done stands before what is left, whatever the plan was.
const early = order({
    status: "Returned",
    start: before,
    end: day,
    toTime: "18:00",
    crew: { back: "b" },
  }),
  after = boardOf(
    world([order({ fromTime: "12:00", crew: { out: "b" } }), early]),
    day,
  );
assert.equal(keys(after.runs[0])[0], "back" + early.id);

// Without crews there is one run and nothing is "unassigned".
const alone = world([order(), order({ fromTime: "12:00" })], { crews: [] }),
  one = boardOf(alone, day);
assert.deepEqual([one.runs.length, one.free], [1, null]);
assert.equal(
  dayLine(alone, day, one),
  "Saturday, May 15 · 2 stops · Store-local times",
);
assert.equal(
  dayLine(d, "2027-06-01", boardOf(d, "2027-06-01")),
  "Tuesday, June 1 · No stops · Store-local times",
);
assert.equal(dayLine(d, next, tomorrow).includes("1 crew ·"), true);

// The order staff are changing shows at once, and Relay's own stays below it.
const turned = inOrder(d, board.runs[0], keys(board.runs[0]).reverse());
assert.deepEqual(keys(turned), keys(board.runs[0]).reverse());
assert.equal(inOrder(d, board.runs[0], undefined), board.runs[0]);

// What to bring in few words: two items by name, more of them as a number, and all of them once
// the stop is open. A collection names what comes back and is still out.
const v = (board, id) => board.list.find((v) => v.o.id === id);
assert.equal(fewWords(d, v(board, first.id)), "10 × Chair, 2 × Table");
assert.equal(fewWords(d, v(board, green.id)), "3 items");
assert.equal(loadText(v(board, green.id)), "1 × Castle, 10 × Chair, 2 × Table");
const gift = { id: 9, name: "Candy", qty: 3, price: 1, keep: true },
  partly = order({
    status: "Out",
    start: before,
    end: day,
    crew: { back: "b" },
    lines: [{ ...chair, still: 4 }, castle, gift],
  });
assert.equal(
  loadText(v(boardOf(world([partly]), day), partly.id)),
  "4 × Chair, 1 × Castle",
);

// When to be there stands in the row where setting up takes time, and with the drive once open.
const slow = world([green], { times: { setup: 45, travel: 0, cleaning: 0 } }),
  planned = boardOf(slow, day).runs[0].run.stops[0];
assert.equal(subLine(slow, planned), "Deliver · 3 items · arrive by 12:15");
assert.equal(subLine(d, board.runs[1].run.stops[0]), "Deliver · 3 items");
assert.match(timing(slow, planned), /^Arrive by 12:15 · ready by 13:00/);
assert.equal(timing(d, board.runs[0].run.stops[0]), "");
assert.match(timing(lacking, v(view, old.id)), /^Was due back /);

// What needs a look: on the row what the day cannot go on with, below it the rest.
const says = (d, id, list = []) => {
    const r = boardOf(d, day).runs.find((r) =>
      r.run.stops.some((v) => v.o.id === id),
    );
    return remarks(
      d,
      r.run.stops.find((v) => v.o.id === id),
      keys(r),
      list,
    );
  },
  bare = order({ address: "", crew: { out: "b" }, deposit: 5000 }),
  short = order({ crew: { out: "b" }, lines: [{ ...castle, qty: 60 }] }),
  poor = world([bare, short], {}, {}),
  lacks = shortages(poor);
assert.deepEqual(says(poor, bare.id), {
  now: ["No address on this order."],
  more: [],
  due: [],
  deposit: true,
});
assert.match(says(poor, short.id, lacks).now[0], /^Not enough for this stop\./);
poor.workspace.agreements = true;
assert.deepEqual(says(poor, bare.id).due, ["Rental agreement not signed."]);
assert.deepEqual(says(lacking, asked.id).now, [
  "Not confirmed yet. Open the order to reserve it.",
]);
// Two orders with the same pieces: the one that brings them back has to come first.
const from = order({
    status: "Out",
    start: before,
    end: day,
    crew: { back: "b" },
  }),
  to = order({ fromTime: "15:00", crew: { out: "b" } }),
  pieces = world(
    [from, to],
    {},
    { route: { [to.id]: { after: [{ id: from.id, crew: "b" }] } } },
  ),
  given = boardOf(pieces, day).runs[0],
  wrong = inOrder(pieces, given, ["out" + to.id, "back" + from.id]);
assert.deepEqual(says(pieces, to.id).more, [
  `Uses pieces collected from order #${from.id} first.`,
]);
assert.deepEqual(remarks(pieces, wrong.run.stops[0], keys(wrong), []).now, [
  `Collect order #${from.id} before this one. It needs the same pieces.`,
]);
pieces.route[to.id].after[0].crew = "g";
from.crew = { back: "g" };
assert.deepEqual(says(pieces, to.id).now, [
  `Needs pieces from order #${from.id}, which Green van collects that day.`,
]);
// Nobody marked the delivery, and now a crew stands there to collect.
const missed = order({ start: before, end: day, crew: { back: "b" } }),
  forgot = world([missed]),
  stop = boardOf(forgot, day).runs[0].run.stops[0];
assert.equal(unmarked(forgot, stop, [stop.key]), true);
assert.match(
  says(forgot, missed.id).now[0],
  /^Nobody marked this as delivered/,
);
assert.equal(
  pill(forgot, boardOf(forgot, day), missed.id),
  "Hand-over not marked",
);
console.log("Dispatch board passed");
