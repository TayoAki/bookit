// The day's order of stops, splitting it between crews, postal codes and the price by
// distance. No server needed; runs with the core suite (verify.sh).
import assert from "node:assert/strict";
import {
  cleanMiles,
  deliveryQuote,
  placeNote,
  postalIn,
  movedTo,
  noTrip,
  zipOf,
  twoCodes,
  typedCode,
} from "./app/areas.js";
import { cleanCrews } from "./app/ops.js";
import {
  aboutTime,
  canGive,
  clock,
  crewOf,
  dayStops,
  hasLeg,
  mapsRoute,
  planRun,
  runLine,
  splitDay,
  waitsFor,
} from "./app/stops.js";
import { date, deliveryOnlyText, onlyDelivered } from "./app/lib.js";
import {
  distance,
  landOf,
  milesProblem,
  placeOf,
  routeFacts,
  samePlace,
} from "./server/places.mjs";
const day = "2027-05-15",
  order = (id, x) => ({
    id,
    delivery: true,
    status: "Reserved",
    timed: false,
    start: day,
    end: "2027-05-16",
    lines: [{ id: 1, qty: 1 }],
    ...x,
  }),
  crews = [
    { id: "a", name: "Van 1", first: true },
    { id: "b", name: "Van 2" },
  ],
  world = (orders, north, settings) => ({
    settings: { times: { setup: 0, travel: 0 }, crews, ...settings },
    products: [{ id: 1, stock: 99, name: "Chair" }],
    orders,
    route: {
      start: [27, -82],
      ...Object.fromEntries(
        orders.map((o, i) => [o.id, { at: north && [27 + north[i], -82] }]),
      ),
    },
  }),
  run = (d, hand) => planRun(d, dayStops(d, day), hand),
  keys = (r) => r.stops.map((v) => v.key).join();

// Stops along one road are done in the order of the road, neighbours together.
let d = world(
  [1, 2, 3, 4, 5].map((i) => order(i)),
  [0.4, 0.1, 0.3, 0.2, 0.1],
);
assert.equal(keys(run(d)), "out2,out5,out4,out3,out1");
// Without known places the times decide, as before.
assert.equal(keys(run({ ...d, route: undefined })), "out1,out2,out3,out4,out5");
// A promised time beats distance, and the crew sets out early enough for it.
d = world(
  [
    order(1, { timed: true, fromTime: "08:30", toTime: "17:00" }),
    ...[2, 3, 4].map((i) => order(i)),
  ],
  [0.4, 0.1, 0.3, 0.2],
);
let r = run(d);
assert.equal(r.stops[0].key, "out1");
assert.equal(r.stops[0].by, 510);
assert.ok(r.start < 480 && r.stops.every((v) => !v.late));
// Not even when a collection at the door that opens first would save driving.
d = world(
  [
    order(1, {
      status: "Out",
      start: "2027-05-14",
      end: day,
      timed: true,
      fromTime: "09:00",
      toTime: "09:00",
    }),
    order(2, { timed: true, fromTime: "09:30", toTime: "17:00" }),
    order(3),
  ],
  [0, 0.2, 0.4],
);
r = run(d);
assert.equal(keys(r), "out2,out3,back1");
assert.ok(r.stops.every((v) => !v.late));
assert.ok(run(d, ["back1", "out2", "out3"]).stops[1].late > 20);
// A rental is not collected before it ends, and one that starts and ends that day is
// delivered first.
d = world(
  [
    order(1, { end: day, timed: true, fromTime: "09:00", toTime: "15:00" }),
    order(2),
  ],
  [0.1, 0.2],
);
r = run(d);
assert.ok(keys(r).indexOf("out1") < keys(r).indexOf("back1"));
assert.equal(r.stops.find((v) => v.key === "back1").open, 900);
// Hand order wins while the day and the crew are the same; other stops go where they fit.
d = world(
  [1, 2, 3, 4].map((i) => order(i)),
  [0.4, 0.1, 0.3, 0.2],
);
d.orders.forEach(
  (o, i) => (o.turn = { out: { day, crew: "a", n: [3, 0, 1, 2][i] } }),
);
assert.equal(keys(run(d)), "out2,out3,out4,out1");
d.orders[3].turn.out.day = "2027-05-14";
assert.equal(keys(run(d)), "out2,out4,out3,out1");
d.orders[0].turn.out.crew = "b";
assert.equal(keys(run(d)), "out2,out4,out3,out1");
assert.equal(dayStops(d, day).find((v) => v.key === "out1").turn, null);
assert.equal(
  keys(run(d, ["out1", "out2", "out3", "out4"])),
  "out1,out2,out3,out4",
);
// Who does what: the crew chosen, else the one for new jobs, else nobody.
const o = order(9, { crew: { out: "b" } });
assert.equal(crewOf({ crews }, o, "out"), "b");
assert.equal(crewOf({ crews }, o, "back"), "a");
assert.equal(crewOf({ crews: [crews[0]] }, o, "out"), "a");
assert.equal(crewOf({ crews: [{ id: "c", name: "C" }] }, o, "out"), null);
assert.equal(crewOf({}, o, "out"), null);
// Pieces used twice in a day: the second delivery waits for the first collection.
const twice = [
  order(1, { end: day, timed: true, fromTime: "09:00", toTime: "11:00" }),
  order(2, { end: day, timed: true, fromTime: "16:00", toTime: "18:00" }),
];
d = world(twice, [0.1, 0.2]);
d.products[0].stock = 1;
assert.deepEqual(waitsFor(d, twice[1]), [1]);
assert.deepEqual(waitsFor(d, twice[0]), []);
twice[0].status = "Returned";
assert.deepEqual(waitsFor(d, twice[1]), [1]);
d.products[0].stock = 2;
assert.deepEqual(waitsFor(d, twice[1]), []);
// Two deliveries and two collections: each delivery waits for the pieces it gets, not for
// every collection before it. Its own pieces cannot come back first, and pieces a customer
// brings back are nobody's stop.
const four = [
  order(1, { start: "2027-05-14", end: day, timed: true, toTime: "09:00" }),
  order(2, { start: "2027-05-14", end: day, timed: true, toTime: "10:00" }),
  order(3, { end: day, timed: true, fromTime: "11:00", toTime: "20:00" }),
  order(4, { timed: true, fromTime: "12:00", toTime: "20:00" }),
];
d = world(four);
d.products[0].stock = 2;
assert.deepEqual(waitsFor(d, four[2]), [1]);
assert.deepEqual(waitsFor(d, four[3]), [2]);
four[1].delivery = false;
assert.deepEqual(waitsFor(d, four[3]), []);
four[1].status = "Canceled";
assert.deepEqual(waitsFor(d, four[2]), [], "one was in the store");
assert.deepEqual(waitsFor(d, four[3]), [1]);
// Out and back on one day: it cannot wait for itself.
d = world([
  order(2, { end: day }),
  order(1, { start: "2027-05-14", end: day }),
]);
d.products[0].stock = 1;
assert.deepEqual(waitsFor(d, d.orders[0]), [1]);
// One that ends after the other starts cannot help it. That one is short of stock.
d = world([
  order(1, { start: "2027-05-14", end: day, timed: true, toTime: "18:00" }),
  order(2, { end: day, timed: true, fromTime: "16:00", toTime: "20:00" }),
]);
d.products[0].stock = 1;
assert.deepEqual(waitsFor(d, d.orders[1]), []);
d.orders[0].toTime = "16:00";
assert.deepEqual(waitsFor(d, d.orders[1]), [1]);
// It is planned after that collection, also when the way there passes its door.
d = world(
  [order(1, { status: "Out", start: "2027-05-14", end: day }), order(2)],
  [0.4, 0.1],
);
assert.equal(keys(run(d)), "out2,back1");
d.route[2].after = [{ id: 1, crew: "a" }];
assert.equal(keys(run(d)), "back1,out2");
// Split: nobody late, both crews used, a fixed stop stays, waiting pieces stay together.
d = world(
  [1, 2, 3, 4].map((i) =>
    order(i, { timed: true, fromTime: "09:00", toTime: "17:00" }),
  ),
  [0.3, 0.31, -0.3, -0.31],
);
let split = splitDay(d, dayStops(d, day), ["a", "b"]);
assert.equal(split.out1, split.out2);
assert.equal(split.out3, split.out4);
assert.notEqual(split.out1, split.out3);
split = splitDay(
  d,
  dayStops(d, day).map((v) =>
    v.o.id === 1 ? { ...v, fixed: true, crew: "b" } : v,
  ),
  ["a", "b"],
);
assert.ok(!("out1" in split) && split.out2 === "b");

// Very long days: a phone must not hang on them, and everybody gets the same order. Without
// a limit 150 stops took 14 seconds here, and 100 stops for 6 crews took 6.
const spread = (i) => Math.sin(i * 12.9898) * 0.3,
  timedRun = (what, most, fn) => {
    const from = performance.now(),
      r = fn();
    assert.ok(performance.now() - from < most, what + " takes too long");
    return r;
  },
  many = (n, start = () => day) => {
    const orders = Array.from({ length: n }, (_, i) => {
      const from = start(i);
      return order(i + 1, {
        timed: i % 4 > 0,
        fromTime: 8 + (i % 9) + ":00",
        toTime: "18:00",
        start: from,
        end: date(1, from),
        zip: "33602",
        lines: [1, 2, 3].map((id) => ({ id, qty: 2 })),
      });
    });
    for (const o of orders) o.fromTime = o.fromTime.padStart(5, 0);
    const d = world(
      orders,
      orders.map((o) => spread(o.id)),
    );
    d.products = [1, 2, 3].map((id) => ({ id, stock: 40, name: "Chair" }));
    return d;
  };
d = many(150);
r = timedRun("planning 150 stops", 6000, () => run(d));
assert.equal(new Set(r.stops.map((v) => v.key)).size, 150);
assert.equal(keys(run(d)), keys(r));
const vans = [..."abcdef"];
split = timedRun("splitting 100 stops", 3500, () =>
  splitDay(d, dayStops(d, day).slice(0, 100), vans),
);
assert.equal(new Set(Object.values(split)).size, 6);
// And the server works out what waits for what while it holds the store's row.
d = many(5000, (i) => date(i % 14));
r = timedRun("5,000 orders", 2000, () =>
  routeFacts({ config: {}, data: d }, d, d.orders),
);
assert.equal(Object.keys(r).length, 5001);
assert.deepEqual(
  r[2].after?.map((v) => v.id) ?? [],
  waitsFor(d, d.orders[1]),
  "the same answer for one order and for all",
);

// Postal codes.
assert.equal(distance("US", "33701", "33602-1234"), 22);
assert.equal(distance("US", "33701", "33701"), 0);
assert.ok(placeOf("US", "33620"), "a code with no Census area");
assert.equal(placeOf("US", "33999"), null);
assert.equal(placeOf("CA", "L0G"), null);
assert.ok(distance("CA", "m5v 2t6", "L0G 1A0") > 50);
assert.equal(distance("GB", "SW1A 1AA", "cr02yr"), 12);
const store = (country, currency) =>
  landOf({ config: { country }, data: { settings: { currency } } });
assert.equal(store("", "USD"), "US");
assert.equal(store("USA", "USD"), "US");
assert.equal(store("Britain (UK)", "GBP"), "GB");
assert.equal(store("Germany", "EUR"), "DE");
assert.equal(store("", "EUR"), "");
assert.equal(store("the netherlands", "EUR"), "NL");
assert.equal(store("us", "USD"), "US");
assert.equal(store("Mexico", "USD"), "");
for (const [address, code] of [
  ["12 Oak St, Tampa FL 33602", "33602"],
  ["10 Downing St, London SW1A 2AA, UK", "SW1A 2AA"],
  ["5 George St, Sydney NSW 2000", "2000"],
  ["12 Oak St, Suite 2000", ""],
])
  assert.equal(postalIn(address), code);
// Typing "11200 Park Blvd" starts with something that looks like a postal code.
assert.equal(typedCode("11200"), "");
assert.equal(typedCode(" 11200 "), "");
assert.equal(typedCode("11200 Park Blvd"), "");
assert.equal(typedCode("11200 Park Blvd, Seminole 33772"), "33772");
// The long and the short form of a code are one place; neighbours are not.
assert.ok(samePlace("US", "33701-4321", "33701"));
assert.ok(samePlace("GB", "SW1A 2AA", "sw1a2ab"));
assert.ok(!samePlace("US", "34201", "33701"));
assert.match(twoCodes("34201", " 33701 "), /says 34201 .* is 33701\./);
assert.match(
  placeNote({
    checkPlace: true,
    zip: "33701",
    distance: { n: 1, unit: "mi" },
  }),
  /postal code 33701, about 1 mile\. Check/,
);
assert.equal(placeNote({ zip: "33701" }), "");

// The price by distance.
const s = {
    delivery: true,
    deliveryFee: 9900,
    miles: cleanMiles(
      { base: 2500, free: 10, each: 200, most: 40, minimum: 15000 },
      "mi",
    ),
  },
  cart = {
    start: day,
    end: "2027-05-16",
    lines: [{ id: 1, qty: 1, rate: 20000 }],
  },
  fee = (far, more, zip = "33602", lines = cart.lines) =>
    deliveryQuote({ ...s, ...more }, zip, { ...cart, lines }, far);
assert.equal(fee(0).fee, 2500);
assert.equal(fee(10).fee, 2500);
assert.equal(fee(11).fee, 2700);
assert.equal(fee(40).problem, undefined);
assert.match(fee(41).problem, /up to 40 miles away. 33602 is about 41 miles/);
assert.deepEqual(fee(undefined), { waiting: true });
assert.match(fee(null).problem, /do not know the postal code 33602/);
assert.match(
  fee(false).problem,
  /cannot work out the delivery price right now/,
);
assert.ok(fee(false).ask);
const where = (country, more, start = "33701") =>
  milesProblem({
    config: { country },
    data: { settings: { ...s, start: { zip: start }, ...more } },
  });
assert.equal(where("United States"), "");
assert.match(where("Canada"), /is in miles and your country uses kilometers/);
assert.match(where("Mexico"), /postal codes for your country yet/);
assert.match(where("United Kingdom"), /do not know the postal code 33701/);
assert.match(where("United States", {}, ""), /your crews start from/);
for (const more of [
  { miles: null },
  { delivery: false },
  { areas: [{ codes: ["337"] }], areasOnly: true },
])
  assert.equal(where("Canada", more), "");
assert.ok(fee(5, {}, "").missing);
assert.match(
  fee(5, {}, "33602", [{ ...cart.lines[0], rate: 100 }]).problem,
  /starts at \$150 of/,
);
const areas = [{ name: "In town", codes: ["336"], fee: 0, minimum: 0 }];
assert.deepEqual(fee(41, { areas }), { fee: 0, area: "In town" });
assert.equal(
  fee(41, {
    areas: [
      { name: "Port", codes: ["33602"], fee: 1500, minimum: 0 },
      ...areas,
    ],
  }).area,
  "Port",
  "the longest code wins",
);
assert.equal(fee(20, { areas }, "34201").fee, 4500);

// Items that are only delivered: named by the products as they are now, in the store's order.
{
  const items = ["Tent", "Stage", "Floor", "Bar", "Truss"].map((name, i) => ({
      id: i + 1,
      name,
      deliveryOnly: true,
    })),
    chair = { id: 9, name: "Chair" },
    all = [...items, chair],
    inside = (...ids) =>
      onlyDelivered(
        ids.map((id) => ({ id, qty: 1 })),
        all,
      );
  assert.deepEqual(inside(9, 2, 1), ["Tent", "Stage"]);
  assert.deepEqual(inside(9), []);
  assert.deepEqual(
    onlyDelivered([{ id: 1 }], new Map([[1, items[0]]]).values()),
    ["Tent"],
  );
  assert.deepEqual(
    [inside(1), inside(1, 2), inside(1, 2, 3), inside(1, 2, 3, 4, 5)].map(
      deliveryOnlyText,
    ),
    [
      "Tent is delivery only",
      "Tent and Stage are delivery only",
      "Tent, Stage and Floor are delivery only",
      "Tent, Stage, Floor and 2 more are delivery only",
    ],
  );
  // Outside the areas or too far away it cannot be booked at all. A code nobody knows and a
  // small order have a way out, and so has a cart without such an item.
  const outside = fee(20, { areas, areasOnly: true }, "34201");
  assert.equal(
    noTrip(outside, ["Tent"]),
    "Sorry, we do not deliver to 34201. Tent is delivery only, so you cannot book it there.",
  );
  assert.equal(noTrip(outside, []), "Sorry, we do not deliver to 34201.");
  assert.match(
    noTrip(fee(41), ["Tent", "Stage"]),
    /41 miles away\. Tent and Stage are delivery only, so you cannot book them there\.$/,
  );
  for (const v of [
    fee(null),
    fee(false),
    fee(5, {}, "33602", [{ ...cart.lines[0], rate: 100 }]),
  ])
    assert.equal(noTrip(v, ["Tent"]), v.problem);
}
assert.match(
  fee(20, { areas, areasOnly: true }, "34201").problem,
  /do not deliver/,
);
assert.equal(fee(undefined, { miles: null }).fee, 9900);
assert.throws(() => cleanMiles({ free: 20, most: 10 }, "mi"), /farthest/);
assert.throws(() => cleanMiles({ free: 1.5 }, "mi"), /whole miles/);

// Crews from settings: ids last, names are single, one crew at most gets the new jobs.
const crewsNow = cleanCrews(
  [
    { id: "v1", name: " Van 1 ", first: true },
    { id: "v1", name: "Copy", first: true },
  ],
  [{ id: "v1", name: "Old" }],
);
assert.deepEqual(crewsNow[0], { id: "v1", name: "Van 1", first: true });
assert.ok(crewsNow[1].id !== "v1" && !("first" in crewsNow[1]));
assert.throws(
  () => cleanCrews([{ name: "Van" }, { name: "VAN" }]),
  /Two crews are called VAN/,
);
assert.throws(() => cleanCrews("x"), /Refresh/);

// Which legs an order has. A request can be given to a crew before it is confirmed, but
// there is nothing to fetch yet.
const asked = {
  delivery: true,
  status: "Requested",
  start: day,
  end: "2027-05-16",
  lines: [{ id: 1, qty: 1 }],
};
assert.ok(canGive(asked, "back") && !hasLeg(asked, "back"));
assert.ok(hasLeg({ ...asked, status: "Reserved" }, "back"));
assert.ok(
  !canGive({ ...asked, lines: [{ id: 1, qty: 1, keep: true }] }, "back"),
);
assert.ok(!canGive({ ...asked, delivery: false }, "out"));
assert.ok(!canGive({ ...asked, status: "Canceled" }, "out"));

// Words on the run sheet.
assert.equal(clock(-30), "11:30 PM the day before");
assert.equal(clock(1470), "12:30 AM the next day");
assert.equal(clock(-1440), "12:00 AM the day before");
assert.equal(clock(540 - 2 * 1440), "9:00 AM 2 days before");
assert.equal(aboutTime(338), "5 h 40 min");
assert.equal(aboutTime(61, Math.ceil), "1 h 5 min");
assert.equal(aboutTime(22, Math.ceil), "25 minutes");
const line = (unit, more) =>
  runLine(
    { settings: {}, workspace: { postal: { unit } }, route: { start: [1, 1] } },
    {
      stops: [{ leg: "out" }, { leg: "back" }],
      lost: 0,
      miles: 10,
      busy: 60,
      start: 440,
      ...more,
    },
  );
assert.equal(
  line("mi"),
  "1 to deliver · 1 to collect · about 10 miles · about 1 h with the work · leave by 7:20 AM",
);
assert.match(line("km"), /about 16 km/);
assert.doesNotMatch(line("mi", { lost: 1 }), /miles/);
assert.doesNotMatch(
  line("mi", { stops: [{ leg: "out", done: true }] }),
  /leave by/,
);

// What should have been collected before today is on today's run until it is counted back
// in, at any time of the day, and what goes out with its pieces waits for it.
d = world(
  [
    order(1, {
      status: "Out",
      start: "2027-05-10",
      end: "2027-05-13",
      timed: true,
      fromTime: "09:00",
      toTime: "17:00",
    }),
    order(2),
  ],
  [0.1, 0.2],
);
d.today = day;
d.products[0].stock = 1;
{
  const back = () => dayStops(d, day).find((v) => v.key === "back1");
  assert.ok(back().overdue && back().ready === null && !back().done);
  assert.ok(dayStops(d, "2027-05-13").some((v) => v.key === "back1"));
  assert.ok(!dayStops(d, "2027-05-16").some((v) => v.key === "back1"));
  assert.deepEqual([...waitsFor(d, d.orders[1])], [1]);
  // A week later its place is still known.
  const old = { ...d.orders[0], start: "2027-04-01", end: "2027-04-02" },
    facts = routeFacts(
      { config: {}, data: d },
      { ...d, today: day, orders: [old, d.orders[1]] },
      [old, d.orders[1]],
    );
  assert.ok(facts[1]);
  assert.deepEqual(facts[2].after, [{ id: 1, crew: "a" }]);
  d.orders[0].status = "Returned";
  assert.equal(back(), undefined);
  assert.deepEqual([...waitsFor(d, d.orders[1])], []);
}

// Checkout asks for the address and the postal code apart. A new order for that customer
// has both again, and never the code of another address or of somebody else.
{
  const dana = { id: 7, address: "12 Oak St" },
    past = [
      { c: 8, address: "12 Oak St", zip: "10001" },
      { c: 7, address: "9 Elm St", zip: "33610" },
      { c: 7, address: "12 Oak St ", zip: "33602" },
      { c: 7, address: "12 Oak St", zip: "33601" },
    ];
  assert.equal(zipOf(dana, past), "33602");
  assert.equal(zipOf({ ...dana, address: "12 Oak St, 33605" }, past), "33605");
  assert.equal(zipOf({ ...dana, address: "1 New St" }, past), "");
  assert.equal(zipOf({ id: 7, address: "" }, [{ c: 7, zip: "33601" }]), "");
  // Another customer is chosen for an order: it no longer goes to the first one's home.
  const eli = { id: 8, address: "4 Elm St, 33755" },
    x = { delivery: true, address: dana.address, zip: "33602" };
  assert.deepEqual(movedTo(x, dana, eli, past), {
    address: "4 Elm St, 33755",
    zip: "33755",
  });
  const none = { address: "", zip: "" };
  assert.deepEqual(movedTo(x, dana, { id: 9 }, past), none);
  assert.deepEqual(movedTo(x, dana, null, past), none);
  assert.deepEqual(
    movedTo({ ...x, delivery: false }, dana, { id: 9 }, []),
    none,
  );
  assert.equal(movedTo({ ...x, address: "The park" }, dana, eli, past), null);
  assert.equal(movedTo(x, dana, dana, past), null);
  assert.equal(movedTo({ delivery: false }, null, eli, past), null);
  assert.equal(movedTo({ delivery: true }, null, eli, past).zip, "33755");
}

// The link to Google Maps: a second visit to a place stays, the same place twice in a row
// does not, and the link never gets longer than Google takes.
const goTo = (...places) =>
    places.map((address) => ({ o: { delivery: true, address } })),
  points = (url) => {
    const q = new URL(url).searchParams;
    return [
      q.get("origin"),
      ...(q.get("waypoints")?.split("|") || []),
      q.get("destination"),
    ];
  };
assert.deepEqual(
  points(mapsRoute(goTo("A 1", "A 1", "B 2", "A 1"), "Home", 10).url),
  ["Home", "A 1", "B 2", "A 1"],
);
const ten = goTo(
    ...Array.from({ length: 12 }, (_, i) => i + " " + "Ä long name ".repeat(9)),
  ),
  long = mapsRoute(ten, "Home", 10);
assert.ok(long.url.length < 2048 && long.count >= 3 && long.all === 12);
assert.equal(mapsRoute(goTo("A", "B", "C", "D", "E"), "", 4).count, 4);
assert.equal(points(mapsRoute(goTo("A"), "", 4).url)[0], null);
assert.deepEqual(mapsRoute([], "Home", 4), { url: "", count: 0, all: 0 });
console.log(
  "Order of stops, splitting a day, postal codes and price by distance: assertions passed",
);
