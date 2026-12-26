// Which step of the checkout a store shows: "review", "details" or "confirm" (steps.js), or ""
// where the address names none of them. An address can ask for a step that is not possible yet,
// after a reload or from a link: then the step before it is shown, with what it lacks. That is
// decided when somebody comes to a step, and not while they are typing in it.
import { useEffect, useRef } from "react";
import { STEPS, openStep, stepIn, viewOf } from "./steps";

export function useStep({
  live,
  d,
  cart,
  typed,
  receipt,
  screens,
  storeNow,
  away,
  checking,
}) {
  const at = useRef({}),
    wanted = live ? stepIn("?view=" + screens.view) : "";
  if (at.current.wanted !== wanted) {
    const step = openStep(d, cart, typed.current, wanted, {
      ...{ receipt, checking, now: storeNow },
      ...{ far: away.far, failed: away.failed },
    });
    // The address follows below. What sent them back is still said then.
    at.current =
      step === at.current.step && at.current.moved
        ? { ...at.current, wanted }
        : { wanted, step, moved: !!step && step !== wanted };
  }
  const { step, moved } = at.current,
    // After a request was sent, Back from it finds no cart to show. The cart itself is empty
    // then, and leads to that request (Cart.jsx).
    open = !STEPS.includes(step)
      ? ""
      : cart.lines.length
        ? step
        : receipt && wanted !== "review"
          ? ""
          : "review";
  useEffect(() => {
    if (open && open !== wanted)
      screens.go({ view: viewOf(open) }, { way: "", instead: true });
  }, [open, wanted]);
  return { step: open, moved };
}
