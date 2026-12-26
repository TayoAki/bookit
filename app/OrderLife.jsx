// The questions an order asks between its door and its bill: handing it over, taking that
// back, a charge that comes up later, another end, and money or a deposit that changes hands or
// did so on another day.
// The office opens them from the order, and a crew the first and the last from its jobs.
import { useState } from "react";
import {
  billDays,
  duration,
  ended,
  firstMoneyDay,
  fullDay,
  joined,
  lineText,
  methods,
  mostOff,
  nowIn,
  paidFor,
  returnable,
  savable,
  shutAt,
  spanText,
  total,
} from "./lib";
import { withEnd } from "./ops";
import { mostByHand, paidTooMuch, stillOwed } from "./refunds";
import { useSign, useWords } from "./useWords";
// A crew is only sent what is left to collect, and whether there is an email address.
const dueOf = (o) => Math.max(0, o.due ?? total(o) - o.paid),
  hears = (d, person, kind) =>
    !!(person.email || person.mail) && !!d.workspace.tells?.includes(kind),
  cents = (v) => Math.round(Number(v) * 100);
const Method = () => (
  <label>
    Method
    <select name="method">
      {methods.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  </label>
);
// The store's own day, not the one where staff are. It stays while a form is open.
const useToday = (d) => useState(() => nowIn(d.workspace.zone).slice(0, 10))[0],
  monthName = (v) =>
    new Date(v + "-01T12:00").toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
// Left alone, no day is sent: then it is the store's today when it arrives.
const chosen = (today, [on]) => (on === today ? {} : { date: on });
// The day money changed hands, from [the day, how to set it].
const PaidOn = ({ today, on: [on, choose], first }) => (
  <label>
    Date
    <input
      type="date"
      name="date"
      data-focus={first}
      required
      min={firstMoneyDay(today)}
      max={today}
      value={on}
      onChange={(e) => choose(e.target.value)}
    />
  </label>
);
// The sales tax of a month that is over may be filed already. `days` are those whose figures
// change, and one that is still being typed says nothing yet.
function MonthNote({ today, days }) {
  const months = [...new Set(days.map((v) => v.slice(0, 7)))]
    .filter((v) => v && v >= firstMoneyDay(today) && v < today.slice(0, 7))
    .sort();
  return (
    months.length > 0 && (
      <p role="status">
        This changes the figures of {joined(months.map(monthName))}, also those
        for sales tax.
      </p>
    )
  );
}
// "Check out #5" or "Mark delivered #5".
export function HandOver({ d, o, title, person, form, submit, money, send }) {
  const our = useWords(),
    label = title.split(" #")[0],
    over = ended(o),
    due = dueOf(o);
  return form(
    () =>
      send(
        { op: "status", id: o.id, status: "Out" },
        o.delivery ? "Marked delivered" : "Checked out",
      ),
    <>
      <p>
        <b>{person.name}</b> · {spanText(o)}
      </p>
      <p>{o.lines.map(lineText).join(", ")}</p>
      {due > 0 && <p className="danger">{money(due)} is still to pay.</p>}
      {/* A crew is not sent what the deposit is. */}
      {o.deposit > 0 && !o.held && !o.kept && (
        <p className="danger">
          Security deposit of {money(o.deposit)} not taken yet.
        </p>
      )}
      {over && (
        <div className="payNote warnNote">
          <b>This {our.booking} is over already.</b>
          <span>
            Go on only if it really was handed over.
            {returnable(o) && " After that, count it back in as usual."}
          </span>
        </div>
      )}
      <p>
        {!over && hears(d, person, "out")
          ? `${person.name} gets an email now that it is ${o.delivery ? "delivered" : "picked up"}.`
          : `${person.name} gets no email about this.`}
        {!returnable(o) && " Nothing comes back, so this finishes the order."}
      </p>
      {submit(label)}
    </>,
  );
}
export function NotHandedOver({ d, o, person, form, submit, send }) {
  const our = useWords(),
    late = o.handoffs?.findLast((h) => h.status === "Out")?.late;
  return form(
    () =>
      send({ op: "status", id: o.id, status: "Reserved" }, "Back to reserved"),
    <>
      <p>
        For when somebody pressed the wrong button. The order is reserved again,
        and its {our.items} count as in the store.
      </p>
      <p>
        {!late && hears(d, person, "out")
          ? `${person.name} gets an email that it was a mistake, unless the one about the hand-over has not left yet.`
          : `${person.name} gets no email about this.`}
      </p>
      {submit("Not handed over")}
    </>,
  );
}
export function AddCharge({ d, o, person, form, submit, money, send }) {
  const our = useWords(),
    sign = useSign(),
    [amount, type] = useState(""),
    { name, email } = person,
    added = Number(amount) > 0 && {
      ...o,
      extras: [
        ...(o.extras || []),
        { qty: 1, amount: cents(amount), after: true },
      ],
    };
  return form(
    (f) =>
      send(
        { op: "charge", id: o.id, name: f.name, amount: cents(amount) },
        "Charge added",
      ),
    <>
      <p>For something that came up later, such as late days or cleaning.</p>
      <label>
        What is it for?
        <input name="name" data-focus required maxLength={150} />
        <small>The {our.person} reads this.</small>
      </label>
      <label>
        Amount ({sign})
        <input
          type="number"
          inputMode="decimal"
          required
          min=".01"
          step=".01"
          value={amount}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      {added && (
        <p role="status">
          The total goes from {money(total(o))} to {money(total(added))}
          {o.tax > 0 && ", with your sales tax"}. {money(dueOf(added))} is then
          left to pay.
        </p>
      )}
      <p>
        {email
          ? `${name} gets an email with what it is for and how to pay.`
          : `${name} has no email address, so tell them yourself.`}{" "}
        You can take the charge back until it is paid.
      </p>
      {submit("Add charge")}
    </>,
  );
}
// The other way round: what is left to pay on an order that is out or back, or a part of it,
// is not owed after all.
export function LowerPrice({ d, o, person, form, submit, money, send }) {
  const our = useWords(),
    sign = useSign(),
    most = mostOff(o),
    [amount, type] = useState(""),
    off = Math.min(cents(amount) || 0, most);
  return form(
    () =>
      send(
        { op: "waive", id: o.id, amount: cents(amount) },
        "The price came down",
      ),
    <>
      <p>
        {person.name} still has to pay {money(dueOf(o))}. Say how much of it
        they do not owe.
      </p>
      <label>
        Take off the price ({sign})
        <input
          type="number"
          inputMode="decimal"
          data-focus
          required
          min=".01"
          max={most / 100}
          step=".01"
          value={amount}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      {off > 0 && (
        <p role="status">
          The total goes from {money(total(o))} to {money(total(o) - off)}.{" "}
          {money(dueOf(o) - off)} is then left to pay.
        </p>
      )}
      <p>
        {person.email
          ? `${person.name} gets an email about it.`
          : `${person.name} has no email address, so tell them yourself.`}{" "}
        To give back what the {our.person} has paid already, use a refund.
      </p>
      {submit("Lower the price")}
    </>,
  );
}
export function ChangeReturn({ d, o, person, form, submit, money, send }) {
  const our = useWords(),
    [end, day] = useState(o.end),
    [toTime, time] = useState(o.toTime || ""),
    [price, choose] = useState(""),
    [rush, hurry] = useState(false),
    next = withEnd(d, o, end, toTime),
    right =
      !!end && (!o.timed || !!toTime) && duration(next) > 0 && billDays(next),
    longer = end + toTime > o.end + (o.toTime || ""),
    same = right && total(next) === total(o),
    part = o.lines.some((l) => l.still !== undefined),
    // What came back already was paid for the whole time, and nothing is paid back by itself.
    keep = (price || (longer && !part ? "new" : "keep")) === "keep",
    low = right && !same && !keep && !paidFor(o, next),
    // The email names this day to the customer.
    shut = right && shutAt(d.settings, end, o.timed && toTime);
  return form(
    () =>
      send(
        { op: "extend", id: o.id, end, toTime, keep: !same && keep, rush },
        "Return changed",
      ),
    <>
      <p>
        {person.name} · {spanText(o)}
      </p>
      <div className={o.timed ? "two" : ""}>
        <label>
          New last day
          <input
            type="date"
            data-focus
            required
            min={o.start}
            value={end}
            onChange={(e) => day(e.target.value)}
          />
        </label>
        {o.timed && (
          <label>
            Time
            <input
              type="time"
              required
              value={toTime}
              onChange={(e) => time(e.target.value)}
            />
          </label>
        )}
      </div>
      {shut && (
        <div role="status" className="payNote warnNote">
          <span>
            {shut}
            {d.settings.manual && " Choose another end."}
          </span>
        </div>
      )}
      {!right ? (
        <p className="danger">Choose an end after the start.</p>
      ) : same ? (
        <p>The price stays {money(total(o))}.</p>
      ) : (
        <fieldset className="choice">
          <legend>Price</legend>
          <label className="check">
            <input
              type="radio"
              name="price"
              checked={!keep}
              onChange={() => choose("new")}
            />
            {money(total(next))} for the new time, at the prices they booked
            {part && ". That counts what is back already too"}
          </label>
          <label className="check">
            <input
              type="radio"
              name="price"
              checked={keep}
              onChange={() => choose("keep")}
            />
            {money(total(o))}, as it is now
          </label>
        </fieldset>
      )}
      {low && (
        <p className="danger">
          {money(o.paid)} is paid. Refund {money(o.paid - total(next))} first,
          or leave the price as it is.
        </p>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={rush}
          onChange={(e) => hurry(e.target.checked)}
        />
        Allow less time between {our.bookings}
      </label>
      <p>
        {person.email
          ? `${person.name} gets an email with the new end and what is left to pay.`
          : `${person.name} has no email address, so tell them yourself.`}
        {o.agreement?.status === "signed" &&
          ` The ${our.booking} agreement they signed still has the old end. You can send an updated one from the order.`}
      </p>
      {submit(
        "Change the return",
        !right || low || (!!shut && !!d.settings.manual),
      )}
    </>,
  );
}
export function RecordDeposit({ d, o, form, submit, money, send }) {
  const our = useWords(),
    sign = useSign(),
    today = useToday(d),
    on = useState(today),
    { kind, connected } = d.workspace;
  return form(
    (f) =>
      send(
        {
          op: "deposit",
          id: o.id,
          amount: cents(f.amount),
          method: f.method,
          ...chosen(today, on),
        },
        "Deposit recorded",
      ),
    <>
      <p>
        For a deposit the {our.person} leaves with you. Relay moves no money.
        {connected &&
          (kind === "Owner"
            ? " To hold it on their card, use “Authorize deposit” under Security deposit."
            : " The owner can hold it on their card instead.")}
      </p>
      <label>
        Amount ({sign})
        <input
          type="number"
          inputMode="decimal"
          name="amount"
          data-focus
          required
          min=".01"
          max={o.deposit / 100}
          step=".01"
          defaultValue={(o.deposit / 100).toFixed(2)}
        />
        <small>The deposit for this order is {money(o.deposit)}.</small>
      </label>
      <Method />
      <PaidOn {...{ today, on }} />
      {submit("Record deposit")}
    </>,
  );
}
// Whether what goes back is owed again. `over` is an order that is done: then it is not.
export function StillOwed({ over }) {
  const our = useWords();
  return (
    <fieldset className="choice">
      <legend>Does the {our.person} still have to pay this?</legend>
      <label className="check">
        <input type="radio" name="owed" value="no" defaultChecked={over} />
        No. The price comes down by it.
      </label>
      <label className="check">
        <input type="radio" name="owed" value="yes" defaultChecked={!over} />
        Yes. It is left to pay again.
      </label>
    </fieldset>
  );
}
export const isOver = (o) =>
  ["Returned", "Archived"].includes(o.status) || ended(o);
// Money that changed hands outside Relay, in or back out.
export function Money({ d, o, refund, person, form, submit, money, send }) {
  const due = dueOf(o),
    today = useToday(d),
    on = useState(today),
    sign = useSign(),
    // A refund to the card failed, and this one is for that, unless staff say it is `apart`.
    waits = refund ? stillOwed(o) : 0,
    // Where only the card was charged, it cannot be for anything else.
    other = refund ? mostByHand(o, true) : 0,
    [apart, set] = useState(false),
    // What came by card goes back to the card (OrderStripe.jsx).
    most = refund ? mostByHand(o, apart) : due,
    // What failed goes back first, and then what they paid too much.
    [typed, type] = useState(
      (Math.min(waits || paidTooMuch(o) || Infinity, most) / 100).toFixed(2),
    ),
    given = cents(typed),
    change = !refund && due > 0 && given > due ? given - due : 0;
  return form(
    (f) =>
      send(
        {
          op: "payment",
          id: o.id,
          amount: change ? due : given,
          method: f.method,
          refund: !!refund,
          ...(apart ? { apart } : {}),
          ...chosen(today, on),
          ...(f.owed ? { owed: f.owed === "yes" } : {}),
        },
        refund ? "Refund recorded" : "Payment recorded",
      ),
    <>
      {!refund && due > 0 && (
        <p>
          {person.name} owes {money(due)}. Enter what they give you.
        </p>
      )}
      {waits > 0 && (
        <p>
          A refund to the card failed, and {person.name} still waits for{" "}
          {money(waits)}.
        </p>
      )}
      {waits > 0 && other > 0 && (
        <label className="check">
          <input
            type="checkbox"
            checked={!apart}
            onChange={(e) => set(!e.target.checked)}
          />
          This is for that refund
        </label>
      )}
      <label>
        Amount ({sign})
        <input
          data-focus
          type="number"
          inputMode="decimal"
          required
          min=".01"
          max={refund ? most / 100 : undefined}
          step=".01"
          name="amount"
          value={typed}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      {change > 0 && (
        <p role="status">
          That is {money(change)} more than they owe. Give {money(change)} back,
          and record {money(due)}.
        </p>
      )}
      <Method />
      <PaidOn {...{ today, on }} />
      <MonthNote today={today} days={[on[0]]} />
      {refund && o.status !== "Canceled" && <StillOwed over={isOver(o)} />}
      <p>Relay only writes this down. It moves no money.</p>
      {submit(
        change
          ? "Record " + money(due)
          : refund
            ? "Record refund"
            : "Record payment",
      )}
    </>,
  );
}
// Another day for a payment or a refund that was typed in, at `o.row` in the order's list.
export function ChangeDate({ d, o, person, form, submit, money, send }) {
  const p = o.payments[o.row],
    today = useToday(d),
    on = useState(p.date),
    same = on[0] === p.date;
  return form(
    () =>
      send({ op: "paidOn", id: o.id, i: o.row, date: on[0] }, "Date changed"),
    <>
      <p>
        {p.amount < 0 ? "Refund" : "Payment"} of {money(Math.abs(p.amount))} ·{" "}
        {p.method} · {fullDay(p.date)}
      </p>
      <PaidOn {...{ today, on }} first />
      <MonthNote
        today={today}
        // Within one month its figures stay.
        days={on[0].slice(0, 7) === p.date.slice(0, 7) ? [] : [p.date, on[0]]}
      />
      <p>No money moves, and {person.name} gets no email.</p>
      {submit("Change the date", same)}
    </>,
  );
}
// What is asked before an order is called off, and what becomes of the money that was paid.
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
        {submit("Cancel order", false, "", true)}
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
      {submit("Cancel order", false, "", true)}
    </>,
  );
}
// Bookings that a change got in the way of: the server's list of {id, text}.
export function ClashList({ list, open }) {
  return list.map((v) => (
    <button key={v.id + v.text} className="result" onClick={() => open(v.id)}>
      {v.text}
    </button>
  ));
}
