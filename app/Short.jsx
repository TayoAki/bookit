// The top of a store page on a phone, where every line stands between a visitor and the first
// item: long texts, the times and what applies to a booking show their first part, and the
// rest opens in place. A wide screen has room for all of it (style.css).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as I from "lucide-react";

// A text of the owner: its first lines, and "More" where it is longer.
export function Cut({ className = "", children }) {
  const text = useRef(),
    [long, find] = useState(false),
    [open, show] = useState(false);
  // Measured, as it depends on the width, the font and how large somebody reads.
  useLayoutEffect(() => {
    if (open) return;
    const el = text.current,
      look = () => find(el.scrollHeight > el.clientHeight + 2),
      seen = new ResizeObserver(look);
    look();
    seen.observe(el);
    return () => seen.disconnect();
  }, [open, children]);
  return (
    <div className={"cut " + className}>
      <p ref={text} className={open ? "" : "lines"}>
        {children}
      </p>
      {(long || open) && (
        <button
          type="button"
          className="more"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          {open ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}

// The dates of the cart: `fields` are the real ones, as in the cart, so that the phone's own
// calendar opens. A phone shows the two dates, `text` says the rest, and the times are there
// when asked for, or when `wrong` is about them. `start` sets some where there were none.
export function DateFields({ fields, text, timed, wrong, start }) {
  const [open, show] = useState(false);
  useEffect(() => {
    if (wrong) show(true);
  }, [wrong]);
  return (
    <>
      <div className={"whenFields" + (open ? " times" : "")}>{fields}</div>
      <div className="row between whenSays">
        {text && <p>{text}</p>}
        {!open && (
          <button
            type="button"
            className="more"
            aria-expanded={false}
            onClick={({ currentTarget }) => {
              const box = currentTarget.closest(".when");
              show(true);
              if (!timed) start();
              // The button goes, and the keyboard is at the first of the times.
              requestAnimationFrame(() =>
                box.querySelector("[type=time]")?.focus(),
              );
            }}
          >
            {timed ? "Change times" : "Set times"}
          </button>
        )}
      </div>
    </>
  );
}

// What applies to every booking: [{text, first, sum}]. A phone shows the `first` ones, about
// money and the place, until somebody asks for more. A `sum` says in short what another one
// says in full, so it goes where that one shows.
export function Facts({ list }) {
  const [open, show] = useState(false);
  return (
    <div className={"row factsBox" + (open ? " open" : "")}>
      <ul className="facts">
        {list.map(({ text, first, sum }) => (
          <li key={text} className={sum ? "sumUp" : first ? "" : "rest"}>
            <I.Check size={18} /> {text}
          </li>
        ))}
      </ul>
      {list.some((v) => !v.first) && (
        <button
          type="button"
          className="more"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          {open ? "Less" : "More"}
          <span className="offscreen"> about delivery, hours and deposit</span>
        </button>
      )}
    </div>
  );
}
