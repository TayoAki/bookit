import { CustomerPaper, Printed } from "./Paper";
import { papers } from "./papers";
import { Rules, actionsFor, download } from "./Advanced";
import { useState } from "react";
import {
  date,
  freeFrom,
  fullDay,
  lineText,
  mayDo,
  spanText,
  total,
} from "./lib";
import { byId, findDocuments, has, searchOrders } from "./find";
import Pick from "./Pick";
import Between from "./Between";
import * as I from "lucide-react";
import Art from "./Art";
import { Lookup } from "./Table";
import { CardHead, Chip, Figure, PageHead, Pill } from "./parts";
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
// What stands in the place of a list that is empty.
const nothing = {
  documents: () =>
    "No documents yet. A new one is an invoice, a contract or a quote for an order.",
  coupons: () => "No coupons yet.",
  kits: () => "No bundles yet.",
  groups: (our) =>
    `No collections yet. A coupon can be for the ${our.things} of one.`,
  blocks: (our) =>
    `No downtime planned. While ${our.a("thing")} is repaired or away, nobody can book it.`,
  rules: () => "No automations yet. Start with one of the templates below.",
};
// Inventory gives its own head and its four lists, which stand before the choices of a list.
export function Modules(props) {
  const { tab, d, money, show, detail, table, who, send, head, lead } = props,
    our = useWords();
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
  // Everything but the choice above the list, which says how many there would be of each.
  const kindOf = (v) => (doc ? v.kind : v.enabled ? "Active" : "Inactive"),
    matching = records.filter(
      (v) =>
        (!doc ||
          ((!since || v.created >= since) &&
            (!to || v.created <= to) &&
            (final === "All" || v.final === (final === "Finalized")) &&
            (payment === "All" ||
              (!paper(v).by &&
                (payment === "Paid" ? !paper(v).due : paper(v).due > 0))))) &&
        asked(v),
    ),
    data = matching.filter((v) => filter === "All" || kindOf(v) === filter),
    choices = doc
      ? {
          All: "All documents",
          Invoice: "Invoices",
          Contract: "Contracts",
          Quote: "Quotes",
        }
      : ["rules", "coupons"].includes(key) && {
          All: "All " + tab.toLowerCase(),
          Active: "Active",
          Inactive: "Inactive",
        },
    narrowed =
      q || since || to || [filter, final, payment].some((v) => v !== "All"),
    clear = () => {
      find("");
      from("");
      until("");
      [choose, finalize, pay].forEach((set) => set("All"));
    },
    list = (head, rows, kind) =>
      table(
        head,
        rows,
        narrowed ? undefined : nothing[key || "documents"](our),
        kind,
        narrowed ? clear : null,
      );
  const read = (v) => show(v.kind + " #" + v.id, { ...v, op: "document" }),
    documents = () =>
      list(
        ["Document", "Created", "Order", "Total", "Status", "Payment", ""],
        data.map((v) => (
          <tr key={v.id} onClick={() => read(v)}>
            <td>
              <div className="twoLines">
                <button className="link">
                  {v.kind} #{v.id}
                </button>
                <small>{v.name}</small>
              </div>
            </td>
            <td className="said">{fullDay(v.created)}</td>
            <td>
              <button
                className="link"
                onClick={(e) => {
                  e.stopPropagation();
                  detail(d.orders.find((o) => o.id === v.order.id));
                }}
              >
                #{v.order.id}
              </button>
            </td>
            <td className="num">{money(total(v.order))}</td>
            <td>
              <Pill kind={paper(v).by || !v.final ? "quiet" : "violet"}>
                {paper(v).by ? "Replaced by #" + paper(v).by : stage(v)}
              </Pill>
            </td>
            <td>
              {!paper(v).counts ? (
                <span className="none">No payment on it</span>
              ) : paper(v).due ? (
                <Pill kind="warn">{money(paper(v).due)} left to pay</Pill>
              ) : (
                <Pill kind="good">Paid</Pill>
              )}
            </td>
            <td>
              <button>Open</button>
            </td>
          </tr>
        )),
        "papers",
      );
  const stage = (v) =>
      paper(v).by ? "Replaced" : v.final ? "Finalized" : "Draft",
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
  const fresh = may(doc ? "issue" : key) && (
      <button
        className="primary"
        onClick={() => (doc ? show("New document", { op: "issue" }) : open())}
      >
        <I.Plus />
        New {doc ? "document" : singular[key]}
      </button>
    ),
    state = (v) =>
      key === "blocks"
        ? lastDay(v) < date()
          ? ["Ended", "quiet"]
          : v.start <= date()
            ? ["In progress", "warn"]
            : ["Scheduled", "violet"]
        : key === "kits" || key === "groups"
          ? [v.ids.length + (v.ids.length === 1 ? " item" : " items"), "quiet"]
          : v.enabled
            ? ["Active", "good"]
            : ["Inactive", "quiet"],
    // Downtime shows the item it is about, a bundle and a collection their first one.
    face = (v) =>
      d.products.find((p) => p.id === (v.lines ? v.lines[0].id : v.ids?.[0])),
    Sign = key === "rules" ? I.Workflow : I.TicketPercent,
    tasks = key === "rules" ? d.tasks.filter((t) => !t.done).length : 0;
  return (
    <>
      {head ? (
        head(fresh)
      ) : doc ? (
        <PageHead eyebrow="Paperwork" title={tab} action={fresh}>
          The invoices, contracts and quotes of your orders.
        </PageHead>
      ) : (
        <PageHead eyebrow="Workflows" title={tab} action={fresh}>
          What Relay does by itself when an order moves on.
        </PageHead>
      )}
      {doc && (
        <section className="figures">
          {[
            ["Documents", data.length, "In the list below"],
            ["Invoices", sum("total"), "The newest one of each order"],
            ["Paid", sum("paid"), "What came in for these invoices"],
            [
              "Left to pay",
              sum("due"),
              "On " +
                invoices.filter((v) => v.due > 0).length +
                " of " +
                invoices.length +
                (invoices.length === 1 ? " invoice" : " invoices"),
            ],
          ].map(([label, value, note]) => (
            <Figure key={label} {...{ label, value, note }} />
          ))}
        </section>
      )}
      <article className="listing">
        <div className="listTop">
          {lead}
          {choices && (
            <div className="chips" role="group" aria-label="Show">
              {Object.entries(choices).map(([k, name]) => (
                <Chip key={k} on={filter === k} onClick={() => choose(k)}>
                  {name}{" "}
                  {k === "All"
                    ? matching.length
                    : matching.filter((v) => kindOf(v) === k).length}
                </Chip>
              ))}
            </div>
          )}
          {doc && (
            <div className="listDo">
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
                Export <I.ArrowDown />
              </button>
            </div>
          )}
        </div>
        <div className="listFind">
          <Lookup
            what={"Find " + tab.toLowerCase() + "…"}
            {...{ q }}
            search={find}
          />
          {doc && (
            <>
              <select
                className="chip"
                aria-label="Document status"
                value={final}
                onChange={(e) => finalize(e.target.value)}
              >
                <option value="All">All statuses</option>
                <option>Finalized</option>
                <option>Draft</option>
              </select>
              <select
                className="chip"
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
            </>
          )}
        </div>
        {key === "kits" && <p className="listSays">{inStore(our)}</p>}
        {doc
          ? documents()
          : list(
              [
                singular[key][0].toUpperCase() + singular[key].slice(1),
                "Details",
                "Status",
                "",
              ],
              data.map((v) => (
                <tr key={v.id} onClick={() => open(v)}>
                  <td>
                    <div className="faced">
                      {face(v) ? (
                        <Art p={face(v)} />
                      ) : (
                        <span className="iconBox">
                          <Sign />
                        </span>
                      )}
                      <button className="link">{v.name}</button>
                    </div>
                  </td>
                  <td className="wrap">{description(v)}</td>
                  <td>
                    <Pill kind={state(v)[1]}>{state(v)[0]}</Pill>
                  </td>
                  <td>
                    <button>{may(key) ? "Edit" : "Open"}</button>
                  </td>
                </tr>
              )),
              "modules",
            )}
      </article>
      {key === "rules" && (
        <>
          {may(key) && (
            <article className="listing templates">
              <CardHead
                title="Automation templates"
                note="They open filled in. Nothing starts before you save."
              />
              <div className="templateRow">
                {[
                  [
                    "Prepare pickup",
                    "Reserved",
                    "Create task",
                    "Prepare the items for pickup",
                    I.Package,
                  ],
                  [
                    "Draft a contract",
                    "Reserved",
                    "Create contract",
                    "",
                    I.FileText,
                  ],
                  [
                    "Invoice on return",
                    "Returned",
                    "Create invoice",
                    "",
                    I.ReceiptText,
                  ],
                ].map(([name, event, action, text, Icon]) => (
                  <button
                    key={name}
                    aria-label={name}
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
                    <span className="iconBox">
                      <Icon />
                    </span>
                    <span>
                      <b>{name}</b>
                      <small>{description({ event, action })}</small>
                    </span>
                  </button>
                ))}
              </div>
            </article>
          )}
          <article className="listing">
            <CardHead
              title={
                <>Task queue {tasks > 0 && <Pill kind="warn">{tasks}</Pill>}</>
              }
              note="What automations ask somebody to do for an order."
            />
            {table(
              ["Task", "Order", "Status", ""],
              d.tasks.map((t) => {
                const o = d.orders.find((o) => o.id === t.order);
                return (
                  <tr key={t.id}>
                    <td className="wrap">
                      <div className="twoLines">
                        <b>{t.text}</b>
                        <small>{t.name}</small>
                      </div>
                    </td>
                    <td>
                      <button className="link" onClick={() => detail(o)}>
                        #{t.order}
                        {o && " · " + who(o)?.name}
                      </button>
                    </td>
                    <td>
                      <Pill kind={t.done ? "good" : "warn"}>
                        {t.done ? "Done" : "To do"}
                      </Pill>
                    </td>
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
                );
              }),
              "No tasks yet.",
              "modules",
              null,
            )}
          </article>
        </>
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
        {warning}
        <div className="formFoot">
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
        <div className="fields boxes">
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
        </div>
        <div className="formFoot">{submit("Create document", false, k)}</div>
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
      <div className="fields boxes">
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
              Only {our.a("person")} who signed in with a confirmed email is
              told at checkout that they used it before. For everybody else the
              order and your email about it say so, and you decide.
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
            <Rules x={x} patch={patch} />
          </>
        )}
      </div>
      <div className="formFoot">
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
      </div>
    </>,
  );
}
