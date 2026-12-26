// The first step of a booking: when it is, what is in it, what goes with it, and what it comes
// to. Cart.jsx has the head and the button around it.
import { useState } from "react";
import * as I from "lucide-react";
import Art from "./Art";
import {
  asksTimes,
  clockText,
  date,
  left,
  lineTotal,
  duration,
  period,
  unitText,
} from "./lib";
import { cartFull } from "./Limit.jsx";
import Coupon from "./Coupon";
import DateBoxes from "./DateBoxes";
import { endpoint } from "./here";
import { CardHead, DateLine, MoneyRows, Pill } from "./parts";
import { softly } from "./shop";
import { listAmount, unitSaid, whenOf } from "./sums";

// When it is. A phone opens its calendar, and a computer has the fields here.
function When({ d, app, cart, basket, askDates, storeNow, shut, fault }) {
  const [open, unfold] = useState(false),
    when = whenOf(cart),
    // Times that are missing or wrong are typed here.
    wrong = fault("dates") || fault("times"),
    fields = !app && (open || !when.days || !!wrong);
  return (
    <section className="card coWhen" data-at="dates" tabIndex={-1}>
      <div data-at="times" tabIndex={-1}>
        <DateLine
          title={when.days || "No dates yet"}
          note={when.line}
          edit={!fields && (() => (app ? askDates("cart") : unfold(true)))}
        />
      </div>
      {fields && (
        <div className="coDates">
          <DateBoxes
            r={cart}
            set={basket}
            first={date(d.settings.lead || 0, storeNow.slice(0, 10))}
            asks={asksTimes(d)}
          />
        </div>
      )}
      {shut}
    </section>
  );
}

// One item of the cart, with its counter.
function Line({ p, props }) {
  const { s, cart, basket, asking, room, steps, money, alwaysBrought, fault } =
      props,
    { over } = props,
    at = room(cart, p),
    { qty, max, free } = at,
    dated = duration(cart) > 0,
    each = dated ? lineTotal({ ...p, qty: 1 }, cart) : p.rate,
    short = qty > max && !asking && !p.service,
    wrong = fault("items", p.id);
  return (
    <li data-at={"items-" + p.id}>
      <Art p={p} />
      <div className="grow">
        <b>{softly(p.name)}</b>
        <small>
          {qty}
          {p.unit && !unitSaid(p) && " " + unitText(qty, p.unit)} ×{" "}
          {listAmount(each, s.currency || "USD")}
          {/* What a day costs, where that is not what these dates do. */}
          {!p.plan && each !== p.rate && ` (${money(p.rate)}${period(p)})`}
          {p.keep && " · yours to keep"}
          {alwaysBrought(p) && " · delivery only"}
        </small>
        {(short || wrong) && (
          <small className="fault" role="alert">
            {short
              ? max
                ? s.hideQty
                  ? "Not that many are available then"
                  : `Only ${max} available then`
                : "Not available then" +
                  (free ? " · free from " + clockText(free) : "")
              : wrong}
          </small>
        )}
      </div>
      {steps(cart, p, basket, at, over && ((n) => over(p.id, n)))}
    </li>
  );
}

// "Complete your setup": what the store recommends with what is in the cart.
function More(props) {
  const [said, tell] = useState("");
  const { d, s, products, prod, cart, basket, asking, storeNow } = props,
    { withMore, add, addKit, alwaysBrought, kitText } = props,
    items = cart.lines.map((l) => prod(l.id)).filter(Boolean),
    selected = (id) => items.some((p) => p.id === id),
    list = (v) => listAmount(v, s.currency || "USD"),
    // What one of it costs. An item with a price for each length of time has one for these days.
    cost = (p) =>
      p.plan
        ? list(lineTotal({ ...p, qty: 1 }, cart)) +
          (p.unit ? " / " + p.unit : "")
        : list(p.rate) + (p.unit || p.basis !== "Fixed" ? period(p) : ""),
    goods = products.filter(
      (p) => !selected(p.id) && items.some((v) => v.related?.includes(p.id)),
    ),
    kits = (d.kits || []).filter(
      (k) =>
        items.some((p) => p.relatedKits?.includes(k.id)) &&
        k.ids.every((id) => !selected(id) && prod(id)),
    ),
    // Whether the store has not got them, or no delivery left for them.
    none = (ids, counts) => {
      const more = withMore(cart, ids);
      return (
        !asking &&
        (ids.some(
          (id) =>
            left(d, prod(id), cart.start, cart.end, null, more, storeNow) <
            (counts?.[id] || 1),
        ) ||
          (more.delivery !== cart.delivery && !!cartFull(d, more, asking)))
      );
    },
    row = (key, p, name, text, off, press) => (
      <li key={key}>
        <Art p={p} />
        <div className="grow">
          <b>{name}</b>
          <small>{text}</small>
          {off && <small className="fault">Not available then</small>}
        </div>
        <button
          type="button"
          className="tinted"
          aria-label={"Add " + name}
          disabled={off}
          onClick={press}
        >
          + Add
        </button>
      </li>
    );
  // What "Add" did, for whoever cannot see the item come up above.
  const heard = (
    <p role="status" className="offscreen">
      {said}
    </p>
  );
  if (!s.crossSell || (!goods.length && !kits.length)) return heard;
  return (
    <section className="card">
      {heard}
      <CardHead title="Complete your setup" />
      <ul className="coItems">
        {goods.map((p) =>
          row(
            p.id,
            p,
            p.name,
            [cost(p), alwaysBrought(p) ? "Delivery only" : "Optional"].join(
              " · ",
            ),
            none([p.id]),
            () => {
              basket(add(cart, p, 1));
              tell(p.name + " is in your cart.");
            },
          ),
        )}
        {kits.map((k) =>
          row(
            k.id,
            prod(k.ids[0]),
            k.name,
            kitText(k) +
              (k.ids.some((id) => alwaysBrought(prod(id)))
                ? " · Delivery only"
                : ""),
            none(k.ids, k.counts),
            () => {
              basket(addKit(cart, k));
              tell(k.name + " is in your cart.");
            },
          ),
        )}
      </ul>
    </section>
  );
}

export const rowsOf = (rows) => rows.map(({ label, text }) => [label, text]);
// What it costs. `coupon` is whether a code is typed here.
export function Sums({ s, cart, inCart, checking, bill, coupon, children }) {
  return (
    <section className="card coSums">
      {!bill ? (
        <p>Choose valid dates to see the price.</p>
      ) : (
        <>
          <MoneyRows rows={rowsOf(bill.rows)} total={rowsOf([bill.total])[0]} />
          {bill.note && <small>{bill.note}</small>}
          {bill.first && (
            <div className="coTint">
              <MoneyRows rows={rowsOf([bill.first])} />
              <small>{bill.first.note}</small>
            </div>
          )}
          {bill.deposit && (
            <small>
              A refundable security deposit of {bill.deposit.text} is separate.
            </small>
          )}
        </>
      )}
      {coupon && !s.noCodes && (
        <Coupon cart={cart} change={inCart} busy={checking} />
      )}
      {children}
    </section>
  );
}

// Somebody signed in can keep the items for ten minutes while they fill in the rest.
function Hold(props) {
  const { d, cart, full, busy, wait, error, load, our } = props;
  if (!d.profile || props.asking) return null;
  return (
    <div className="coHold">
      <button
        type="button"
        disabled={busy || (!d.hold && !!full)}
        onClick={async () => {
          wait(true);
          try {
            const r = await fetch(endpoint(true), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...cart,
                op: d.hold ? "dropHold" : "cartHold",
              }),
            });
            if (!r.ok) {
              const v = await r.json();
              if (v.deliver) await load(true);
              return error(v.error);
            }
            await load(true);
          } catch {
            error("Could not update hold.");
          } finally {
            wait(false);
          }
        }}
      >
        {d.hold ? "Release hold" : `Hold ${our.items} for 10 minutes`}
      </button>
      {d.hold && (
        <small>
          Original selection held until{" "}
          {new Date(d.hold.until).toLocaleTimeString()}. Changes are checked at
          booking.
        </small>
      )}
    </div>
  );
}

export default function Review(props) {
  const { cart, prod, room, asking, fault, app, leave, our } = props,
    lines = cart.lines.map((l) => prod(l.id)).filter(Boolean),
    fits = lines.every((p) => {
      const { qty, max } = room(cart, p);
      return p.service || qty <= max;
    }),
    wrong = fault("items");
  return (
    <>
      <When {...props} />
      <section className="card" data-at="items" tabIndex={-1}>
        <h2 className="offscreen">Items</h2>
        <ul className="coItems">
          {lines.map((p) => (
            <Line key={p.id} p={p} props={props} />
          ))}
        </ul>
        {wrong && !lines.some((p) => fault("items", p.id)) && (
          <p className="fault" role="alert">
            {wrong}
          </p>
        )}
        <div className="coFits">
          {fits && !props.unfit && !props.full ? (
            <Pill kind="good">All {our.items} available</Pill>
          ) : asking && !props.unfit ? (
            <Pill>The store checks these</Pill>
          ) : (
            <Pill kind="bad">Not all available</Pill>
          )}
          <button type="button" className="link" onClick={leave}>
            Edit items
          </button>
        </div>
      </section>
      <More {...props} />
      {app && (
        <Sums {...props} coupon>
          <Hold {...props} />
        </Sums>
      )}
      {!app && <Hold {...props} />}
    </>
  );
}
