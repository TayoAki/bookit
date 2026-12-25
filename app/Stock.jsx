import { useState } from "react";
import { date, fullDay, fullTime } from "./lib";
export default function Stock({ x, patch, money }) {
  const [idx, set] = useState(null),
    [draft, edit] = useState({}),
    [error, warn] = useState("");
  const rows = x.lots || [],
    now = new Date(),
    time = date() + "T" + now.toTimeString().slice(0, 5);
  const active = (r) =>
    (!r.start || r.start <= time) && (!r.end || time < r.end);
  const qty = (items) => items.reduce((n, r) => n + Number(r.qty), 0);
  const field = (key, label, type, props = {}) => (
    <label>
      {label}
      <input
        type={type}
        value={draft[key] ?? ""}
        onChange={(e) => edit({ ...draft, [key]: e.target.value })}
        {...props}
      />
    </label>
  );
  function begin(i) {
    patch({ editingBatch: true });
    warn("");
    set(i);
    edit(
      rows[i]
        ? { ...rows[i], cost: rows[i].cost == null ? "" : rows[i].cost / 100 }
        : { qty: 1, temporary: false },
    );
  }
  function apply() {
    if (!(Number.isInteger(+draft.qty) && +draft.qty > 0 && +draft.qty <= 9999))
      return warn("Enter a quantity between 1 and 9,999.");
    if (
      draft.temporary &&
      (!draft.start || !draft.end || draft.end <= draft.start)
    )
      return warn("Choose a start and a later end for temporary stock.");
    if (+draft.cost < 0)
      return warn("Enter a positive cost or leave it blank.");
    const next = rows.slice();
    next[idx] = {
      ...draft,
      qty: +draft.qty,
      cost:
        draft.cost == null || draft.cost === ""
          ? null
          : Math.round(draft.cost * 100),
      end: draft.temporary ? draft.end : "",
    };
    patch({ lots: next, editingBatch: false });
    set(null);
  }
  return (
    <details>
      <summary>Stock activity</summary>
      <p>
        {x.option || x.name} · {qty(rows.filter(active))} additional units now ·{" "}
        {qty(rows.filter((r) => r.start > time))} expected
      </p>
      <small>
        These batches add to base stock. Save the item to confirm changes.
      </small>
      {idx === null ? (
        <>
          <button type="button" onClick={() => begin(rows.length)}>
            Add stock
          </button>
          {rows.map((r, i) => (
            <article key={i}>
              <b>
                {r.temporary ? "Temporary" : "Regular"} · {r.qty} units
              </b>
              <p>
                {r.start ? fullTime(r.start) : "Immediately"} →{" "}
                {r.end ? fullTime(r.end) : "No end date"}
              </p>
              <small>
                {r.cost != null ? money(r.cost) + " each" : ""}{" "}
                {r.purchase && fullDay(r.purchase)}{" "}
                {r.created && " · Added " + fullDay(r.created)}
              </small>
              <div className="row">
                <button type="button" onClick={() => begin(i)}>
                  Edit batch
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patch({ lots: rows.filter((_, j) => i !== j) })
                  }
                >
                  Remove batch
                </button>
              </div>
            </article>
          ))}
        </>
      ) : (
        <article
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
        >
          <div className="two">
            {field("qty", "Batch quantity", "number", {
              inputMode: "numeric",
              min: 1,
              max: 9999,
            })}
            <label>
              Stock type
              <select
                value={draft.temporary ? "Temporary stock" : "Regular stock"}
                onChange={(e) =>
                  edit({
                    ...draft,
                    temporary: e.target.value === "Temporary stock",
                  })
                }
              >
                <option>Regular stock</option>
                <option>Temporary stock</option>
              </select>
            </label>
          </div>
          {field("start", "Available from", "datetime-local")}
          {draft.temporary && field("end", "Available until", "datetime-local")}
          <div className="two">
            {field("cost", "Purchase cost per item", "number", {
              inputMode: "decimal",
              min: 0,
              step: ".01",
            })}
            {field("purchase", "Purchase date", "date")}
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button
              type="button"
              onClick={() => {
                patch({ editingBatch: false });
                set(null);
              }}
            >
              Cancel batch
            </button>
            <button className="primary" type="button" onClick={apply}>
              Apply batch
            </button>
          </div>
        </article>
      )}
    </details>
  );
}
