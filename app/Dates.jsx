// "When is your event?", the calendar of a store on a phone. What the store cannot take, a day
// it is closed or one that is too soon, says so before somebody has set their heart on it, and
// not in red after. Which days those are is worked out in days.js, by the rules the date
// fields on a computer have too.
import { useEffect, useMemo, useRef, useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import { duration } from "./lib";
import { workday } from "./cart";
import {
  meaning,
  monthOn,
  monthsTo,
  quickDays,
  rentalFrom,
  rentalTo,
  weeksOf,
} from "./days";

const at = (day, opt) =>
    new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
      ...opt,
      timeZone: "UTC",
    }),
  // As far ahead as the date fields go, a year.
  YEAR = 13,
  // The day a week begins with where the visitor lives, as in their phone's own calendar.
  weekStart = () => {
    try {
      const here = new Intl.Locale(navigator.language);
      return (here.getWeekInfo?.() || here.weekInfo).firstDay % 7;
    } catch {
      return 0;
    }
  };

// One month as a grid of buttons. A day says its whole date, and what is wrong with it.
function Month({ month, from, look, press, on, since }) {
  const id = "month" + month,
    // What is left of this month: weeks that are over only take the room.
    weeks = weeksOf(month, from).filter((week) => week.some((v) => v >= since));
  return (
    <section className="month">
      <h3 id={id}>{at(month + "-15", { month: "long", year: "numeric" })}</h3>
      <table role="grid" aria-labelledby={id}>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((day, j) => {
                if (!day) return <td key={j} />;
                const { gone, first, last, within, today } = look(day);
                return (
                  <td
                    key={j}
                    aria-selected={first || last || within}
                    className={
                      (first ? "first " : "") +
                      (last ? "last " : "") +
                      (within ? "within " : "") +
                      (day < since ? "past" : "")
                    }
                  >
                    <button
                      type="button"
                      data-day={day}
                      tabIndex={day === on ? 0 : -1}
                      aria-disabled={gone || undefined}
                      aria-current={today ? "date" : undefined}
                      aria-label={
                        at(day, {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        }) + (gone ? ", not available" : "")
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
    </section>
  );
}

// `cart` holds the dates so far. `rules` are {s, now, problem}, `times` is whether the store
// works by times, and `done(dates)` hears the choice. `label` is what its button leads to.
export default function Dates({ cart, rules, times, label, done, close }) {
  const { s, now } = rules,
    today = now.slice(0, 10),
    { delivery } = cart,
    [r, set] = useState(() => {
      const { start, end, timed, fromTime, toTime } = cart;
      return { start, end, timed, fromTime, toTime, delivery };
    }),
    // The next day that is pressed ends it.
    [open, wait] = useState(false),
    [said, say] = useState(""),
    [months, reach] = useState(3),
    [on, focus] = useState(r.start || today),
    from = useMemo(weekStart, []),
    box = useRef(),
    more = useRef(),
    c = { s, now, r, problem: rules.problem },
    wrong =
      duration(r) > 0
        ? rules.problem({ ...cart, ...r })
        : "Choose valid dates.",
    names = delivery
      ? ["Start time", "End time"]
      : ["Pickup time", "Return time"],
    // What a day can be does not depend on which one is chosen, so it is worked out once.
    known = useMemo(() => new Map(), [r.timed, r.fromTime, r.toTime, delivery]),
    first = (day) => {
      if (!known.has(day)) known.set(day, rentalFrom(day, c));
      return known.get(day);
    },
    look = (day) => ({
      gone:
        !!first(day).why &&
        !(open && day > r.start && !rentalTo(day, c).why) &&
        day !== r.end,
      first: day === r.start,
      last: day === r.end,
      within: r.start < day && day < r.end,
      today: day === today,
    }),
    // A press outside the range starts a new one, and one after the start ends it.
    press = (day) => {
      focus(day);
      const to = open && day > r.start && rentalTo(day, c);
      if (to && !to.why) {
        say("");
        wait(false);
        return set(to);
      }
      const { why, ...next } = first(day);
      say(why || "");
      if (why) return;
      wait(true);
      set((v) => ({ ...v, ...next }));
    },
    quick = useMemo(() => quickDays(c), [r.timed, r.fromTime, r.toTime]);
  // The months come as somebody gets there: a year at once is slow on an older phone.
  useEffect(() => {
    const seen = new IntersectionObserver(
      ([v]) => v.isIntersecting && reach((n) => Math.min(YEAR, n + 2)),
      { root: box.current.closest("dialog"), rootMargin: "400px" },
    );
    seen.observe(more.current);
    return () => seen.disconnect();
  }, [months]);
  // The dates may be months away.
  useEffect(() => {
    if (r.start.slice(0, 7) <= today.slice(0, 7)) return;
    reach((n) => Math.min(YEAR, Math.max(n, monthsTo(r.start, today) + 2)));
    requestAnimationFrame(() =>
      box.current
        ?.querySelector(`[data-day="${r.start}"]`)
        ?.closest(".month")
        .scrollIntoView(),
    );
  }, []);
  const move = (e) => {
    const { day } = e.target.dataset;
    if (!day) return;
    const d = new Date(day + "T12:00:00Z"),
      spot = (d.getUTCDay() - from + 7) % 7,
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
    d.setUTCDate(d.getUTCDate() + by);
    const next = d.toISOString().slice(0, 10);
    if (next.slice(0, 7) < today.slice(0, 7)) return;
    if (next.slice(0, 7) > monthOn(months - 1, today)) return;
    focus(next);
    const el = box.current.querySelector(`[data-day="${next}"]`);
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest" });
  };
  return (
    <Modal title="When is your event?" close={close} className="datesPage">
      <div className="datesBody" ref={box} tabIndex={-1} data-focus>
        {quick.length > 0 && (
          <div className="quick" role="group" aria-label="Soon">
            {quick.map(({ title, note, r: v }) => (
              <button
                type="button"
                key={v.start + v.end}
                aria-pressed={v.start === r.start && v.end === r.end}
                onClick={() => {
                  say("");
                  wait(false);
                  focus(v.start);
                  set((old) => ({ ...old, ...v }));
                }}
              >
                <b>{title}</b>
                <small>{note}</small>
              </button>
            ))}
          </div>
        )}
        <div className="weekdays" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>
              {at("2023-01-" + String(((from + i) % 7) + 1).padStart(2, 0), {
                weekday: "short",
              })}
            </span>
          ))}
        </div>
        <div onKeyDown={move}>
          {Array.from({ length: months }, (_, n) => monthOn(n, today)).map(
            (month) => (
              <Month
                key={month}
                since={today}
                {...{ month, from, look, press, on }}
              />
            ),
          )}
          <span ref={more} />
        </div>
      </div>
      <div className="datesEnd">
        <p role="status" className={said || wrong ? "wrong" : ""}>
          {said || wrong || meaning(r)}
          {!said && !wrong && open && (
            <small>Press a later day to keep it longer.</small>
          )}
        </p>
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
            {delivery
              ? "Set start and end times"
              : "Set pickup and return times"}
          </label>
        )}
        {r.timed && (
          <div className="two">
            {["fromTime", "toTime"].map((k, i) => (
              <label key={k}>
                {names[i]}
                <input
                  type="time"
                  required
                  value={r[k] || ""}
                  onChange={(e) => {
                    say("");
                    set({ ...r, [k]: e.target.value });
                  }}
                />
              </label>
            ))}
          </div>
        )}
        <button
          type="button"
          className="primary"
          disabled={!!wrong}
          onClick={() => {
            const { delivery: _, ...dates } = r;
            done(dates);
          }}
        >
          {label}
        </button>
      </div>
    </Modal>
  );
}
