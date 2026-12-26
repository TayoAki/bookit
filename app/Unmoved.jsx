// What an order says on top when Stripe or Square did not move money as the store asked, a customer
// who still waits for a refund or a deposit that is still on hold, and where only the store can
// find out what became of a payment; and what to do next (refunds.js). `again(pi)` is the
// owner's button to refund that card payment once more.
import { cardsBy } from "./cards";
import { fullDay, HOLD_DAYS } from "./lib";
import { failedRefunds, inDoubt, stuckHold, toLook } from "./refunds";
import { useWords } from "./useWords";
const said = (list) => list.filter(Boolean).join(" ");

export default function Unmoved({ o, person, money, may, busy, again, send }) {
  const our = useWords(),
    hold = stuckHold(o),
    at = cardsBy(o.authorization);
  return (
    <>
      {failedRefunds(o).map((v) =>
        v.left ? (
          <div className="payNote warnNote screenOnly" key={v.pi}>
            <b>
              {person.name} still waits for {money(v.left)}.
            </b>
            <span>
              {said([
                v.unsure
                  ? `On ${fullDay(v.date)} Relay asked ${cardsBy(v.pi)} to refund ${money(v.amount)} to the card, and ${cardsBy(v.pi)} does not let Relay see whether that worked.`
                  : `The refund of ${money(v.amount)} to the card failed on ${fullDay(v.date)}.`,
                v.amount > v.left + v.way
                  ? `${money(v.amount - v.left - v.way)} of it went back since.`
                  : !v.unsure && !v.way && "That money is still with you.",
                v.way > 0 &&
                  `${money(v.way)} of it is on its way to the card again.`,
                v.other > 0 &&
                  `Since then ${money(v.other)} of another card payment went back. If that was for this, ${v.other < v.left ? "only " + money(v.left - v.other) : "nothing"} is left to give back.`,
              ])}
            </span>
            <span>
              {said([
                v.unsure && `Look in your ${cardsBy(v.pi)} dashboard first.`,
                again
                  ? "Refund it to the card again."
                  : "The owner can refund it to the card again.",
                // What was kept of a deposit goes back to its card only (byHand).
                !v.deposit &&
                  may("payment") &&
                  "If you give it back another way, record that with “Record a refund”.",
              ])}
            </span>
            {may("noRefund") && (
              <div className="row actions">
                {again?.(v.pi)}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    window.confirm(
                      `Is nothing to be given back to ${person.name} any more? Use this when they changed their mind, or have the ${money(v.left)} already. No money moves, and nobody gets an email. The payments of this order stay as they are.`,
                    ) &&
                    send(
                      { op: "noRefund", id: o.id, pi: v.pi },
                      "Nothing is left to give back",
                    )
                  }
                >
                  Nothing to give back any more
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="screenOnly" key={v.pi}>
            {money(v.way)} is on its way to the card again, after a refund that
            failed. If this one fails too, Relay says so here and on Overview.
          </p>
        ),
      )}
      {toLook(o).map((v) => {
        const [question, text] = inDoubt(v, person.name, money);
        return (
          <div className="payNote warnNote screenOnly" key={v.pi}>
            <b>{question}</b>
            <span>{text}</span>
            {may("looked") && (
              <div className="row actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    window.confirm(
                      "Is this settled? Relay then stops asking about it. No money moves, and nobody gets an email.",
                    ) &&
                    send(
                      { op: "looked", id: o.id, pi: v.pi },
                      "Nothing is left to look at",
                    )
                  }
                >
                  I looked at it
                </button>
              </div>
            )}
          </div>
        );
      })}
      {hold && (
        <div className="payNote warnNote screenOnly">
          <b>
            The deposit of {money(o.heldNow ?? o.deposit)}{" "}
            {hold.op === "release"
              ? `is still held on the ${our.whose("person")} card.`
              : "is not yours yet."}
          </b>
          <span>
            {said([
              hold.unsure
                ? `On ${fullDay(hold.date)} Relay asked ${at} to ${hold.op === "release" ? "release" : "keep"} it, and ${at} does not let Relay see whether that worked. Look in your ${at} dashboard first.`
                : `${at} did not ${hold.op === "release" ? "release" : "keep"} it on ${fullDay(hold.date)}.`,
              again
                ? "Release or keep it under Security deposit."
                : "The owner can release or keep it under Security deposit.",
              `The hold ends by itself after about ${HOLD_DAYS} days.`,
            ])}
          </span>
        </div>
      )}
    </>
  );
}
