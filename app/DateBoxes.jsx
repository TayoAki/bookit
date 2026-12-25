// The dates of a booking and, where it has them, its times. `r` is the cart or the order, and
// `set` takes the changed one. `first` is the first day a store takes, and with `asks` it asks
// everybody for the times.
import { date } from "./lib";

export default function DateBoxes({ r, set: fn, first, asks: always }) {
  // On a delivered rental the customer picks when they use it, not a pickup.
  const words = r.delivery
    ? ["Start date", "End date", "Start time", "End time"]
    : ["Pickup", "Return", "Pickup time", "Return time"];
  return (
    <>
      <div className="two">
        <label>
          {words[0]}
          <input
            type="date"
            required
            min={first}
            value={r.start}
            onChange={(e) =>
              fn({
                ...r,
                start: e.target.value,
                end:
                  e.target.value >= r.end
                    ? date(r.timed ? 0 : 1, e.target.value)
                    : r.end,
              })
            }
          />
        </label>
        <label>
          {words[1]}
          <input
            type="date"
            required
            min={r.start ? date(r.timed ? 0 : 1, r.start) : undefined}
            value={r.end}
            onChange={(e) => fn({ ...r, end: e.target.value })}
          />
        </label>
      </div>
      {!always && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!r.timed}
            onChange={(e) =>
              fn({
                ...r,
                timed: e.target.checked,
                end:
                  !e.target.checked && r.end <= r.start
                    ? date(1, r.start)
                    : r.end,
                fromTime: r.fromTime || "09:00",
                toTime: r.toTime || "17:00",
              })
            }
          />
          {r.delivery
            ? "Set start and end times"
            : "Set pickup and return times"}
        </label>
      )}
      {r.timed && (
        <div className="two">
          <label>
            {words[2]}
            <input
              required
              type="time"
              value={r.fromTime}
              onChange={(e) => fn({ ...r, fromTime: e.target.value })}
            />
          </label>
          <label>
            {words[3]}
            <input
              required
              type="time"
              value={r.toTime}
              onChange={(e) => fn({ ...r, toTime: e.target.value })}
            />
          </label>
        </div>
      )}
    </>
  );
}
