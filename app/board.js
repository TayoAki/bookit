// What stands on the dispatch board of the office (Dispatch.jsx): the runs of a day, and for
// each stop its line, its pill, when to be there and what needs a look. No browser here, so
// that board-test.mjs can check it.
import { place } from "./areas.js";
import { comesBack, date, isLate, lineText, stillLines } from "./lib.js";
import { dayText } from "./limit.js";
import { shortLine } from "./ops.js";
import { fulfillment } from "./states.js";
import {
  aboutTime,
  byAbout,
  clock24,
  crewsOf,
  dayStops,
  planRun,
} from "./stops.js";
import { words } from "./words.js";
const line = (...parts) => parts.filter(Boolean).join(" · ");
// The hour an order goes by, for whoever reads the board from top to bottom.
export const hourOf = (v) =>
  v.o.timed && !v.overdue ? v.o[v.leg === "out" ? "fromTime" : "toTime"] : "";
// The day for the board: one run for each crew with stops, in its order, and what nobody has
// yet. A store without crews has one run, `id` null, and nothing is without a crew there.
// `orders` are the orders that staff are changing now, by crew.
export function boardOf(d, day) {
  const crews = crewsOf(d.settings),
    list = dayStops(d, day),
    of = (id) => list.filter((v) => v.crew === id),
    runs = (crews.length ? crews : [{ id: null, name: "" }])
      .map(({ id, name }) => ({ id, name, list: of(id) }))
      .filter((r) => r.list.length)
      .map((r) => ({ ...r, run: planRun(d, r.list) })),
    free = crews.length ? of(null) : [],
    count = (leg) => list.filter((v) => v.leg === leg).length;
  return {
    list,
    runs,
    // In the order of their hours: a run is only planned for somebody.
    free: free.length
      ? { id: null, name: "No crew yet", list: free, run: planRun(d, free) }
      : null,
    out: count("out"),
    back: count("back"),
    next: nextOf(runs, day === d.today),
  };
}
// The one stop that comes next on the day: of the first ones the crews still have to do, the
// earliest. Only today, as nobody is on the way on another day.
function nextOf(runs, today) {
  if (!today) return "";
  const first = runs
    .map((r) =>
      r.run.stops.find(
        (v) => !v.done && v.o.status === (v.leg === "out" ? "Reserved" : "Out"),
      ),
    )
    .filter(Boolean)
    .sort((a, b) => (hourOf(a) || "99").localeCompare(hourOf(b) || "99"))[0];
  return first?.key || "";
}
// The run as the list `keys` has it, while somebody changes the order.
export const inOrder = (d, r, keys) =>
  keys ? { ...r, run: planRun(d, r.list, keys) } : r;
// "Friday, December 25 · 7 assigned stops · 1 unassigned · 2 crews · Store-local times".
export function dayLine(d, day, { list, runs, free }) {
  const crews = crewsOf(d.settings).length > 0,
    given = list.length - (free?.list.length || 0),
    n = (v, word) => v + " " + word + (v === 1 ? "" : "s");
  return line(
    new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }),
    !list.length
      ? "No stops"
      : crews
        ? given > 0 && n(given, "assigned stop")
        : n(given, "stop"),
    free && free.list.length + " unassigned",
    crews && runs.length > 0 && n(runs.length, "crew"),
    "Store-local times",
  );
}
const load = ({ o, leg, done }) =>
  leg === "out" || done
    ? o.lines.filter((l) => leg === "out" || comesBack(l))
    : stillLines(o);
// Everything to bring or to collect.
export const loadText = (v) => load(v).map(lineText).join(", ");
// The same in few words for the row: up to two items by name, more of them as a number.
export function fewWords(d, v) {
  const list = load(v),
    text = list.map(lineText).join(", ");
  return list.length < 2 || (list.length === 2 && text.length < 44)
    ? text
    : words(d.settings).count(list.length, "thing");
}
// "Deliver · 1 × Castle · arrive by 08:15": when to be there only where setting up takes time
// before the hour that stands in front.
export function subLine(d, v) {
  const { leg, ready, by, done } = v;
  return line(
    v.kind,
    fewWords(d, v),
    leg === "out" &&
      !done &&
      ready != null &&
      by <= ready - 5 &&
      "arrive by " + byAbout(by, clock24),
  );
}
// {text, kind} of the pill. What an order lacks comes before what a crew does next.
export function stopPill(d, v, next, at) {
  const { o, leg, done } = v,
    state = fulfillment(d, o, at);
  if (done) return { text: "Done", kind: "good" };
  if (["bad", "warn"].includes(state.kind) && o.status !== "Out")
    return { text: state.text, kind: state.kind };
  if (v.overdue || isLate(o, d.now))
    return { text: "Late return", kind: "bad" };
  if (v.key === next) return { text: "Next", kind: "warn" };
  return leg === "out"
    ? { text: state.text, kind: state.kind }
    : { text: "Upcoming", kind: "quiet" };
}
// When to be there and when to leave for it.
export function timing(d, v) {
  const our = words(d.settings),
    { leg, ready, by, leave, drive } = v,
    at = (m) => byAbout(m, clock24);
  if (v.done) return "";
  if (v.overdue) return "Was due back " + dayText(v.o.end);
  if (ready == null)
    return by == null ? "" : "By " + at(by) + " keeps the next stop on time";
  return leg === "out"
    ? line(
        "Arrive by " + at(by),
        "ready by " + clock24(ready),
        leave !== by &&
          (drive == null ? "" : "about " + drive + " min drive, ") +
            "leave by " +
            at(leave),
      )
    : line(
        `${our.Booking} ends ` + clock24(ready),
        by > v.open && "by " + at(by) + " keeps the next stop on time",
      );
}
// The pieces a delivery uses come back earlier the same day: from which order, and whether
// that happens in time and by the same crew. `order` is the run's, as keys.
function waits(d, v, order) {
  return v.waits.map(({ id, crew, done }) => {
    const where = order.indexOf("back" + id),
      name = crewsOf(d.settings).find((c) => c.id === crew)?.name;
    if (done)
      return {
        text: "Uses pieces that were collected from order #" + id + ".",
      };
    if (where >= 0 && where < order.indexOf(v.key))
      return { text: "Uses pieces collected from order #" + id + " first." };
    return {
      bad: true,
      text:
        where >= 0
          ? "Collect order #" +
            id +
            " before this one. It needs the same pieces."
          : "Needs pieces from order #" +
            id +
            ", which " +
            (name ? name + " collects that day." : "has no crew yet."),
    };
  });
}
// Nobody marked the delivery, and here a crew stands to collect it.
export const unmarked = (d, v, order) =>
  v.leg === "back" &&
  v.o.status === "Reserved" &&
  v.o.end <= (d.today || date()) &&
  !order.includes("out" + v.o.id);
// What there is to know of a stop: `now` stands on the board without opening it, as the day
// does not work out like this; `more` and `due` are read with the rest of the stop, and
// `deposit` says that it was not taken yet. `short` is what shortages() says.
export function remarks(d, v, order, short) {
  const our = words(d.settings),
    { o, leg, done } = v,
    now = [],
    more = [];
  if (!place(o)) now.push("No address on this order.");
  if (!done) {
    for (const w of waits(d, v, order)) (w.bad ? now : more).push(w.text);
    if (leg === "out")
      for (const s of short)
        if (s.o.id === o.id)
          now.push("Not enough for this stop. " + shortLine(s));
  }
  if (unmarked(d, v, order))
    now.push(
      "Nobody marked this as delivered. If it is there, mark it delivered now, then count it back in.",
    );
  if (v.late > 0 && !done)
    now.push(
      `The crew would get here about ${aboutTime(v.late, Math.ceil)} late. Change the order, agree another time, or send another crew.`,
    );
  if (o.status === "Requested")
    now.push("Not confirmed yet. Open the order to reserve it.");
  return {
    now,
    more,
    due:
      leg === "out" &&
      d.workspace?.agreements &&
      o.agreement?.status !== "signed"
        ? [`${our.Booking} agreement not signed.`]
        : [],
    deposit: leg === "out" && !done && o.deposit > 0 && !o.held,
  };
}
