// The bar above a day or a week of the office: a step back and on, what is shown, and back to
// today. `day` and `pick` make a date box of what is shown; a week has none.
import * as I from "lucide-react";
export default function DayBar({
  text,
  what,
  step,
  now,
  today,
  day,
  pick,
  children,
}) {
  return (
    <article className="dayBar">
      <div className="row dayStep">
        <button aria-label={"Previous " + what} onClick={() => step(-1)}>
          <I.ChevronLeft />
        </button>
        {pick ? (
          <label>
            <b aria-hidden="true">{text}</b>
            <input
              type="date"
              aria-label="Delivery day"
              required
              value={day}
              onClick={(e) => {
                // A press anywhere opens the calendar, not only on the small icon. A browser
                // may refuse; the date can be typed there all the same.
                try {
                  e.currentTarget.showPicker?.();
                } catch {}
              }}
              onChange={(e) => e.target.value && pick(e.target.value)}
            />
          </label>
        ) : (
          <b>{text}</b>
        )}
        <button aria-label={"Next " + what} onClick={() => step(1)}>
          <I.ChevronRight />
        </button>
        <button
          className={"dayNow" + (now ? " on" : "")}
          aria-pressed={now}
          onClick={today}
        >
          Today
        </button>
      </div>
      {children}
    </article>
  );
}
