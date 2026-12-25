// One order: how it stands, what is in it, what is paid, and everything that can be done with it.
// Also its packing slip, and what is asked before it is canceled.
import {
  active,
  afterCancel,
  asks,
  blocked,
  firstDue,
  fullDay,
  givenBack,
  handedOver,
  isLate,
  lateBy,
  lineText,
  lineTotal,
  markedLate,
  mostOff,
  notHanded,
  nowStamp,
  openBalance,
  paidFor,
  rainCheck,
  returnable,
  savable,
  spanText,
  total,
  typed as typedRow,
} from "./lib";
import { paymentsOf } from "./figures";
import { codeNote, rainChecks, shortLine, withoutCharge } from "./ops";
import Art from "./Art";
import { PhotosAndFiles } from "./Photos.jsx";
import { farText, place, placeNote } from "./areas";
import { mostByHand, stillOwed } from "./refunds";
import Fold from "./Fold";
import { answersOf } from "./questions";
import { AnswerList } from "./Questions.jsx";
import { QuotePanel } from "./Quotes.jsx";
import { stillDue } from "./papers";
import Status, { labels } from "./Status";
import { fmt, when } from "./written";
import { reveal } from "./here";
import { Cards, Agreement } from "./Workspace";
import { OrderMessages } from "./Emails.jsx";
import { CustomerPaper, PaperHead, Printed } from "./Paper";
import { PrintedFields } from "./Fields";
import { OrderCrews } from "./Crews";
import Unmoved from "./Unmoved";
import { crewName } from "./Orders";

export function Packing(props) {
  const { d, s, our, x, today, who } = props;
  // The crews may have changed since the order was opened.
  const now = d.orders.find((o) => o.id === x.id) || x,
    crewLine = [
      ["Drop-off", crewName(s, now, "out")],
      ["Collection", crewName(s, now, "back")],
    ]
      .filter(([, name]) => name)
      .map((v) => v.join(": "))
      .join(" · ");
  const slip = (
    <>
      <h3>{who(x).name}</h3>
      <p className="asTyped">{who(x).address}</p>
      <PrintedFields order={x} kind="Packing slip" />
      <p>{spanText(x)}</p>
      {x.delivery && <p>Deliver to {place(x) || "no address yet"}</p>}
      {crewLine && <p>{crewLine}</p>}
      <AnswerList list={answersOf(x, s)} />
      {x.lines.map((l) => (
        <label className="check" key={l.id}>
          <input type="checkbox" />
          <span>
            {lineText(l)}
            {l.keep && <small>Stays with the {our.person}</small>}
          </span>
        </label>
      ))}
    </>
  );
  return (
    <>
      {slip}
      <Printed>
        <PaperHead d={d} title={"Packing slip · Order #" + x.id} day={today} />
        {slip}
      </Printed>
      <button onClick={() => window.print()}>Print / PDF</button>
    </>
  );
}
export function CancelOrder(props) {
  const { s, our, money, x, send, form, submit, today, who } = props;
  const until = new Date(today + "T12:00:00");
  until.setMonth(until.getMonth() + (s.rainMonths || 12));
  const rain = savable(x),
    // Nobody writes to a customer about a draft they never heard of.
    told = who(x).email && (x.status !== "Draft" || x.quote || x.agreement);
  if (!x.paid)
    return form(
      () =>
        send({ op: "status", id: x.id, status: "Canceled" }, "Order canceled"),
      <>
        <p>
          {who(x).name} · {spanText(x)}
        </p>
        <p>
          {told
            ? who(x).name + " gets an email that it is canceled. "
            : who(x).name + " is not told. "}
          You cannot bring a canceled order back.
        </p>
        {submit("Cancel order")}
      </>,
    );
  return form(
    (f) =>
      send(
        { op: "status", id: x.id, status: "Canceled", keep: f.keep },
        "Order canceled",
      ),
    <>
      <p>
        {who(x).name} has paid {money(x.paid)}. What happens to it?
      </p>
      {stillOwed(x) > 0 && (
        <p>
          A refund to the card failed, and {who(x).name} still waits for{" "}
          {money(stillOwed(x))} of it. Whatever you choose here also settles
          that.
        </p>
      )}
      {rain > 0 && (
        <label className="check">
          <input
            type="radio"
            name="keep"
            value="Rain check"
            defaultChecked
            data-focus
          />
          Give a rain check for {money(rain)}, good until {fullDay(until)}
          {x.kept > 0 &&
            ". The deposit of " + money(x.kept) + " stays with you."}
        </label>
      )}
      <label className="check">
        <input type="radio" name="keep" value="Keep" defaultChecked={!rain} />
        Keep {money(x.paid)} (non-refundable)
      </label>
      <small>
        To give some or all of it back, refund it from the order first, then
        cancel. The {our.person} is emailed what you choose.
      </small>
      {submit("Cancel order")}
    </>,
  );
}
export default function Order(props) {
  const {
    d,
    s,
    our,
    money,
    x,
    show,
    edit,
    busy,
    error,
    warning,
    warn,
    send,
    load,
    may,
    renew,
    orderForm,
    today,
    who,
    prod,
    short,
    person,
    price,
  } = props;
  // A crew counted pieces missing and nobody has decided on a charge yet.
  const undecided = x.missing?.some((l) => l.amount == null);
  // Money at Stripe is moved there, by the owner. Until an open link or a hold is settled
  // the server takes no change that could contradict it.
  const owner = d.workspace.kind === "Owner",
    byCard = x.cardPaid || 0,
    stuck = x.checkout
      ? "A card payment link is open. " +
        (x.checkout.until > Date.now()
          ? `It ends by itself ${when(nowStamp(x.checkout.until))}. `
          : "It ends by itself. ") +
        `Until then ${our.things} can go out and come back, and nothing else about this order can change. ` +
        (owner
          ? "To end it now, press “Expire link” under Stripe payments."
          : "The owner can end it now.")
      : x.authorization
        ? `The deposit is held on the ${our.whose("person")} card. Before this order can be edited or canceled, ` +
          (owner ? "release or keep it." : "the owner has to release it.")
        : "",
    atStripe = (label) => (
      <button
        onClick={() => {
          const box = document.getElementById("stripe");
          if (!box) return;
          box.open = true;
          box.scrollIntoView({ block: "center" });
          box.querySelector("summary").focus();
        }}
      >
        {label}
      </button>
    );
  const { out: wentOut, back: cameBack } = handedOver(x),
    tookLong = cameBack && !markedLate(x) && lateBy(x, nowStamp(cameBack)),
    missing = short.filter((v) => v.o.id === x.id),
    codeAgain = codeNote(d, x),
    // Nothing of it was counted back in yet.
    untouched =
      (x.status === "Out" ||
        (x.status === "Returned" && !returnable(x) && wentOut)) &&
      !x.missing?.length &&
      !x.lines.some((l) => l.still !== undefined),
    ask = (label, primary, title = label) => (
      <button
        className={primary ? "primary" : ""}
        onClick={() => show(title + " #" + x.id, x)}
      >
        {label}
      </button>
    );
  const act = (status, label, plain) => (
    <button
      disabled={busy}
      className={plain ? "" : "primary"}
      onClick={() => send({ op: "status", id: x.id, status }, labels[status])}
    >
      {label}
    </button>
  );
  return (
    <>
      <Printed>
        <CustomerPaper
          {...{ d, price, money }}
          kind="Invoice"
          title={"Invoice · Order #" + x.id}
          day={today}
          order={x}
          paid={x.paid}
          due={stillDue(x)}
        />
      </Printed>
      {x.news && (
        <p role="alert" ref={reveal}>
          {x.news}
        </p>
      )}
      <div className="row between orderHead">
        <div>
          <button className="link" onClick={() => person(who(x))}>
            {who(x).name}
          </button>
          {who(x).phone && <a href={"tel:" + who(x).phone}>{who(x).phone}</a>}
        </div>
        {/* A quote sent from this page changes it while the page is open. */}
        <Status o={d.orders.find((o) => o.id === x.id) || x} />
      </div>
      <b>{spanText(x)}</b>
      {x.over && x.status !== "Canceled" && (
        <small className="screenOnly">Taken past your jobs limit</small>
      )}
      {isLate(x) && (
        <small>
          Still out, {lateBy(x, nowStamp())} late. Until you count it back in,
          nobody can book it for today or tomorrow. Later days stay open.
        </small>
      )}
      {notHanded(x) && (
        <div className="payNote warnNote screenOnly">
          <b>Nobody marked this as {x.delivery ? "delivered" : "picked up"}.</b>
          <span>
            If it was handed over, press{" "}
            {x.delivery ? "Mark delivered" : "Check out"} now, also when it is
            back already. If not, call the {our.person} or cancel the order.
          </span>
        </div>
      )}
      {missing.length > 0 && (
        <div className="payNote warnNote screenOnly">
          <b>You do not have enough for this order.</b>
          {missing.map((v) => (
            <span key={v.line.id}>{shortLine(v)}</span>
          ))}
        </div>
      )}
      <Unmoved
        {...{ money, may, busy }}
        o={x}
        person={who(x)}
        again={owner && atStripe("Refund it again")}
        send={(b) =>
          send(b, "Nothing is left to give back", true).then(
            (v) => v && edit(v.orders.find((o) => o.id === x.id)),
          )
        }
      />
      {codeAgain && ["Draft", "Requested", "Reserved"].includes(x.status) && (
        <div className="payNote warnNote screenOnly">
          <span>{codeAgain}</span>
          {d.workspace.kind !== "Viewer" && (
            <button
              disabled={!!stuck}
              onClick={() => show("Edit order", { ...orderForm(x), code: "" })}
            >
              Take the code off
            </button>
          )}
        </div>
      )}
      {wentOut && (
        <small className="screenOnly">
          Marked as handed over {when(nowStamp(wentOut))}.
          {cameBack &&
            returnable(x) &&
            ` Back ${when(nowStamp(cameBack))}${tookLong ? ", " + tookLong + " late" : ""}.`}
        </small>
      )}
      {active(x) && blocked(d, x) && (
        <small>
          Tied up from {when(blocked(d, x).from)} to {when(blocked(d, x).until)}
          , with setup, travel and cleaning.
        </small>
      )}
      <QuotePanel
        {...{ d, x, send, busy, money, error }}
        warning={warn(renew)}
      />
      {x.status === "Draft" && <Agreement d={d} o={x} />}
      <div>
        {x.lines.map((l) => (
          <div className="line row" key={l.id}>
            <Art p={prod(l.id)} />
            <span className="grow">
              {lineText(l)}
              {l.keep && <small>Stays with the {our.person}</small>}
              {l.still !== undefined && (
                <small>
                  <span className={l.still ? "danger" : ""}>
                    {l.still ? l.still + " still out" : "None still out"}
                  </span>
                </small>
              )}
            </span>
            {money(lineTotal(l, x))}
          </div>
        ))}
      </div>
      {undecided && (
        <div className="payNote warnNote">
          <b>Some of this order did not come back.</b>
          <span>
            The crew counted {x.missing.map(lineText).join(", ")} missing or
            broken. The {our.person} has not been charged.
          </span>
        </div>
      )}
      <AnswerList list={answersOf(x, s)} />
      <div className="screenFields">
        <PrintedFields order={x} />
      </div>
      {x.tags && <p>Tags · {x.tags}</p>}
      {x.note && <p>{x.note}</p>}
      {x.delivery && (
        <p>
          Delivery{x.area ? " (" + x.area + ")" : ""} ·{" "}
          {place(x) || "No address yet"}
          {x.distance && (
            <span className="screenOnly">
              {" · about " + farText(x.distance.n, x.distance.unit)}
            </span>
          )}
        </p>
      )}
      {active(x) && x.status !== "Out" && placeNote(x) && (
        <p className="screenOnly">{placeNote(x)}</p>
      )}
      <OrderCrews {...{ d, busy, send }} id={x.id} />
      {price(
        x,
        x.status === "Canceled" ? (
          <p>{afterCancel(x, money)}</p>
        ) : (
          <dl>
            <div>
              <dt>Paid</dt>
              <dd>{money(x.paid)}</dd>
            </div>
            {x.upfront > 0 && firstDue(s, x) < total(x) - x.paid && (
              <div>
                <dt>Booking deposit due now</dt>
                <dd>{money(firstDue(s, x))}</dd>
              </div>
            )}
            <div className={x.paid < total(x) ? "owed" : ""}>
              <dt>Balance</dt>
              <dd>{money(total(x) - x.paid)}</dd>
            </div>
          </dl>
        ),
        true,
      )}
      {/* By the day, like the reports. What came before there was a list is only a sum. */}
      {paymentsOf(x)
        .filter((p) => p.i >= 0)
        .map((p) => (
          <small className="paidRow" key={p.i}>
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
              p.pending && "Stripe has not finished it yet",
            ]
              .filter(Boolean)
              .join(" · ")}
            {typedRow(p) && may("paidOn") && (
              <>
                {" "}
                <button
                  type="button"
                  className="link screenOnly"
                  aria-label={
                    "Change date of " + money(p.amount) + ", " + fullDay(p.date)
                  }
                  onClick={() =>
                    show("Change the date #" + x.id, { ...x, row: p.i })
                  }
                >
                  Change date
                </button>
              </>
            )}
          </small>
        ))}
      {openBalance(x) > 0 && givenBack(x) > 0 && (
        <small className="screenOnly">
          You refunded {money(givenBack(x))}, so that much is open again.{" "}
          {asks(x)
            ? "It is part of what is left to pay."
            : `Relay does not remind the ${our.person} of it.`}
        </small>
      )}
      {openBalance(x) > 0 && givenBack(x) > 0 && may("waive") && (
        <button
          className="screenOnly"
          disabled={busy}
          onClick={() =>
            send({ op: "waive", id: x.id }, "The price came down", true).then(
              (v) => v && edit(v.orders.find((o) => o.id === x.id)),
            )
          }
        >
          They do not owe {asks(x) ? money(givenBack(x)) : "that"} any more
        </button>
      )}
      {/* Before that, Edit order changes the price. */}
      {["Out", "Returned"].includes(x.status) &&
        mostOff(x) > 0 &&
        asks(x) &&
        may("waive") && (
          <button
            className="screenOnly"
            onClick={() => show("Lower the price #" + x.id, x)}
          >
            They do not owe all of that
          </button>
        )}
      {["Out", "Returned"].includes(x.status) &&
        may("charge") &&
        (x.extras || []).map(
          (l, i) =>
            l.after &&
            paidFor(x, withoutCharge(x, i)) && (
              <div className="row between screenOnly" key={i}>
                <span className="grow">
                  {l.name} · {money(l.amount)}{" "}
                  <small>Added {fmt(l.after)}</small>
                </span>
                <button
                  disabled={busy}
                  aria-label={"Take back the charge for " + l.name}
                  onClick={() =>
                    window.confirm(
                      `Take back the charge for ${l.name}?` +
                        (who(x).email
                          ? ` ${who(x).name} gets an email about it, unless the one about the charge has not left yet.`
                          : ""),
                    ) &&
                    send({ op: "charge", id: x.id, drop: i }, "Charge removed")
                  }
                >
                  Take back
                </button>
              </div>
            ),
        )}
      {(!["Canceled", "Draft"].includes(x.status) ||
        x.payments?.some((p) => p.remaining > 0)) && (
        <Cards d={d} o={x} total={total} />
      )}
      {stuck &&
        d.workspace.kind !== "Viewer" &&
        (x.checkout ||
          ["Requested", "Draft", "Reserved"].includes(x.status)) && (
          <p className="screenOnly">{stuck}</p>
        )}
      {/* A viewer cannot change anything. */}
      {d.workspace.kind !== "Viewer" && (
        <div className="row actions">
          {["Requested", "Draft"].includes(x.status) &&
            act("Reserved", "Confirm reservation", x.status === "Draft")}
          {x.status === "Reserved" &&
            ask(x.delivery ? "Mark delivered" : "Check out", true)}
          {x.status === "Out" && (
            <button
              className="primary"
              onClick={() => show("Count back in #" + x.id, x)}
            >
              {x.lines.some((l) => l.still !== undefined)
                ? "Count the rest"
                : "Return " + our.things}
            </button>
          )}
          {x.status === "Out" && undecided && (
            <button onClick={() => show("Count back in #" + x.id, x)}>
              Set the charge
            </button>
          )}
          {x.status === "Out" && ask("Change the return")}
          {["Out", "Returned"].includes(x.status) && ask("Add a charge")}
          {untouched &&
            ask("Not handed over after all", false, "Not handed over")}
          {x.status === "Returned" && returnable(x) && (
            <button
              className={undecided ? "primary" : ""}
              onClick={() => show("Count back in #" + x.id, x)}
            >
              {undecided ? "Set the charge" : "Change the count"}
            </button>
          )}
          {x.status !== "Canceled" && x.paid < total(x) && (
            <>
              <button onClick={() => show("Payment", x)}>Add payment</button>
              {["Draft", "Requested", "Reserved", "Out"].includes(x.status) &&
                rainChecks(d, x.c).map((o) => (
                  <button
                    key={o.id}
                    disabled={busy}
                    onClick={() =>
                      send(
                        { op: "credit", id: x.id, from: o.id },
                        "Rain check applied",
                      )
                    }
                  >
                    Use rain check {money(rainCheck(o))} from #{o.id}
                  </button>
                ))}
            </>
          )}
          {mostByHand(x) > 0 && (
            <button onClick={() => show("Refund", x)}>Refund</button>
          )}
          {byCard > 0 && owner && atStripe("Refund to the card")}
          {["Requested", "Draft", "Reserved"].includes(x.status) && (
            <>
              <button
                disabled={!!stuck}
                onClick={() => show("Edit order", orderForm(x))}
              >
                Edit order
              </button>
              {/* A quote request is declined further up. */}
              {!(x.asked && x.status === "Draft" && !x.paid) && (
                <button
                  className="danger"
                  disabled={!!stuck}
                  onClick={() => show("Cancel order #" + x.id, x)}
                >
                  Cancel order
                </button>
              )}
            </>
          )}
          {x.authorization
            ? owner && atStripe("Release or keep the deposit")
            : null}
          {!!x.deposit &&
            x.status !== "Canceled" &&
            !x.authorization &&
            // The store kept it, or a part of it, and the rest is let go.
            !(x.kept && !x.held) &&
            may("deposit") && (
              <button
                disabled={busy}
                onClick={() =>
                  x.held
                    ? send({ op: "deposit", id: x.id }, "Deposit released")
                    : show("Record deposit #" + x.id, x)
                }
              >
                {x.held ? "Release deposit" : "Record deposit"}
              </button>
            )}
          {x.status === "Returned" && act("Archived", "Archive")}
          {x.status === "Archived" && act("Returned", "Restore")}
        </div>
      )}
      {warning}
      {x.status !== "Draft" && (x.status !== "Canceled" || x.agreement) && (
        <Agreement d={d} o={x} />
      )}
      <PhotosAndFiles order={x.id} d={d} reload={load} />
      <OrderMessages order={x.id} />
      <Fold title="Documents">
        <div className="row actions">
          {["Quote", "Contract", "Invoice"].map((kind) => {
            // With the store's own contract in use, open the document customers sign.
            const own = { Quote: "quote", Contract: "agreement" }[kind];
            return d.workspace.contracts?.includes(own) ? (
              <button
                key={kind}
                onClick={() =>
                  window.open(
                    "/contract?order=" + x.id + "&kind=" + own,
                    "_blank",
                    "noopener",
                  )
                }
              >
                {kind} PDF
              </button>
            ) : (
              may("issue") && (
                <button
                  key={kind}
                  disabled={busy}
                  onClick={() =>
                    send({ op: "issue", kind, id: x.id }, kind + " created")
                  }
                >
                  Create {kind.toLowerCase()}
                </button>
              )
            );
          })}
          <button
            onClick={() =>
              show("Packing slip #" + x.id, { ...x, packing: true })
            }
          >
            Packing slip
          </button>
          <button onClick={() => window.print()}>Print invoice</button>
        </div>
      </Fold>
    </>
  );
}
