import { useState } from "react";
import * as I from "lucide-react";
import { unitText } from "./lib";
// How many of something: typed, or stepped with − and +. A typed amount above `max` becomes
// `max`. 0 only counts once the field is left, because in a cart it takes the item away.
export default function Count({ name, label, unit, value, max = 9999, set }) {
  const [text, type] = useState(null), // what is being typed, or null
    [capped, cap] = useState(false);
  function typed(v) {
    const digits = v.replace(/\D/g, "").slice(0, 4),
      n = Math.min(Number(digits), max);
    cap(Number(digits) > max);
    type(digits && Number(digits) > max ? String(max) : digits);
    if (n > 0 && n !== value) set(n);
  }
  const step = (n) => {
    cap(false);
    set(n);
  };
  return (
    <div className="row step">
      <button
        type="button"
        aria-label={"Remove " + name}
        disabled={!value}
        onClick={() => step(value - 1)}
      >
        <I.Minus />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label || "How many " + name}
        value={text ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => typed(e.target.value)}
        onBlur={() => {
          if (text && !Number(text)) set(0);
          type(null);
          cap(false);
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
        aria-label={"Add " + name}
        disabled={value >= max}
        onClick={() => step(value + 1)}
      >
        <I.Plus />
      </button>
      {capped && <small role="status">Only {max} available</small>}
    </div>
  );
}
