// The coupon of a cart. Applied once, it stays: the store works out again what it takes off
// whenever the cart changes, and where it does not hold, the customer reads why. `tried` is
// the code they applied, `applied` the one that counts now, with its `discount`, and
// `refused` why it does not.
import { useEffect, useRef, useState } from "react";
import Box from "./Box";
export const noCoupon = { tried: "", applied: "", refused: "", discount: 0 };
const FIELD = "coupon-code",
  SAID = "coupon-said",
  at = (id) => document.getElementById(id),
  // What it says is below the field, where a phone shows the button.
  show = () =>
    requestAnimationFrame(() => at(SAID)?.scrollIntoView({ block: "nearest" })),
  codeOf = (cart) => (cart.code || "").trim();
// Whether a code is typed that nobody asked the store about, and the cart once somebody does.
export const unapplied = (cart) =>
  !!codeOf(cart) && codeOf(cart).toUpperCase() !== cart.tried;
export const applied = (cart) => ({
  tried: codeOf(cart).toUpperCase(),
  // The same code is asked about again.
  tries: (cart.tries || 0) + 1,
});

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

// Out of the way until somebody says that they have a code.
export default function Coupon({ cart, change, busy }) {
  const code = codeOf(cart),
    [open, unfold] = useState(false),
    apply = () => code && change(applied(cart)),
    row = useRef();
  // Whoever has just asked reads the answer.
  useEffect(() => {
    if (!busy && cart.tried && row.current?.contains(document.activeElement))
      show();
  }, [busy]);
  if (!open && !code)
    return (
      <button
        type="button"
        className="link coAsk"
        aria-expanded="false"
        onClick={() => {
          unfold(true);
          requestAnimationFrame(() => at(FIELD)?.focus());
        }}
      >
        Add a coupon code
      </button>
    );
  return (
    <div className="coCoupon" data-at="coupon" ref={row}>
      <div className="coWith">
        <Box label="Coupon code">
          <input
            id={FIELD}
            aria-describedby={SAID}
            aria-invalid={(!busy && !!cart.refused) || undefined}
            autoComplete="off"
            autoCapitalize="characters"
            value={cart.code || ""}
            onChange={(e) => change({ ...noCoupon, code: e.target.value })}
            // Enter applies the code. It does not send the form around it.
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              apply();
            }}
          />
        </Box>
        <button
          type="button"
          className="tinted"
          disabled={!code}
          onClick={apply}
        >
          {cart.applied ? "Applied" : "Apply"}
          <span className="offscreen"> coupon</span>
        </button>
      </div>
      <p
        id={SAID}
        role="status"
        className={!busy && cart.refused ? "fault" : ""}
      >
        {busy
          ? "Checking the code\u2026"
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
            unfold(true);
            requestAnimationFrame(() => at(FIELD)?.focus());
          }}
        >
          Remove the code
        </button>
      )}
    </div>
  );
}
