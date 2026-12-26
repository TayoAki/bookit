// "Availability", the calendar of a store on a phone: a month, the days and times somebody
// chose, whether the store brings it, and whether all of that works. A day the store is closed,
// one with every job taken and one that is too soon cannot be chosen, and say why. Which days
// those are is worked out in days.js and limit.js, by the rules the date fields of a computer
// have too.
import { useEffect, useMemo, useRef, useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import { clockText, closedOn, date, dayText, duration } from "./lib";
import { workday } from "./cart";
import {
  firstDay,
  monthOn,
  monthsTo,
  quickDays,
  rentalFrom,
  rentalTo,
  weeksOf,
} from "./days";
import { Chip, PageHead, Pill } from "./parts";
import { useWords } from "./useWords";

const at = (day, opt) =>
    new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
      ...opt,
      timeZone: "UTC",
    }),
  // As far ahead as the date fields go, a year.
  YEAR = 12,
  // The week starts with Monday, as the calendar on the wall of most stores.
  MONDAY = 1,
  // The second week of 2023 began on a Monday.
  WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
    at("2023-01-" + String(i + 9).padStart(2, "0"), { weekday: "long" }),
  ),
  SAYS = {
    closed: ", closed",
    full: ", fully booked",
    soon: ", not available",
  };

// `cart` holds the dates so far, and `guessed` says that Relay filled them in. `rules` are {s, now, problem, day}: the settings, the store's
// date and time, what is wrong with a rental, and what the store's limits say of a day. `times`
// is whether the store works by times. `way` is {text, only} where a customer chooses between
// pickup and delivery: `only` says why it has to be delivered. `done(dates)` hears the choice,
// `label` is what its button leads to, and `basket` the button beside the title.
export default function Dates(props) {
  const { cart, guessed, rules, times, way, label, done, close, basket } =
      props,
    our = useWords(),
    { s, now } = rules,
    today = now.slice(0, 10),
    [r, set] = useState(() => {
      const { start, end, timed, fromTime, toTime, delivery } = cart;
      return { start, end, timed, fromTime, toTime, delivery: !!delivery };
    }),
    // What the next day that is pressed is for: "start" or "end" where they said so, "end"
    // also after a first day, and "" for new dates.
    [turn, wait] = useState(""),
    [said, tell] = useState(""),
    // Whether these are the days somebody pressed, not those that Relay filled in.
    [theirs, choose] = useState(!guessed),
    [month, turnTo] = useState(() =>
      (r.start > today ? r.start : today).slice(0, 7),
    ),
    [on, focus] = useState(r.start || today),
    // The keyboard went to a day of another month, which is there after the next render.
    going = useRef(false),
    grid = useRef(),
    answer = useRef(),
    // The answer to a day that cannot be had stands on the bar at the bottom, wherever the page
    // is scrolled to, and the day stays in view above it (home.css). Where that bar scrolls with
    // the page, on a low screen, the page goes to the answer.
    say = (text, day) => {
      tell(text);
      if (!text) return;
      requestAnimationFrame(() => {
        const box = answer.current;
        (box && getComputedStyle(box).position === "sticky"
          ? grid.current.querySelector(`[data-day="${day}"]`)
          : box
        )?.scrollIntoView({ block: "nearest" });
      });
    },
    c = { s, now, r, problem: rules.problem },
    first = firstDay(c),
    least = Math.max(0, (s.minimum || 1) - (r.timed ? 1 : 0)),
    names = r.delivery ? ["Start", "End"] : ["Pickup", "Return"],
    wrong =
      duration(r) > 0
        ? rules.problem(r)
        : `${names[1]} has to be after ${names[0].toLowerCase()}.`,
    // Where a day alone says it: closed, every job taken, or too soon.
    stateOf = (day) =>
      closedOn(s, day)
        ? "closed"
        : rules.day(day, r.delivery) || (day < first ? "soon" : ""),
    ends = (day) => turn === "end" && day > r.start && !rentalTo(day, c).why,
    look = (day) => {
      const state = stateOf(day);
      return {
        state,
        gone: !!state && !ends(day) && day !== r.start && day !== r.end,
        first: day === r.start,
        last: day === r.end,
        within: r.start < day && day < r.end,
      };
    },
    press = (day) => {
      focus(day);
      const to = turn === "end" && day > r.start && rentalTo(day, c);
      if (to && !to.why) {
        say("");
        wait("");
        choose(true);
        return set(to);
      }
      const { why, ...next } = rentalFrom(day, c);
      if (why && stateOf(day)) return say(why, day);
      say("");
      choose(true);
      // They came to change the day they get it, and the day it goes back can stay.
      const kept = { ...r, start: day };
      if (turn === "start" && day < r.end && !rules.problem(kept)) {
        wait("");
        return set(kept);
      }
      wait("end");
      // What is wrong then is not about the day, but about a time.
      set((v) => ({
        ...v,
        ...(why ? { start: day, end: date(least, day) } : next),
      }));
    },
    quick = useMemo(
      () => (wrong || said ? quickDays(c) : []),
      [!!(wrong || said), r.timed, r.fromTime, r.toTime, r.delivery],
    ),
    move = (n) => {
      const next = monthOn(n, month + "-15");
      say("");
      turnTo(next);
    },
    weeks = weeksOf(month, MONDAY),
    // One day of the grid is a stop of the Tab key, and the arrows lead to the others.
    stop = on.startsWith(month)
      ? on
      : weeks.flat().find((day) => day && !look(day).gone) || month + "-01";
  useEffect(() => {
    if (!going.current) return;
    going.current = false;
    grid.current.querySelector(`[data-day="${on}"]`)?.focus();
  }, [on]);
  const keys = (e) => {
    const { day } = e.target.dataset;
    if (!day) return;
    const spot = (new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7,
      by = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
        Home: -spot,
        End: 6 - spot,
        PageUp: -28,
        PageDown: 28,
      }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const next = date(by, day),
      far = monthsTo(next, today);
    if (far < 0 || far > YEAR) return;
    going.current = true;
    turnTo(next.slice(0, 7));
    focus(next);
  };
  const box = (k, i) => {
    const name = names[i],
      its = i ? "end" : "start";
    return (
      <button
        type="button"
        key={k}
        className={"dayBox" + (turn === its ? " on" : "")}
        aria-pressed={turn === its}
        onClick={() => {
          say("");
          wait(its);
          focus(r[k]);
          turnTo(r[k].slice(0, 7));
        }}
      >
        <span>{name}</span> <b>{r[k] ? dayText(r[k]) : "Choose a day"}</b>
      </button>
    );
  };
  return (
    <Modal
      title="Availability"
      close={close}
      className="datesPage"
      aside={basket}
    >
      <div className="datesBody">
        <PageHead
          as="h3"
          eyebrow={`Step 1 · Plan your ${our.booking}`}
          title="Choose your dates"
        >
          {cart.lines?.length
            ? "What is in your cart stays there."
            : `See availability before adding ${our.items}.`}
        </PageHead>
        <section className="card month">
          <div className="row between">
            <h4 id="month" aria-live="polite">
              {at(month + "-15", { month: "long", year: "numeric" })}
            </h4>
            <button
              type="button"
              className="iconButton"
              aria-label="Previous month"
              disabled={monthsTo(month + "-15", today) <= 0}
              onClick={() => move(-1)}
            >
              <I.ChevronLeft />
            </button>
            <button
              type="button"
              className="iconButton"
              aria-label="Next month"
              disabled={monthsTo(month + "-15", today) >= YEAR}
              onClick={() => move(1)}
            >
              <I.ChevronRight />
            </button>
          </div>
          <table
            role="grid"
            aria-labelledby="month"
            ref={grid}
            onKeyDown={keys}
          >
            <thead>
              <tr>
                {WEEKDAYS.map((name) => (
                  <th key={name} scope="col" abbr={name}>
                    <span aria-hidden="true">{name[0]}</span>
                    <span className="offscreen">{name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, i) => (
                <tr key={i}>
                  {week.map((day, j) => {
                    if (!day) return <td key={j} />;
                    const { state, gone, first, last, within } = look(day);
                    return (
                      <td key={j} aria-selected={first || last || within}>
                        <button
                          type="button"
                          data-day={day}
                          data-state={state || undefined}
                          className={
                            first || last ? "chosen" : within ? "within" : ""
                          }
                          tabIndex={day === stop ? 0 : -1}
                          aria-disabled={gone || undefined}
                          aria-current={day === today ? "date" : undefined}
                          aria-label={
                            at(day, {
                              weekday: "long",
                              month: "long",
                              day: "numeric",
                              year: "numeric",
                            }) + (gone ? SAYS[state] : "")
                          }
                          onClick={() => press(day)}
                        >
                          {+day.slice(8)}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="legend" aria-hidden="true">
            <Pill kind="good">Available</Pill>
            <Pill>Closed</Pill>
            {rules.limited && <Pill kind="bad">Full</Pill>}
            <Pill kind="violet">Selected</Pill>
          </p>
        </section>
        <div className="two dayBoxes">
          {["start", "end"].map(box)}
          {r.timed &&
            ["fromTime", "toTime"].map((k, i) => (
              <label key={k} className="box">
                Time
                {/* As the days beside it are written. The field itself comes up in its
                    place while somebody changes it (home.css). */}
                <b aria-hidden="true">
                  {r[k] ? clockText(r[k]) : "Choose a time"}
                </b>
                <input
                  type="time"
                  required
                  aria-label={names[i] + " time"}
                  value={r[k] || ""}
                  onChange={(e) => {
                    say("");
                    set({ ...r, [k]: e.target.value });
                  }}
                />
              </label>
            ))}
        </div>
        {!times && (
          <label className="check">
            <input
              type="checkbox"
              checked={!!r.timed}
              onChange={({ target: { checked: timed } }) => {
                const next = { ...r, timed, ...(timed && workday(s, r)) },
                  { why, ...v } = rentalFrom(r.start, { ...c, r: next });
                set(why ? next : { ...next, ...v });
              }}
            />
            {r.delivery
              ? "Set start and end times"
              : "Set pickup and return times"}
          </label>
        )}
        {way && (
          <section className="card bring" role="group" aria-labelledby="bring">
            <I.Truck aria-hidden="true" />
            <h4 id="bring">Pickup or delivery?</h4>
            <p>{way.only || way.text}</p>
            <div className="chips">
              {[false, true].map((delivery) => (
                <Chip
                  key={delivery}
                  on={r.delivery === delivery}
                  disabled={!!way.only && !delivery}
                  onClick={() => {
                    say("");
                    set({ ...r, delivery });
                  }}
                >
                  {delivery ? "Delivery" : "Pickup"}
                </Chip>
              ))}
            </div>
          </section>
        )}
        <div
          ref={answer}
          className={"note works " + (said || wrong ? "warn" : "tint")}
        >
          {said || wrong ? (
            <I.CircleAlert aria-hidden="true" />
          ) : (
            <I.Check aria-hidden="true" />
          )}
          <div role="status" className="grow">
            <b>{said || wrong ? "Not available" : "Dates available"}</b>
            <div>
              {said ||
                wrong ||
                (turn === "end"
                  ? "Press a later day to keep it longer."
                  : "Stock and prices update for these dates.")}
            </div>
          </div>
          {quick.length > 0 && (
            <div className="quick chips" role="group" aria-label="Soon">
              {quick.map(({ title, note, r: v }) => (
                <button
                  type="button"
                  className="chip"
                  key={v.start + v.end}
                  onClick={() => {
                    say("");
                    wait("");
                    choose(true);
                    focus(v.start);
                    turnTo(v.start.slice(0, 7));
                    set((old) => ({ ...old, ...v }));
                  }}
                >
                  {title}, {note}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="bottomBar whole">
        <button
          type="button"
          className="primary"
          // The day they pressed cannot be had, and nobody asked for the one that Relay chose.
          disabled={!!wrong || (!!said && !theirs)}
          onClick={() => {
            const { delivery, ...dates } = r;
            done(way && !way.only ? r : dates);
          }}
        >
          <I.ChevronRight aria-hidden="true" /> {label}
        </button>
      </div>
    </Modal>
  );
}
