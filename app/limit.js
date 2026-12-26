// How many jobs a store takes. settings.limit is null (no limit) or {counts, back, day, slot,
// minutes, dates}: at most `day` jobs a day and `slot` that start within any `minutes`, where
// a job is a delivered order ("Deliveries") or any order ("Bookings"). With `back`, bringing
// it back on a later day is one more job. `dates` ({from, to, most}) replace the day's number
// for those days; 0 closes them.
import {
  clockText,
  comesBack,
  date,
  dayText,
  onlyDelivered,
  restriction,
  shiftStamp,
} from "./lib.js";
const fail = (msg) => {
  throw Object.assign(Error(msg), { status: 400 });
};
export const stretches = [30, 60, 90, 120, 180, 240];
const real = (v) =>
  typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && date(0, v) === v;
const at = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export { dayText };
// The limits an owner sends in, checked, or null when none is set.
export function cleanLimit(raw, today = date()) {
  if (!raw) return null;
  const number = (v, least, most, what) => {
    if (v == null || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < least || n > most)
      fail(
        "Enter a whole number from " +
          least +
          " to " +
          most +
          " for " +
          what +
          ".",
      );
    return n;
  };
  if (raw.dates != null && (!Array.isArray(raw.dates) || raw.dates.length > 60))
    fail("Use up to 60 special days.");
  const dates = (raw.dates || [])
    .map((v) => {
      const from = v?.from,
        to = v?.to || from;
      if (!real(from) || !real(to) || to < from)
        fail("Check the dates of each special day.");
      const most = number(v.most, 0, 999, "the jobs on " + dayText(from));
      if (most == null)
        fail("Enter the most jobs for " + dayText(from) + ". 0 takes none.");
      return { from, to, most };
    })
    .filter((v) => v.to >= today)
    .sort((a, b) => a.from.localeCompare(b.from));
  dates.forEach((v, i) => {
    if (i && v.from <= dates[i - 1].to)
      fail(dayText(v.from) + " is in two special dates.");
  });
  const day = number(raw.day, 1, 999, "the most jobs a day"),
    slot = number(raw.slot, 1, 99, "the most jobs close together");
  if (day == null && slot == null && !dates.length) return null;
  return {
    counts: raw.counts === "Bookings" ? "Bookings" : "Deliveries",
    back: !!raw.back,
    day,
    slot,
    minutes: stretches.includes(Number(raw.minutes)) ? Number(raw.minutes) : 60,
    dates,
  };
}
// The most jobs on a day, or null without a limit.
export const mostOn = (limit, day) =>
  limit?.dates?.find((v) => v.from <= day && day <= v.to)?.most ??
  limit?.day ??
  null;
// The jobs an order is: [{day, time, back?}], where time is null for a rental by the day.
// `items` (product id to product) says what the customer keeps on a cart hold, whose lines
// do not.
export function places(limit, o, items) {
  if (!limit || (limit.counts === "Deliveries" && !o.delivery)) return [];
  const returns = o.lines.some((l) => {
    const p = items?.get(l.id);
    return comesBack({
      service: l.service ?? p?.service,
      keep: l.keep ?? p?.keep,
    });
  });
  return [
    { day: o.start, time: (o.timed && o.fromTime) || null },
    ...(limit.back && o.end > o.start && returns
      ? [{ day: o.end, time: (o.timed && o.toTime) || null, back: true }]
      : []),
  ];
}
// Every place taken from a day on: by all orders but drafts and canceled ones, and by cart
// holds that have not run out. `omit` leaves out the order being changed.
function* taken(d, { since, omit }) {
  const limit = d.settings.limit,
    items = new Map(d.products.map((p) => [p.id, p])),
    now = Date.now();
  const lists = [
    d.orders.filter(
      (o) =>
        o.end >= since &&
        !["Draft", "Canceled"].includes(o.status) &&
        (omit == null || o.id !== omit),
    ),
    (d.holds || []).filter((h) => h.until > now),
  ];
  for (const o of lists.flat())
    for (const place of places(limit, o, items))
      if (place.day >= since) yield place;
}
// How many jobs each day has: {"2026-06-06": 6}.
export function countsBy(d, { since = date(), omit } = {}) {
  const days = {};
  if (d.settings.limit)
    for (const { day } of taken(d, { since, omit }))
      days[day] = (days[day] || 0) + 1;
  return days;
}
// What the store page may know: which days are full or closed and, per day, the stretches of
// minutes in which no more jobs can start (their edges are free). No counts and no names.
export function limitView(d, { omit, today = date() } = {}) {
  const limit = d.settings?.limit;
  if (!limit) return null;
  const days = {},
    times = {},
    busy = {};
  for (const { day, time } of taken(d, { since: today, omit })) {
    days[day] = (days[day] || 0) + 1;
    if (limit.slot && time) (times[day] ??= []).push(at(time));
  }
  for (const [day, list] of Object.entries(times)) {
    list.sort((a, b) => a - b);
    const shut = [];
    for (let i = limit.slot - 1; i < list.length; i++) {
      const first = list[i - limit.slot + 1],
        last = list[i];
      if (last - first >= limit.minutes) continue;
      const from = last - limit.minutes,
        to = first + limit.minutes;
      if (shut.length && from < shut.at(-1)[1]) shut.at(-1)[1] = to;
      else shut.push([from, to]);
    }
    if (shut.length) busy[day] = shut;
  }
  return {
    counts: limit.counts,
    back: limit.back,
    pickup: !d.settings.deliveryOnly,
    full: Object.keys(days)
      .filter((day) => {
        const most = mostOn(limit, day);
        return most && days[day] >= most;
      })
      .sort(),
    closed: limit.dates
      .filter((v) => v.most === 0 && v.to >= today)
      .map(({ from, to }) => ({ from, to })),
    busy,
  };
}
// What a request for a quote has to keep to: it takes no place, but nobody works on a day
// that takes no jobs at all.
export const onlyClosed = (view) => view && { ...view, full: [], busy: {} };
const isClosed = (view, day) =>
  view.closed.some((v) => v.from <= day && day <= v.to);
const isBusy = (view, day, time) =>
  !!time &&
  !!view.busy[day]?.some(([from, to]) => from < at(time) && at(time) < to);
// What the limits say of a day in the calendar of the store: "closed" where nobody works, "full"
// where every job is taken, or "". A limit on deliveries says nothing about a pickup.
export const dayIs = (view, day, delivery) =>
  !view || (view.counts === "Deliveries" && !delivery)
    ? ""
    : isClosed(view, day)
      ? "closed"
      : view.full.includes(day)
        ? "full"
        : "";
const held = (had, { day, time }) =>
  had.some((v) => v.day === day && v.time === time);
// Why a rental does not fit the store's limits, in the customer's words, or "". `had` are
// places it already holds, which it may keep.
export function limitProblem(view, r, items, had = []) {
  if (!view) return "";
  for (const { day, time, back } of places(view, r, items)) {
    if (held(had, { day, time })) continue;
    const closed = isClosed(view, day),
      on = dayText(day),
      other =
        view.pickup && !onlyDelivered(r.lines, items?.values() || []).length
          ? " Choose another day, or pick up your order."
          : " Choose another day.";
    if (closed || view.full.includes(day)) {
      if (back)
        return (
          (r.delivery ? "No collections" : "No returns") +
          (closed ? " on " : " left on ") +
          on +
          ". Choose another return day."
        );
      if (view.counts === "Deliveries")
        return (
          (closed ? "No deliveries on " : "No deliveries left on ") +
          on +
          "." +
          other
        );
      return closed
        ? "We take no bookings for " + on + ". Choose another day."
        : on + " is fully booked. Choose another day.";
    }
    if (isBusy(view, day, time))
      return clockText(time) + " on " + on + " is taken.";
  }
  return "";
}
export const jobs = (n) => n + (n === 1 ? " job" : " jobs");
// The same for the store's own people, with the numbers: "Sat, Jun 6 is full: 8 of 8 jobs.",
// or "". `omit` is the order itself and `had` the places it may keep.
export function limitFull(
  d,
  r,
  items,
  { omit, had = [], today = date() } = {},
) {
  const limit = d.settings.limit,
    view = limitView(d, { omit, today });
  if (!view) return "";
  const days = countsBy(d, { since: today, omit });
  for (const { day, time } of places(limit, r, items)) {
    if (day < today || held(had, { day, time })) continue;
    if (isClosed(view, day)) return "You take no jobs on " + dayText(day) + ".";
    if (view.full.includes(day)) {
      const most = mostOn(limit, day);
      return (
        dayText(day) +
        " is full: " +
        // More than that, once somebody took one anyway or the limit came down.
        (days[day] > most
          ? jobs(days[day]) + ", and you take " + most
          : days[day] + " of " + jobs(most)) +
        "."
      );
    }
    if (isBusy(view, day, time))
      return (
        clockText(time) +
        " on " +
        dayText(day) +
        " is too close to other jobs: you take " +
        limit.slot +
        " within " +
        stretchText(limit.minutes) +
        "."
      );
  }
  return "";
}
// "1.5 hours".
export const stretchText = (minutes) =>
  minutes < 60
    ? minutes + " minutes"
    : minutes / 60 + (minutes === 60 ? " hour" : " hours");
// What staff can do about it.
export const takeAnyway = (problem) =>
  "tick “Take it anyway” to add " +
  (problem.includes(" is full: ") ? "one more." : "this one.");
// The places an order holds now, which it keeps when it is saved again.
export const placesOf = (d, o, items) =>
  o && !["Draft", "Canceled"].includes(o.status)
    ? places(d.settings.limit, o, items)
    : [];
// The nearest later days this rental fits, as {start, end}, or null within 90 days. `now` is
// the store's date and time, as restriction() takes it.
export function nextOpen(s, view, r, items, now) {
  for (let n = 1; n <= 90; n++) {
    const next = { ...r, start: date(n, r.start), end: date(n, r.end) };
    if (
      !restriction(s, next.start, next.end, next, now) &&
      !limitProblem(view, next, items)
    )
      return { start: next.start, end: next.end };
  }
  return null;
}
// The nearest free start before and after the chosen time on that day, in steps of 15
// minutes, each with the end moved along: [{fromTime, end, toTime}].
export function nearTimes(s, view, r, items, now) {
  if (!r.timed || !r.fromTime || !r.toTime) return [];
  const shift = (day, time, minutes) =>
      shiftStamp(day + "T" + time, minutes).split("T"),
    from = at(r.fromTime);
  return [-1, 1].flatMap((way) => {
    for (let m = from + way; m >= 0 && m < 1440; m += way) {
      if (m % 15) continue;
      const [start, fromTime] = shift(r.start, r.fromTime, m - from),
        [end, toTime] = shift(r.end, r.toTime, m - from),
        next = { ...r, start, end, fromTime, toTime };
      if (
        !restriction(s, start, end, next, now) &&
        !limitProblem(view, next, items)
      )
        return [{ fromTime, end, toTime }];
    }
    return [];
  });
}
