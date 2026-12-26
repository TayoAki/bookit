// Where the day's stops stand in the drawing of the route (RouteMap.jsx). Numbers in, numbers
// out: no browser, so that placing-test.mjs can check it. The places are the middles of the
// postal codes the run sheet has anyway (routeFacts in server/places.mjs), which only sends
// those of the orders somebody may see.
import { place, postalIn, townIn } from "./areas.js";
import { date } from "./lib.js";
import { crewsOf, dayStops, mapsRoute, planRun } from "./stops.js";
// Who drives what on a day, each run in its order: what the run sheet shows, for all crews at
// once. Stops without a crew come last, with `id` null. In a store without crews that is the
// one run there is.
export function dayRuns(d, day) {
  const crews = crewsOf(d.settings),
    tie = d.workspace?.crew,
    list = dayStops(d, day).filter((v) => !tie || v.crew === tie);
  return [...crews, { id: null, name: crews.length ? "No crew yet" : "" }]
    .map(({ id, name }) => {
      const stops = list.filter((v) => v.crew === id);
      return { id, name, run: stops.length ? planRun(d, stops) : null };
    })
    .filter((r) => r.run);
}
// A crew's color, shape and dash, by its place in Settings and not by who works that day, so
// that the blue van stays blue. No two of 12 crews have the same shape and dash, for whoever
// does not see the colors and for paper. null: stops nobody has yet.
export function crewLook(settings, id) {
  const crews = crewsOf(settings),
    n = crews.length ? crews.findIndex((c) => c.id === id) : 0;
  return n < 0
    ? null
    : { color: n % 8, shape: n % 4, dash: (n + Math.floor(n / 4)) % 4 };
}
// The link to Google Maps, as the run sheet makes it: from where the crews start, or from
// where the phone is once they are on their way. `most` is how many stops Maps takes there.
export const crewRoute = (d, day, stops, most) =>
  mapsRoute(
    stops,
    day === date() && stops.some((v) => v.done)
      ? ""
      : d.settings.start?.address || d.settings.pickup,
    most,
  );
export const codeOf = (o) =>
  String(o.zip || postalIn(place(o)))
    .trim()
    .toUpperCase();
// What the codes of one spot have in common: "33702" of 33702-1234 and 33702, "SW1A 1" of two
// British ones.
const shared = (codes) =>
  codes
    .reduce((a, b) => {
      let n = 0;
      while (n < a.length && a[n] === b[n]) n++;
      return a.slice(0, n);
    })
    .replace(/[\s-]+$/, "");
// Miles to one degree of latitude, on the globe roadMiles uses.
const DEGREE = (3958.8 * Math.PI) / 180,
  KM = 1.609344,
  apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  keyOf = (at) => at.join(),
  // Written out, as Map.groupBy is missing in browsers from before 2024.
  bySpot = (marks) => {
    const spots = new Map();
    for (const m of marks) {
      const key = keyOf(m.home);
      if (!spots.has(key)) spots.set(key, []);
      spots.get(key).push(m);
    }
    return spots;
  };
// Degrees east of the westernmost place. The day lies on the short way round the globe: the
// widest gap between two places is the one outside, also across the date line.
function eastOf(places) {
  const all = [...new Set(places.map((at) => at[1]))].sort((a, b) => a - b);
  let west = all[0],
    widest = -1;
  all.forEach((lng, i) => {
    const next = all[(i + 1) % all.length],
      gap = (((next - lng) % 360) + 360) % 360 || 360;
    if (gap > widest) [widest, west] = [gap, next];
  });
  return (lng) => (((lng - west) % 360) + 360) % 360;
}
// The scale: the smallest round number that is long enough to see, as one square of the grid.
export function scaleOf(perMile, unit) {
  const per = unit === "km" ? perMile / KM : perMile;
  for (let ten = 0.01; ; ten *= 10)
    for (const n of [1, 2, 5]) {
      const far = Number((n * ten).toPrecision(1));
      if (far * per >= 46)
        return {
          size: far * per,
          text:
            far.toLocaleString("en-US") +
            (unit === "km" ? " km" : far === 1 ? " mile" : " miles"),
        };
    }
}
// How far from their spot `n` stops stand around it: one ring as long as they are few, else a
// spiral like the seeds of a sunflower, where stop `i` has its own distance. `taken`: the
// start is in the middle.
const ring = (n) => n < 7,
  outTo = (n, i, taken, need) =>
    ring(n)
      ? Math.max(n > 1 ? need / 2 / Math.sin(Math.PI / n) : 0, taken && need)
      : need * 0.6 * Math.sqrt(i + (taken ? 1.5 : 0.5));
// Several stops at one spot stand around it in their order, and stops that come to lie on each
// other make room. Everybody stays as near to the true place as that allows.
function spread(marks, start, need, box) {
  for (const [spot, all] of bySpot(marks)) {
    const n = all.length,
      taken = !!start && spot === keyOf(start.home);
    if (n > 1 || taken)
      all.forEach((m, i) => {
        // The first on top; two stand side by side.
        const turn = ring(n)
            ? (i / n) * 2 * Math.PI - (n === 2 ? Math.PI : Math.PI / 2)
            : i * 2.399963,
          out = outTo(n, i, taken, need);
        m.x += Math.cos(turn) * out;
        m.y += Math.sin(turn) * out;
      });
  }
  const all = start ? [start, ...marks] : marks;
  for (let round = 0; round < 400; round++) {
    let moved = false;
    // Back towards the true place first, and in the end only apart.
    if (round < 200)
      for (const m of marks) {
        m.x += (m.x0 - m.x) * 0.04;
        m.y += (m.y0 - m.y) * 0.04;
      }
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const [a, b] = [all[i], all[j]],
          far = apart(a, b);
        if (far >= need - 0.01) continue;
        moved = true;
        // Two in the very same point part by their order, so that everybody sees the same.
        const turn = far ? Math.atan2(b.y - a.y, b.x - a.x) : i + j * 2.4,
          push = (need - far) / (a === start ? 1 : 2);
        b.x += Math.cos(turn) * push;
        b.y += Math.sin(turn) * push;
        if (a === start) continue;
        a.x -= Math.cos(turn) * push;
        a.y -= Math.sin(turn) * push;
      }
    for (const m of marks) {
      m.x = Math.min(box.right, Math.max(box.left, m.x));
      m.y = Math.min(box.bottom, Math.max(box.top, m.y));
    }
    if (!moved && round >= 200) break;
  }
}
// How many of the lines run through a box. Looked at every few points, which is enough for
// choosing where a label is easiest to read.
const crossed = (lines, box) =>
  lines.filter(([a, b]) => {
    const steps = Math.ceil(apart(a, b) / 4) || 1;
    for (let i = 0; i <= steps; i++) {
      const x = a.x + ((b.x - a.x) * i) / steps,
        y = a.y + ((b.y - a.y) * i) / steps;
      if (
        x > box.x - 3 &&
        x < box.x + box.w + 3 &&
        y > box.y - 3 &&
        y < box.y + box.h + 3
      )
        return true;
    }
    return false;
  }).length;
// The town of the addresses, written once over its stops, where it covers nothing: as near to
// their middle as there is room. A town without such a place is left out.
function townsOf(marks, { width, height, busy, taken, pieces, r, box }) {
  const towns = new Map();
  for (const m of marks) {
    const text = townIn(place(m.v.o)).toUpperCase();
    if (!text || text.length > 24) continue;
    if (!towns.has(text)) towns.set(text, []);
    towns.get(text).push(m);
  }
  const mid = (list, k) => list.reduce((n, m) => n + m[k], 0) / list.length,
    put = [];
  for (const [text, own] of [...towns].sort(
    (a, b) => b[1].length - a[1].length,
  )) {
    const w = text.length * 9 + 4,
      h = 13,
      at = { x: mid(own, "x"), y: mid(own, "y") },
      free = [];
    for (let y = 4; y + h < height - 26; y += 6)
      for (let x = 4; x + w < width - 4; x += 8) {
        const b = { x, y, w, h },
          far = Math.hypot(x + w / 2 - at.x, y + h / 2 - at.y);
        if (
          // Far from its stops it would name another place.
          far > Math.max(90, (box.right - box.left) / 3) ||
          busy.some(
            (m) =>
              Math.hypot(
                m.x - Math.min(x + w, Math.max(x, m.x)),
                m.y - Math.min(y + h, Math.max(y, m.y)),
              ) <
              r + 4,
          ) ||
          [...taken, ...put].some(
            (t) =>
              x < t.x + t.w + 6 &&
              t.x < x + w + 6 &&
              y < t.y + t.h + 4 &&
              t.y < y + h + 4,
          )
        )
          continue;
        free.push([crossed(pieces, b), far, b]);
      }
    free.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (free.length) put.push({ ...free[0][2], text });
  }
  return put.map(({ x, y, w, h, text }) => ({
    text,
    x: x + w / 2,
    y: y + h - 2,
    w,
    h,
  }));
}
// Whether there are two places at all: with fewer there is nothing to compare, and no drawing.
export function drawn(runs, start) {
  const known = runs
    .flatMap(({ run }) => run.stops.map((v) => v.at))
    .filter(Boolean);
  return (
    known.length > 0 &&
    new Set([...(start ? [start] : []), ...known].map(keyOf)).size > 1
  );
}
// The whole drawing for `runs` (dayRuns), `width` pixels wide, or null when fewer than two
// places are known: then there is nothing to compare. `start` is [latitude, longitude] or
// null. `lost` are the stops whose postal code nobody knows; they keep their number.
export function drawRoute({ runs, start, width, unit = "mi" }) {
  if (!drawn(runs, start)) return null;
  const stops = runs.flatMap(({ id, run }) =>
      run.stops.map((v, i) => ({ v, id, n: i + 1 })),
    ),
    known = stops.filter((m) => m.v.at),
    places = [...(start ? [start] : []), ...known.map((m) => m.v.at)];
  const r =
      known.length > 24 ? 11 : known.length > 12 || width < 330 ? 12.5 : 14.5,
    height = Math.round(Math.max(250, width * 0.794)),
    need = 2 * r + 3,
    box = {
      left: r + 9,
      right: width - r - 9,
      top: r + 9,
      // Below it is the scale.
      bottom: height - r - 34,
    },
    east = eastOf(places),
    lats = places.map((at) => at[0]),
    middle = (Math.min(...lats) + Math.max(...lats)) / 2,
    // Miles east and south, true at the middle of the drawing.
    flat = ([lat, lng]) => ({
      x: east(lng) * DEGREE * Math.cos((middle * Math.PI) / 180),
      y: -lat * DEGREE,
    }),
    all = places.map(flat),
    side = (k) => {
      const v = all.map((p) => p[k]);
      return [Math.min(...v), Math.max(...v)];
    },
    [x1, x2] = side("x"),
    [y1, y2] = side("y"),
    // Room at the edges for the stops that stand around a spot.
    most = Math.max(
      ...[...bySpot(known.map((m) => ({ home: m.v.at })))].map(([key, own]) =>
        outTo(
          own.length,
          own.length - 1,
          !!start && key === keyOf(start),
          need,
        ),
      ),
    ),
    room = (from, to) => to - from - 2 * Math.min(most, (to - from) * 0.25),
    // Places a few streets apart are not blown up to fill the whole drawing.
    perMile = Math.min(
      room(box.left, box.right) / Math.max(1, x2 - x1),
      room(box.top, box.bottom) / Math.max(1, y2 - y1),
    ),
    put = (at) => {
      const p = flat(at),
        x = (box.left + box.right) / 2 + (p.x - (x1 + x2) / 2) * perMile,
        y = (box.top + box.bottom) / 2 + (p.y - (y1 + y2) / 2) * perMile;
      return { x, y, x0: x, y0: y, home: at };
    },
    marks = known.map((m) => ({ ...m, ...put(m.v.at) })),
    from = start && put(start);
  spread(marks, from, need, box);
  // A line for each crew, from the start through its stops and back, as the miles in the run
  // sheet count it. Stops nobody has yet have no line, as nobody drives there.
  const crews = runs.some((v) => v.id),
    lines = runs
      .filter((v) => v.id || !crews)
      .map(({ id }) => {
        const way = marks.filter((m) => m.id === id),
          // The same line there and back is drawn once.
          back = way.length > 1 ? [from] : [];
        return {
          id,
          points: from && way.length ? [from, ...way, ...back] : way,
        };
      })
      .filter((v) => v.points.length > 1),
    pieces = lines.flatMap((v) =>
      v.points.slice(1).map((b, i) => [v.points[i], b]),
    );
  // Each place once, with the postal code that is all we know of it.
  const spots = [...bySpot(marks)].map(([key, own]) => ({
      x: own[0].x0,
      y: own[0].y0,
      own: start && key === keyOf(start) ? [from, ...own] : own,
      text:
        start && key === keyOf(start)
          ? "Start"
          : shared(own.map((m) => codeOf(m.v.o))),
    })),
    busy = from ? [from, ...marks] : marks,
    taken = [];
  if (from && !spots.some((v) => v.own.includes(from)))
    spots.unshift({ x: from.x, y: from.y, own: [from], text: "Start" });
  spots.sort((a, b) => b.own.includes(from) - a.own.includes(from));
  for (const v of spots) {
    v.size = Math.max(...v.own.map((m) => apart(v, m))) + r + 9;
    if (!v.text) continue;
    const w = v.text.length * 7 + 2,
      h = 12,
      xs = v.own.map((m) => m.x),
      ys = v.own.map((m) => m.y),
      [left, right] = [Math.min(...xs) - r, Math.max(...xs) + r],
      [top, bottom] = [Math.min(...ys) - r, Math.max(...ys) + r],
      [mx, my] = [(left + right) / 2, (top + bottom) / 2],
      free = [
        [mx - w / 2, bottom + 4],
        [mx - w / 2, top - 4 - h],
        [right + 5, my - h / 2],
        [left - 5 - w, my - h / 2],
      ]
        .map(([x, y]) => ({ x, y, w, h }))
        .filter(
          (b) =>
            b.x > 3 &&
            b.x + w < width - 3 &&
            b.y > 3 &&
            b.y + h < height - 26 &&
            !busy.some(
              (m) =>
                Math.hypot(
                  m.x - Math.min(b.x + w, Math.max(b.x, m.x)),
                  m.y - Math.min(b.y + h, Math.max(b.y, m.y)),
                ) <
                r + 2,
            ) &&
            !taken.some(
              (t) =>
                b.x < t.x + t.w + 4 &&
                t.x < b.x + w + 4 &&
                b.y < t.y + t.h + 2 &&
                t.y < b.y + h + 2,
            ),
        )
        .map((b) => [crossed(pieces, b), b])
        .sort((a, b) => a[0] - b[0]);
    // Rather no name than one that covers something.
    if (free.length) taken.push((v.label = free[0][1]));
  }
  return {
    width,
    height,
    r,
    start: from,
    marks,
    lines,
    spots,
    towns: townsOf(marks, {
      ...{ width, height, busy, taken, pieces, r },
      box,
    }),
    scale: scaleOf(perMile, unit),
    lost: stops.filter((m) => !m.v.at),
  };
}
