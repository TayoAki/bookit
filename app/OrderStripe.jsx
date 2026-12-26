// What the owner does with a customer's card on the page of an order: ask for a payment, hold
// the security deposit, give money back. Stripe moves the money. Every question has a dialog of
// its own, and what came of it then stands in the card of the page that it was asked in.
import { useState } from "react";
import {
  awaited,
  cover,
  firstDue,
  fullDay,
  HOLD_DAYS,
  holdMayLapse,
  keptFor,
  missingCharge,
  missingDue,
  total,
} from "./lib";
import { cash } from "./areas";
import CopyLink from "./CopyLink";
import Modal from "./Modal";
import { isOver, StillOwed } from "./OrderLife";
import { toCard } from "./refunds";
import { useWords } from "./useWords";
import { about } from "./Workspace";

// `v` is what is asked: {op, card, title, text, button} and, where there is an amount to
// choose, {max, start}. Money that goes back or is kept has {pi, note, deposit} too.
export function useStripe({ d, o, load }) {
  const [v, open] = useState(null),
    [busy, wait] = useState(false),
    // {card, text, bad, link}: what the last one ended with.
    [said, say] = useState(null);
  async function ask(b, card) {
    wait(true);
    say(null);
    try {
      const r = await about("/pay", { id: o.id, ...b }, d);
      await load();
      open(null);
      say({ card, text: r.message, link: r.link });
    } catch (e) {
      // Refused as a whole: this may be another business by now, and then the page says so.
      if (e.status === 403) load();
      // A dialog says itself what went wrong in it.
      say({ card, text: e.message, bad: true });
    } finally {
      wait(false);
    }
  }
  return {
    on: d.workspace.kind === "Owner",
    busy,
    said,
    ask,
    open: (next) => {
      say(null);
      open(next);
    },
    dialog: v && (
      <Modal
        className="boxes"
        title={v.title}
        close={() => !busy && open(null)}
        // Asks before it closes once an amount or a reason was typed.
        typed=""
      >
        <Asked
          {...{ d, o, v, busy }}
          wrong={said?.bad && said.text}
          ask={(b) => ask({ op: v.op, ...b }, v.card)}
        />
      </Modal>
    ),
  };
}
// What came of it, in the card it belongs to.
export function StripeSaid({ stripe, card }) {
  const { said } = stripe;
  if (said?.card !== card || !(said.text || said.link)) return null;
  return (
    <div className="payNote" role={said.bad ? "alert" : "status"}>
      <span>{said.text}</span>
      {said.link && (
        <CopyLink label="Link to pay" link={said.link}>
          Copied. Whoever has this link can pay for the order.
        </CopyLink>
      )}
    </div>
  );
}

function Asked({ d, o, v, busy, wrong, ask }) {
  const our = useWords(),
    [amount, type] = useState(v.start ? (v.start / 100).toFixed(2) : ""),
    keeps = v.op === "capture",
    back = v.op === "refund",
    given = Math.round(Number(amount) * 100),
    sum = given > 0 && cash(d.settings, given),
    // What is left of a kept deposit once this went back.
    rest = back && v.deposit && { ...o, kept: Math.max(0, o.kept - given) };
  if (rest) cover(rest, 0);
  const again = rest && sum && (o.covered || 0) - rest.covered;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        ask({
          ...(v.max ? { amount: given } : {}),
          ...(v.amount ? { amount: v.amount } : {}),
          pi: v.pi,
          ...(keeps ? { reason: f.get("reason") } : {}),
          ...(f.get("owed") ? { owed: f.get("owed") === "yes" } : {}),
        });
      }}
    >
      {v.text && <p>{v.text}</p>}
      {v.note && <p>{v.note}</p>}
      {v.max > 0 && (
        <label>
          Amount in {d.settings.currency || "USD"}
          <input
            type="number"
            inputMode="decimal"
            data-focus
            required
            min=".01"
            max={v.max / 100}
            step=".01"
            value={amount}
            onChange={(e) => type(e.target.value)}
          />
          <small>Up to {cash(d.settings, v.max)}.</small>
        </label>
      )}
      {keeps && (
        <>
          <label>
            What do you keep it for?
            <input name="reason" required maxLength={150} />
            <small>
              The {our.person} reads this in an email and on their payment page.
            </small>
          </label>
          {given < v.max && sum && (
            <p>
              The other {cash(d.settings, v.max - given)} is let go. It cannot
              be taken later.
            </p>
          )}
        </>
      )}
      {back && !v.deposit && o.status !== "Canceled" && (
        <StillOwed over={isOver(o)} />
      )}
      {again > 0 && (
        <p>
          The deposit paid for missing or broken {our.items}.{" "}
          {cash(d.settings, again)} of that is then left to pay.
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy
          ? "Asking Stripe…"
          : keeps
            ? "Keep " + (sum || "")
            : back
              ? "Refund " + (sum || "") + " to the card"
              : v.button || v.title}
      </button>
      {wrong && <p role="alert">{wrong}</p>}
    </form>
  );
}

// The question of a refund to the card, for one payment or for the one that fits best.
export function refundOf(o, pi) {
  const v = toCard(o, pi);
  return (
    v && { op: "refund", card: "payment", title: "Refund to the card", ...v }
  );
}
// Once a plan is over Stripe can still end what is open and give money back (server/cards.mjs).
const over = (d) => !!d.workspace.standing?.over;

// ---- The buttons in the card "Payment"
export function CardPayments({ d, o, stripe }) {
  const our = useWords(),
    { on, busy, ask, open } = stripe,
    left = total(o) - o.paid,
    ready = d.workspace.connected && left >= 50 && !over(d),
    // There money can only go back.
    off = ["Canceled", "Draft"].includes(o.status),
    card = "payment",
    remind = !off && ready && (
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          open({
            op: "remind",
            card,
            title: "Email a payment link",
            text: `The ${our.person} can pay from it any time until the booking is paid. You can also copy the link and send it yourself.`,
            button: "Email the link",
          })
        }
      >
        Email a payment link
      </button>
    );
  if (!on) return null;
  if (o.awaiting)
    return (
      <>
        <p role="status">
          Relay asked Stripe to {awaited(o, (v) => cash(d.settings, v))} and has
          no answer yet. It keeps asking. Do not do it in Stripe as well.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => ask({ op: "sync" }, card)}
        >
          Ask Stripe now
        </button>
      </>
    );
  if (o.checkout)
    return (
      <>
        {remind}
        <a
          className="button"
          href={o.checkout.url}
          target="_blank"
          rel="noreferrer"
        >
          Open the card page ↗
        </a>
        <button
          type="button"
          disabled={busy}
          onClick={() => ask({ op: "sync" }, card)}
        >
          Check payment status
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            open({
              op: "expire",
              card,
              title: "Expire link",
              text: `The ${our.person} can no longer pay on this card page. Relay looks first whether they did.`,
            })
          }
        >
          Expire link
        </button>
      </>
    );
  return (
    <>
      {remind}
      {!off && ready && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            open({
              op: "charge",
              card,
              title: "Take a card payment now",
              text: `Makes a card page that stays open for 30 minutes. The ${our.person} gets it by email, and you can open it here for somebody at the counter. Until it is paid or has ended, nothing else about the order can change.`,
              max: left,
              start: firstDue(d.settings, o) || undefined,
              button: "Make the card page",
            })
          }
        >
          Take a card payment now
        </button>
      )}
      {o.payments
        ?.filter((p) => p.remaining > 0)
        .map((p) => (
          <button
            type="button"
            key={p.pi}
            disabled={busy}
            onClick={() => open(refundOf(o, p.pi))}
          >
            Refund up to {cash(d.settings, p.remaining)} to the card
          </button>
        ))}
    </>
  );
}

// ---- The same in the card "Security deposit". A viewer or a clerk only reads how it stands.
export function CardDeposit({ d, o, stripe }) {
  const our = useWords(),
    { on, busy, open } = stripe,
    card = "deposit",
    off = ["Canceled", "Draft"].includes(o.status),
    may = on && !o.awaiting && !o.checkout,
    // The pieces that did not come back are paid for, so nothing is left to keep a deposit
    // for.
    settled = missingCharge(o) > 0 && !missingDue(o),
    free = !off && !!o.deposit && !o.held && !o.kept;
  return (
    <>
      {o.kept > 0 && (
        <p>
          Security deposit kept · {cash(d.settings, o.kept)}
          {keptFor(o) && " · " + keptFor(o)}
        </p>
      )}
      {o.holdLapsed && !o.held && (
        <p role="alert">
          The deposit hold expired on {fullDay(o.holdLapsed)}. Authorize it
          again if you still need it.
        </p>
      )}
      {free && o.holdAsked && (
        <p>
          You asked for the deposit on {fullDay(o.holdAsked)}. The {our.person}{" "}
          has not authorized it yet. The link in that email keeps working.
        </p>
      )}
      {o.authorization && o.heldAt && (
        <p>
          Deposit held since {fullDay(o.heldAt)}. Card holds last about{" "}
          {HOLD_DAYS} days.
        </p>
      )}
      {o.authorization && settled && (
        <p>The missing or broken {our.items} are paid. Release the deposit.</p>
      )}
      {may && o.authorization && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              open({
                op: "release",
                card,
                title: "Release deposit",
                text: `Stripe lets go of the ${cash(d.settings, o.deposit)} on the ${our.whose("person")} card. You cannot take it after that.`,
              })
            }
          >
            Release deposit
          </button>
          {!over(d) && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                open({
                  op: "capture",
                  card,
                  title: "Capture deposit",
                  max: o.deposit,
                  // What is charged for missing pieces and not paid yet, if anything.
                  start: missingCharge(o)
                    ? Math.min(o.deposit, missingDue(o))
                    : o.deposit,
                  note:
                    settled &&
                    `The missing or broken ${our.items} are paid already. This comes on top.`,
                })
              }
            >
              Capture deposit
            </button>
          )}
        </>
      )}
      {may && !over(d) && free && o.deposit >= 50 && d.workspace.connected && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            open({
              op: "hold",
              card,
              title: "Authorize deposit",
              amount: o.deposit,
              text:
                `The ${our.person} gets an email with a card page for ${cash(d.settings, o.deposit)}. It is held on their card, and no money moves.` +
                (holdMayLapse(o)
                  ? ` Card holds last about ${HOLD_DAYS} days and this ${our.booking} ends ${fullDay(o.end)}, so a hold placed now may lapse before the return.`
                  : ""),
              button: "Make the card page",
            })
          }
        >
          Authorize deposit
        </button>
      )}
    </>
  );
}
