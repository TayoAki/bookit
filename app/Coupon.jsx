// The coupon of a cart. Applied once, it stays: the store works out again what it takes off
// whenever the cart changes, and where it does not hold, the customer reads why. `tried` is
// the code they applied, `applied` the one that counts now, with its `discount`, and
// `refused` why it does not.
import { useEffect, useRef, useState } from "react";
export const noCoupon = { tried: "", applied: "", refused: "", discount: 0 };
const FIELD = "coupon-code",
  SAID = "coupon-said",
  at = (id) => document.getElementById(id),
  // What it says is below the field, where a phone shows the total.
  show = () =>
    requestAnimationFrame(() => at(SAID)?.scrollIntoView({ block: "nearest" }));
export function toCoupon() {
  at(FIELD)?.focus();
  show();
}

// Asks the store at `url` about the code. `about` is all that its answer depends on, or null
// while there is nothing to ask. Returns whether an answer is on its way.
export function useCoupon(url, about, change) {
  const [busy, wait] = useState(false),
    turn = useRef(0),
    key = about && JSON.stringify(about);
  useEffect(() => {
    const mine = ++turn.current;
    wait(!!key);
    if (!key) return;
    // Once for a number that is being typed, not for each digit.
    const timer = setTimeout(async () => {
      let said;
      try {
        const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ op: "estimate", ...about }),
            signal: AbortSignal.timeout(15000),
          }),
          v = await r.json();
        said = r.ok
          ? { ...noCoupon, tried: about.code, applied: about.code, ...v }
          : { ...noCoupon, tried: about.code, refused: v.error };
      } catch {
        said = {
          ...noCoupon,
          refused: "We could not check the code. Check your connection.",
        };
      }
      // Only the newest answer is about the cart as it is now.
      if (mine !== turn.current) return;
      change(said);
      wait(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [key]);
  return busy;
}

export default function Coupon({ cart, change, busy }) {
  const code = (cart.code || "").trim(),
    apply = () =>
      code &&
      change({
        tried: code.toUpperCase(),
        // The same code is asked about again.
        tries: (cart.tries || 0) + 1,
      }),
    row = useRef();
  // Whoever has just asked reads the answer.
  useEffect(() => {
    if (!busy && cart.tried && row.current.contains(document.activeElement))
      show();
  }, [busy]);
  return (
    <>
      <div className="two" ref={row}>
        <label>
          Coupon code
          <input
            id={FIELD}
            aria-describedby={SAID}
            value={cart.code || ""}
            onChange={(e) => change({ ...noCoupon, code: e.target.value })}
            // Enter applies the code. It does not send the form around it.
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              apply();
            }}
          />
        </label>
        <button type="button" disabled={!code} onClick={apply}>
          {cart.applied ? "Applied" : "Apply coupon"}
        </button>
      </div>
      <p
        id={SAID}
        role="status"
        className={!busy && cart.refused ? "danger" : ""}
      >
        {busy
          ? "Checking the code…"
          : cart.refused
            ? cart.refused
            : cart.applied && cart.applied + " is applied."}
      </p>
      {!busy && cart.refused && (
        <button
          type="button"
          className="link"
          onClick={() => {
            change({ ...noCoupon, code: "" });
            toCoupon();
          }}
        >
          Remove the code
        </button>
      )}
    </>
  );
}
