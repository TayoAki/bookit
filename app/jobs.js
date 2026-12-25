// What a crew reads about its day: one stop in a few words, how far the day is, and what stands
// in the way of a stop. The screens are in CrewJobs.jsx and CrewStop.jsx, the planning of a run
// in stops.js.
import { place } from "./areas.js";
import {
  clockText,
  comesBack,
  date,
  dayText,
  nowIn,
  stillLines,
  unitText,
} from "./lib.js";
import { aboutTime, byAbout, clock } from "./stops.js";
// The store's own day. A crew's phone may be set to another place, or be on its way there.
export const storeDay = (d, at) =>
  d.workspace?.zone ? nowIn(d.workspace.zone, at).slice(0, 10) : date();
// When to be there: a delivery has a latest time, and a collection an earliest one. "" is any
// time that day.
export const timeOf = (v) =>
  v.ready == null ? "" : v.leg === "out" ? byAbout(v.by) : clock(v.open);
// The line above a customer's name. A collection begins at its time, and a delivery that only
// begins then is late: so that one says "by".
export const stopLine = (v, first) => {
  const time = timeOf(v),
    said = time ? (v.leg === "out" ? "By " + time : time) : "Any time";
  return first
    ? "Next stop · " + said[0].toLowerCase() + said.slice(1)
    : said + " · Upcoming";
};
// "Next collection at 11:30 AM", below how many are done.
export function nextLine(stops) {
  const v = stops.find((v) => !v.done);
  if (!v) return stops.length > 1 ? "That was the last one." : "All done.";
  const time = timeOf(v);
  return (
    (stops.some((v) => v.done) ? "Next " : "First ") +
    (v.leg === "out" ? "delivery" : "collection") +
    (time ? (v.leg === "out" ? " by " : " at ") + time : ", any time")
  );
}
// Everything else about the time, for whoever wants to know why it is that one.
export function whenLines(v, our) {
  if (v.done) return [];
  if (v.overdue) return ["Was due back " + dayText(v.o.end)];
  if (v.leg === "out" && v.ready != null)
    return [
      "Ready by " + clock(v.ready),
      v.leave !== v.by &&
        (v.drive == null
          ? "leave by "
          : "about " + v.drive + " min drive, leave by ") + byAbout(v.leave),
    ].filter(Boolean);
  const next =
    v.by != null &&
    !(v.by <= v.open) &&
    "by " + byAbout(v.by) + " keeps the next stop on time";
  return v.ready == null
    ? next
      ? [next[0].toUpperCase() + next.slice(1)]
      : []
    : [`${our.Booking} ends ` + clock(v.ready), next].filter(Boolean);
}
// What goes into the van here, or what there is still to fetch.
export const loadOf = (v) =>
  v.leg === "out"
    ? v.o.lines
    : v.done
      ? v.o.lines.filter(comesBack)
      : stillLines(v.o);
// The unit of an amount where it says more than the item's name. Ten of a "White chair" that are
// priced by the chair are ten pieces, and ten feet of garland are not.
export const measure = (l) =>
  l.unit && !(l.name || "").toLowerCase().endsWith(l.unit.toLowerCase())
    ? l.unit
    : "";
// "10 White chairs", as it stands on a list to pack.
export function packed(l) {
  const unit = measure(l),
    name = l.name ?? "";
  return (
    l.qty +
    " " +
    (unit
      ? unitText(l.qty, unit) + " × " + name
      : l.unit
        ? name.slice(0, -l.unit.length) +
          unitText(l.qty, name.slice(-l.unit.length))
        : name)
  );
}
// "10 White chairs · 1 Table": the first few of them. The stop itself has them all.
export function loadLine(v, most = 4) {
  const all = loadOf(v);
  return (
    all
      .slice(0, all.length > most ? most - 1 : most)
      .map(packed)
      .join(" · ") +
    (all.length > most ? " · and " + (all.length - most + 1) + " more" : "")
  );
}
// Here they stand to collect what nobody marked as delivered. With the delivery on the same run
// that one simply comes first.
export const unmarked = (v, order, today) =>
  v.leg === "back" &&
  v.o.status === "Reserved" &&
  v.o.end <= today &&
  !order.includes("out" + v.o.id);
// The one thing to do at a stop: {text, title} of the button and of what it opens, or null when
// there is nothing left to do or it cannot be done yet.
export function jobOf(v, order, today) {
  const { o, leg, done } = v;
  if (done) return null;
  if (unmarked(v, order, today) || (leg === "out" && o.status === "Reserved"))
    return { text: "Mark delivered", title: "Mark delivered #" + o.id };
  if (leg === "back" && o.status === "Out")
    return { text: "Count and collect", title: "Count back in #" + o.id };
  return null;
}
// What a crew has to know before it drives there, the worst with `bad`. `order` are the keys of
// the run's stops, and `crews` the store's.
export function troubles(d, v, order, today, our) {
  const { o, leg, done } = v,
    list = [],
    say = (text, bad = true) => list.push({ text, bad }),
    crews = d.settings.crews || [],
    at = order.indexOf(v.key);
  if (!place(o)) say("No address on this order. Call the office.");
  if (done) return list;
  if (v.late > 0)
    say(
      `You would get here about ${aboutTime(v.late, Math.ceil)} late. Tell the office.`,
    );
  // The pieces this delivery uses come back earlier the same day.
  for (const { id, crew, done: here } of v.waits || []) {
    const where = order.indexOf("back" + id),
      name = crews.find((c) => c.id === crew)?.name;
    if (here) say(`Uses pieces that were collected from order #${id}.`, false);
    else if (where < 0)
      say(
        `Needs pieces from order #${id}, which ${name ? name + " collects that day." : "has no crew yet."}`,
      );
    else if (where < at)
      say(`Uses pieces collected from order #${id} first.`, false);
    else say(`Collect order #${id} before this one. It needs the same pieces.`);
  }
  if (leg === "out")
    for (const { id, have } of o.short || []) {
      const l = o.lines.find((l) => l.id === id);
      if (l)
        say(
          `Not enough for this stop: it needs ${packed(l)}, and ${have} is there.`,
        );
    }
  if (unmarked(v, order, today))
    say(
      "Nobody marked this as delivered. If it is there, mark it delivered now, then count it back in.",
    );
  if (
    leg === "out" &&
    d.workspace?.agreements &&
    o.agreement?.status !== "signed"
  )
    say(`${our.Booking} agreement not signed.`);
  if (o.status === "Requested")
    say("Not confirmed yet. Ask the office before you bring it.");
  return list;
}
// "9:02 AM delivered": when somebody marked it, in the store's time. On another day than the
// one on the screen the time alone would mislead.
export function doneLine(d, v, day) {
  const at = v.o.when?.[v.leg],
    [on, time] =
      at && d.workspace?.zone
        ? nowIn(d.workspace.zone, Date.parse(at)).split("T")
        : [],
    word = v.leg === "out" ? "delivered" : "collected";
  return on === day
    ? clockText(time) + " " + word
    : word[0].toUpperCase() + word.slice(1);
}

// ------------------------------------------------------------------ Counting back in
// How many of a line stand in the sum at the foot. Twenty feet of garland are one piece there:
// added to ten chairs they would make thirty of nothing.
const weigh = (l, n) => (measure(l) ? Math.sign(n) : n);
// Of `rows`, {id, qty, still}: how many are not here, and how many of those are still out. The
// rest of them is missing or broken once somebody said so (`said`).
export function countSum(lines, rows) {
  const sum = { all: 0, back: 0, still: 0, gone: 0, open: 0 };
  for (const l of lines) {
    const r = rows.find((r) => r.id === l.id) || { qty: 0, still: 0 },
      all = weigh(l, l.qty),
      away = weigh(l, r.qty),
      still = r.qty === r.still ? away : measure(l) ? 0 : r.still;
    sum.all += all;
    sum.back += all - away;
    if (r.said || !r.qty) {
      sum.still += still;
      sum.gone += away - still;
    } else sum.open += away;
  }
  return sum;
}
// "2 missing · Needs office review", below "9 of 11 returned".
export function countLine({ still, gone, open }, crew) {
  return (
    [
      gone && gone + " missing",
      still && still + " still out",
      open
        ? "Say what happened to " + (open === 1 ? "it" : open)
        : gone && crew && "Needs office review",
    ]
      .filter(Boolean)
      .join(" · ") || "All came back"
  );
}
