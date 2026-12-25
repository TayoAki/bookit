// The days of a store's calendar on a phone (Dates.jsx): which of them can be chosen, why the
// others cannot, and the few a visitor most likely means. The rules are those of the date
// fields and of the server (restriction in lib.js, the limits in limit.js). `c` holds them:
// {s, now, r, problem}: the settings, the store's date and time, the rental as it is so far
// with its times, and what is wrong with one, or "".
import { billDays, closedOn, date, dayText } from "./lib.js";
import { clockText } from "./lib.js";
import { firstDates } from "./cart.js";
import { daysText } from "./shop.js";

// The first day a store may take at all. Open or not is another question.
const firstDay = ({ s, now }) => {
  const [today, time = ""] = now.split("T");
  return date(
    Math.max(s.lead || 0, s.closes && time >= s.closes ? 1 : 0),
    today,
  );
};
// The shortest rental that starts on that day, {start, end, …}, or {why}. A day nobody is
// there to take it back on is passed over: a rental by the day from Saturday ends on Monday
// where Sunday is closed.
export function rentalFrom(day, c) {
  const { s, now, r, problem } = c,
    least = Math.max(0, (s.minimum || 1) - (r.timed ? 1 : 0));
  // Of today there may be less left than their times ask for.
  if (r.timed && day === now.slice(0, 10)) {
    const rest = firstDates(s, now, true);
    if (rest.start === day) {
      const late = { ...r, ...rest };
      if (!problem(late)) return late;
    }
  }
  let why = "";
  for (let n = least; n < least + 15; n++) {
    const next = { ...r, start: day, end: date(n, day) },
      wrong = problem(next);
    if (!wrong) return next;
    // What is said first is about the day itself, the rest about when it ends.
    why ||= wrong;
    if (day < firstDay(c) || closedOn(s, day)) break;
  }
  return { why };
}
// The rental from the day it starts on to another one, or {why}.
export function rentalTo(day, c) {
  const next = { ...c.r, end: day },
    why = day < c.r.start ? "Choose valid dates." : c.problem(next);
  return why ? { why } : next;
}

const weekday = (day) => new Date(day + "T12:00:00Z").getUTCDay(),
  // "Saturday"
  named = (day) =>
    new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
      weekday: "long",
      timeZone: "UTC",
    });
// What most people come for, as buttons above the calendar: the first day there is, the next
// Saturdays and the next whole weekend, each only when the store takes it.
// [{title: "Saturday", note: "Jan 2", r}].
export function quickDays(c) {
  const today = c.now.slice(0, 10),
    found = [],
    add = (r) =>
      !r.why &&
      !found.some((v) => v.start === r.start && v.end === r.end) &&
      found.push(r),
    ahead = (n) => date(n, today);
  for (let n = 0; n < 60 && !found.length; n++) add(rentalFrom(ahead(n), c));
  const saturday = (6 - weekday(today) + 7) % 7;
  for (
    let n = saturday, had = found.length;
    n < 60 && found.length < had + 2;
    n += 7
  )
    add(rentalFrom(ahead(n), c));
  for (
    let n = saturday, had = found.length;
    n < 60 && found.length === had;
    n += 7
  )
    add(rentalTo(ahead(n + 1), { ...c, r: { ...c.r, start: ahead(n) } }));
  return found
    .sort((a, b) => (a.start + a.end).localeCompare(b.start + b.end))
    .slice(0, 4)
    .map((r) => ({
      title:
        r.start === r.end || !r.timed
          ? r.start === today
            ? "Today"
            : r.start === ahead(1)
              ? "Tomorrow"
              : named(r.start)
          : named(r.start).slice(0, 3) + " to " + named(r.end).slice(0, 3),
      note: daysText(r.timed ? r : { start: r.start, end: r.start }),
      r,
    }));
}
// "Jan 2" and "10 AM" stay on one line.
export const together = (text) =>
  text
    .replace(/([A-Z][a-z]{2}) (\d)/g, "$1\u00a0$2")
    .replace(/ ([AP]M\b)/g, "\u00a0$1");
// What the dates come to: "1 day: pickup Sat, Jan 2, 10 AM, back 4 PM", or for what the store
// brings "2 days: Sat, Jan 2, 10 AM to Sun, Jan 3, 4 PM".
export function meaning(r) {
  const n = billDays(r),
    time = (v) => clockText(v).replace(":00", ""),
    at = (day, v) => dayText(day) + (r.timed ? ", " + time(v) : ""),
    same = r.start === r.end;
  return together(
    n +
      (n === 1 ? " day: " : " days: ") +
      (r.delivery ? "" : "pickup ") +
      at(r.start, r.fromTime) +
      (r.delivery ? " to " : ", back ") +
      (same ? time(r.toTime) : at(r.end, r.toTime)),
  );
}
// The weeks of a month as rows of seven days, with "" for those of the months around it.
// `from` is the day a week starts with, 0 for Sunday.
export function weeksOf(month, from = 0) {
  const first = month + "-01",
    lead = (weekday(first) - from + 7) % 7,
    all = Array.from({ length: lead }, () => "");
  for (let day = first; day.startsWith(month); day = date(1, day))
    all.push(day);
  while (all.length % 7) all.push("");
  return Array.from({ length: all.length / 7 }, (_, i) =>
    all.slice(i * 7, i * 7 + 7),
  );
}
// How many months one day is after another.
export const monthsTo = (day, from) => {
  const [y, m] = day.split("-").map(Number),
    [year, month] = from.split("-").map(Number);
  return (y - year) * 12 + m - month;
};
// The month `n` after this one, as "2027-01".
export const monthOn = (n, day) => {
  const [y, m] = day.split("-").map(Number),
    all = y * 12 + m - 1 + n;
  return Math.floor(all / 12) + "-" + String((all % 12) + 1).padStart(2, 0);
};
