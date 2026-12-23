import { PrintedFields } from "./Fields";
import { Rules, actionsFor, download } from "./Advanced";
import { useState } from "react";
import { spanEnd, spanText } from "./lib";
import { lineTotal, lineText, date, total, left, active } from "./lib";
import { isLate, mayDo, openBalance } from "./lib";
import { Plus } from "lucide-react";
import { useWords } from "./useWords";
const sections = {
  Coupons: "coupons",
  Bundles: "kits",
  Collections: "groups",
  Downtime: "blocks",
  Automations: "rules",
};
const singular = {
  coupons: "coupon",
  kits: "bundle",
  groups: "collection",
  blocks: "downtime",
  rules: "automation",
};
const types = ["Invoice", "Contract", "Quote"];
const cents = (v) => Math.round(Number(v || 0) * 100);
const initial = {
  enabled: true,
  event: "Reserved",
  action: "Create task",
  kind: "Percentage",
  scope: "All products",
  ids: [],
  start: "",
  end: "",
};
export function Modules({ tab, d, money, send, show, detail, table, who }) {
  const our = useWords();
  const [final, finalize] = useState("All"),
    [payment, pay] = useState("All"),
    [since, from] = useState(""),
    [to, until] = useState("");
  const [q, find] = useState(""),
    [filter, choose] = useState("All");
  const key = sections[tab],
    doc = tab === "Documents",
    records = d[key || "documents"],
    match = (s) => s.toLowerCase().includes(q.toLowerCase()),
    may = (op) => mayDo(d.workspace.kind, op);
  const open = (r) =>
    show((r ? "Edit " : "New ") + singular[key], {
      ...initial,
      ...(key === "blocks" ? { start: date(), end: date(1), qty: 1 } : {}),
      ...r,
      product: r?.lines?.[0].id,
      qty: r?.lines?.[0].qty || 1,
      op: key,
    });
  const data = records.filter(
    (v) =>
      (!doc ||
        ((!since || v.created >= since) &&
          (!to || v.created <= to) &&
          (final === "All" || v.final === (final === "Finalized")) &&
          (payment === "All" ||
            (payment === "Paid"
              ? v.order.paid >= total(v.order)
              : v.order.paid < total(v.order))))) &&
      match(
        doc ? v.name + " " + v.kind + " " + v.id + " " + v.order.id : v.name,
      ) &&
      (filter === "All" ||
        (doc
          ? v.kind === filter
          : filter === "Active"
            ? v.enabled
            : !v.enabled)),
  );
  const documents = () =>
    table(
      ["Document", our.Person, "Created", "Order", "Total", "Status"],
      data.map((v) => (
        <tr key={v.id}>
          <td>
            <button
              className="link"
              onClick={() =>
                show(v.kind + " #" + v.id, { ...v, op: "document" })
              }
            >
              {v.kind} #{v.id}
            </button>
          </td>
          <td>{v.name}</td>
          <td>{v.created}</td>
          <td>
            <button
              onClick={() => detail(d.orders.find((o) => o.id === v.order.id))}
            >
              #{v.order.id}
            </button>
          </td>
          <td>{money(total(v.order))}</td>
          <td>{v.final ? "Finalized" : "Draft"}</td>
        </tr>
      )),
    );
  const description = (r) =>
    key === "blocks"
      ? d.products.find((p) => p.id === r.lines[0].id)?.name +
        " × " +
        r.lines[0].qty +
        " · " +
        r.start +
        " → " +
        r.end
      : key === "coupons"
        ? (r.kind === "Percentage" ? r.value / 100 + "%" : money(r.value)) +
          " · " +
          r.scope
        : key === "rules"
          ? r.event + " → " + (actionsFor(our)[r.action] || r.action)
          : r.ids
              .map((id) => {
                const p = d.products.find((p) => p.id === id);
                return key === "kits"
                  ? lineText({ ...p, qty: r.counts?.[id] || 1 })
                  : p?.name;
              })
              .join(", ");
  return (
    <>
      <article>
        <div className="head row between">
          <input
            type="search"
            aria-label={"Find " + tab}
            placeholder={"Find " + tab.toLowerCase()}
            value={q}
            onChange={(e) => find(e.target.value)}
          />
          {doc || ["rules", "coupons"].includes(key) ? (
            <select
              aria-label="Show"
              value={filter}
              onChange={(e) => choose(e.target.value)}
            >
              {["All", ...(doc ? types : ["Active", "Inactive"])].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          ) : null}
          {may(doc ? "issue" : key) && (
            <button
              className="primary"
              onClick={() =>
                doc ? show("New document", { op: "issue" }) : open()
              }
            >
              <Plus />
              New {doc ? "document" : singular[key]}
            </button>
          )}
        </div>
        {doc && (
          <>
            <div className="head row actions">
              <select
                aria-label="Document status"
                value={final}
                onChange={(e) => finalize(e.target.value)}
              >
                <option>All</option>
                <option>Finalized</option>
                <option>Draft</option>
              </select>
              <select
                aria-label="Payment status"
                value={payment}
                onChange={(e) => pay(e.target.value)}
              >
                <option>All</option>
                <option>Paid</option>
                <option>Payment due</option>
              </select>
              <input
                aria-label="From"
                type="date"
                value={since}
                onChange={(e) => from(e.target.value)}
              />
              <input
                aria-label="Until"
                type="date"
                value={to}
                onChange={(e) => until(e.target.value)}
              />
              <button
                onClick={() =>
                  download(
                    "documents",
                    [
                      "Type",
                      "Number",
                      our.Person,
                      "Order",
                      "Date",
                      "Status",
                      "Total",
                    ],
                    data.map((v) => [
                      v.kind,
                      v.id,
                      v.name,
                      v.order.id,
                      v.created,
                      v.final ? "Finalized" : "Draft",
                      total(v.order) / 100,
                    ]),
                  )
                }
              >
                Export
              </button>
            </div>
            <div className="stats summary">
              {Object.entries({
                Documents: data.length,
                Total: money(data.reduce((n, v) => n + total(v.order), 0)),
                Paid: money(data.reduce((n, v) => n + v.order.paid, 0)),
                Due: money(
                  data.reduce((n, v) => n + total(v.order) - v.order.paid, 0),
                ),
              }).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          </>
        )}
        {doc
          ? documents()
          : table(
              [tab, "Details", "Status", ""],
              data.map((v) => (
                <tr key={v.id}>
                  <td>
                    <button className="link" onClick={() => open(v)}>
                      {v.name}
                    </button>
                  </td>
                  <td className="wrap">{description(v)}</td>
                  <td>
                    {key === "blocks"
                      ? v.end <= date()
                        ? "Ended"
                        : v.start <= date()
                          ? "In progress"
                          : "Scheduled"
                      : key === "kits" || key === "groups"
                        ? v.ids.length +
                          (v.ids.length === 1 ? " item" : " items")
                        : v.enabled
                          ? "Active"
                          : "Inactive"}
                  </td>
                  <td>
                    <button onClick={() => open(v)}>
                      {may(key) ? "Edit" : "Open"}
                    </button>
                  </td>
                </tr>
              )),
            )}
      </article>
      {key === "rules" && (
        <article>
          {may(key) && (
            <div className="head">
              <h2>Automation templates</h2>
              <div className="actions row presets">
                {[
                  [
                    "Prepare pickup",
                    "Reserved",
                    "Create task",
                    "Prepare the items for pickup",
                  ],
                  ["Draft a contract", "Reserved", "Create contract", ""],
                  ["Invoice on return", "Returned", "Create invoice", ""],
                ].map(([name, event, action, text]) => (
                  <button
                    key={name}
                    onClick={() =>
                      show("New automation", {
                        ...initial,
                        name,
                        event,
                        action,
                        text,
                        op: "rules",
                      })
                    }
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <h2 className="head">Task queue</h2>
          {table(
            ["Order", "Automation", "Task", "Status"],
            d.tasks.map((t) => (
              <tr key={t.id}>
                <td>
                  <button
                    onClick={() =>
                      detail(d.orders.find((o) => o.id === t.order))
                    }
                  >
                    #{t.order}
                  </button>
                </td>
                <td>{t.name}</td>
                <td className="wrap">{t.text}</td>
                <td>
                  <button
                    disabled={!may("task")}
                    onClick={() =>
                      send({ op: "task", id: t.id }, "Task updated")
                    }
                  >
                    {t.done ? "Reopen" : "Complete"}
                  </button>
                </td>
              </tr>
            )),
          )}
        </article>
      )}
    </>
  );
}
export function ModuleForm({
  x,
  d,
  patch,
  form,
  send,
  submit,
  money,
  warning,
  price,
}) {
  const our = useWords(),
    k = x.op;
  if (k === "document")
    return (
      <>
        <h3>{x.business}</h3>
        {x.billing && <p style={{ whiteSpace: "pre-line" }}>{x.billing}</p>}
        <b>
          {x.name} · Order #{x.order.id}
        </b>
        <p>{spanText({ ...x.order, timed: !!x.order.fromTime })}</p>
        {x.order.lines.map((l) => (
          <div className="line" key={l.id}>
            {lineText(l)} · {money(lineTotal(l, x.order))}
          </div>
        ))}
        <PrintedFields order={x.order} kind={x.kind} />
        {price(x.order)}
        <p>{x.terms}</p>
        {x.own && (
          <p>
            This is a record of the booking. The store’s own{" "}
            {x.kind === "Quote" ? "quote" : "contract"} is the one to sign.
          </p>
        )}
        {x.kind === "Contract" && !x.own && (
          <p>Signature ______________________</p>
        )}
        <div className="actions row">
          <button onClick={() => window.print()}>Print / PDF</button>
          {x.own && ["Owner", "Manager"].includes(d.workspace.kind) && (
            <button
              onClick={() =>
                window.open(
                  "/contract?order=" +
                    x.order.id +
                    "&kind=" +
                    (x.kind === "Quote" ? "quote" : "agreement"),
                  "_blank",
                  "noopener",
                )
              }
            >
              {x.kind} PDF to sign
            </button>
          )}
          {!x.final && mayDo(d.workspace.kind, k) && (
            <>
              <button
                className="primary"
                onClick={() => send({ op: k, id: x.id }, "Document finalized")}
              >
                Finalize
              </button>
              <button
                className="danger"
                onClick={() =>
                  window.confirm("Delete draft?") &&
                  send({ op: k, id: x.id, remove: true }, "Draft deleted")
                }
              >
                Delete draft
              </button>
            </>
          )}
        </div>
        {warning}
      </>
    );
  if (k === "issue")
    return form(
      (f) => send({ op: k, id: +f.id, kind: f.kind }, "Document created"),
      <>
        <label>
          Order
          <select name="id" required>
            <option value="">Select order</option>
            {d.orders.map((o) => (
              <option key={o.id} value={o.id}>
                #{o.id} · {d.people.find((p) => p.id === o.c).name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Type
          <select name="kind">
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        {submit("Create document", false, k)}
      </>,
    );
  const check = (label, key) => (
    <label className="check">
      <input
        type="checkbox"
        checked={!!x[key]}
        onChange={(e) => patch({ [key]: e.target.checked })}
      />
      {label}
    </label>
  );
  const select = (label, key, options) => (
    <label>
      {label}
      <select
        value={x[key]}
        onChange={(e) =>
          patch({
            [key]: e.target.value,
            ...(key === "scope" ? { ids: [] } : {}),
          })
        }
      >
        {options.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  );
  const selection = x.scope === "Specific collections" ? d.groups : d.products;
  return form(
    (f) =>
      send(
        {
          ...x,
          ...f,
          value: cents(f.value),
          minimum: cents(f.minimum),
          product: +f.product,
        },
        "Saved " + singular[k],
      ),
    <>
      <label>
        {k === "coupons" ? "Coupon code" : k === "blocks" ? "Reason" : "Name"}
        <input name="name" required data-focus defaultValue={x.name} />
      </label>
      {["coupons", "rules"].includes(k) && check("Active", "enabled")}
      {k === "coupons" && (
        <>
          {select("Discount type", "kind", ["Percentage", "Fixed value"])}
          <label>
            {x.kind === "Percentage"
              ? "Discount percentage"
              : "Fixed value ($)"}
            <input
              type="number"
              step=".01"
              min=".01"
              name="value"
              required
              max={x.kind === "Percentage" ? 100 : undefined}
              defaultValue={(x.value || 0) / 100}
            />
          </label>
          <div className="two">
            <label>
              Minimum spend ($)
              <input
                type="number"
                name="minimum"
                step=".01"
                min="0"
                defaultValue={(x.minimum || 0) / 100}
              />
            </label>
            <label>
              Total uses (0 unlimited)
              <input
                type="number"
                name="limit"
                min="0"
                defaultValue={x.limit || 0}
              />
            </label>
          </div>
          {check(`One use per ${our.person}`, "once")}
          {check(`Stack with ${our.person} discount`, "stack")}
          {select("Eligible items", "scope", [
            "All products",
            "Specific products",
            "Specific collections",
          ])}
        </>
      )}
      {["blocks", "coupons"].includes(k) && (
        <div className="two">
          {["start", "end"].map((n) => (
            <label key={n}>
              {n === "start" ? "Start date" : "End date"}
              <input
                type="date"
                name={n}
                required={k === "blocks"}
                defaultValue={x[n]}
              />
            </label>
          ))}
        </div>
      )}
      {(k === "kits" ||
        k === "groups" ||
        (k === "coupons" && x.scope !== "All products")) && (
        <fieldset>
          <legend>
            {x.scope === "Specific collections" ? "Collections" : our.Things}
          </legend>
          {!selection.length && <p>Add a collection or item first.</p>}
          {selection.map((p) => (
            <label className="check" key={p.id}>
              <input
                type="checkbox"
                checked={x.ids.includes(p.id)}
                onChange={(e) =>
                  patch({
                    ids: e.target.checked
                      ? [...x.ids, p.id]
                      : x.ids.filter((id) => id !== p.id),
                  })
                }
              />
              <span className="grow">{p.name}</span>
              {k === "kits" && x.ids.includes(p.id) && (
                <input
                  type="number"
                  className="kitCount"
                  aria-label={"How many " + p.name + " in the bundle"}
                  required
                  min="1"
                  max="9999"
                  value={x.counts?.[p.id] ?? 1}
                  onChange={(e) =>
                    patch({ counts: { ...x.counts, [p.id]: e.target.value } })
                  }
                />
              )}
            </label>
          ))}
        </fieldset>
      )}
      {k === "blocks" && (
        <>
          <label>
            {our.Things}
            <select name="product" defaultValue={x.product}>
              {d.products
                .filter((p) => !p.service)
                .map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Quantity
            <input name="qty" type="number" min="1" defaultValue={x.qty} />
          </label>
        </>
      )}
      {k === "rules" && (
        <>
          {select("Trigger", "event", [
            "Reserved",
            "Requested",
            "Out",
            "Returned",
            "Canceled",
            "Payment",
          ])}
          <Rules x={x} patch={patch} />{" "}
        </>
      )}
      {submit("Save " + singular[k], false, k)}
      {x.id && mayDo(d.workspace.kind, k) && (
        <button
          className="danger"
          type="button"
          onClick={() =>
            window.confirm("Delete this record?") &&
            send({ op: k, id: x.id, remove: true }, "Deleted")
          }
        >
          Delete
        </button>
      )}
    </>,
  );
}
export function OrderTools({ list, table, detail, orderTable, d, money }) {
  const [range, change] = useState("All"),
    [pay, payment] = useState("All payments"),
    [start, from] = useState(""),
    [end, until] = useState(""),
    [metrics, toggle] = useState(true),
    // Phones start with the list; these filters open with a button (style.css).
    [filters, expand] = useState(false);
  const rows = list.filter(
    (o) =>
      (!start || spanEnd(o) > start) &&
      (!end || o.start <= end) &&
      (range === "All" ||
        (range === "Late" && isLate(o)) ||
        (range === "Upcoming" &&
          o.start >= date() &&
          ["Requested", "Reserved"].includes(o.status)) ||
        // Drafts that no longer fit, and bookings short since pieces went missing.
        (range === "With shortage" &&
          (o.status === "Draft" || (active(o) && o.status !== "Out")) &&
          o.lines.some(
            (l) =>
              left(
                d,
                d.products.find((p) => p.id === l.id),
                o.start,
                o.end,
                o.id,
                o.status === "Draft" ? o : { ...o, rush: true },
              ) < l.qty,
          ))) &&
      (pay === "All payments" ||
        (pay === "Paid" && total(o) === o.paid) ||
        (pay === "Payment due" && openBalance(o) > 0) ||
        (pay === "Partially paid" && o.paid > 0 && openBalance(o) > 0) ||
        (pay === "Process deposit" && o.held)),
  );
  const live = rows.filter((o) => openBalance(o) != null);
  return (
    <>
      <div className={"head row actions filters" + (filters ? " open" : "")}>
        <div className="segments">
          {["All", "Upcoming", "Late", "With shortage"].map((k) => (
            <button
              key={k}
              className={k === range ? "on" : ""}
              onClick={() => change(k)}
            >
              {k}
            </button>
          ))}
        </div>
        <button aria-expanded={filters} onClick={() => expand(!filters)}>
          {filters ? "Fewer filters" : "More filters"}
        </button>
        <button onClick={() => toggle(!metrics)}>
          {metrics ? "Hide" : "Show"} metrics
        </button>
        <select
          aria-label="Payment status"
          value={pay}
          onChange={(e) => payment(e.target.value)}
        >
          {[
            "All payments",
            "Payment due",
            "Partially paid",
            "Paid",
            "Process deposit",
          ].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <input
          aria-label="From"
          type="date"
          value={start}
          onChange={(e) => from(e.target.value)}
        />
        <input
          type="date"
          aria-label="Until"
          value={end}
          onChange={(e) => until(e.target.value)}
        />
      </div>
      {metrics && (
        <div className="stats summary">
          {Object.entries({
            Orders: rows.length,
            Items: live.flatMap((o) => o.lines).reduce((n, l) => n + l.qty, 0),
            Revenue: money(rows.reduce((n, o) => n + o.paid, 0)),
            Due: money(live.reduce((n, o) => n + openBalance(o), 0)),
          }).map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      )}
      {orderTable(rows)}
    </>
  );
}
