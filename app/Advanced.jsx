import { csv, fileText, parseCSV } from "./csv";
import { BRIEF, clockText } from "./lib";
import { useState } from "react";
import { date, fullDay, total, left } from "./lib";
import {
  byCustomer,
  counted,
  itemFigures,
  newAndRepeat,
  paymentsOf,
  period,
  periods,
  spread,
} from "./figures";
import SalesTax from "./SalesTax";
import { saveFile } from "./save";
import Between from "./Between";
import { worded, words } from "./words";
import { useSign, useWords } from "./useWords";
export function download(name, headers, rows) {
  // The mark in front tells Excel that names with accents are in UTF-8.
  const text = "\ufeff" + csv([headers, ...rows]);
  saveFile(name + ".csv", text, "text/csv;charset=utf-8");
}
// What a rule looks at and what it does: the name it is saved under, and what the owner
// reads.
const criteriaFor = worded((our) => ({
  "Order total": "Order total",
  "Order balance due": "Order balance due",
  "Number of items": "Number of items",
  "Customer orders": `${our.Person} orders`,
  Coupon: "Coupon",
  "Order tags": "Order tags",
  Product: "Product",
  "Order status": "Order status",
  "Customer tags": `${our.Person} tags`,
  "Payment status": "Payment status",
}));
const criteria = Object.keys(criteriaFor(words()));
export const actionsFor = worded((our) => ({
  "Create task": "Create task",
  "Create invoice": "Create invoice",
  "Create contract": "Create contract",
  "Create quote": "Create quote",
  "Tag order": "Tag order",
  "Tag customer": `Tag ${our.person}`,
  "Finalize invoice": "Finalize and email the invoice",
}));
// The reports there are, by the names the code uses.
const reportsFor = worded((our) => ({
  "Equipment performance": `${our.Thing} performance`,
  Availability: "Availability",
  "Customer performance": `${our.Person} performance`,
  "New and repeat customers": `New and repeat ${our.people}`,
  "Sales tax": "Sales tax",
  Payments: "Payments",
  "Order balances": "Order balances",
}));
const reports = Object.keys(reportsFor(words()));
const choices = (named) =>
  Object.entries(named).map(([k, label]) => (
    <option key={k} value={k}>
      {label}
    </option>
  ));
export function Rules({ x, patch }) {
  const our = useWords(),
    groups = x.groups || [],
    more = x.more || [],
    fresh = { field: criteria[0], op: "at least", value: "" };
  function set(i, v) {
    patch({
      groups: groups.map((g, j) => (j === i ? v : g)).filter((g) => g.length),
    });
  }
  return (
    <>
      <label>
        Description
        <input name="description" defaultValue={x.description} />
      </label>
      <h3>Conditions</h3>
      {groups.map((g, i) => (
        <fieldset key={i}>
          <legend>{i ? "Or match all" : "Match all"}</legend>
          {g.map((c, j) => {
            const update = (v) =>
              set(
                i,
                g.map((a, n) => (n === j ? { ...a, ...v } : a)),
              );
            return (
              <div key={j} className="criterion">
                <select
                  aria-label="Condition"
                  value={c.field}
                  onChange={(e) =>
                    update({
                      field: e.target.value,
                      op:
                        criteria.indexOf(e.target.value) < 4
                          ? "at least"
                          : "contains",
                    })
                  }
                >
                  {choices(criteriaFor(our))}
                </select>
                <select
                  aria-label="Operator"
                  value={c.op}
                  onChange={(e) => update({ op: e.target.value })}
                >
                  {(criteria.indexOf(c.field) < 4
                    ? ["at least", "equals", "less than"]
                    : ["contains", "equals", "excludes"]
                  ).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <input
                  required
                  aria-label="Condition value"
                  type={criteria.indexOf(c.field) < 4 ? "number" : "text"}
                  inputMode={criteria.indexOf(c.field) < 4 ? "decimal" : null}
                  step="any"
                  value={c.value}
                  onChange={(e) => update({ value: e.target.value })}
                />
                <button
                  type="button"
                  aria-label="Remove condition"
                  onClick={() =>
                    set(
                      i,
                      g.filter((_, n) => n !== j),
                    )
                  }
                >
                  ×
                </button>
              </div>
            );
          })}
          <button type="button" onClick={() => set(i, [...g, fresh])}>
            Add condition
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        onClick={() => patch({ groups: [...groups, [fresh]] })}
      >
        {groups.length ? "Add condition group" : "Add condition"}
      </button>
      <h3>Actions</h3>
      {[x, ...more].map((a, i) => {
        const update = (v) =>
          i
            ? patch({
                more: more.map((r, j) => (j === i - 1 ? { ...r, ...v } : r)),
              })
            : patch(v);
        return (
          <fieldset key={i}>
            <label>
              {i ? "Action " + (i + 1) : "Action"}
              <select
                value={a.action}
                onChange={(e) => update({ action: e.target.value })}
              >
                {choices(actionsFor(our))}
              </select>
            </label>
            {(a.action === "Create task" || a.action.startsWith("Tag")) && (
              <label>
                {a.action === "Create task" ? "Task" : "Tag"}
                <input
                  required
                  value={a.text || ""}
                  onChange={(e) => update({ text: e.target.value })}
                />
              </label>
            )}
            {i > 0 && (
              <button
                type="button"
                onClick={() =>
                  patch({ more: more.filter((_, j) => j !== i - 1) })
                }
              >
                Remove action
              </button>
            )}
          </fieldset>
        );
      })}
      <button
        type="button"
        onClick={() => patch({ more: [...more, { action: "Create invoice" }] })}
      >
        Add action
      </button>
    </>
  );
}
export function Reports({ d, money, table, exportCSV }) {
  const our = useWords(),
    [type, choose] = useState(reports[0]),
    [start, from] = useState(""),
    [end, until] = useState(""),
    [range, name] = useState("All dates"),
    [lent, lend] = useState(false);
  // "Dates" leaves the two dates as they are, to change by hand.
  function pick(k) {
    name(k);
    if (k === "Dates") return;
    const [a, b] = period(k);
    from(a);
    until(b);
  }
  const orders = d.orders.filter(
    (o) =>
      counted(o) && (!start || o.start >= start) && (!end || o.start <= end),
  );
  // Money stays a number until it is shown, so a spreadsheet can add it up.
  const cash = (cents) => ({ cents }),
    // A spreadsheet can sort 2026-12-26, people read Dec 26, 2026.
    on = (day, time) => ({ day, time: time || "" }),
    shown = (v) =>
      v?.cents != null
        ? money(v.cents)
        : v?.day
          ? fullDay(v.day) + (v.time && " " + clockText(v.time))
          : v,
    written = (v) =>
      v?.cents != null
        ? v.cents / 100
        : v?.day
          ? [v.day, v.time].filter(Boolean).join(" ")
          : v,
    sum = (list, key) => cash(list.reduce((n, v) => n + key(v), 0)),
    names = new Map(d.people.map((p) => [p.id, p.name]));
  let columns,
    rows,
    all,
    note = "";
  if (type === "Equipment performance") {
    columns = [our.Things, "Orders", "Unit days", `${our.Booking} charges`];
    const did = itemFigures(orders);
    rows = d.products.map((p) => {
      const v = did.get(p.id) || { orders: 0, days: 0, charged: 0 };
      return [p.name, v.orders, v.days, cash(v.charged)];
    });
    note =
      "What was charged, after discounts and what else came off the price, without tax.";
  } else if (type === "Availability") {
    columns = [our.Things, "Stock", "Available", "Allocated"];
    rows = d.products.map((p) => {
      let free = left(d, p, start || date(), date(1, end || start || date()));
      if (p.service) return [p.name, "Service", "Not tracked", "—"];
      const capacity = left(
        { orders: [] },
        p,
        start || date(),
        date(1, end || start || date()),
      );
      return [p.name, capacity, free, capacity - free];
    });
  } else if (type === "Customer performance") {
    columns = [our.Person, "Orders", "Paid so far", "Average", "Due"];
    rows = byCustomer(d, start, end).map((v) => [
      v.name,
      v.orders,
      cash(v.revenue),
      cash(v.average),
      cash(v.due),
    ]);
  } else if (type === "New and repeat customers") {
    columns = ["Booking", our.People, "Bookings", "Paid so far", "Share"];
    const { all, ...v } = newAndRepeat(d, start, end),
      parts = [
        ["First booking", v.first],
        ["Came back", v.again],
        ["Kept from canceled bookings", v.kept],
      ],
      // Whole percentages that add up to 100.
      shares = spread(
        all.revenue ? 100 : 0,
        parts.map(([, r]) => r.revenue),
      );
    rows = [...parts, ["All", all]].map(([name, r], i) => [
      name,
      r.customers,
      r.bookings,
      cash(r.revenue),
      (shares[i] ?? (all.revenue ? 100 : 0)) + "%",
    ]);
    note =
      "Relay only knows bookings made in Relay. A regular from before counts as new once.";
  } else if (type === "Payments") {
    columns = ["Date", "Order", our.Person, "Method", "Amount"];
    const list = d.orders
      .flatMap((o) => paymentsOf(o).map((p) => ({ ...p, o })))
      .filter((p) => (!start || p.date >= start) && (!end || p.date <= end))
      .sort((a, b) => a.date.localeCompare(b.date) || a.o.id - b.o.id);
    rows = list.map((p) => [
      on(p.date),
      p.o.id,
      names.get(p.o.c),
      p.method,
      cash(p.amount),
    ]);
    all = ["All", "", "", "", sum(list, (p) => p.amount)];
  } else {
    columns = [
      "Order",
      our.Person,
      "Pickup",
      "Return",
      "Discount",
      "Total",
      "Due",
    ];
    rows = orders.map((o) => [
      o.id,
      names.get(o.c),
      on(o.start, o.fromTime),
      on(o.end, o.toTime),
      cash(o.discount || 0),
      cash(total(o)),
      cash(total(o) - o.paid),
    ]);
    all = [
      "All",
      "",
      "",
      "",
      sum(orders, (o) => o.discount || 0),
      sum(orders, total),
      sum(orders, (o) => total(o) - o.paid),
    ];
  }
  const controls = (
    <>
      <select
        aria-label="Report"
        value={type}
        onChange={(e) => {
          choose(e.target.value);
          // Sales tax is filed for a month. The one it starts with is not a choice for the
          // other reports.
          const month = e.target.value === "Sales tax" && !start && !end;
          if (month) pick("Last month");
          else if (lent) pick("All dates");
          lend(month);
        }}
      >
        {choices(reportsFor(our))}
      </select>
      <select
        aria-label="Period"
        value={range}
        onChange={(e) => {
          pick(e.target.value);
          lend(false);
        }}
      >
        {[...periods, "Dates"].map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
      <Between
        {...{ start, end }}
        from={(v) => {
          name("Dates");
          lend(false);
          from(v);
        }}
        until={(v) => {
          name("Dates");
          lend(false);
          until(v);
        }}
      >
        From
      </Between>
    </>
  );
  const wrong = end &&
    end < (start || (type === "Availability" ? date() : "")) && (
      <p role="alert">Check the date range.</p>
    );
  if (type === "Sales tax")
    return (
      <SalesTax
        {...{ d, money, table, download, controls, wrong }}
        from={start}
        to={end}
      />
    );
  return (
    <article>
      <div className="head row actions reportHead">
        {controls}
        <div className="row">
          <button
            disabled={!!wrong}
            onClick={() =>
              download(
                reportsFor(our)[type],
                columns,
                rows.map((r) => r.map(written)),
              )
            }
          >
            Export report
          </button>
          <button onClick={exportCSV}>Export orders</button>
        </div>
      </div>
      {wrong || (
        <>
          {table(
            columns,
            // The sum of it all is on the page only: a spreadsheet would count it again.
            [...rows, ...(all && rows.length ? [all] : [])].map((r, i) => (
              <tr key={i} className={r === all ? "allRow" : ""}>
                {r.map((v, j) => (
                  <td key={j}>{r === all && !j ? <b>{v}</b> : shown(v)}</td>
                ))}
              </tr>
            )),
          )}
          {note && <small className="tableNote">{note}</small>}
        </>
      )}
    </article>
  );
}
export function CsvImport({ inventory, delivers, send, busy, warning }) {
  const our = useWords(),
    sign = useSign();
  // The file that was chosen: its name and its rows, or what is wrong with it.
  const [file, take] = useState({ rows: [] }),
    { rows } = file;
  const headers = inventory
      ? ["Name", "Category", "Stock", "Rate", "Barcode"]
      : ["Name", "Email", "Phone", "Tags"],
    // A list from before has no such column.
    more = inventory ? ["Short facts", "Delivery only"] : [],
    // Where the server has another name for a column than its heading.
    kept = { "Short facts": "brief", "Delivery only": "deliveryOnly" },
    shown = [...headers, ...more.filter((h) => rows.some((r) => kept[h] in r))];
  return (
    <>
      <p>
        Add up to 500 new records. Existing entries stay unchanged.{" "}
        {inventory &&
          `Use daily rates in ${sign}. Imported products start hidden from the store.`}
        {inventory &&
          ` “Short facts” is the line under the name in your store, ${BRIEF} characters at most.`}
        {inventory &&
          delivers &&
          " Write yes under “Delivery only” for what " +
            our.people +
            " cannot pick up themselves."}
      </p>
      <button
        onClick={() =>
          download(
            "template",
            [
              ...headers,
              ...more.filter((h) => delivers || h !== "Delivery only"),
            ],
            [],
          )
        }
      >
        Download template
      </button>
      <label>
        CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          // Emptied first, or the corrected file under the same name would be no change.
          onClick={(e) => (e.target.value = "")}
          onChange={async (e) => {
            const chosen = e.target.files[0];
            take({ rows: [] });
            if (!chosen) return;
            const { name } = chosen;
            try {
              if (chosen.size > 500000)
                throw Error("Maximum file size is 500 KB.");
              const { text, guess } = fileText(await chosen.arrayBuffer());
              take({ name, guess, rows: parseCSV(text, headers, more) });
            } catch (err) {
              take({ name, problem: err.message, rows: [] });
            }
          }}
        />
      </label>
      {file.problem && (
        <p role="alert">
          {file.name}: {file.problem}
        </p>
      )}
      {file.guess && (
        <p role="status" className="payNote warnNote">
          Check the accents in the names below. If any are wrong, save the list
          as “CSV UTF-8” and choose it again.
        </p>
      )}
      {rows.length > 0 && (
        <>
          <h3>
            {rows.length} record{rows.length > 1 ? "s" : ""} in {file.name}
          </h3>
          <div style={{ maxHeight: 260, overflow: "auto" }}>
            <table>
              <thead>
                <tr>
                  {shown.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {shown.map((h) => (
                      <td key={h}>
                        {h === "Rate"
                          ? (r.rate / 100).toFixed(2)
                          : h === "Delivery only"
                            ? r.deliveryOnly
                              ? "Yes"
                              : "No"
                            : r[kept[h] || h.toLowerCase()]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {warning}
      <button
        className="primary"
        disabled={busy || !rows.length}
        onClick={() =>
          send(
            { op: "import", kind: inventory ? "product" : "customer", rows },
            rows.length +
              (rows.length > 1 ? " records imported" : " record imported"),
          )
        }
      >
        Import records
      </button>
    </>
  );
}
