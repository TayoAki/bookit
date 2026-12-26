// What a store answers somebody who sent it something: the parts that "Request received"
// (Received.jsx), the page of a payment link (app/balance) and the one with Square's card field
// (app/pay/card) have in common. The words come from sums.js, due.js and pay/card/says.js.
import * as I from "lucide-react";
import { CartIcon, Mark, ScreenHead } from "./parts";
import SignAgreement from "./Sign";
import { listAmount } from "./sums";

// The form that was sent is gone: a screen reader reads what became of it.
export const land = (el) => el?.focus({ preventScroll: true });

// The number, what it is and one sentence. With `good` a check mark stands above them.
export function Headline({ v, good, focus }) {
  return (
    <div className={"headline" + (good ? " good" : "")}>
      {good && (
        <span className="wentWell" aria-hidden="true">
          <I.Check />
        </span>
      )}
      <h1 ref={focus} tabIndex={-1}>
        <span className="eyebrow">{v.eyebrow}</span> {v.title}
      </h1>
      {v.text && <p>{v.text}</p>}
    </div>
  );
}
// The top of a page of its own, with the way back to the store. A store that takes no bookings now has no
// page to go to. A computer has the store's name there, and what the page is below it.
export function Top({ d, title }) {
  const { shop, look, store } = d,
    logo = look?.logo ? "/files?id=" + look.logo : "",
    cart = shop && (
      <a
        className="iconButton"
        href={shop + (shop.includes("?") ? "&" : "?") + "view=cart"}
        aria-label="Cart"
      >
        <CartIcon />
      </a>
    );
  return (
    <>
      <div className="linkHead">
        <ScreenHead
          back={shop && (() => location.assign(shop))}
          // Beside the name of the store as its mark, without a logo its first letter.
          mark={logo || (title === store ? "" : undefined)}
          of={store}
          title={title}
        >
          {cart}
        </ScreenHead>
      </div>
      <header className="linkTop">
        {logo && <Mark src={logo} />}
        <b className="grow">{shop ? <a href={shop}>{store}</a> : store}</b>
        {cart}
      </header>
    </>
  );
}
// What came of the card page they were on. `back` is how they left it.
export const Notice = ({ text, back }) =>
  text && (
    <p
      role="status"
      className={"note " + (back === "canceled" ? "warn" : "good")}
    >
      {text}
    </p>
  );
// Where it stands: what is done, what comes now and what comes then.
export const Steps = ({ list }) => (
  <ol className="stands">
    {list.map((v, i) => (
      <li
        key={i}
        className={v.state}
        aria-current={v.state === "now" ? "step" : undefined}
      >
        <i aria-hidden="true">{v.state === "done" ? <I.Check /> : i + 1}</i>
        <div>
          <b>
            {v.state === "done" && <span className="offscreen">Done: </span>}
            {v.title}
          </b>
          {v.text && <p>{v.text}</p>}
        </div>
      </li>
    ))}
  </ol>
);
// Lines of an order as a list of money has them. What comes off has a real minus.
export const rowsOf = (list, currency) =>
  list.map((v) => [
    v.text,
    (v.amount < 0 ? "\u2212" : "") + listAmount(Math.abs(v.amount), currency),
  ]);
// The agreement that is still to be signed, on its own card.
export const Agreement = ({ v, sign, primary }) => (
  <section className="card">
    <h2>{v.title}</h2>
    <p>{v.text}</p>
    <SignAgreement {...{ sign, primary }} />
  </section>
);
const icons = { call: I.Phone, email: I.Mail, pay: I.CreditCard };
// A button of the bar, or a link that calls or writes to the store. The first one is the large
// one. A computer cannot call, so the number stands there for it.
export function Act({ v, main, busy, act }) {
  const Icon = main && icons[v.does],
    inside = (
      <>
        {Icon && <Icon aria-hidden="true" />}
        <span>{v.text}</span>
      </>
    );
  return v.href ? (
    <>
      <a className={main ? "button primary" : "link"} href={v.href}>
        {inside}
      </a>
      {main && v.to && <small className="reachBy">{v.to}</small>}
    </>
  ) : (
    <button
      type="button"
      className={main ? "primary" : "link"}
      disabled={busy}
      onClick={() => act(v)}
    >
      {inside}
    </button>
  );
}
