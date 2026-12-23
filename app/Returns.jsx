import { useState } from "react";
import Count from "./Count";
import { comesBack, lineText, missingCharge, spanText, total } from "./lib";
import { shortages } from "./ops";
import { OrderFiles } from "./Photos";
import { useWords } from "./useWords";
// Counting an order back in: how many of each item came back and, for anything missing or
// broken, what the customer is charged. The same form changes the count of an order that is
// already back. A crew only counts (`d.workspace.kind` is Crew): prices never reach it.
export default function CountBack({ d, o, send, submit, form, money }) {
  const our = useWords(),
    crew = d.workspace.kind === "Crew",
    again = o.status === "Returned",
    out = o.lines.filter(comesBack),
    [rows, set] = useState(() =>
      out.map((l) => {
        const old = o.missing?.find((m) => m.id === l.id),
          item = d.products.find((p) => p.id === l.id);
        return {
          id: l.id,
          qty: old?.qty || 0,
          price: ((old?.amount ?? item?.replace ?? 0) / 100).toFixed(2),
        };
      }),
    );
  const change = (id, v) =>
    set((all) => all.map((r) => (r.id === id ? { ...r, ...v } : r)));
  const missing = rows
      .filter((r) => r.qty)
      .map((r) => ({
        id: r.id,
        qty: r.qty,
        ...(crew ? {} : { amount: Math.round(Number(r.price) * 100) || 0 }),
      })),
    charge = missingCharge({ missing }),
    before = missingCharge(o);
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
          : { op: "status", id: o.id, status: "Returned", missing },
        again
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
          : "Count what came back in good shape. Leave the numbers as they are if it is all there."}
      </p>
      {out.map((l) => {
        const r = rows.find((v) => v.id === l.id);
        return (
          <div className="countRow" key={l.id}>
            <div className="row between">
              <span className="grow">
                <b>{l.name}</b>
                <small>
                  {l.qty} went out
                  {r.qty > 0 && (
                    <b className="danger"> · {r.qty} missing or broken</b>
                  )}
                </small>
              </span>
              <Count
                name={l.name}
                label={"How many " + l.name + " came back"}
                unit={l.unit}
                value={l.qty - r.qty}
                max={l.qty}
                set={(n) => change(l.id, { qty: l.qty - n })}
              />
            </div>
            {!crew && r.qty > 0 && (
              <label>
                Charge for each {l.unit || "piece"} ($)
                <input
                  type="number"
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
          You hold a security deposit of {money(o.deposit)} for this order.
          {o.authorization
            ? " After saving, use “Capture deposit” under Stripe payments to take the charge from it."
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
        total(o) - (before - charge) < o.paid && (
          <p role="status">
            The {our.person} already paid for these pieces. Refund that first.
          </p>
        )}
      {submit(
        again ? "Save count" : missing.length ? "Save count" : "All came back",
      )}
    </>,
  );
}
