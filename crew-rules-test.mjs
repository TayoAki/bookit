// What a crew reads about its day and its count, and that no price, deposit or email address is
// in what the server sends to it. No server needed; runs with the core suite (verify.sh).
import assert from "node:assert/strict";
import { crewView } from "./app/api/crew.js";
import { streetIn } from "./app/areas.js";
import {
  countLine,
  countSum,
  doneLine,
  jobOf,
  loadLine,
  loadOf,
  measure,
  nextLine,
  packed,
  stopLine,
  storeDay,
  troubles,
  unmarked,
  whenLines,
} from "./app/jobs.js";
import { total } from "./app/lib.js";
import { dayStops, planRun } from "./app/stops.js";
import { words } from "./app/words.js";
const day = new Date().toISOString().slice(0, 10),
  next = (n) =>
    new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10),
  our = words({}),
  chair = { id: 1, qty: 10, name: "White chair", unit: "chair" },
  table = { id: 2, qty: 1, name: "Table" },
  garland = { id: 3, qty: 20, name: "Garland", unit: "foot" };

// ---- The way to a stop in one line
for (const [address, short] of [
  ["124 Sample Lane, Atlanta, GA 30306", "124 Sample Lane, Atlanta"],
  ["28 Example Road\nAtlanta GA 30310", "28 Example Road, Atlanta"],
  ["4 Elm St, Clearwater, 33755", "4 Elm St, Clearwater"],
  ["4 Elm St, Clearwater, FL, 33755", "4 Elm St, Clearwater"],
  // Nothing that somebody needs at the door is left out.
  ["9 Pine St, Tampa, FL 33602, Gate 4", "9 Pine St, Tampa, FL 33602, Gate 4"],
  ["12 Oak St", "12 Oak St"],
  ["", ""],
])
  assert.equal(streetIn(address), short);

// ---- One stop in a few words
{
  assert.equal(packed(chair), "10 White chairs");
  assert.equal(packed({ ...chair, qty: 1 }), "1 White chair");
  assert.equal(packed(table), "1 Table");
  assert.equal(packed(garland), "20 feet × Garland");
  assert.equal(measure(chair) + measure(table), "");
  assert.equal(measure(garland), "foot");
  const stop = (leg, x, o) => ({
    key: leg + 7,
    leg,
    done: false,
    o: {
      id: 7,
      delivery: true,
      address: "1 Oak St",
      status: leg === "out" ? "Reserved" : "Out",
      start: day,
      end: day,
      lines: [chair, table],
      ...o,
    },
    ...x,
  });
  const fetch = stop("back", { ready: 690, open: 690, by: 720 }),
    bring = stop("out", { ready: 600, by: 575, leave: 560, drive: 15 }),
    any = stop("back", { ready: null });
  // Somebody who brings things at that time is late, and who collects then is not.
  assert.equal(stopLine(fetch, true), "Next stop · 11:30 AM");
  assert.equal(stopLine(bring, true), "Next stop · by 9:35 AM");
  assert.equal(stopLine(bring), "By 9:35 AM · Upcoming");
  assert.equal(stopLine(any, true), "Next stop · any time");
  assert.equal(nextLine([fetch]), "First collection at 11:30 AM");
  assert.equal(
    nextLine([{ ...any, done: true }, bring]),
    "Next delivery by 9:35 AM",
  );
  assert.equal(
    nextLine([{ ...any, done: true }, any]),
    "Next collection, any time",
  );
  assert.equal(nextLine([{ ...any, done: true }]), "All done.");
  assert.deepEqual(whenLines(bring, our), [
    "Ready by 10:00 AM",
    "about 15 min drive, leave by 9:20 AM",
  ]);
  assert.equal(loadLine(fetch), "10 White chairs · 1 Table");
  // What is back already is not to be fetched again, and what customers keep never was.
  const rest = stop(
    "back",
    {},
    {
      lines: [
        { ...chair, still: 2 },
        { ...table, still: 0 },
        { id: 4, qty: 9, name: "Balloon", keep: true },
      ],
    },
  );
  assert.deepEqual(
    loadOf(rest).map((l) => l.id),
    [1],
  );
  const many = stop(
    "out",
    {},
    {
      lines: [1, 2, 3, 4, 5].map((id) => ({ id, qty: id, name: "Tent " + id })),
    },
  );
  assert.equal(loadLine(many), "1 Tent 1 · 2 Tent 2 · 3 Tent 3 · and 2 more");

  // ---- The one button of a stop
  assert.deepEqual(jobOf(bring, [], day), {
    text: "Mark delivered",
    title: "Mark delivered #7",
  });
  assert.deepEqual(jobOf(fetch, [], day), {
    text: "Count and collect",
    title: "Count back in #7",
  });
  assert.equal(jobOf({ ...fetch, done: true }, [], day), null);
  // Asked for and not confirmed: nobody can hand that over.
  assert.equal(jobOf(stop("out", {}, { status: "Requested" }), [], day), null);
  // Nobody marked the delivery. That comes first, unless it is on the same run.
  const lost = stop("back", {}, { status: "Reserved" });
  assert.equal(jobOf(lost, ["back7"], day).text, "Mark delivered");
  assert.equal(jobOf(lost, ["out7", "back7"], day), null);
  assert.ok(unmarked(lost, ["back7"], day));

  // ---- What stands in the way
  const d = {
      settings: { crews: [{ id: "b", name: "Van 2" }] },
      workspace: { agreements: true },
    },
    says = (v, order = [v.key]) =>
      troubles(d, v, order, day, our).map((t) => [t.text, t.bad]);
  assert.deepEqual(says(fetch), []);
  assert.deepEqual(says(stop("back", {}, { address: "" })), [
    ["No address on this order. Call the office.", true],
  ]);
  assert.deepEqual(
    says({
      ...bring,
      late: 10,
      waits: [
        { id: 3, crew: "b" },
        { id: 4, done: true },
      ],
      o: { ...bring.o, short: [{ id: 1, have: 6 }] },
    }).map(([text]) => text),
    [
      "You would get here about 10 minutes late. Tell the office.",
      "Needs pieces from order #3, which Van 2 collects that day.",
      "Uses pieces that were collected from order #4.",
      "Not enough for this stop: it needs 10 White chairs, and 6 is there.",
      "Rental agreement not signed.",
    ],
  );
  assert.equal(
    says(
      {
        ...bring,
        waits: [{ id: 3 }],
        o: { ...bring.o, agreement: { status: "signed" } },
      },
      ["out7", "back3"],
    )[0][0],
    "Collect order #3 before this one. It needs the same pieces.",
  );

  // ---- When it was done, in the store's time and only on its own day
  const zone = { workspace: { zone: "America/New_York" } },
    done = (at) => ({
      ...bring,
      done: true,
      o: { ...bring.o, when: { out: at } },
    });
  assert.equal(
    doneLine(zone, done("2026-12-25T14:02:00Z"), "2026-12-25"),
    "9:02 AM delivered",
  );
  assert.equal(
    doneLine(zone, done("2026-12-26T04:30:00Z"), "2026-12-25"),
    "11:30 PM delivered",
  );
  assert.equal(
    doneLine(zone, done("2026-12-24T14:02:00Z"), "2026-12-25"),
    "Delivered",
  );
  assert.equal(doneLine(zone, done(), "2026-12-25"), "Delivered");
  assert.equal(
    storeDay(zone, Date.parse("2026-12-26T03:00:00Z")),
    "2026-12-25",
  );
}

// ---- The sum at the foot of a count
{
  const all = [chair, table],
    row = (id, qty, still = 0, said = true) => ({ id, qty, still, said }),
    sum = (lines, ...rows) => countSum(lines, rows);
  assert.deepEqual(sum(all), { all: 11, back: 11, still: 0, gone: 0, open: 0 });
  assert.equal(countLine(sum(all), true), "All came back");
  const missing = sum(all, row(1, 2));
  assert.deepEqual([missing.back, missing.all, missing.gone], [9, 11, 2]);
  assert.equal(countLine(missing, true), "2 missing · Needs office review");
  assert.equal(countLine(missing, false), "2 missing");
  assert.equal(countLine(sum(all, row(1, 2, 2)), true), "2 still out");
  assert.equal(
    countLine(sum(all, row(1, 3, 1)), true),
    "2 missing · 1 still out · Needs office review",
  );
  // Until somebody said where they are, they are neither.
  assert.equal(
    countLine(sum(all, row(1, 2, 0, false)), true),
    "Say what happened to 2",
  );
  assert.equal(
    countLine(sum(all, row(2, 1, 0, false)), true),
    "Say what happened to it",
  );
  // Twenty feet of garland are one piece, not twenty.
  assert.equal(sum([chair, garland]).all, 11);
  assert.equal(sum([chair, garland], row(3, 5)).back, 10);
}

// ---- What is sent to a crew
{
  const secret = 7654321,
    order = (id, x) => ({
      id,
      c: 5,
      status: "Out",
      delivery: true,
      address: "1 Oak St",
      start: next(-1),
      end: day,
      fee: secret,
      tax: 8.9,
      discount: 1000,
      deposit: secret,
      held: true,
      holding: { amount: secret },
      authorization: "pi_secret",
      paid: 2500,
      payments: [{ date: day, amount: 2500, method: "Cash", pi: "pi_secret" }],
      extras: [{ name: "Setup", qty: 1, amount: secret, answer: "Yes" }],
      lines: [
        { ...chair, rate: secret, plan: { amount: secret }, replace: secret },
      ],
      missing: [{ id: 1, name: "White chair", qty: 1, amount: secret }],
      handoffs: [
        { status: "Out", at: "2026-12-25T14:02:00Z", by: "boss@example.net" },
      ],
      fields: [
        { label: "Spot", value: "Yard", show: ["Packing slip"] },
        { label: "Margin", value: "low " + secret, show: ["Invoice"] },
      ],
      quote: { email: "ann@example.net", total: secret },
      email: "ann@example.net",
      ...x,
    }),
    d = {
      rev: 4,
      today: day,
      settings: {
        name: "Store",
        crews: [{ id: "a", name: "Van 1", first: true }],
        times: {},
        tax: 8.9,
        amount: secret,
        deliveryFee: secret,
        miles: { base: secret },
      },
      orders: [order(1), order(2, { status: "Draft", c: 6 })],
      people: [
        {
          id: 5,
          name: "Ann",
          phone: "1",
          email: "ann@example.net",
          discount: 9,
        },
        { id: 6, name: "Not theirs", phone: "2", email: "no@example.net" },
      ],
      products: [
        {
          id: 1,
          name: "White chair",
          rate: secret,
          stock: 40,
          replace: secret,
        },
      ],
      blocks: [],
      kits: [],
      coupons: [{ code: "SECRET", value: secret }],
      documents: [{ total: secret }],
    },
    seen = crewView(d, {
      workspace: {
        who: "van@example.org",
        kind: "Crew",
        plan: "Pro",
        zone: "UTC",
      },
      staff: { kind: "Crew" },
      route: {},
      files: {},
      texts: {},
      logo: "mark",
    }),
    text = JSON.stringify(seen),
    names = (v) =>
      v && typeof v === "object"
        ? Object.entries(v).flatMap(([k, w]) => [
            ...(Array.isArray(v) ? [] : [k]),
            ...names(w),
          ])
        : [],
    // Every number that is sent, with the name it stands under.
    numbers = (v, at) =>
      typeof v === "number"
        ? [[at, v]]
        : v && typeof v === "object"
          ? Object.entries(v).flatMap(([k, w]) =>
              numbers(w, Array.isArray(v) ? at : k),
            )
          : [];
  const [o] = seen.orders;
  assert.equal(seen.orders.length, 1);
  // One amount alone: what the customer still owes at the door. A sum has none of the prices
  // above in it, so every larger number is looked at, whatever its name.
  assert.equal(o.due, total(d.orders[0]) - 2500);
  assert.deepEqual(
    numbers(seen).filter(([, n]) => n > 10),
    [["due", o.due]],
  );
  assert.ok(!text.replace(`"due":${o.due}`, "").includes(String(secret)), text);
  assert.ok(
    !text.includes("example.net") && !text.includes("Not theirs"),
    text,
  );
  assert.deepEqual(
    names(seen).filter((k) =>
      /^(rate|plan|tax|fee|extras|paid|payments|discount|deposit|held|holding|authorization|replace|stock|amount|coupons|documents|quote|handoffs|by|email)$/.test(
        k,
      ),
    ),
    [],
  );
  // What they need is there: when it was brought, the store's mark, and that the customer gets
  // emails, not where.
  assert.deepEqual(o.when, { out: "2026-12-25T14:02:00Z", back: undefined });
  assert.equal(seen.settings.logo, "mark");
  assert.equal(seen.people[0].mail, true);
  // Their day can be planned from it.
  const { stops } = planRun(
    seen,
    dayStops({ ...seen, today: day }, day).filter((v) => v.crew === "a"),
  );
  assert.deepEqual(
    stops.map((v) => jobOf(v, [v.key], day)?.text),
    ["Count and collect"],
  );
}
console.log(
  "A crew's day in words, the sum of a count and what is sent to a crew: assertions passed",
);
