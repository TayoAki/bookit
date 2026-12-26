// What leaves the store on paper. It is printed on its own and from its first line on: a
// dialog goes on the paper only as far as it is scrolled (@media print in style.css).
import { createPortal } from "react-dom";
import { PrintedFields } from "./Fields";
import { fullDay, spanText } from "./lib";
import { place } from "./areas";
import { byCard } from "./cards";
import { paymentsOf } from "./figures";
import { useWords } from "./useWords";
export const Printed = ({ children }) =>
  createPortal(<div className="paper">{children}</div>, document.body);
export function PaperHead({ d, title, day, name }) {
  const { address, phone } = d.workspace.contact;
  return (
    <header>
      <div>
        <h1>{name || d.settings.name}</h1>
        {[address, phone, d.settings.email].filter(Boolean).map((v) => (
          <p key={v}>{v}</p>
        ))}
      </div>
      <div>
        <h2>{title}</h2>
        <p>{fullDay(day)}</p>
      </div>
    </header>
  );
}
// By the day they were paid. A refund that did not go through is left out, with the entry that
// takes it back, and so is what is only a sum, from before each was listed.
const paidRows = (o) =>
  paymentsOf(o).filter(
    (p) => p.i >= 0 && !p.reversed && p.note !== "Refund failed",
  );
// An invoice, a quote or a contract as the customer gets it: nothing in it that the store
// writes for itself, such as notes and tags. `person` and `billing` are their name and
// address as a document kept them, `paid` and `due` are as of now, and `less` is what came
// off the price since.
export function CustomerPaper(props) {
  const { d, kind, order: o, billing, paid, due, less, terms } = props,
    { price, money, children } = props,
    our = useWords(),
    list = paidRows(o),
    them = d.people.find((p) => p.id === o.c) || {};
  return (
    <div className="customerPaper">
      <PaperHead {...props} />
      {children}
      <section>
        <div>
          <small>For</small>
          <b>{props.person || them.name}</b>
          {(billing || them.address) && (
            <p className="asTyped">{billing || them.address}</p>
          )}
          {them.phone && <p>{them.phone}</p>}
          {them.email && <p>{them.email}</p>}
        </div>
        <div>
          <small>When</small>
          <b>{spanText({ ...o, timed: !!o.fromTime })}</b>
          {o.delivery && place(o) && <p>Delivery to {place(o)}</p>}
        </div>
      </section>
      <PrintedFields order={o} kind={kind} />
      {price(
        {
          ...o,
          // What a missing piece costs is not on the bill before the store has decided.
          missing: o.missing?.filter((l) => l.amount != null),
          // A quote or a contract says what was agreed on, whatever came of it.
          ...(kind !== "Invoice" && { held: true, kept: 0 }),
        },
        kind === "Invoice" && (
          <dl>
            {list.map((p, i) => (
              <div key={i}>
                <dt>
                  {p.amount < 0 ? "Paid back" : "Paid"} on {fullDay(p.date)}
                  {p.method && " · " + (byCard(p) ? "Card" : p.method)}
                </dt>
                <dd>{money(Math.abs(p.amount))}</dd>
              </div>
            ))}
            {list.length !== 1 && (
              <div>
                <dt>Paid{list.length > 1 && " in all"}</dt>
                <dd>{money(paid)}</dd>
              </div>
            )}
            {less > 0 && (
              <div>
                <dt>Price adjustment since</dt>
                <dd>−{money(less)}</dd>
              </div>
            )}
            <div className={due ? "owed" : ""}>
              <dt>Left to pay</dt>
              <dd>{money(due)}</dd>
            </div>
          </dl>
        ),
      )}
      {o.status === "Canceled" && <p>This {our.booking} is canceled.</p>}
      {terms && <p className="asTyped">{terms}</p>}
      {kind === "Contract" && !props.own && (
        <p>Signature ______________________</p>
      )}
    </div>
  );
}
