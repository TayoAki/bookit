// The list of orders, the ways to narrow it down, and the table that other pages show too.
import {
  clockText,
  date,
  ended,
  isLate,
  left,
  notHanded,
  openBalance,
  stamp,
  total,
} from "./lib";
import { useState } from "react";
import Between from "./Between";
import { canGive, crewOf, crewsOf } from "./stops";
import { searchOrders } from "./find";
import { answerText } from "./questions";
import Status, { labels, quoteFilters } from "./Status";
import { fmt } from "./written";
import { Avatar } from "./parts";
import { download } from "./Advanced";
import { Lookup } from "./Table";

export const crewName = (s, o, leg) =>
  (canGive(o, leg) &&
    crewsOf(s).find((c) => c.id === crewOf(s, o, leg))?.name) ||
  "";
export const exportOrders = ({ our, s, orders, who }) =>
  download(
    "relay-orders",
    [
      "Order",
      our.Person,
      "Start",
      "Return",
      "Status",
      "Total",
      "Paid",
      "Drop-off crew",
      "Collection crew",
      "Distance",
      "Answers",
    ],
    orders.map((o) => [
      o.id,
      who(o).name,
      o.start,
      o.end,
      o.status,
      total(o) / 100,
      o.paid / 100,
      crewName(s, o, "out"),
      crewName(s, o, "back"),
      o.delivery && o.distance ? o.distance.n + " " + o.distance.unit : "",
      answerText(o).replaceAll("\n", " | "),
    ]),
  );
export function OrderTable(props) {
  const { our, money, who, detail, table } = props,
    { rows, none } = props;
  return table(
    ["Order", our.Person, "Dates", "Status", "Total", "Balance"],
    rows.map((o) => (
      <tr key={o.id} onClick={() => detail(o)}>
        <td>
          <button className="link" onClick={() => detail(o)}>
            #{o.id}
          </button>
        </td>
        <td>
          <Avatar person={who(o)} />
          {o.status === "Downtime" ? o.name : who(o).name}
        </td>
        <td>
          {fmt(o.start)}
          {o.timed && ", " + clockText(o.fromTime)} –{" "}
          {o.timed && o.end === o.start
            ? clockText(o.toTime)
            : fmt(o.end) + (o.timed ? ", " + clockText(o.toTime) : "")}
        </td>
        <td>
          <Status o={o} />
        </td>
        <td className="num">{money(total(o))}</td>
        <td className="num">
          {openBalance(o) == null ? "—" : money(openBalance(o))}
        </td>
      </tr>
    )),
    none,
    "orders",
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
function OrderTools(props) {
  const { list, d, money, short } = props;
  const [range, change] = useState("All"),
    [pay, payment] = useState("All payments"),
    [start, from] = useState(""),
    [end, until] = useState(""),
    [sort, by] = useState(""),
    [metrics, toggle] = useState(true),
    // Phones start with the list; these filters open with a button (office.css).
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
        <OrderTable {...props} rows={rows} />
      )}
    </>
  );
}

export default function Orders(props) {
  const { d, q, search, filter, choose, orders } = props;
  const list = searchOrders(
    d,
    orders.filter(
      (o) =>
        filter === "All" || (quoteFilters[filter]?.(o) ?? o.status === filter),
    ),
    q,
  );
  return (
    <article>
      <div className="row head between">
        <Lookup what="Find orders…" {...{ q, search }} />
        <select
          aria-label="Status"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="All">All statuses</option>
          {Object.keys(labels).map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
          {Object.keys(quoteFilters).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <OrderTools {...props} list={list} />
    </article>
  );
}
