import { useState } from "react";
import * as I from "lucide-react";
import { unitText } from "./lib";
// How many of something: typed, or stepped with − and +. A typed amount above `max` becomes
// `max`, and why (`there` are only so many) is said until the amount or `max` changes. 0 only
// counts once the field is left, because in a cart it takes the item away. `least` is 1 where
// nothing is in a cart yet, and `less` and `more` are what its buttons say then. `over(n)`
// hears how many somebody wanted above `max`, or 0 once that is no longer so: there is another
// way to get them.
export default function Count({
  name,
  label,
  unit,
  value,
  max = 9999,
  least = 0,
  there = "available",
  less = "Remove " + name,
  more = "Add " + name,
  over,
  set,
}) {
  const [text, type] = useState(null), // what is being typed, or null
    [capped, mark] = useState(false),
    cap = (n) => {
      mark(!!n);
      if (n || capped) over?.(n);
    };
  function typed(v) {
    const digits = v.replace(/\D/g, "").slice(0, 4),
      n = Math.min(Number(digits), max);
    cap(Number(digits) > max ? Number(digits) : 0);
    type(digits && Number(digits) > max ? String(max) : digits);
    if (n > 0 && n !== value) set(n);
  }
  const step = (n) => {
    if (n > max) return cap(n);
    cap(0);
    set(n);
  };
  return (
    <div className="row step">
      <button
        type="button"
        aria-label={less}
        disabled={value <= least}
        onClick={() => step(value - 1)}
      >
        <I.Minus />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label || "How many " + name}
        value={text ?? value}
        // How many digits it has, for a field that is as narrow as they are.
        style={{ "--digits": String(text ?? value).length }}
        onFocus={(e) => e.target.select()}
        onChange={(e) => typed(e.target.value)}
        onBlur={() => {
          if (text && !Number(text)) set(least);
          type(null);
        }}
        onKeyDown={(e) => {
          // Enter finishes the number. It does not send the form around it.
          if (e.key !== "Enter") return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
      />
      {unit && <span>{unitText(value, unit)}</span>}
      <button
        type="button"
        aria-label={more}
        disabled={value >= max && !over}
        onClick={() => step(value + 1)}
      >
        <I.Plus />
      </button>
      {capped && value === max && (
        <small role="status">
          Only {max} {there}
        </small>
      )}
    </div>
  );
}
