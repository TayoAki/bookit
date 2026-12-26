// The page of one order: how it stands and what comes next, what is in it, who has it, what is
// paid, and everything that can be done with it. What a press asks first is in a dialog above
// it (OrderLife.jsx, Returns.jsx, OrderForm.jsx). It only offers what the server takes now.
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as I from "lucide-react";
import { icons } from "./icons";
import {
  active,
  afterCancel,
  asks,
  blocked,
  clockText,
  currencyAmount,
  firstDue,
  fullDay,
  givenBack,
  handedOver,
  howLong,
  charged,
  lateBy,
  left,
  lineTotal,
  markedLate,
  mostOff,
  openBalance,
  paidFor,
  rainCheck,
  returnable,
  total,
  typed as typedRow,
  unitText,
} from "./lib";
import { paymentsOf } from "./figures";
import { cardsBy } from "./cards";
import { codeNote, rainChecks, shortLine, withoutCharge } from "./ops";
import { farText, place, placeNote } from "./areas";
import { answersOf } from "./questions";
import { stillDue } from "./papers";
import { mostByHand } from "./refunds";
import {
  dayOf,
  deposit,
  fulfillment,
  isPast,
  nextStep,
  notice,
  payment,
  refusal,
  rightsOf,
  stampAt,
  steps,
  undecided,
} from "./states";
import { calm, reveal } from "./here";
import { fmt, when } from "./written";
import Art from "./Art";
import { OrderCrews } from "./Crews";
import { PrintedFields } from "./Fields";
import { labels } from "./Status";
import {
  CardDeposit,
  CardPayments,
  refundOf,
  StripeSaid,
  useStripe,
} from "./OrderStripe";
import { Activity } from "./OrderPapers";
import { CustomerPaper, Printed } from "./Paper";
import { AnswerList } from "./Questions.jsx";
import { QuotePanel } from "./Quotes.jsx";
import { sumRows } from "./Sum";
import { shortLine as itemLine } from "./sums";
import Unmoved from "./Unmoved";
import { CardHead, Note, Onward, Pill } from "./parts";

const Row = ({ name, children, className }) => (
  <div className={className}>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);
// Puts a part of the page in front of somebody, and the keyboard with it.
function goTo(id) {
  const el = document.getElementById("order-" + id);
  if (!el) return;
  el.scrollIntoView({
    block: "center",
    behavior: calm() ? "auto" : "smooth",
  });
  el.focus({ preventScroll: true });
  // On a large screen it was in sight already, and nothing would seem to happen.
  el.dataset.shown = "";
  setTimeout(() => delete el.dataset.shown, 2000);
}

// ---- The stock of a line, beside it: whether there is enough before it goes out, and what
// came back after that.
function stock({ d, short, our }, o, l) {
  const { status } = o,
    gone = o.missing?.find((m) => m.id === l.id)?.qty || 0,
    p = d.products.find((v) => v.id === l.id);
  if (status === "Canceled") return [["Not held", "quiet"]];
  if (l.service) return [["Service", "quiet"]];
  if (["Draft", "Requested", "Reserved"].includes(status)) {
    // What is booked keeps its place. It is only short when stock went missing since.
    const less = short.find((v) => v.o.id === o.id && v.line.id === l.id),
      free = less
        ? less.have
        : status === "Draft" && p
          ? Math.max(0, left(d, p, o.start, o.end, o.id, o))
          : l.qty;
    return [
      !p
        ? ["Not in your list", "quiet"]
        : free >= l.qty
          ? ["Available", "good"]
          : [free ? free + " of " + l.qty + " free" : "Not available", "bad"],
    ];
  }
  // Some can be broken while others are still with the customer.
  const list = [
    gone && [gone + " missing or broken", "bad"],
    l.still && [l.still + " still out", "warn"],
  ].filter(Boolean);
  if (list.length) return list;
  if (l.keep) return [[`With the ${our.person}`, "quiet"]];
  if (status === "Out" && l.still === undefined)
    return [["Checked out", "warn"]];
  return [["Back", "good"]];
}
// "Sat Jan 9", with the year where that could be another one.
const dayName = (today, day) =>
  fmt(day, { weekday: "short" }) + " " + dayOf(day, today);
const Moment = ({ today, day, time }) => (
  <>
    <span>{dayName(today, day)}</span>
    {time && (
      // Where the hour goes on a line of its own, the dot before it is out of sight (order.css).
      <span>
        <span className="dot"> · </span>
        {clockText(time)}
      </span>
    )}
  </>
);

function Details(props) {
  const { d, our, exact, o, may, open, short, busy, send, show } = props,
    { today } = props,
    { out, back } = handedOver(o),
    before = ["Draft", "Requested", "Reserved"].includes(o.status),
    late = back && !markedLate(o) && lateBy(o, stampAt(d, Date.parse(back))),
    tied = active(o) && blocked(d, o),
    missing = short.filter((v) => v.o.id === o.id),
    counted = o.status === "Returned" && returnable(o),
    where = o.delivery && place(o);
  return (
    <section className="card orderCard" id="order-details">
      <CardHead
        title={our.Booking + " details"}
        action={<Pill kind="violet">{o.delivery ? "Delivery" : "Pickup"}</Pill>}
      />
      <div className="orderWhen">
        <div>
          <small>{o.delivery ? "Delivery" : "Pickup"}</small>
          <b>
            <Moment {...{ today }} day={o.start} time={o.timed && o.fromTime} />
          </b>
        </div>
        <div>
          <small>{o.delivery && returnable(o) ? "Collection" : "Return"}</small>
          <b>
            <Moment {...{ today }} day={o.end} time={o.timed && o.toTime} />
          </b>
        </div>
      </div>
      {o.delivery && (
        <p>
          {where ? "Deliver to " + where : "No address yet"}
          {o.area && " · " + o.area}
          {o.distance && " · about " + farText(o.distance.n, o.distance.unit)}
        </p>
      )}
      {active(o) && o.status !== "Out" && placeNote(o) && <p>{placeNote(o)}</p>}
      <OrderCrews {...{ d, busy, send }} id={o.id} />
      {missing.length > 0 && (
        <div className="payNote warnNote">
          <b>You do not have enough for this order.</b>
          {missing.map((v) => (
            <span key={v.line.id}>{shortLine(v)}</span>
          ))}
        </div>
      )}
      {undecided(o) && (
        <div className="payNote warnNote">
          <b>Some of this order did not come back.</b>
          <span>
            The crew counted {o.missing.map(itemLine).join(", ")} missing or
            broken. The {our.person} has not been charged.
          </span>
        </div>
      )}
      <table className="orderItems">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Qty</th>
            <th scope="col">{before ? "Availability" : "Stock"}</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {o.lines.map((l) => {
            return (
              <tr key={l.id}>
                <th scope="row">
                  <div className="orderItem">
                    <Art p={d.products.find((p) => p.id === l.id) || l} />
                    <span>
                      {l.name}
                      {l.keep && <small>Stays with the {our.person}</small>}
                    </span>
                  </div>
                </th>
                <td>
                  <span className="orderTimes" aria-hidden="true">
                    ×{" "}
                  </span>
                  {/* "20 ft" of garland, but only "10" of what is called a chair anyway. */}
                  {l.unit &&
                  !l.name.toLowerCase().includes(l.unit.toLowerCase())
                    ? l.qty + " " + unitText(l.qty, l.unit)
                    : l.qty}
                </td>
                <td>
                  <span className="orderPills">
                    {stock(props, o, l).map(([text, kind]) => (
                      <Pill key={text} kind={kind}>
                        {text}
                      </Pill>
                    ))}
                  </span>
                </td>
                <td>{exact(lineTotal(l, o))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(out || tied || o.over) && (
        <p className="orderSmall">
          {out &&
            `Marked as handed over ${when(stampAt(d, Date.parse(out)))}. `}
          {back &&
            returnable(o) &&
            `Back ${when(stampAt(d, Date.parse(back)))}${late ? ", " + late + " late" : ""}. `}
          {tied &&
            `Tied up from ${when(tied.from)} to ${when(tied.until)}, with setup, travel and cleaning. `}
          {o.over && o.status !== "Canceled" && "Taken past your jobs limit."}
        </p>
      )}
      {!open && (o.status === "Out" || counted) && (
        <div className="orderButtons">
          {o.status === "Out" && may("extend") && (
            <button
              type="button"
              onClick={() => show("Change the return #" + o.id, o)}
            >
              Change the return
            </button>
          )}
          {counted && !undecided(o) && may("count") && (
            <button
              type="button"
              onClick={() => show("Count back in #" + o.id, o)}
            >
              Change the count
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Who({ d, s, our, o, who, person }) {
  const p = who(o) || {},
    answers = answersOf(o, s),
    more = !!(o.note || o.tags || o.fields?.length);
  return (
    <section className="card orderCard" id="order-customer">
      <CardHead
        title={our.Person + " & event"}
        action={<Onward onClick={() => person(p)}>View {our.person}</Onward>}
      />
      <div className="orderWho">
        <div>
          <b>{p.name}</b>
          {p.email && <a href={"mailto:" + p.email}>{p.email}</a>}
          {p.phone && <a href={"tel:" + p.phone}>{p.phone}</a>}
          {!p.email && !p.phone && <p>No email or phone</p>}
          <PrintedFields order={o} />
        </div>
        {(answers.length > 0 || more) && (
          <div>
            <b>{answers.length ? "Checkout answers" : "Notes"}</b>
            <AnswerList list={answers} />
            {o.note && <p className="asTyped">{o.note}</p>}
            {o.tags && <p>Tags · {o.tags}</p>}
          </div>
        )}
      </div>
    </section>
  );
}

function Payment(props) {
  const { d, s, our, money, o, who, prod, may, open, busy } = props,
    { exact, send, show, orderForm, stripe, next } = props,
    all = total(o),
    owed = all - o.paid,
    now = o.upfront > 0 && o.status !== "Canceled" ? firstDue(s, o) : 0,
    how = payment(d, o),
    canceled = o.status === "Canceled",
    // The items stand beside this. One line of them leads to the total when there is more.
    rows = sumRows({ r: o, money: exact, prod, listed: true }),
    more = rows.length > 2 || rows.at(-1)?.[1] !== exact(0),
    codeAgain =
      ["Draft", "Requested", "Reserved"].includes(o.status) && codeNote(d, o),
    given = openBalance(o) > 0 && givenBack(o),
    after = ["Out", "Returned"].includes(o.status),
    pays = !canceled && owed > 0 && may("payment") && !open,
    rain =
      pays && o.status !== "Returned" && o.status !== "Archived"
        ? rainChecks(d, o.c)
        : [],
    extra = after && !open && may("charge"),
    lower = after && !open && mostOff(o) > 0 && asks(o) && may("waive");
  return (
    <section className="card orderCard" id="order-payment" tabIndex={-1}>
      <CardHead
        title="Payment"
        action={how && <Pill kind={how.kind}>{how.word}</Pill>}
      />
      {codeAgain && (
        <div className="payNote warnNote">
          <span>{codeAgain}</span>
          {next.edit && (
            <button
              type="button"
              onClick={() => show("Edit order", { ...orderForm(o), code: "" })}
            >
              Take the code off
            </button>
          )}
        </div>
      )}
      <dl className="moneyRows">
        {o.stay?.for && (
          <p>
            {howLong(o)}, charged for {howLong(charged(o))}
          </p>
        )}
        {more &&
          rows
            .filter(([name, sum]) => name !== "Tax" || sum !== exact(0))
            .map(([name, sum], i) => (
              <Row name={name} key={i} className="part">
                {sum}
              </Row>
            ))}
        <Row name={our.Booking + " total"} className="orderTotal">
          {exact(all)}
        </Row>
        {!canceled && (
          <>
            <Row name="Paid">{exact(o.paid)}</Row>
            {now > 0 && now < owed && (
              <>
                <Row name="Booking deposit due">{exact(now)}</Row>
                <Row name="Remaining after deposit">{exact(owed - now)}</Row>
              </>
            )}
            <Row
              name={owed < 0 ? "Paid too much" : "Balance due"}
              className="orderBalance"
            >
              {exact(Math.abs(owed))}
            </Row>
          </>
        )}
      </dl>
      {canceled && <p>{afterCancel(o, money)}</p>}
      {pays && (
        <button
          type="button"
          className="primary"
          onClick={() => show("Payment", o)}
        >
          <I.Plus aria-hidden="true" /> Add payment
        </button>
      )}
      {!open &&
        rain.map((v) => (
          <button
            key={v.id}
            type="button"
            disabled={busy}
            onClick={() =>
              send({ op: "credit", id: o.id, from: v.id }, "Rain check applied")
            }
          >
            Use rain check {money(rainCheck(v))} from #{v.id}
          </button>
        ))}
      <CardPayments {...{ d, o, stripe }} />
      <StripeSaid stripe={stripe} card="payment" />
      {pays && !d.workspace.connected && (
        <p className="orderSmall">Offline payments only. No card is charged.</p>
      )}
      <Paid {...props} />
      {given > 0 && (
        <p className="orderSmall">
          You refunded {money(given)}, so that much is open again.{" "}
          {asks(o)
            ? "It is part of what is left to pay."
            : `Relay does not remind the ${our.person} of it.`}
        </p>
      )}
      <div className="orderButtons">
        {given > 0 && !open && may("waive") && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              send({ op: "waive", id: o.id }, "The price came down")
            }
          >
            They do not owe {asks(o) ? money(given) : "that"} any more
          </button>
        )}
        {mostByHand(o) > 0 && !open && may("payment") && (
          <button type="button" onClick={() => show("Refund", o)}>
            Record a refund
          </button>
        )}
        {extra && (
          <button
            type="button"
            onClick={() => show("Add a charge #" + o.id, o)}
          >
            Add a charge
          </button>
        )}
        {/* Before that, Edit order changes the price. */}
        {lower && (
          <button
            type="button"
            onClick={() => show("Lower the price #" + o.id, o)}
          >
            They do not owe all of that
          </button>
        )}
      </div>
      {extra &&
        (o.extras || []).map(
          (l, i) =>
            l.after &&
            paidFor(o, withoutCharge(o, i)) && (
              <div className="orderCharge" key={i}>
                <span>
                  {l.name} · {money(l.amount)}
                  <small>Added {fmt(l.after)}</small>
                </span>
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  aria-label={"Take back the charge for " + l.name}
                  onClick={() =>
                    window.confirm(
                      `Take back the charge for ${l.name}?` +
                        (who(o).email
                          ? ` ${who(o).name} gets an email about it, unless the one about the charge has not left yet.`
                          : ""),
                    ) &&
                    send({ op: "charge", id: o.id, drop: i }, "Charge removed")
                  }
                >
                  Take back
                </button>
              </div>
            ),
        )}
    </section>
  );
}
// By the day, like the reports. What came before there was a list is only a sum.
function Paid({ o, money, may, open, show }) {
  const rows = paymentsOf(o).filter((p) => p.i >= 0);
  if (!rows.length) return null;
  return (
    <ul className="orderPaid">
      {rows.map((p) => (
        <li key={p.i} className="paidRow">
          {[
            fullDay(p.date),
            p.method,
            money(p.amount),
            p.note,
            p.deposit && p.amount > 0 && "Deposit kept",
            p.reason,
            p.card > 0 &&
              (p.card < -p.amount ? money(p.card) + " of it for" : "For") +
                " a card refund that failed",
            p.waived != null && "Not owed again",
            p.pending && cardsBy(p.pi) + " has not finished it yet",
          ]
            .filter(Boolean)
            .join(" · ")}
          {typedRow(p) && !open && may("paidOn") && (
            <>
              {" "}
              <button
                type="button"
                className="link"
                aria-label={
                  "Change date of " + money(p.amount) + ", " + fullDay(p.date)
                }
                onClick={() =>
                  show("Change the date #" + o.id, { ...o, row: p.i })
                }
              >
                Change date
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function Deposit(props) {
  const { d, money, exact, o, may, open, busy, send, show, stripe } = props,
    how = deposit(d, o),
    // The store kept it, or a part of it, and the rest is let go.
    over = o.kept && !o.held,
    asks = !!o.deposit && o.status !== "Canceled",
    manual = asks && !o.authorization && !over && !open && may("deposit"),
    // Back already, and nothing is held: one can still be taken, for what came up since.
    late = isPast(o) && !o.held && !o.kept;
  if (!o.kept && !o.held && !(asks && (!late || manual || o.holdLapsed)))
    return null;
  return (
    <section className="card orderCard" id="order-deposit" tabIndex={-1}>
      <h2 className="orderSecond">Security deposit</h2>
      <dl className="moneyRows">
        <Row
          name={
            late
              ? `Deposit for this ${props.our.booking}`
              : `Refundable, separate from ${props.our.booking}`
          }
        >
          {exact(o.deposit || o.kept)}
        </Row>
      </dl>
      {how && <Pill kind={how.kind}>{how.text}</Pill>}
      {o.held && o.holding && (
        <p>
          You hold{" "}
          {[
            money(o.holding.amount),
            o.holding.method,
            o.holding.date && "since " + fullDay(o.holding.date),
          ]
            .filter(Boolean)
            .join(", ")}
          .
        </p>
      )}
      {manual && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            o.held
              ? send({ op: "deposit", id: o.id }, "Deposit released")
              : show("Record deposit #" + o.id, o)
          }
        >
          {o.held ? "Release deposit" : "Record deposit"}
        </button>
      )}
      <CardDeposit {...{ d, o, stripe }} />
      <StripeSaid stripe={stripe} card="deposit" />
    </section>
  );
}

// ---- What comes next
function Main({ next, press, busy }) {
  const Icon = icons[next.icon] || I.ArrowRight;
  return (
    <button
      type="button"
      className={next.main ? "primary" : ""}
      disabled={busy || !!next.why}
      onClick={() => press(next)}
    >
      <Icon aria-hidden="true" /> {next.words}
    </button>
  );
}
function Next(props) {
  const { d, our, o, may, open, busy, show, next, press, act, owner } = props,
    { out } = handedOver(o),
    // Nothing of it was counted back in yet.
    untouched =
      (o.status === "Out" ||
        (o.status === "Returned" && !returnable(o) && out)) &&
      !o.missing?.length &&
      !o.lines.some((l) => l.still !== undefined),
    before = ["Requested", "Draft", "Reserved"].includes(o.status),
    // Money on a card is moved by Stripe or Square, for the owner. Until an open link or a hold is settled
    // the server takes no change that could contradict it.
    stuck = o.checkout
      ? "A card payment link is open. " +
        (o.checkout.until > Date.now()
          ? `It ends by itself ${when(stampAt(d, o.checkout.until))}. `
          : "It ends by itself. ") +
        `Until then ${our.things} can go out and come back, and nothing else about this order can change. ` +
        (owner
          ? "To end it now, press “Expire link” under Payment."
          : "The owner can end it now.")
      : o.authorization && before
        ? `The deposit is held on the ${our.whose("person")} card. Before this order can be edited or canceled, ` +
          (owner ? "release or keep it." : "the owner has to release it.")
        : "";
  return (
    <section className="card orderCard" id="order-confirm" tabIndex={-1}>
      <h2 className="orderSecond">Next action</h2>
      {next.text && <p>{next.text}</p>}
      {next.why && <p className="danger">{next.why}</p>}
      {stuck && <p>{stuck}</p>}
      {next.words && <Main {...{ next, press, busy }} />}
      {o.status === "Returned" &&
        next.words !== "Archive" &&
        !open &&
        may("status") &&
        !refusal(d, o, "Archived") && (
          <button type="button" disabled={busy} onClick={() => act("Archived")}>
            <I.Archive aria-hidden="true" /> Archive
          </button>
        )}
      {untouched && !open && may("status") && (
        <button
          type="button"
          className="link"
          onClick={() => show("Not handed over #" + o.id, o)}
        >
          Not handed over after all
        </button>
      )}
      {next.cancel && (
        <button
          type="button"
          className="link"
          onClick={() => show("Cancel order #" + o.id, o)}
        >
          Cancel order
        </button>
      )}
    </section>
  );
}

function Steps({ d, o }) {
  return (
    <ol className="orderSteps" aria-label="How far this order is">
      {steps(d, o).map(({ text, state }, i) => (
        <li
          key={text}
          data-step={state}
          aria-current={state === "now" ? "step" : undefined}
        >
          <i aria-hidden="true">
            {state === "done" ? <I.Check strokeWidth={3} /> : i + 1}
          </i>
          <span>
            {text}
            {state === "done" && <span className="offscreen">, done</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Sheet(props) {
  const { d, s, money, our, o, at, show, busy, warning, error, warn, send } =
      props,
    { load, may, renew, orderForm, today, who, price, go } = props,
    heading = useRef(),
    owner = d.workspace.kind === "Owner",
    // The money of it is at Stripe or Square: until that is settled only things go out and come back.
    open = !!(o.awaiting || o.checkout),
    stripe = useStripe({ d, o, load }),
    // It tries the change on a copy of the order, so not at every letter that is typed.
    next = useMemo(() => nextStep(d, o, Date.now(), rightsOf(d)), [d, o]),
    note = notice(d, o),
    how = fulfillment(d, o),
    act = (status) =>
      send(
        { op: "status", id: o.id, status },
        { Returned: "Restored" }[status] || labels[status],
      ),
    press = (step) =>
      step.send
        ? step.send.op === "status"
          ? act(step.send.status)
          : send(step.send, "Deposit released")
        : step.open.at === "edit"
          ? show("Edit order", orderForm(o))
          : step.open.at === "card"
            ? stripe.open(refundOf(o))
            : /^Order #/.test(step.open.title)
              ? goTo(step.open.at)
              : show(step.open.title, o),
    kind = steps(d, o)[0].text,
    // Amounts below each other each have their cents.
    exact = (v) => currencyAmount(v, s.currency || "USD", true),
    all = { ...props, exact, open, stripe, next, press, act, owner };
  // Whoever came here with a press is on the page now, also with the keyboard. A part of it
  // that somebody asked for is in front of them.
  useLayoutEffect(() => {
    if (at.fresh) heading.current.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (at.place) goTo(at.place);
  }, [at]);
  // A button that did its work is often gone afterwards. The keyboard then goes on in the card
  // where it stood, or at the top.
  const card = useRef();
  useEffect(() => {
    const on = (e) => {
      if (!e.target.closest("dialog"))
        card.current = e.target.closest("main [tabindex='-1']");
    };
    document.addEventListener("focusin", on);
    return () => document.removeEventListener("focusin", on);
  }, []);
  useEffect(() => {
    if (card.current !== undefined && document.activeElement === document.body)
      (card.current || heading.current).focus({ preventScroll: true });
  }, [d]);
  return (
    <>
      {/* Not together with a slip that a dialog prints. */}
      {!props.m && (
        <Printed>
          <CustomerPaper
            {...{ d, price, money }}
            kind="Invoice"
            title={"Invoice · Order #" + o.id}
            day={today}
            order={o}
            paid={o.paid}
            due={stillDue(o)}
          />
        </Printed>
      )}
      <div className="pageHead orderHead">
        <div className="grow">
          <p className="eyebrow">
            <button type="button" className="link" onClick={() => go("Orders")}>
              Orders
            </button>{" "}
            / #{o.id}
          </p>
          <h1 ref={heading} tabIndex={-1}>
            {["Quote", "Draft"].includes(kind) && o.status === "Draft"
              ? kind
              : "Booking"}{" "}
            #{o.id}
          </h1>
          <p>
            {[
              who(o).name,
              dayName(today, o.start) +
                (o.end === o.start ? "" : " – " + dayName(today, o.end)),
              o.delivery ? "Delivery" : "Pickup",
            ].join(" · ")}
          </p>
          {/* The note below says the first thing already. */}
          <div className="orderPills">
            {!note && <Pill kind={how.kind}>{how.text}</Pill>}
            {how.also.map((text) => (
              <Pill key={text}>{text}</Pill>
            ))}
          </div>
        </div>
        <div className="orderDo">
          {next.edit && next.words !== "Edit order" && (
            <button
              type="button"
              onClick={() => show("Edit order", orderForm(o))}
            >
              Edit order
            </button>
          )}
          {next.words && <Main {...{ next, press, busy }} />}
        </div>
      </div>
      {!props.m && warning}
      {at.news && (
        <p role="alert" className="payNote" ref={reveal}>
          {at.news}
        </p>
      )}
      {note && (
        <Note
          kind={note.kind}
          icon={icons[note.icon]}
          title={note.title}
          action={note.pill && <Pill kind={note.kind}>{note.pill}</Pill>}
        >
          {note.text}
        </Note>
      )}
      <div id="order-refund" tabIndex={-1} className="orderUnmoved">
        <Unmoved
          {...{ money, may, busy }}
          o={o}
          person={who(o)}
          again={
            owner &&
            ((pi) => (
              <button
                type="button"
                disabled={stripe.busy}
                onClick={() =>
                  open || !refundOf(o, pi)
                    ? goTo("payment")
                    : stripe.open(refundOf(o, pi))
                }
              >
                Refund it again
              </button>
            ))
          }
          send={send}
        />
      </div>
      {o.status !== "Canceled" && <Steps {...{ d, o }} />}
      <div className="orderGrid">
        <div>
          <div id="order-quote" tabIndex={-1} className="orderQuote">
            <QuotePanel
              {...{ d, send, busy, money, error }}
              x={o}
              warning={warn(renew)}
            />
          </div>
          <Details {...all} />
          <Who {...all} />
        </div>
        <div>
          <Payment {...all} />
          <Deposit {...all} />
          <Next {...all} />
        </div>
        <Activity {...all} />
      </div>
      {stripe.dialog}
    </>
  );
}
// `at` is {id, place, news, fresh}: which order, the part of the page somebody asked for, what
// a colleague did meanwhile, and whether a press led here rather than a reload.
export default function Order(props) {
  const { d, at, go } = props,
    o = d.orders.find((v) => v.id === at.id);
  if (o) return <Sheet key={o.id} {...props} o={o} />;
  return (
    <div className="empty">
      <I.Inbox />
      <h1>Order #{at.id} is not in Relay</h1>
      <div>It was removed, or it belongs to another store.</div>
      <button type="button" onClick={() => go("Orders")}>
        All orders
      </button>
    </div>
  );
}
