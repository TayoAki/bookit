// The cart and the way to book it, in three steps with an address each: what and when
// (Review.jsx), who and where to (Details.jsx), and the terms and the button that sends it
// (Confirm.jsx). This is what they stand in: the head, the bar with the steps, the sums at the
// side of a computer and the button at the bottom. It checks a step before it goes on, and
// brings somebody to the step that a refusal of the store is about. What the steps hold and
// what is wrong in them is worked out in steps.js.
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { answerCharge, answerRows } from "./questions";
import { asDelivered, renewed } from "./cart";
import { duration, onlyDelivered } from "./lib";
import {
  check,
  faultAt,
  otherWay,
  promise,
  stepAfter,
  stepBefore,
  stepsOf,
  toKeep,
  viewOf,
} from "./steps";
import { listAmount, sums } from "./sums";
import { track } from "./track";
import { useWords } from "./useWords";
import { applied, unapplied } from "./Coupon";
import { cartFull } from "./Limit.jsx";
import { BottomBar, Empty, Note, ScreenHead, StepBar } from "./parts";
import Review, { Sums } from "./Review.jsx";
import Details from "./Details.jsx";
import Confirm, { Summary } from "./Confirm.jsx";

// Brings the first thing that is wrong into view, with the keyboard in it.
const toFault = (box, { field, question, item }) =>
  requestAnimationFrame(() => {
    const at =
      box?.querySelector(
        `[data-at="${[field, question ?? item].filter(Boolean).join("-")}"]`,
      ) || box?.querySelector(`[data-at="${field}"]`);
    if (!at) return;
    const el = at.matches("input,select,textarea,button,[tabindex]")
      ? at
      : at.querySelector(
          "input:enabled:not(.offscreen),select,textarea,button:enabled",
        );
    el?.focus({ preventScroll: true });
    at.scrollIntoView({ block: "center" });
  });

export default function Cart(props) {
  const { d, s, app, cart, basket, inCart, checking, away, trip } = props,
    { typed, remember, screens, step, moved, picked, leave, storeNow } = props,
    { busy, send, load, error, warning, x, money } = props,
    { r, now, all, open, asking, answers } = props,
    our = useWords(),
    // What is typed outside of the cart, and what is ticked: only here, so that whoever comes
    // back later has to agree again.
    [form, fill] = useState(() => ({ ...typed.current })),
    [shown, reveal] = useState(moved ? step : ""), // the step whose faults are said
    [no, refuse] = useState(null), // what the store said no to, and at which field
    [seen, look] = useState(null), // the price and the items before the last step
    [going, go] = useState(false),
    [wants, want] = useState(null), // {id, n}: more of an item than there are
    box = useRef(),
    title = useRef(),
    aim = useRef(null), // the fault to go to once it is on the page
    more = {
      ...{ now: storeNow, checking },
      ...{ far: away.far, failed: away.failed },
    },
    faults = check(step, d, cart, form, more),
    all3 = stepsOf(d, cart, form, { at: step, far: away.far }),
    here = all3.find((v) => v.id === step),
    // One press, and it is wrong: until then nobody is told off for an empty field.
    said = [
      ...(no?.step === step ? [no] : []),
      ...(shown === step ? faults.filter((v) => !v.wait) : []),
    ],
    // What to say at a field, or at one of the questions or the items.
    fault = (field, id) =>
      said.find(
        (v) =>
          v.field === field &&
          (id === undefined || (v.question ?? v.item) === id),
      )?.text || "",
    change = (v) => {
      fill((old) => ({ ...old, ...v }));
      remember(toKeep({ ...typed.current, ...v }));
      // What was wrong is being mended.
      if (no) refuse(null);
      // That they fill in the form counts, not what they write.
      if ("name" in v || "phone" in v) track(d.visits, "checkout_started");
    },
    to = (id, way = app ? "in" : "") =>
      screens.go({ view: viewOf(id) }, { way });
  // Somebody who came to another step reads it from its top. One who was sent there because
  // something is wrong gets to that.
  const was = useRef("");
  useEffect(() => {
    if (moved) {
      reveal(step);
      aim.current ||= {};
    } else if (was.current !== step && !aim.current)
      title.current?.focus({ preventScroll: true });
    was.current = step;
  }, [step, moved]);
  useEffect(() => {
    if (!aim.current) return;
    const at = aim.current.field ? aim.current : said[0];
    if (!at) return;
    aim.current = null;
    toFault(box.current, at);
  });
  // The first thing that is wrong, said and in view.
  const stop = (v) => {
    aim.current = v;
    reveal(step);
  };
  async function forward() {
    if (busy || going) return;
    refuse(null);
    // A code that nobody applied counts as meant: the total has to be right before they go on.
    if (step === "review" && unapplied(cart) && !s.noCodes) {
      aim.current = { field: "coupon" };
      return inCart(applied(cart));
    }
    const wrong = faults.filter((v) => !v.wait);
    if (wrong.length) return stop(wrong[0]);
    if (faults.length) return;
    if (step === "confirm") return book();
    if (step === "details") {
      // The last step shows the prices of now, and what is gone.
      go(true);
      const fresh = await load(true);
      go(false);
      if (!fresh) return;
      look({ all, lines: cart.lines });
    }
    to(stepAfter(step));
  }
  async function book() {
    const answer = await send({
      // The sign-in they came with can be over by now. Then it is a guest who sends it.
      name: d.profile?.name || form.name,
      phone: form.phone ?? d.profile?.phone,
      note: form.note,
      website: form.website,
      ...(cart.delivery ? { address: form.address ?? d.profile?.address } : {}),
      ...Object.fromEntries(
        ["accepted", "offers", "texts"].flatMap((k) =>
          form[k] ? [[k, "on"]] : [],
        ),
      ),
      ...cart,
      email: d.profile?.email || cart.email,
      op: "request",
      quote: asking,
      answers: answerRows(cart.answers),
      // What the answers cost when the customer saw them.
      charges: answerCharge(answers, cart.lines),
      // What the customer saw, or null when we could not say.
      feeSeen: !trip ? undefined : trip.waiting ? null : trip.fee,
      seen: open ? undefined : { total: all, now, deposit: r.deposit },
    });
    if (answer?.refused) await refused(answer.refused);
  }
  // The store said no: at the button, or at the field it is about, in the step that has it.
  async function refused(answer) {
    const v = faultAt(answer, d, cart),
      fresh = v.reload && (await load(true));
    if (!v.step) return error(v.text);
    if (fresh) {
      const lines = renewed(cart.lines, fresh.products),
        must =
          fresh.settings.deliveryOnly ||
          onlyDelivered(lines, fresh.products).length > 0,
        next = asDelivered({ ...cart, lines }, must);
      // Only prices moved, and nothing is missing: the total here is right again.
      if (
        JSON.stringify(lines) !== JSON.stringify(cart.lines) &&
        ["review", "details"].every(
          (id) => !check(id, fresh, next, form, more).length,
        )
      ) {
        look({ all, lines: cart.lines });
        return refuse({ step: "confirm", field: "price", text: "" });
      }
    }
    refuse(v);
    aim.current = v;
    if (v.step !== step) to(v.step, "");
  }
  const ended = x.ended && !d.profile && (
    <div role="alert">
      <Note kind="warn" icon={I.CircleAlert} title="Your sign-in has ended">
        {s.accounts === "Optional"
          ? "Sign in again, or go on without it. Check the price first."
          : "Sign in again to go on."}
      </Note>
    </div>
  );
  // What is another way than before they came to the last step.
  const lost = (seen?.lines || []).filter(
      (l) => !cart.lines.some((v) => v.id === l.id),
    ),
    news = step === "confirm" &&
      seen &&
      (lost.length > 0 || all !== seen.all) && (
        <div role="alert">
          <Note
            kind="warn"
            icon={I.CircleAlert}
            title={
              lost.length
                ? `Your ${our.booking} has changed`
                : "The price has changed"
            }
          >
            {lost.map((l) => (
              <p key={l.id}>
                {l.name} is no longer available and was taken out.
              </p>
            ))}
            {all !== seen.all && (
              <p>
                The total is now {money(all)}. It was {money(seen.all)}.
              </p>
            )}
          </Note>
        </div>
      );
  // What keeps them from booking may keep nobody from asking for a quote (otherWay).
  const other = otherWay(step, d, cart, form, {
      ...more,
      short: !!wants && cart.lines.some((l) => l.id === wants.id),
    }),
    turn = () => {
      refuse(null);
      want(null);
      basket((v) => ({
        ...v,
        quote: !asking,
        lines: v.lines.map((l) =>
          !asking && l.id === wants?.id ? { ...l, qty: wants.n } : l,
        ),
      }));
    };
  const work = {
      ...{ ...props, form, change, fault, said, money },
      over:
        s.quotes === "Beside" && !asking
          ? (id, n) => want(n ? { id, n } : null)
          : undefined,
    },
    empty = !cart.lines.length,
    gate = step === "details" && s.accounts === "Checkout" && !d.profile,
    bill = !empty && sums(d, cart, { far: away.far, at: step }),
    waits = faults.length > 0 && faults.every((v) => v.wait),
    dated = duration(r) > 0,
    // What a phone has at the bottom, and a computer below the sums at the side.
    ends = (
      <>
        {warning}
        {/* What is about none of the fields. */}
        {no?.step === step &&
          ["price", "quote", "account"].includes(no.field) &&
          no.text && (
            <p role="alert" className="fault" data-at={no.field} tabIndex={-1}>
              {no.text}
            </p>
          )}
        <button className="primary" disabled={busy || going || waits}>
          {step === "review" && <I.ChevronRight aria-hidden="true" />}
          {busy
            ? "Sending…"
            : going || (waits && step === "details")
              ? "Checking…"
              : here.button}
        </button>
        {step === "review" && <small>{here.under}</small>}
        {other && (
          <button
            type="button"
            className="link coOther"
            disabled={busy || (!asking && !!cartFull(d, cart, true))}
            onClick={turn}
          >
            {other}
          </button>
        )}
      </>
    ),
    bar =
      !empty &&
      !gate &&
      (app ? (
        <BottomBar
          amount={
            step === "details" &&
            (dated ? listAmount(all, s.currency || "USD") : "\u2014")
          }
          note={open ? "Before delivery" : "Estimated total"}
        >
          {ends}
        </BottomBar>
      ) : (
        <div className="coEnd">{ends}</div>
      )),
    Step = { review: Review, details: Details, confirm: Confirm }[step],
    back = () =>
      screens.back(
        stepBefore(step) ? { view: viewOf(stepBefore(step)) } : props.offers,
      );
  return (
    <div className={"checkout " + step}>
      {app ? (
        <ScreenHead title={here.head} back={back}>
          <button
            type="button"
            className="iconButton"
            aria-label={`Cart (${picked})`}
            aria-current={step === "review" ? "page" : undefined}
            // In the cart itself it leads to its top.
            onClick={() => to("review", "")}
          >
            <I.ShoppingCart aria-hidden="true" />
          </button>
        </ScreenHead>
      ) : (
        <button type="button" className="link coBack" onClick={back}>
          <I.ChevronLeft aria-hidden="true" />
          {stepBefore(step) ? "Back" : "Continue browsing"}
        </button>
      )}
      <form
        ref={box}
        className="coPage"
        // The faults are said at their fields, in our own words.
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          forward();
        }}
      >
        <div className="coTop">
          <StepBar
            steps={all3.map((v) => v.name)}
            now={all3.indexOf(here)}
            go={(i) => to(all3[i].id, "")}
          />
          <h1 ref={title} tabIndex={-1}>
            {empty ? "Your cart is empty" : here.title}
          </h1>
          {!empty && <p>{here.text}</p>}
          {x.hint && step === "review" && <p role="status">{x.hint}</p>}
        </div>
        {empty ? (
          <div className="coMain">
            <Empty action={leave} text={`Browse ${our.things}`}>
              What you add is kept here until you book it.
              {props.receipt && (
                <button
                  type="button"
                  className="link"
                  onClick={() => screens.go({ view: "received" }, { way: "" })}
                >
                  See request #{props.receipt.id}
                </button>
              )}
            </Empty>
          </div>
        ) : (
          <>
            <div className="coMain">
              {ended}
              {step !== "confirm" && (
                // There before it says anything, so that a screen reader hears it.
                <div role="status" className="coWay">
                  {asking && s.quotes === "Beside" && (
                    <Note icon={I.Info} title={promise(d, cart).title}>
                      {promise(d, cart).text}
                    </Note>
                  )}
                </div>
              )}
              <Step {...work} {...{ bill, news, here }} />
            </div>
            {app ? (
              bar
            ) : (
              <aside className="coSide" aria-label="Price">
                {step === "confirm" ? (
                  <Summary {...work} {...{ bill }} />
                ) : (
                  <Sums {...work} {...{ bill }} coupon={step === "review"} />
                )}
                {bar}
              </aside>
            )}
          </>
        )}
      </form>
    </div>
  );
}
