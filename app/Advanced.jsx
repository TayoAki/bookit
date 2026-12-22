import { billDays, lineTotal } from "./lib";
import { useState } from "react";
import { date, days, total, left } from "./lib";
import { TimeSettings, DeliverySettings, DepositSettings } from "./Operations";
export function download(name, headers, rows) {
  const csv = [headers, ...rows]
    .map((row) =>
      row
        .map(
          (x) =>
            '"' +
            String(x ?? "")
              .replace(/^[=+@-]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const criteria = [
  "Order total",
  "Order balance due",
  "Number of items",
  "Customer orders",
  "Coupon",
  "Order tags",
  "Product",
  "Order status",
  "Customer tags",
  "Payment status",
];
const actions = [
  "Create task",
  "Create invoice",
  "Create contract",
  "Create quote",
  "Tag order",
  "Tag customer",
  "Finalize invoice",
];
export function Rules({ x, patch }) {
  const groups = x.groups || [],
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
                  {criteria.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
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
                {actions.map((k) => (
                  <option key={k}>{k}</option>
                ))}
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
  const [type, choose] = useState("Equipment performance"),
    [start, from] = useState(""),
    [end, until] = useState("");
  const within = (o) =>
    (!start || o.start >= start) && (!end || o.start <= end);
  const orders = d.orders.filter(
      (o) =>
        !["Canceled", "Requested", "Draft"].includes(o.status) && within(o),
    ),
    // Payments kept, or owed as rain checks, on canceled bookings are money received.
    canceled = d.orders.filter(
      (o) => o.status === "Canceled" && o.paid > 0 && within(o),
    );
  let columns, rows;
  if (type === "Equipment performance") {
    columns = ["Equipment", "Orders", "Unit days", "Rental charges"];
    rows = d.products.map((p) => {
      let a = orders.flatMap((o) =>
        o.lines
          .filter((l) => l.id === p.id)
          .map((l) => ({
            ...l,
            n: l.qty * billDays(o),
            charge: lineTotal(l, o),
          })),
      );
      return [
        p.name,
        a.length,
        a.reduce((v, l) => v + l.n, 0),
        money(a.reduce((v, l) => v + l.charge, 0)),
      ];
    });
  } else if (type === "Availability") {
    columns = ["Equipment", "Stock", "Available", "Allocated"];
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
    columns = ["Customer", "Orders", "Revenue", "Due"];
    rows = d.people.map((p) => {
      let a = orders.filter((o) => o.c === p.id);
      return [
        p.name,
        a.length,
        money(
          [...a, ...canceled.filter((o) => o.c === p.id)].reduce(
            (v, o) => v + o.paid,
            0,
          ),
        ),
        money(a.reduce((v, o) => v + total(o) - o.paid, 0)),
      ];
    });
  } else if (type === "Payments") {
    columns = ["Date", "Order", "Method", "Amount"];
    rows = d.orders.flatMap((o) =>
      (o.payments || [])
        .filter((p) => (!start || p.date >= start) && (!end || p.date <= end))
        .map((p) => [p.date, o.id, p.method, money(p.amount)]),
    );
  } else {
    columns = ["Order", "Pickup", "Return", "Discount", "Total", "Due"];
    rows = orders.map((o) => [
      o.id,
      [o.start, o.fromTime].filter(Boolean).join(" "),
      [o.end, o.toTime].filter(Boolean).join(" "),
      money(o.discount || 0),
      money(total(o)),
      money(total(o) - o.paid),
    ]);
  }
  return (
    <article>
      <div className="head row actions">
        <select
          aria-label="Report"
          value={type}
          onChange={(e) => choose(e.target.value)}
        >
          {[
            "Equipment performance",
            "Availability",
            "Customer performance",
            "Payments",
            "Order balances",
          ].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <input
          aria-label="Report from"
          type="date"
          value={start}
          onChange={(e) => from(e.target.value)}
        />
        <input
          aria-label="Report until"
          type="date"
          value={end}
          onChange={(e) => until(e.target.value)}
        />
        <button onClick={() => download(type, columns, rows)}>
          Export report
        </button>
        <button onClick={exportCSV}>Export orders</button>
      </div>
      {end && end < (start || (type === "Availability" ? date() : "")) ? (
        <p role="alert">Check the date range.</p>
      ) : (
        table(
          columns,
          rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          )),
        )
      )}
    </article>
  );
}
export function Options({ s }) {
  const check = (k, l) => (
    <label className="check">
      <input name={k} type="checkbox" defaultChecked={!!s[k]} />
      {l}
    </label>
  );
  return (
    <>
      <details>
        <summary>Operating days and closures</summary>
        <p>Allow pickup and return on these days.</p>
        <div className="week">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((n, i) => (
            <label key={n}>
              {n}
              <input
                name={"day" + i}
                type="checkbox"
                defaultChecked={!s.week || s.week.includes(i)}
              />
            </label>
          ))}
        </div>
        {check("away", "Away mode")}
        <div className="two">
          <label>
            Closed from
            <input name="closed" type="date" defaultValue={s.closed} />
          </label>
          <label>
            Reopen on
            <input type="date" name="reopen" defaultValue={s.reopen} />
          </label>
        </div>
        {check("manual", "Apply restrictions to staff orders")}
      </details>
      <TimeSettings s={s} />
      <DeliverySettings s={s} />
      <details>
        <summary>Pricing and security deposits</summary>
        <label>
          Default deposit
          <select name="policy" defaultValue={s.policy}>
            {[
              "Product deposits",
              "No deposit",
              "Fixed amount",
              "Percentage",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Amount ($ or %)
          <input
            name="amount"
            min="0"
            type="number"
            step=".01"
            defaultValue={(s.amount || 0) / 100}
          />
        </label>
      </details>
      <DepositSettings s={s} />
      <details>
        <summary>Storefront and checkout</summary>
        <label>
          Store headline
          <input
            name="headline"
            defaultValue={s.headline || "Rent equipment"}
          />
        </label>
        <label>
          Store message
          <textarea name="message" defaultValue={s.message} />
        </label>
        <label>
          Brand color
          <input
            type="color"
            name="brand"
            defaultValue={s.brand || "#285ae1"}
          />
        </label>
        <label>
          Sort products
          <select name="sort" defaultValue={s.sort}>
            {[
              "Default",
              "Name",
              "Price ascending",
              "Price descending",
              "Newest",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        {check("crossSell", "Enable cross-selling")}
        {check("hideQty", "Hide stock quantities")}
        {check("direct", "Open cart when adding an item")}
        {check("noCodes", "Disable storefront coupons")}
        {check("requirePhone", "Require a phone number")}
        <label>
          Additional checkout question
          <input name="question" defaultValue={s.question} />
        </label>
        {check("required", "Require an answer")}
        <label>
          Pickup address
          <input name="pickup" defaultValue={s.pickup} />
        </label>
      </details>
    </>
  );
}

function parseCSV(text, headers) {
  const lines = [];
  let row = [],
    value = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(value.trim());
      value = "";
      if (c === "\n") {
        if (row.some(Boolean)) lines.push(row);
        row = [];
      }
    } else value += c;
  }
  if (
    quoted ||
    lines.shift()?.join(",").toLowerCase() !== headers.join(",").toLowerCase()
  )
    throw Error("Check quotation marks and column names.");
  if (!lines.length || lines.length > 500)
    throw Error("Choose a file with 1 to 500 records.");
  return lines.map((cells, i) => {
    if (cells.length !== headers.length || !cells[0])
      throw Error("Check row " + (i + 2));
    const item = Object.fromEntries(
      headers.map((h, j) => [
        h.toLowerCase(),
        cells[j].replace(/^'(?=[=+@-])/, ""),
      ]),
    );
    if ("rate" in item) {
      if (!/^\d+(\.\d{1,2})?$/.test(item.rate) || !/^\d+$/.test(item.stock))
        throw Error("Check stock and daily rate on row " + (i + 2));
      item.rate = Math.round(Number(item.rate) * 100);
      item.stock = Number(item.stock);
    }
    return item;
  });
}
export function CsvImport({ inventory, send, busy, warning, error }) {
  const [rows, setRows] = useState([]);
  const headers = inventory
    ? ["Name", "Category", "Stock", "Rate", "Barcode"]
    : ["Name", "Email", "Phone", "Tags"];
  return (
    <>
      <p>
        Add up to 500 new records. Existing entries stay unchanged.{" "}
        {inventory &&
          "Use daily rates in dollars. Imported products start hidden from the store."}
      </p>
      <button onClick={() => download("template", headers, [])}>
        Download template
      </button>
      <label>
        CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const file = e.target.files[0];
            setRows([]);
            error("");
            if (!file) return;
            try {
              if (file.size > 500000)
                throw Error("Maximum file size is 500 KB.");
              setRows(parseCSV(await file.text(), headers));
            } catch (err) {
              error(err.message);
            }
          }}
        />
      </label>
      {rows.length > 0 && (
        <>
          <h3>{rows.length} records</h3>
          <div style={{ maxHeight: 260, overflow: "auto" }}>
            <table>
              <thead>
                <tr>
                  {headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {headers.map((h) => (
                      <td key={h}>
                        {h === "Rate"
                          ? (r.rate / 100).toFixed(2)
                          : r[h.toLowerCase()]}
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
            rows.length + " records imported",
          )
        }
      >
        Import records
      </button>
    </>
  );
}
