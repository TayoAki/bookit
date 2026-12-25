// The day's deliveries and collections: who does which, in what order, and by when. Shared
// by the browser and the server. The server adds where each order is and which collections
// it waits for (d.route, from routeFacts in server/places.mjs); the rest is worked out here.
import { place } from "./areas.js";
import {
  active,
  clockText,
  comesBack,
  date,
  inStock,
  isLate,
  returnable,
  stillQty,
} from "./lib.js";
const at = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
// A copy of a list with `n` entries at `i` replaced.
const put = (list, i, n, ...items) => [
  ...list.slice(0, i),
  ...items,
  ...list.slice(i + n),
];
// Roads are longer than a straight line by about this much (README, "Delivery").
export const ROAD = 1.35;
export function roadMiles(a, b) {
  const rad = Math.PI / 180,
    h =
      Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 +
      Math.cos(a[0] * rad) *
        Math.cos(b[0] * rad) *
        Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h)) * ROAD;
}
// A van's minutes for that distance: 8 to load up and park, then 40 miles an hour.
export const driveMinutes = (miles) => Math.round(8 + 1.5 * miles);
export const crewsOf = (s) => s.crews || [];
// The crew that does a leg of an order ("out" or "back"): the one chosen for it, else the
// one that gets every new job, else nobody. A crew that was removed counts as not chosen.
export const crewOf = (s, o, leg) =>
  crewsOf(s).find((c) => c.id === o.crew?.[leg])?.id ??
  crewsOf(s).find((c) => c.first)?.id ??
  null;
export const legs = [
  ["out", "start", "Deliver"],
  ["back", "end", "Collect"],
];
// Whether a leg of this order can be given to a crew, and whether it is a stop: nobody
// collects from a request that is not confirmed yet.
export const canGive = (o, leg) =>
  !!o.delivery &&
  ["Requested", "Reserved", "Out", "Returned"].includes(o.status) &&
  (leg === "out" || returnable(o));
export const hasLeg = (o, leg) =>
  canGive(o, leg) && (leg === "out" || o.status !== "Requested");
// Whether a leg is a stop on `day`. What should have been collected before today and is
// still out is on today's run too, until it is counted back in. `today` is the store's.
export const onDay = (o, leg, day, today = date()) =>
  o[leg === "out" ? "start" : "end"] === day ||
  (leg === "back" && day === today && isLate(o, today));
// For each order that goes out on a day: the orders whose collection has to come first,
// because it uses the same pieces. One that ends after this one starts cannot help it: then
// it is short of stock (shortages in ops.js). All of a day at once: the server asks for every
// day that has a delivery, while other people wait to save.
export function waitsOn(d, day) {
  const items = new Map(),
    after = new Map(),
    comes = (x) => onDay(x, "back", day, d.today),
    // Late already, so it can be fetched first thing.
    when = (x, key) =>
      x.timed && !(key === "toTime" && x.end < day) ? x[key] : "",
    inTime = (from, o) =>
      !when(o, "fromTime") || when(from, "toTime") <= when(o, "fromTime"),
    // Collected already today or not, the plan for the day stays the same.
    counts = (x) => active(x) || (x.status === "Returned" && x.end === day);
  for (const o of d.orders) {
    if (o.start > day || (o.end < day && !comes(o)) || !counts(o)) continue;
    for (const l of o.lines.filter(comesBack)) {
      const { id } = l,
        qty = stillQty(l);
      if (!items.has(id)) items.set(id, { away: 0, back: [], out: [] });
      const item = items.get(id);
      if (o.start < day) item.away += qty;
      if (comes(o)) item.back.push([o, qty]);
      if (o.start === day) item.out.push([o, qty]);
    }
  }
  for (const [id, { away, back, out }] of items) {
    const p = back.length && out.length && d.products.find((p) => p.id === id);
    if (!p) continue;
    back.sort(([a], [b]) => when(a, "toTime").localeCompare(when(b, "toTime")));
    out.sort(
      ([a], [b]) =>
        when(a, "fromTime").localeCompare(when(b, "fromTime")) || a.id - b.id,
    );
    // What there is to give out: what lies in the store, then each collection as it comes in.
    const pool = [[null, Math.max(0, inStock(p, day + "T23:59") - away)]];
    for (const [o, qty] of out) {
      let need = qty;
      for (let i = 0; need > 0; i++) {
        if (i === pool.length) {
          // Its own pieces come back only after it has had them.
          const next = back.findIndex(
            ([from]) => from !== o && inTime(from, o),
          );
          if (next < 0) break;
          pool.push(...back.splice(next, 1));
        }
        const [from, n] = pool[i];
        if (from && !inTime(from, o)) continue;
        const used = Math.min(need, n);
        pool[i][1] -= used;
        need -= used;
        if (used && from?.delivery)
          after.set(o.id, (after.get(o.id) || new Set()).add(from.id));
      }
    }
  }
  return after;
}
export const waitsFor = (d, o) => [...(waitsOn(d, o.start).get(o.id) || [])];
// Every stop of a day. `due` is the latest the crew can arrive, `open` the earliest, and
// `work` how long they stay, in minutes.
export function dayStops(d, day) {
  const s = d.settings,
    store = s.times || {},
    least = s.start?.stop ?? 15,
    list = [];
  for (const o of d.orders)
    for (const [leg, , kind] of legs) {
      if (!onDay(o, leg, day, d.today) || !hasLeg(o, leg)) continue;
      const late = leg === "back" && o.end < day,
        setup = Math.max(
          0,
          ...o.lines.map((l) => {
            const p = d.products.find((p) => p.id === l.id);
            // Something made for the customer takes time to put up, like a rental.
            return p?.service && !p.keep ? 0 : (p?.times || store).setup || 0;
          }),
        ),
        // A late one can be collected as soon as the crew gets there.
        ready =
          o.timed && !late ? at(leg === "out" ? o.fromTime : o.toTime) : null,
        fact = d.route?.[o.id] || {},
        turn = o.turn?.[leg],
        crew = crewOf(s, o, leg);
      list.push({
        key: leg + o.id,
        o,
        leg,
        kind,
        crew,
        overdue: late,
        done: (leg === "out" ? ["Out", "Returned"] : ["Returned"]).includes(
          o.status,
        ),
        ready,
        at: fact.at || null,
        due: leg === "out" && ready != null ? ready - setup : null,
        open: leg === "back" ? ready : null,
        // A setup of a day or more is not a day at the customer's.
        work: Math.min(
          480,
          Math.max(least, leg === "out" ? setup : Math.round(setup / 2)),
        ),
        // The collections that free its pieces, by order and crew.
        waits: leg === "out" ? fact.after || [] : [],
        after:
          leg === "out"
            ? (fact.after || []).map((w) => "back" + w.id)
            : o.start === o.end
              ? ["out" + o.id]
              : [],
        turn: turn?.day === day && turn.crew === crew ? turn.n : null,
      });
    }
  return list.sort(
    (a, b) =>
      (a.due ?? a.open ?? 9999) - (b.due ?? b.open ?? 9999) || a.o.id - b.o.id,
  );
}
// What the drive from one place to another counts for. A place without a known postal code
// counts as the store's own travel time.
const hop = (a, b, flat) => (a && b ? driveMinutes(roadMiles(a, b)) : flat);
function goer(d, list) {
  let steps = 0;
  const from = d.route?.start || null,
    flat = d.settings.times?.travel || 0,
    leave = at(d.settings.start?.leave || "08:00"),
    between = new Map(),
    // Without a second stop the drive is from or to where the crew starts.
    drive = (a, b) => {
      const key = (a?.key || "") + ">" + (b?.key || "");
      if (!between.has(key))
        between.set(key, hop(a ? a.at : from, b ? b.at : from, flat));
      return between.get(key);
    },
    here = new Set(list.map((v) => v.key)),
    after = new Map(
      list.map((v) => [v.key, v.after.filter((k) => here.has(k))]),
    ),
    early = (v, seen) => (after.get(v.key).every((k) => seen.has(k)) ? 0 : 1e7);
  // The latest the crew can be at each stop, last one first, and when to set out.
  const latest = (seq) => {
    const by = [];
    let next = null;
    for (let i = seq.length - 1; i >= 0; i--) {
      const v = seq[i],
        left = next == null ? Infinity : next - drive(v, seq[i + 1]) - v.work;
      next = by[i] = Math.min(v.due ?? Infinity, left);
    }
    return { by, start: seq.length ? by[0] - drive(null, seq[0]) : Infinity };
  };
  // Goes through a run from the time it has to start: how late each stop is, and what the
  // day costs. Late minutes weigh most, then setting out before the crew's usual time, then
  // driving, then waiting for a rental to end. The drive home counts for less, so that stops
  // along the way are done on the way out.
  const walk = (seq) => {
    steps += seq.length;
    const start = Math.min(leave, latest(seq).start),
      seen = new Set(),
      late = [];
    let t = start,
      last = null,
      cost = 3 * (leave - start);
    for (const v of seq) {
      const way = drive(last, v),
        begin = Math.max(t + way, v.open ?? -Infinity);
      late.push(Math.max(0, begin - (v.due ?? Infinity)));
      cost += way * 2 + (begin - t - way) + late.at(-1) * 1000 + early(v, seen);
      seen.add(v.key);
      t = begin + v.work;
      last = v;
    }
    return { late, cost: cost + (last ? drive(last, null) : 0) };
  };
  return {
    drive,
    early,
    latest,
    walk,
    cost: (seq) => walk(seq).cost,
    // Looking for a better order ends after this much work, so that a phone does not hang on
    // a very long day. Counted in stops, not in time: everybody has to get the same order.
    budget: (most) => {
      const from = steps;
      return () => steps - from > most;
    },
  };
}
// Tries every order when there are few stops; otherwise starts from a sensible one and
// moves stretches of stops and turns them round for as long as that helps.
function best(go, list) {
  const improve = (seq) => {
    const enough = go.budget(900000);
    let c = go.cost(seq);
    for (let better = true; better && !enough();) {
      better = false;
      const attempt = (next) => {
        if (enough()) return;
        const cost = go.cost(next);
        if (cost < c - 1e-9) [seq, c, better] = [next, cost, true];
      };
      for (let i = 0; i < seq.length && !enough(); i++)
        for (let j = 0; j < seq.length; j++)
          for (const n of seq.length > 15 ? [1] : [1, 2, 3]) {
            if (i === j || i + n > seq.length || (j > i && j < i + n)) continue;
            const part = seq.slice(i, i + n),
              rest = put(seq, i, n),
              to = j > i ? j - n + 1 : j;
            attempt(put(rest, to, 0, ...part));
            if (n > 1) attempt(put(rest, to, 0, ...part.reverse()));
          }
      for (let i = 0; i < seq.length - 1 && !enough(); i++)
        for (let j = i + 2; j <= seq.length; j++)
          attempt(put(seq, i, j - i, ...seq.slice(i, j).reverse()));
    }
    return [c, seq];
  };
  let [cost, seq] = [
    improve(list),
    improve(list.reduce((seq, v) => insert(go, seq, v)[1], [])),
  ].reduce((a, b) => (b[0] < a[0] - 1e-9 ? b : a));
  if (list.length > 7) return seq;
  // The driving alone already costs this much, so a dear start need not be finished.
  const search = (here, least, rest, seen) => {
    if (least >= cost - 1e-9) return;
    if (!rest.length) {
      const c = go.cost(here);
      if (c < cost - 1e-9) [cost, seq] = [c, here];
      return;
    }
    for (const v of rest)
      search(
        [...here, v],
        least + go.drive(here.at(-1), v) * 2 + go.early(v, seen),
        rest.filter((x) => x !== v),
        new Set(seen).add(v.key),
      );
  };
  search([], 0, list, new Set());
  return seq;
}
// Where a stop fits best in a run that is already in order.
function insert(go, seq, v) {
  let found = [Infinity];
  for (let i = 0; i <= seq.length; i++) {
    const next = put(seq, i, 0, v),
      c = go.cost(next);
    if (c < found[0]) found = [c, next];
  }
  return found;
}
// Minutes a crew drives and works, without waiting for a time to come.
const busyFor = (go, seq) =>
  seq.reduce((n, v, i) => n + go.drive(seq[i - 1], v) + v.work, 0) +
  (seq.length ? go.drive(seq.at(-1)) : 0);
// What is done lies behind the crew, whatever the plan was, so it stands before what is left.
const doneFirst = (seq) => [
  ...seq.filter((v) => v.done),
  ...seq.filter((v) => !v.done),
];
// One crew's run: its stops in order, each with the latest arrival (`by`), when to leave
// for it, the drive before it and how late the crew would be; and for the day when to set
// out, the miles and the minutes of driving and work. `order` is an order chosen by hand.
export function planRun(d, list, order) {
  const go = goer(d, list),
    turn = (v) => (order ? order.indexOf(v.key) : (v.turn ?? -1)),
    mine = list.filter((v) => turn(v) >= 0).sort((a, b) => turn(a) - turn(b)),
    seq = mine.length
      ? list
          .filter((v) => turn(v) < 0)
          .reduce((seq, v) => insert(go, seq, v)[1], mine)
      : // Without a single known place there is no distance to go by: the stops stay in
        // the order of their times.
        list.some((v) => v.at)
        ? doneFirst(best(go, list))
        : doneFirst(list),
    { by, start } = go.latest(seq),
    { late } = go.walk(seq),
    base = { at: d.route?.start || null },
    far = (a, b) => (a.at && b.at ? roadMiles(a.at, b.at) : 0);
  return {
    stops: seq.map((v, i) => {
      const due = Number.isFinite(by[i]) ? by[i] : null,
        drive = go.drive(seq[i - 1], v);
      return {
        ...v,
        by: due,
        leave: due == null ? null : due - drive,
        drive: (seq[i - 1] || base).at && v.at ? drive : null,
        late: late[i],
      };
    }),
    start: Number.isFinite(start) ? start : null,
    miles: seq.reduce(
      (n, v, i) => n + far(seq[i - 1] || base, v),
      seq.length ? far(seq.at(-1), base) : 0,
    ),
    busy: busyFor(go, seq),
    lost: list.filter((v) => !v.at).length,
    byHand: mine.length > 0,
  };
}
// Who takes what: every stop goes where it costs least, then stops move and swap between
// crews while that makes the day better. `fixed` stops stay with the crew they have.
export function splitDay(d, list, crews) {
  const go = goer(d, list),
    kept = (seq, cost = go.cost(seq)) => ({
      cost,
      seq,
      busy: busyFor(go, seq),
    }),
    adding = (seq, v) => {
      const [cost, next] = insert(go, seq, v);
      return kept(next, cost);
    },
    without = (seq, v) => kept(seq.filter((x) => x !== v));
  const runs = new Map(crews.map((id) => [id, { cost: 0, seq: [], busy: 0 }])),
    holder = new Map();
  const total = () => {
    const all = [...runs.values()];
    // A delivery that waits for pieces another crew collects.
    let apart = 0;
    for (const v of list)
      for (const k of v.after)
        if (
          holder.has(k) &&
          holder.has(v.key) &&
          holder.get(k) !== holder.get(v.key)
        )
          apart++;
    return (
      all.reduce((n, r) => n + r.cost, 0) +
      4 * Math.max(...all.map((r) => r.busy)) +
      apart * 60000
    );
  };
  const give = (v, id) => {
    const from = holder.get(v.key);
    if (from === id) return;
    if (from) runs.set(from, without(runs.get(from).seq, v));
    runs.set(id, adding(runs.get(id).seq, v));
    holder.set(v.key, id);
  };
  const free = [];
  for (const v of list)
    if (v.fixed && runs.has(v.crew)) give(v, v.crew);
    else if (!v.fixed) free.push(v);
  for (const v of free) {
    let found = [Infinity];
    for (const id of crews) {
      const keep = runs.get(id);
      give(v, id);
      const c = total();
      if (c < found[0]) found = [c, id];
      runs.set(id, keep);
      holder.delete(v.key);
    }
    give(v, found[1]);
  }
  const enough = go.budget(900000);
  let now = total();
  for (let round = 0, better = true; better && round < 20; round++) {
    better = false;
    const attempt = (moves) => {
      if (enough()) return;
      const before = [new Map(runs), new Map(holder)];
      for (const [v, id] of moves) give(v, id);
      const c = total();
      if (c < now - 1e-9) return ((now = c), (better = true));
      runs.clear();
      for (const [k, v] of before[0]) runs.set(k, v);
      holder.clear();
      for (const [k, v] of before[1]) holder.set(k, v);
    };
    for (const v of free)
      for (const id of crews) if (holder.get(v.key) !== id) attempt([[v, id]]);
    for (const a of free)
      for (const b of free)
        if (a.key < b.key && holder.get(a.key) !== holder.get(b.key))
          attempt([
            [a, holder.get(b.key)],
            [b, holder.get(a.key)],
          ]);
  }
  return Object.fromEntries(free.map((v) => [v.key, holder.get(v.key)]));
}
// ---- For the run sheet: the same words on a phone, in the split and on paper.
// "8:30 AM" from minutes of the day; a time before midnight belongs to the day before, or
// to an earlier one when an item takes days to set up.
export function clock(m, write = clockText) {
  const n = ((m % 1440) + 1440) % 1440,
    two = (v) => String(v).padStart(2, 0);
  return (
    write(two(Math.floor(n / 60)) + ":" + two(n % 60)) +
    (m < -1440
      ? " " + Math.ceil(-m / 1440) + " days before"
      : m < 0
        ? " the day before"
        : m >= 1440
          ? " the next day"
          : "")
  );
}
// The office's board writes "08:30", as its lists of times line up that way.
export const clock24 = (m) => clock(m, String);
// When to arrive or leave at the latest, a little early rather than to the minute: the
// drive before it is an estimate.
export const byAbout = (m, say = clock) => say(Math.floor(m / 5) * 5);
// "5 h 40 min" or "25 minutes": estimates, so in steps of five.
export function aboutTime(m, round = Math.round) {
  const n = round(m / 5) * 5,
    h = Math.floor(n / 60);
  return h
    ? h + " h" + (n % 60 ? " " + (n % 60) + " min" : "")
    : n + " minutes";
}
// A crew's day in one line. Miles only when every drive is known.
export function runLine(d, run, say) {
  const { stops } = run,
    count = (leg) => stops.filter((v) => v.leg === leg).length,
    done = stops.filter((v) => v.done).length;
  return [
    count("out") && count("out") + " to deliver",
    count("back") && count("back") + " to collect",
    done && done + " done",
    effort(d, run, say),
  ]
    .filter(Boolean)
    .join(" · ");
}
// How far a crew drives, how long that takes with the work and when it sets out.
export function effort(d, { stops, lost, miles, busy, start }, say) {
  const km = d.workspace?.postal?.unit === "km";
  return [
    d.route?.start &&
      !lost &&
      "about " +
        Math.round(miles * (km ? 1.609344 : 1)) +
        (km ? " km" : " miles"),
    // Without any place or travel time there is nothing to add the work to.
    (lost < stops.length || d.settings.times?.travel > 0) &&
      "about " + aboutTime(busy) + " with the work",
    start != null &&
      !stops.some((v) => v.done) &&
      "leave by " + byAbout(start, say),
  ]
    .filter(Boolean)
    .join(" · ");
}
const maps = "https://www.google.com/maps/";
export const mapsPlace = (text) =>
  maps + "search/?" + new URLSearchParams({ api: 1, query: text });
// The stops still to do as a route in Google Maps, which takes one as a plain link of up to
// 2,048 characters. `most` is how many places it may have. A place right after itself is one
// stop, but the crew may come back to it later in the day. Without an origin Maps starts
// from where the phone is.
export function mapsRoute(stops, origin, most) {
  const all = stops
    .filter((v) => !v.done && place(v.o))
    .map((v) => place(v.o))
    .filter((p, i, list) => p !== list[i - 1]);
  let points = all.slice(0, most),
    url = "";
  while (points.length) {
    url =
      maps +
      "dir/?" +
      new URLSearchParams({
        api: 1,
        ...(origin ? { origin } : {}),
        destination: points.at(-1),
        ...(points.length > 1
          ? { waypoints: points.slice(0, -1).join("|") }
          : {}),
        travelmode: "driving",
      });
    if (url.length < 2048) break;
    points = points.slice(0, -1);
  }
  return { url, count: points.length, all: all.length };
}
