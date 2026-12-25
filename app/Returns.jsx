import { useState } from "react";
import Count from "./Count";
import {
  comesBack,
  date,
  fullDay,
  lineText,
  missingCharge,
  paidFor,
  spanText,
  total,
} from "./lib";
import { shortages, withEnd, withMissing } from "./ops";
import { OrderFiles } from "./Photos.jsx";
import { useSign, useWords } from "./useWords";
// Counting an order back in: how many of each item came back and, for anything missing or
// broken, what the customer is charged. The same form changes the count of an order that is
// already back. A crew only counts (`d.workspace.kind` is Crew): prices never reach it. What
// did not come yet is missing or broken, or still out: then the order waits for it.
const WHERE = {
  still: "Still out. It comes later",
  gone: "Missing or broken",
  both: "Some of both",
};
export default function CountBack({ d, o, send, submit, form, money }) {
  const our = useWords(),
    sign = useSign(),
    crew = d.workspace.kind === "Crew",
    again = o.status === "Returned",
    out = o.lines.filter(comesBack),
    // Part of it came back before. The form begins where that count ended, so whoever only
    // sets a charge, or saves it as it is, does not say that the rest is back.
    rest = out.some((l) => l.still !== undefined),
    [rows, set] = useState(() =>
      out.map((l) => {
        const old = o.missing?.find((m) => m.id === l.id),
          item = d.products.find((p) => p.id === l.id),
          gone = old?.qty || 0,
          later = l.still || 0;
        return {
          id: l.id,
          // Not here now, which of it is where, and how many are still out of a mix.
          qty: gone + later,
          where: gone && later ? "both" : gone ? "gone" : later ? "still" : "",
          still: later || 1,
          price: ((old?.amount ?? item?.replace ?? 0) / 100).toFixed(2),
        };
      }),
    ),
    // With the customer until now, and back now.
    came = () =>
      set((all) =>
        all.map((r) => {
          const gone = o.missing?.find((m) => m.id === r.id)?.qty || 0;
          return { ...r, qty: gone, where: gone ? "gone" : "" };
        }),
      );
  const change = (id, v) =>
    set((all) => all.map((r) => (r.id === id ? { ...r, ...v } : r)));
  const stillOut = (r) =>
      !r.qty || again
        ? 0
        : r.where === "still"
          ? r.qty
          : r.where === "both" && r.qty > 1
            ? Math.min(r.still, r.qty)
            : 0,
    still = rows.filter(stillOut).map((r) => ({ id: r.id, qty: stillOut(r) })),
    missing = rows
      .filter((r) => (again || r.where) && r.qty > stillOut(r))
      .map((r) => ({
        id: r.id,
        qty: r.qty - stillOut(r),
        ...(crew ? {} : { amount: Math.round(Number(r.price) * 100) || 0 }),
      })),
    charge = missingCharge({ missing }),
    before = missingCharge(o),
    // The price stays when it comes back before its last day, and afterwards nothing here
    // changes the time.
    today = date(),
    early =
      !crew &&
      !again &&
      o.end > today &&
      total(
        withEnd(d, o, today > o.start ? today : date(1, o.start), o.toTime),
      ) < total(o);
  // What the store has left for later orders once these pieces are gone.
  const short =
    !crew && missing.length
      ? shortages(
          {
            ...d,
            orders: d.orders.filter((v) => v.id !== o.id),
            products: d.products.map((p) => {
              const now = missing.find((m) => m.id === p.id)?.qty || 0,
                was = o.missing?.find((m) => m.id === p.id)?.out || 0;
              return now === was ? p : { ...p, stock: p.stock - now + was };
            }),
          },
          missing.map((m) => m.id),
        )
      : [];
  return form(
    () =>
      send(
        again
          ? { op: "count", id: o.id, missing }
          : { op: "status", id: o.id, status: "Returned", missing, still },
        again || still.length
          ? "Count saved"
          : missing.length
            ? "Returned, with items missing"
            : o.delivery
              ? "Marked collected"
              : "Marked returned",
      ),
    <>
      <p>
        {again
          ? "Change what came back, for example when a missing piece turns up."
          : rest
            ? "The numbers are from the last count. Change them to what is back in good shape by now."
            : "Count what is back in good shape by now. Leave the numbers as they are if it is all there."}
      </p>
      {rest && still.length > 0 && (
        <button type="button" onClick={came}>
          All that was still out is back
        </button>
      )}
      {early && !still.length && (
        <div className="payNote warnNote">
          <span>
            This is before its last day, {fullDay(o.end)}, and the price stays{" "}
            {money(total(o))}. To charge less for the shorter time, use “Change
            the return” on the order first.
          </span>
        </div>
      )}
      {out.map((l) => {
        const r = rows.find((v) => v.id === l.id);
        return (
          <div className="countRow" key={l.id}>
            <div className="row between">
              <span className="grow">
                <b>{l.name}</b>
                <small>
                  {l.qty} went out
                  {l.still > 0 &&
                    ` · ${l.still} ${l.still === 1 ? "was" : "were"} still out`}
                  {r.qty > 0 && (
                    <b className="danger">
                      {" · "}
                      {r.qty} {again ? "missing or broken" : "not back"}
                    </b>
                  )}
                </small>
              </span>
              <Count
                name={l.name}
                label={"How many " + l.name + " came back"}
                unit={l.unit}
                value={l.qty - r.qty}
                max={l.qty}
                there="went out"
                set={(n) => change(l.id, { qty: l.qty - n })}
              />
            </div>
            {!again && r.qty > 0 && (
              <fieldset className="choice">
                <legend>
                  {r.qty === 1 ? "The one" : "The " + r.qty} not back
                </legend>
                {Object.entries(WHERE)
                  .filter(([k]) => k !== "both" || r.qty > 1)
                  .map(([k, label]) => (
                    <label className="check" key={k}>
                      <input
                        type="radio"
                        name={"where" + l.id}
                        required
                        checked={r.where === k}
                        onChange={() => change(l.id, { where: k })}
                      />
                      {label}
                    </label>
                  ))}
                {r.where === "both" && r.qty > 1 && (
                  <label>
                    How many are still out?
                    <input
                      type="number"
                      inputMode="numeric"
                      required
                      min="1"
                      max={r.qty - 1}
                      value={r.still}
                      onChange={(e) =>
                        change(l.id, { still: Number(e.target.value) })
                      }
                    />
                  </label>
                )}
              </fieldset>
            )}
            {!crew && r.qty > stillOut(r) && (again || r.where) && (
              <label>
                Charge for each {l.unit || "piece"} ({sign})
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step=".01"
                  required
                  value={r.price}
                  onChange={(e) => change(l.id, { price: e.target.value })}
                />
              </label>
            )}
          </div>
        );
      })}
      {still.length > 0 && (
        <p>
          The order stays out with{" "}
          {still
            .map((r) =>
              lineText({ ...out.find((l) => l.id === r.id), qty: r.qty }),
            )
            .join(", ")}
          . Count the order again when that is back. Nothing is charged for it.
        </p>
      )}
      {missing.length > 0 && (
        <p>
          {missing.length === 1 && missing[0].qty === 1
            ? "This piece leaves"
            : "These pieces leave"}{" "}
          your stock.{" "}
          {crew
            ? `The office decides what the ${our.person} is charged.`
            : charge
              ? `The ${our.person} is charged ` +
                money(charge) +
                (charge === before
                  ? ", as before."
                  : ", and gets an email about it.")
              : `The ${our.person} is not charged.`}
        </p>
      )}
      {missing.length > 0 && <OrderFiles order={o.id} d={d} only="damage" />}
      {!crew && charge > before && o.held && (
        <p>
          You hold a security deposit of {money(o.holding?.amount ?? o.deposit)}{" "}
          for this order.
          {o.authorization
            ? " After saving, use “Capture deposit” under Security deposit to take the charge from it."
            : " After saving, take the charge from it and record that with “Add payment”."}{" "}
          If the {our.person} pays from the email first, give the whole deposit
          back.
        </p>
      )}
      {short.length > 0 && (
        <div role="status" className="payNote warnNote">
          <b>You will be short for upcoming orders:</b>
          {short.map(({ o: later, line, have }) => (
            <span key={later.id + "-" + line.id}>
              #{later.id}, {spanText(later)}: needs {lineText(line)}, you will
              have {have}
            </span>
          ))}
        </div>
      )}
      {!crew &&
        again &&
        before > charge &&
        !paidFor(o, withMissing(o, missing)) && (
          <p role="status">
            The {our.person} already paid for these pieces. Refund that first.
          </p>
        )}
      {submit(
        again || rows.some((r) => r.qty) ? "Save count" : "All came back",
      )}
    </>,
  );
}
