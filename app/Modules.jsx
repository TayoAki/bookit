import { CustomerPaper, Printed } from "./Paper";
import { papers } from "./papers";
import { Rules, actionsFor, download } from "./Advanced";
import { useState } from "react";
import { fullDay, spanText, stamp } from "./lib";
import { lineText, date, total, left } from "./lib";
import { ended, freeFrom, isLate, mayDo, notHanded, openBalance } from "./lib";
import { byId, findDocuments, has, searchOrders } from "./find";
import Pick from "./Pick";
import Between from "./Between";
import { Plus } from "lucide-react";
import { useSign, useWords } from "./useWords";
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
// The last day of downtime, which is included.
const lastDay = (v) => date(-1, freeFrom(v));
const inStore = (our) =>
  `Staff add a bundle under New order. Your store does not list it by itself: open ${our.a("thing")}, tick the bundle under Cross-sell, and the cart suggests it with that ${our.thing}. That needs “Enable cross-selling” under Settings.`;
// The form of a coupon, a bundle and the others in `sections`, for a new one or for `r`.
export const moduleForm = (key, r) => ({
  ...initial,
  ...(key === "blocks" ? { start: date(), end: date(), qty: 1 } : {}),
  ...r,
  ...(key === "blocks" && r ? { end: lastDay(r) } : {}),
  product: r?.lines?.[0].id,
  qty: r?.lines?.[0].qty || 1,
  op: key,
});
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
    paper = papers(d),
    asked = doc ? findDocuments(q) : (v) => has(q, v.name),
    may = (op) => mayDo(d.workspace.kind, op);
  const open = (r) =>
    show((r ? "Edit " : "New ") + singular[key], moduleForm(key, r));
  const data = records.filter(
    (v) =>
      (!doc ||
        ((!since || v.created >= since) &&
          (!to || v.created <= to) &&
          (final === "All" || v.final === (final === "Finalized")) &&
          (payment === "All" ||
            (!paper(v).by &&
              (payment === "Paid" ? !paper(v).due : paper(v).due > 0))))) &&
      asked(v) &&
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
          <td>{fullDay(v.created)}</td>
          <td>
            <button
              onClick={() => detail(d.orders.find((o) => o.id === v.order.id))}
            >
              #{v.order.id}
            </button>
          </td>
          <td className="num">{money(total(v.order))}</td>
          <td>{state(v)}</td>
        </tr>
      )),
    );
  const stage = (v) =>
      paper(v).by ? "Replaced" : v.final ? "Finalized" : "Draft",
    state = (v) => {
      const { by, due, counts } = paper(v);
      return by
        ? "Replaced by #" + by
        : stage(v) +
            (counts
              ? " · " + (due ? money(due) + " left to pay" : "paid")
              : "");
    },
    // One invoice for each order. What a quote or a contract says is the same money.
    invoices = doc ? data.map(paper).filter((v) => v.counts) : [],
    sum = (k) => money(invoices.reduce((n, v) => n + v[k], 0));
  const description = (r) =>
    key === "blocks"
      ? d.products.find((p) => p.id === r.lines[0].id)?.name +
        " × " +
        r.lines[0].qty +
        " · " +
        (lastDay(r) > r.start
          ? spanText({ start: r.start, end: lastDay(r) })
          : fullDay(r.start))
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
                <option value="All">All statuses</option>
                <option>Finalized</option>
                <option>Draft</option>
              </select>
              <select
                aria-label="Payment status"
                value={payment}
                onChange={(e) => pay(e.target.value)}
              >
                <option value="All">All payments</option>
                <option>Paid</option>
                <option>Payment due</option>
              </select>
              <Between {...{ from, until }} start={since} end={to}>
                Created from
              </Between>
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
                      "Paid",
                      "Left to pay",
                    ],
                    data.map((v) => [
                      v.kind,
                      v.id,
                      v.name,
                      v.order.id,
                      v.created,
                      stage(v),
                      total(v.order) / 100,
                      // Once for each order, so that a sum is right.
                      ...(paper(v).counts
                        ? [paper(v).paid / 100, paper(v).due / 100]
                        : ["", ""]),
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
                Invoices: sum("total"),
                Paid: sum("paid"),
                "Left to pay": sum("due"),
              }).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          </>
        )}
        {key === "kits" && <p className="head">{inStore(our)}</p>}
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
                      ? lastDay(v) < date()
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
    sign = useSign(),
    k = x.op;
  if (k === "document") {
    const { o, paid, due, less, by, now } = papers(d)(x),
      email = d.people.find((p) => p.id === o.c)?.email,
      invoice = x.kind === "Invoice",
      mails = invoice && !!email,
      changed = invoice && now !== null,
      page = (
        <CustomerPaper
          {...{ d, price, money, paid, due, less }}
          {...x}
          title={x.kind + " #" + x.id + " · Order #" + o.id}
          day={x.created}
          name={x.business}
          person={x.name}
          order={{
            ...x.order,
            status: o.status,
            payments: o.payments,
            held: o.held,
            kept: o.kept,
          }}
        >
          {by > 0 && <p role="status">Replaced by invoice #{by}.</p>}
          {x.own && (
            <p>
              This is a record of the booking. The store’s own{" "}
              {x.kind === "Quote" ? "quote" : "contract"} is the one to sign.
            </p>
          )}
        </CustomerPaper>
      );
    return (
      <>
        {page}
        <Printed>{page}</Printed>
        {!by && changed && (
          <div className="payNote warnNote">
            <span>
              The order was changed since and comes to {money(now)} now.{" "}
              {x.final
                ? "Create a new invoice and finalize it. It takes the place of this one."
                : "Delete this draft and create the invoice again."}
            </span>
          </div>
        )}
        {!x.final && invoice && !changed && (
          <p>
            {email
              ? `Finalizing emails it to ${email}${due ? ", with what is left to pay" : ""}.`
              : `Without an email address, nobody is sent this invoice.`}
          </p>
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
              {!changed && (
                <button
                  className="primary"
                  onClick={() =>
                    send(
                      { op: k, id: x.id },
                      mails ? "Finalized and emailed to " + email : "Finalized",
                    )
                  }
                >
                  {mails ? "Finalize and email" : "Finalize"}
                </button>
              )}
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
  }
  const named = (o) => ({
    id: o.id,
    name: `#${o.id} · ${byId(d.people).get(o.c).name}`,
    note: spanText(o),
  });
  if (k === "issue")
    return form(
      (f) => send({ op: k, id: x.order, kind: f.kind }, "Document created"),
      <>
        <Pick
          label="Order"
          hint="Type a number, name or phone"
          wrong="Choose an order from the list."
          find={(text) => searchOrders(d, d.orders, text).map(named)}
          chosen={x.order && named(d.orders.find((o) => o.id === x.order))}
          choose={(order) => patch({ order })}
        />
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
              : `Fixed value (${sign})`}
            <input
              type="number"
              inputMode="decimal"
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
              Minimum spend ({sign})
              <input
                type="number"
                inputMode="decimal"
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
                inputMode="numeric"
                name="limit"
                min="0"
                defaultValue={x.limit || 0}
              />
            </label>
          </div>
          {check(`One use per ${our.person}`, "once")}
          <small>
            Only {our.a("person")} who signed in with a confirmed email is told
            at checkout that they used it before. For everybody else the order
            and your email about it say so, and you decide.
          </small>
          {check(`Stack with ${our.person} discount`, "stack")}
          <small>
            Both come off the full price. For {our.a("person")} with 10% off,
            the code pays at most the other 90% of the {our.things} it is for.
          </small>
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
              {k === "coupons"
                ? `${n === "start" ? "First" : "Last"} ${our.booking} day`
                : n === "start"
                  ? k === "blocks"
                    ? "First day"
                    : "Start date"
                  : k === "blocks"
                    ? "Last day, included"
                    : "End date"}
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
      {k === "coupons" && (
        <small>
          The coupon works for {our.bookings} that start and end within these
          days, whenever somebody books. Leave them empty for any day.
        </small>
      )}
      {k === "kits" && <small>{inStore(our)}</small>}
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
                  inputMode="numeric"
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
            <input
              name="qty"
              type="number"
              inputMode="numeric"
              min="1"
              required
              defaultValue={x.qty}
            />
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
const starts = (o) => stamp(o.start, o.timed && o.fromTime),
  ways = {
    Booked: { name: "Newest first" },
    Earliest: {
      name: "Earliest day first",
      by: (a, b) => starts(a).localeCompare(starts(b)) || a.id - b.id,
    },
    Latest: {
      name: "Latest day first",
      by: (a, b) => starts(b).localeCompare(starts(a)) || b.id - a.id,
    },
  };
export function OrderTools({ list, orderTable, d, money, short }) {
  const [range, change] = useState("All"),
    [pay, payment] = useState("All payments"),
    [start, from] = useState(""),
    [end, until] = useState(""),
    [sort, by] = useState(""),
    [metrics, toggle] = useState(true),
    // Phones start with the list; these filters open with a button (style.css).
    [filters, expand] = useState(false);
  const rows = list.filter(
    (o) =>
      // Also what comes back on the first of these days.
      (!start || o.end >= start) &&
      (!end || o.start <= end) &&
      (range === "All" ||
        (range === "Late" && (isLate(o) || notHanded(o))) ||
        (range === "Upcoming" &&
          o.start >= date() &&
          ["Requested", "Reserved"].includes(o.status)) ||
        // Bookings short since pieces went missing or stay out, and drafts that no longer
        // fit.
        (range === "With shortage" &&
          (o.status === "Draft"
            ? !ended(o) &&
              o.lines.some(
                (l) =>
                  left(
                    d,
                    d.products.find((p) => p.id === l.id),
                    o.start,
                    o.end,
                    o.id,
                    o,
                  ) < l.qty,
              )
            : short.some((v) => v.o === o)))) &&
      (pay === "All payments" ||
        (pay === "Paid" && total(o) === o.paid) ||
        (pay === "Payment due" && openBalance(o) > 0) ||
        (pay === "Partially paid" && o.paid > 0 && openBalance(o) > 0) ||
        (pay === "Process deposit" && o.held)),
  );
  const live = rows.filter((o) => openBalance(o) != null),
    // What is still to come starts with the next one, until somebody picks another order.
    way =
      sort || (["Upcoming", "Late"].includes(range) ? "Earliest" : "Booked");
  if (ways[way].by) rows.sort(ways[way].by);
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
        <select
          aria-label="Sort by"
          value={way}
          onChange={(e) => by(e.target.value)}
        >
          {Object.entries(ways).map(([k, v]) => (
            <option key={k} value={k}>
              {v.name}
            </option>
          ))}
        </select>
        <Between {...{ start, end, from, until }}>Dates from</Between>
      </div>
      {metrics && (
        <div className="stats summary">
          {Object.entries({
            Orders: rows.length,
            Items: live.flatMap((o) => o.lines).reduce((n, l) => n + l.qty, 0),
            "Paid so far": money(rows.reduce((n, o) => n + o.paid, 0)),
            Due: money(live.reduce((n, o) => n + openBalance(o), 0)),
          }).map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      )}
      {start && end && end < start ? (
        <p role="alert">Check the date range.</p>
      ) : (
        orderTable(rows)
      )}
    </>
  );
}
