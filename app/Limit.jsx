// How many jobs a store takes in a day: the owner's settings, what a customer reads next to
// the dates, and what staff see on an order. The rules are in limit.js.
import { useRef, useState } from "react";
import * as I from "lucide-react";
import { clockText, date, joined } from "./lib";
import {
  countsBy,
  dayText,
  limitFull,
  limitProblem,
  mostOn,
  nearTimes,
  nextOpen,
  onlyClosed,
  places,
  placesOf,
  stretches,
  stretchText,
} from "./limit";
import { useNewer } from "./Unsaved";
import { useWords } from "./useWords";

const byId = (products) => new Map(products.map((p) => [p.id, p]));

export function LimitSettings({ s, asks }) {
  const our = useWords(),
    load = () => ({
      counts: s.delivery ? "Deliveries" : "Bookings",
      back: false,
      minutes: 60,
      dates: [],
      ...s.limit,
      day: s.limit?.day ?? "",
      slot: s.limit?.slot ?? "",
    }),
    [l, set] = useState(load),
    [more] = useState(!!(l.back || l.slot || l.dates.length)),
    [fresh, start] = useState(null),
    add = useRef();
  useNewer(s.limit, l, load, set);
  const change = (part) => set((old) => ({ ...old, ...part })),
    special = (i, part) =>
      change({
        dates: l.dates.map((v, j) => (i === j ? { ...v, ...part } : v)),
      });
  return (
    <>
      <p>
        When a day is full, your store stops taking bookings for it. Several
        crews? Enter what they can do together.
      </p>
      <div className="two wide">
        <label>
          Most jobs a day
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max="999"
            placeholder="No limit"
            value={l.day}
            onChange={(e) => change({ day: e.target.value })}
          />
        </label>
        <label>
          What counts as a job
          <select
            value={l.counts}
            onChange={(e) => change({ counts: e.target.value })}
          >
            <option value="Deliveries">Deliveries</option>
            <option value="Bookings">Deliveries and pickups</option>
          </select>
        </label>
      </div>
      {l.counts === "Deliveries" && !s.delivery && (
        <p>You do not deliver yet, so nothing counts.</p>
      )}
      <details open={more}>
        <summary>More limits</summary>
        <label className="check">
          <input
            type="checkbox"
            checked={l.back}
            onChange={(e) => change({ back: e.target.checked })}
          />
          Also count the{" "}
          {l.counts === "Deliveries" ? "collection" : "collection or return"}{" "}
          when it is on a later day
        </label>
        <div className="two wide">
          <label>
            Most jobs close together
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="99"
              placeholder="No limit"
              value={l.slot}
              onChange={(e) => change({ slot: e.target.value })}
            />
          </label>
          <label>
            Within
            <select
              value={l.minutes}
              onChange={(e) => change({ minutes: Number(e.target.value) })}
            >
              {stretches.map((n) => (
                <option key={n} value={n}>
                  {stretchText(n)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <small>
          Works with start times. {our.Bookings} booked by the day count toward
          the day only.
          {!asks &&
            ` To ask for times, tick “${our.People} must choose a start and end time” above.`}
        </small>
        <h3>Special days</h3>
        <small>
          For a holiday, or a day with extra help. 0 takes no jobs that day.
        </small>
        {l.dates.map((v, i) => (
          <div
            className="choiceRow specialDay"
            key={i}
            role="group"
            aria-label={"Special day " + (i + 1)}
          >
            <label>
              From
              <input
                type="date"
                required
                autoFocus={fresh === i}
                value={v.from}
                onChange={(e) =>
                  special(i, {
                    from: e.target.value,
                    to: !v.to || v.to < e.target.value ? e.target.value : v.to,
                  })
                }
              />
            </label>
            <label>
              To
              <input
                type="date"
                required
                min={v.from}
                value={v.to}
                onChange={(e) => special(i, { to: e.target.value })}
              />
            </label>
            <label>
              Most jobs
              <input
                type="number"
                inputMode="numeric"
                required
                min="0"
                max="999"
                value={v.most}
                onChange={(e) => special(i, { most: e.target.value })}
              />
            </label>
            <button
              type="button"
              aria-label={"Remove special day " + (i + 1)}
              onClick={() => {
                change({ dates: l.dates.filter((_, j) => j !== i) });
                add.current?.focus();
              }}
            >
              <I.Trash2 />
            </button>
          </div>
        ))}
        <button
          type="button"
          ref={add}
          disabled={l.dates.length >= 60}
          onClick={() => {
            start(l.dates.length);
            change({ dates: [...l.dates, { from: "", to: "", most: "" }] });
          }}
        >
          Add a special day
        </button>
      </details>
      <small>Bookings you already have stay, whatever you enter here.</small>
      <input type="hidden" name="limit" value={JSON.stringify(l)} />
    </>
  );
}

// Why the store takes no more jobs for this cart, or "". A request for a quote only has to
// keep off the days it is closed.
export const cartFull = (d, cart, asking) =>
  limitProblem(asking ? onlyClosed(d.limit) : d.limit, cart, byId(d.products));
// The way on from dates the store does not take: the next ones it does, for as long as these.
// Without any, `children`: then it is not about the days, but about their times.
export function NextOpen({ d, cart, set, asking, now, children }) {
  const next =
    cart.start &&
    cart.end &&
    nextOpen(
      d.settings,
      asking ? onlyClosed(d.limit) : d.limit,
      cart,
      byId(d.products),
      now,
    );
  return next ? (
    <button type="button" onClick={() => set({ ...cart, ...next })}>
      Next open day: {dayText(next.start)}
    </button>
  ) : (
    children
  );
}
// Next to the date fields of the store: which days are full, and what is still free. `set`
// moves the cart to other dates or times. `now` is the store's date and time, and `guessed`
// says that nobody chose dates yet.
export function LimitNote({ d, cart, set, asking, now, guessed }) {
  if (!d.limit || !cart.start || !cart.end) return null;
  const s = d.settings,
    view = asking ? onlyClosed(d.limit) : d.limit,
    items = byId(d.products),
    problem = limitProblem(view, cart, items),
    delivers = view.counts === "Deliveries";
  if (!problem) {
    // Around the dates they have. Once they chose some, the others stand in the calendar.
    const [from, to] = guessed
        ? [date(-14, cart.start), date(14, cart.start)]
        : [cart.start, cart.end],
      near = view.full.filter((day) => from <= day && day <= to),
      // The day they chose first, then the others.
      list = [...near].sort((a) => (a === cart.start ? -1 : 0)).slice(0, 5);
    return (
      list.length > 0 &&
      (!delivers || s.delivery) && (
        <p className="fullDays">
          {(delivers && view.pickup
            ? "Deliveries are fully booked on "
            : "Fully booked: ") +
            joined(list.map(dayText)) +
            "." +
            (delivers && view.pickup && !cart.delivery
              ? !d.products.some((p) => p.deliveryOnly)
                ? " You can still pick up."
                : d.products.some((p) => !p.deliveryOnly)
                  ? " You can still pick up what is not delivery only."
                  : ""
              : "")}
        </p>
      )
    );
  }
  const times = problem.endsWith(" is taken.")
    ? nearTimes(s, view, cart, items, now)
    : [];
  return (
    <div className="fullDays">
      <p role="alert">{problem}</p>
      {times.length > 0 ? (
        <div className="row">
          <span>Free that day:</span>
          {times.map((v) => (
            <button
              type="button"
              key={v.fromTime}
              onClick={() => set({ ...cart, ...v })}
            >
              {clockText(v.fromTime)}
            </button>
          ))}
        </div>
      ) : (
        <NextOpen {...{ d, cart, set, asking, now }}>
          <p>
            No open day in the next 90 days.
            {s.email && (
              <>
                {" "}
                Email <a href={"mailto:" + s.email}>{s.email}</a>.
              </>
            )}
          </p>
        </NextOpen>
      )}
    </div>
  );
}

// Under the dates of an order staff make or change: how full its days are, and a tick to go
// past the limit, only while that is needed. `o` is the order as it was saved.
export function JobsNote({ d, x, o, patch }) {
  const { limit } = d.settings;
  if (!limit || !x.start || !x.end) return null;
  const items = byId(d.products),
    today = date(),
    days = countsBy(d, { omit: o?.id }),
    counted = places(limit, x, items).filter(
      ({ day }) => day >= today && mostOn(limit, day),
    ),
    full = limitFull(d, x, items, { omit: o?.id, had: placesOf(d, o, items) });
  return (
    <>
      {!full && counted.length > 0 && (
        <p>
          {counted
            .map(
              ({ day }) =>
                dayText(day) +
                ": " +
                (days[day] || 0) +
                " of " +
                mostOn(limit, day) +
                " jobs" +
                (o ? " besides this one" : ""),
            )
            .join(" · ")}
        </p>
      )}
      {full && (
        <div className="fullDays">
          <p role="status">{full}</p>
          <label className="check">
            <input
              type="checkbox"
              checked={!!x.over}
              onChange={(e) => patch({ over: e.target.checked })}
            />
            Take it anyway
          </label>
        </div>
      )}
    </>
  );
}
// How full a day of the schedule is: "6/8", or "Full". Nothing without a limit for the day.
export function DayLoad({ limit, day, n = 0 }) {
  const most = mostOn(limit, day);
  if (most == null) return null;
  const full = n >= most;
  return (
    <small className={"dayLoad" + (full ? " danger" : "")}>
      <span aria-hidden="true">
        {most === 0 ? "Closed" : full ? "Full" : n + "/" + most}
      </span>
      <span className="offscreen">
        {n} of {most} jobs
      </span>
    </small>
  );
}
