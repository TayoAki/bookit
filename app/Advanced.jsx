import { csv, fileText, parseCSV } from "./csv";
import { asksTimes, BRIEF, byHour, clockText } from "./lib";
import { useState } from "react";
import { X } from "lucide-react";
import { saveFile } from "./save";
import { TimeSettings, DeliverySettings, DepositSettings } from "./Operations";
import { QuestionSettings } from "./Questions.jsx";
import { LimitSettings } from "./Limit.jsx";
import { SectionSettings } from "./Sections.jsx";
import { heading, ownHeading, worded, words } from "./words";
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
                  className="iconButton"
                  aria-label="Remove condition"
                  onClick={() =>
                    set(
                      i,
                      g.filter((_, n) => n !== j),
                    )
                  }
                >
                  <X />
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
export function Options({ s, d, products }) {
  const our = useWords(),
    sign = useSign();
  const [unfolded, unfold] = useState(false),
    // Saving starts these sections again from what was saved. They stay open.
    [seen, see] = useState({}),
    fold = (name) => ({
      open: !!seen[name],
      onToggle: (e) => {
        const { open } = e.currentTarget;
        see((v) => ({ ...v, [name]: open }));
      },
    });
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
        <p>
          Allow pickup and return on these days
          {s.opens && s.closes
            ? `, between ${clockText(s.opens)} and ${clockText(s.closes)}`
            : ", at any hour, as you have no opening hours"}
          . Set the hours in <a href="/console#Hours">Business setup</a>.
        </p>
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
        <p>
          Closed for a while, such as for a holiday? Fill in both dates, and
          nobody can book from the first one until you reopen.
        </p>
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
      <TimeSettings
        s={s}
        hourly={products.find((p) => p.visible && byHour(p))}
      />
      <details {...fold("limit")}>
        <summary>Jobs per day</summary>
        <LimitSettings s={s} asks={asksTimes({ settings: s, products })} />
      </details>
      <DeliverySettings {...{ s, d, unfolded, unfold }} />
      <details>
        <summary>Pricing and security deposits</summary>
        <label>
          Default deposit
          <select
            name="policy"
            defaultValue={s.policy}
            data-saved={s.policy || "Product deposits"}
          >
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
          Amount ({sign} or %)
          <input
            name="amount"
            min="0"
            type="number"
            inputMode="decimal"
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
            placeholder={heading(our)}
            defaultValue={ownHeading(s)}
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
          <select
            name="sort"
            defaultValue={s.sort}
            data-saved={s.sort || "Default"}
          >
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
        <SectionSettings {...{ s, products }} />
        {check("crossSell", "Enable cross-selling")}
        {check("hideQty", "Hide stock quantities")}
        {check("direct", "Open cart when adding an item")}
        {check("noCodes", "Disable storefront coupons")}
        {check("requirePhone", "Require a phone number")}
        <label>
          Quote requests
          <select
            name="quotes"
            defaultValue={s.quotes || "Off"}
            data-saved={s.quotes || "Off"}
          >
            <option value="Off">Off</option>
            <option value="Beside">Book or ask for a quote</option>
            <option value="Instead">Only ask for a quote</option>
          </select>
        </label>
        <small>
          A quote request holds nothing and takes no payment. You set the price
          and send it back.
        </small>
        <label>
          Pickup address
          <input name="pickup" defaultValue={s.pickup} />
        </label>
      </details>
      <details {...fold("questions")}>
        <summary>Checkout questions</summary>
        <QuestionSettings {...{ s, products }} />
      </details>
    </>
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
