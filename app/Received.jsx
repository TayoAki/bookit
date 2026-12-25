// What a store says once somebody sent it a booking or asked for a quote.
import * as I from "lucide-react";
import SignAgreement, { Secure } from "./Sign";
import { land, QuoteReceipt } from "./Quotes.jsx";

export default function Received(props) {
  const { s, our, money, busy, receipt, payCard, returned, browse } = props;
  if (receipt.asked)
    return <QuoteReceipt name={s.name} receipt={receipt} done={browse} />;
  return (
    <article className="receipt">
      <I.CircleCheck />
      <h1 ref={land} tabIndex={-1}>
        Request #{receipt.id} received.
      </h1>
      {returned === "canceled" && receipt.card && (
        <p role="status" className="payNote">
          Your payment was not finished. We are still holding your request for
          now.
        </p>
      )}
      <p>
        {receipt.card
          ? receipt.card.full
            ? "Pay the booking deposit of " +
              money(receipt.card.amount) +
              " to hold your date. The other " +
              money(receipt.card.full - receipt.card.amount) +
              ` is due before your ${our.booking}.`
            : "Pay now to hold your date."
          : "Contact " +
            s.email +
            (receipt.owes?.now && receipt.owes.now < receipt.owes.all
              ? " to pay the booking deposit of " +
                money(receipt.owes.now) +
                " and confirm."
              : " to confirm" +
                (s.deliveryOnly || receipt.delivery ? "." : " pickup."))}
      </p>
      {receipt.sign && <SignAgreement sign={receipt.sign} />}
      {receipt.card && (
        <div className="row payRow">
          {[receipt.card.amount, receipt.card.full]
            .filter(Boolean)
            .map((amount, i) => (
              <button
                key={amount}
                className={i ? "" : "primary"}
                disabled={busy}
                onClick={() => payCard(amount)}
              >
                {i
                  ? "Pay all " + money(amount) + " now"
                  : "Pay " +
                    money(amount) +
                    (receipt.card.full ? " deposit" : "") +
                    " by card"}
              </button>
            ))}
        </div>
      )}
      {receipt.card && receipt.mailed && (
        <p>
          Not paying now? A link to pay also goes to {receipt.mailed} by email.
        </p>
      )}
      {receipt.card && <Secure store={s.name} />}
      <button onClick={browse}>Browse {our.things}</button>
    </article>
  );
}
