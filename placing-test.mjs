// The drawing of the day's route: true places to one another, nothing on top of each other,
// and each crew's line in its order. No server needed; runs with the core suite (verify.sh).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  crewLook,
  crewRoute,
  dayRuns,
  drawRoute,
  scaleOf,
} from "./app/placing.js";
import { ROAD, roadMiles } from "./app/stops.js";
const day = "2027-05-15",
  base = [33.79, -84.44],
  world = (
    places,
    { crews = 2, start = base, of = (i) => i, ...more } = {},
  ) => ({
    settings: {
      pickup: "1 Depot Rd, Atlanta, GA 30318",
      times: {},
      crews: Array.from({ length: crews }, (_, i) => ({
        id: "c" + i,
        name: "Van " + (i + 1),
      })),
    },
    workspace: { postal: { unit: "mi" } },
    products: [],
    orders: places.map((at, i) => ({
      id: i + 1,
      delivery: true,
      status: "Reserved",
      start: day,
      end: "2027-05-16",
      lines: [],
      address: i + " Oak St",
      zip: at ? "303" + String(places.indexOf(at)).padStart(2, "0") : "",
      crew: crews ? { out: "c" + (of(i) % crews) } : {},
    })),
    route: {
      start,
      ...Object.fromEntries(places.map((at, i) => [i + 1, { at }])),
    },
    ...more,
  }),
  draw = (d, width = 485, unit) =>
    drawRoute({ runs: dayRuns(d, day), start: d.route.start, width, unit }),
  gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  close = (a, b, most, what) =>
    assert.ok(Math.abs(a - b) <= most, `${what}: ${a} and ${b}`),
  mark = (v, id) => v.marks.find((m) => m.v.o.id === id);

// Fewer than two known places: nothing to draw.
const one = [33.75, -84.39],
  two = [33.76, -84.31];
assert.equal(draw(world([])), null);
assert.equal(draw(world([null, null])), null);
assert.equal(draw(world([one, null], { start: null })), null);
assert.equal(draw(world([one, one], { start: null })), null);
assert.equal(draw(world([base])), null);
assert.equal(draw({ ...world([one, two]), route: { start: null } }), null);
assert.equal(draw(world([one])).marks.length, 1);
assert.equal(draw(world([one, two], { start: null })).marks.length, 2);

// North is up, east is right, and every distance has the same scale as the bar.
let v = draw(world([[34.2, -84.44], [33.79, -83.9], one]));
assert.ok(mark(v, 1).y < v.start.y && mark(v, 2).x > v.start.x);
close(mark(v, 1).x, v.start.x, 0.1, "straight north");
close(mark(v, 2).y, v.start.y, 0.1, "straight east");
const perMile = v.scale.size / parseFloat(v.scale.text);
for (const m of v.marks)
  close(
    gap(m, v.start),
    (roadMiles(base, m.v.at) / ROAD) * perMile,
    1.5,
    "a true distance from the start",
  );
assert.equal(v.scale.text, "5 miles");
assert.equal(draw(world([[34.2, -84.44]]), 485, "km").scale.text, "10 km");
assert.deepEqual(scaleOf(46, "mi"), { size: 46, text: "1 mile" });
assert.equal(scaleOf(0.02, "mi").text, "5,000 miles");

// Across the date line: 13 miles from one to the other and not once round the globe.
v = draw(
  world(
    [
      [-16.8, 179.9],
      [-16.8, -179.9],
    ],
    { start: [-16.8, 180] },
  ),
);
assert.ok(mark(v, 1).x < v.start.x && v.start.x < mark(v, 2).x);
close(gap(mark(v, 1), v.start), gap(mark(v, 2), v.start), 0.1, "both sides");
assert.equal(v.scale.text, "2 miles");

// Each crew's line goes from the start through its own stops in their order and back.
let d = world(
    [...Array(7)].map((_, i) => [33.6 + i * 0.05, -84.4 + (i % 3) / 20]),
  ),
  runs = dayRuns(d, day);
assert.deepEqual(
  runs.map((r) => [r.id, r.name, r.run.stops.length]),
  [
    ["c0", "Van 1", 4],
    ["c1", "Van 2", 3],
  ],
);
v = draw(d);
for (const { id, run } of runs) {
  const { points } = v.lines.find((l) => l.id === id);
  assert.equal(points[0], v.start);
  assert.equal(points.at(-1), v.start);
  assert.deepEqual(
    points.slice(1, -1).map((p) => p.v.key),
    run.stops.map((s) => s.key),
  );
  assert.deepEqual(
    points.slice(1, -1).map((p) => p.n),
    run.stops.map((_, i) => i + 1),
  );
}
// One stop: the way back is the same line. No start: from the first stop to the last.
assert.equal(draw(world([one])).lines[0].points.length, 2);
v = draw(world([one, two, [33.9, -84.2]], { start: null, crews: 0 }));
assert.equal(v.lines.length, 1);
assert.deepEqual(
  v.lines[0].points.map((p) => p.n),
  [1, 2, 3],
);
// A stop without a crew is on the map, and nobody's line goes there.
d = world([one, two, [33.9, -84.2]]);
d.orders[2].crew = {};
assert.deepEqual(
  dayRuns(d, day).map((r) => r.name),
  ["Van 1", "Van 2", "No crew yet"],
);
v = draw(d);
assert.ok(mark(v, 3) && !v.lines.some((l) => l.points.includes(mark(v, 3))));
// One without a place keeps its number, so that the others have the ones of the list.
d = world([one, null, two], { crews: 1 });
v = draw(d);
assert.deepEqual([v.marks.length, v.lost.map((m) => m.v.o.id)], [2, [2]]);
assert.deepEqual([...v.marks, ...v.lost].map((m) => m.n).sort(), [1, 2, 3]);
// Whoever only sees one crew gets the runs of that crew.
d = world([one, two, [33.9, -84.2]], {
  workspace: { crew: "c1", postal: { unit: "mi" } },
});
assert.deepEqual(
  dayRuns(d, day).map((r) => r.id),
  ["c1"],
);

// Nothing lies on anything else, everything is inside, and nobody is far from the true place.
let seed = 11;
const some = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  around = (n, miles) =>
    Array.from({ length: n }, () => [
      33.75 + ((some() - 0.5) * miles) / 69,
      -84.39 + ((some() - 0.5) * miles) / 57,
    ]);
for (const width of [306, 400, 486])
  for (const stops of [1, 2, 3, 7, 15, 40])
    for (const crews of [1, 2, 8])
      for (const miles of [2, 20, 200])
        for (const spots of [stops, 1, 5]) {
          const places = around(Math.min(spots, stops), miles),
            name = [width, stops, crews, miles, spots].join(" "),
            v = draw(
              world(
                Array.from(
                  { length: stops },
                  (_, i) => places[i % places.length],
                ),
                { crews },
              ),
              width,
            ),
            all = [v.start, ...v.marks];
          assert.equal(v.marks.length, stops, name);
          for (const [i, a] of all.entries()) {
            assert.ok(
              a.x > v.r &&
                a.x < width - v.r &&
                a.y > v.r &&
                a.y < v.height - v.r - 26,
              name + ": outside",
            );
            assert.ok(gap(a, { x: a.x0, y: a.y0 }) < 125, name + ": far away");
            for (const b of all.slice(i + 1))
              assert.ok(gap(a, b) > 2 * v.r + 1, name + ": on each other");
          }
          // A name covers no stop and no other name.
          const labels = v.spots.flatMap((s) => s.label || []);
          for (const [i, l] of labels.entries()) {
            assert.ok(l.x > 0 && l.x + l.w < width && l.y > 0, name + ": name");
            for (const m of all)
              assert.ok(
                Math.hypot(
                  m.x - Math.min(l.x + l.w, Math.max(l.x, m.x)),
                  m.y - Math.min(l.y + l.h, Math.max(l.y, m.y)),
                ) >= v.r,
                name + ": a name on a stop",
              );
            for (const o of labels.slice(i + 1))
              assert.ok(
                l.x + l.w < o.x ||
                  o.x + o.w < l.x ||
                  l.y + l.h < o.y ||
                  o.y + o.h < l.y,
                name + ": two names on each other",
              );
          }
        }
// A few in one postal code stand close around it, and it has one name.
v = draw(world([one, one, one, two], { crews: 1 }));
for (const m of v.marks.slice(0, 3))
  assert.ok(gap(m, { x: m.x0, y: m.y0 }) < 2 * v.r);
assert.equal(v.spots.length, 3);
d = world([one, one, two]);
[d.orders[0].zip, d.orders[1].zip] = ["30312-1234", "30312"];
assert.equal(draw(d).spots.find((s) => s.own.length === 2).text, "30312");
// Everybody gets the same drawing.
d = world(around(20, 5));
assert.deepEqual(draw(d), draw(d));

// The name of a town stands once over its stops, near them and on nothing else: no stop, no
// line where there is room beside it, no postal code. An address without a town has none.
d = world(
  [...Array(9)].map((_, i) => [33.6 + i * 0.04, -84.5 + ((i * 7) % 9) / 28]),
);
assert.deepEqual(draw(d).towns, []);
for (const o of d.orders)
  o.address += o.id < 7 ? ", Atlanta, GA" : ", East Point, GA";
for (const width of [340, 485, 900]) {
  v = draw(d, width);
  assert.deepEqual(v.towns.map((t) => t.text).sort(), [
    "ATLANTA",
    "EAST POINT",
  ]);
  for (const t of v.towns) {
    const box = { x: t.x - t.w / 2, y: t.y - t.h + 2, w: t.w, h: t.h };
    assert.ok(box.x > 0 && box.x + box.w < v.width && box.y > 0, "inside");
    for (const m of [v.start, ...v.marks])
      assert.ok(
        Math.hypot(
          m.x - Math.min(box.x + box.w, Math.max(box.x, m.x)),
          m.y - Math.min(box.y + box.h, Math.max(box.y, m.y)),
        ) >= v.r,
        t.text + " lies on a stop",
      );
    for (const { label } of v.spots.filter((s) => s.label))
      assert.ok(
        box.x >= label.x + label.w ||
          label.x >= box.x + box.w ||
          box.y >= label.y + label.h ||
          label.y >= box.y + box.h,
        t.text + " lies on a postal code",
      );
  }
}

// Twelve crews differ without color, eight by color, and a color belongs to its crew.
const { settings } = world([], { crews: 12 }),
  looks = settings.crews.map((c) => crewLook(settings, c.id));
assert.equal(new Set(looks.map((l) => l.shape + "/" + l.dash)).size, 12);
assert.equal(new Set(looks.slice(0, 8).map((l) => l.color)).size, 8);
assert.equal(crewLook(settings, null), null);
assert.equal(crewLook({}, null).color, 0);
// The numbers are readable on every color, the color on its tint, and the line on the ground.
const css = readFileSync("app/style.css", "utf8"),
  shine = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  },
  contrast = (a, b) =>
    Math.max(shine(a), shine(b)) / Math.min(shine(a), shine(b)),
  ground = css.match(/--map-ground: (#\w{6})/)[1],
  colors = [...css.matchAll(/--crew: (#\w{6});\s*--crew-tint: (#\w{6})/g)];
assert.equal(colors.length, 8);
for (const [, color, tint] of colors)
  assert.ok(
    contrast(color, "#ffffff") >= 4.5 &&
      contrast(color, tint) >= 4.5 &&
      contrast(color, ground) >= 3,
    color,
  );

// The link starts where the crews do.
d = world([one, two], { crews: 1 });
const [{ run }] = dayRuns(d, day),
  link = crewRoute(d, day, run.stops, 10);
assert.equal(link.count, 2);
assert.equal(
  new URL(link.url).searchParams.get("origin"),
  "1 Depot Rd, Atlanta, GA 30318",
);
assert.equal(crewRoute(d, day, run.stops, 1).all, 2);
console.log("Route drawing passed");
