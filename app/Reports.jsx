// Reports: one table at a time for the dates somebody chose, on the page and as a file for a
// spreadsheet. The figures come from figures.js, the sales tax from SalesTax.jsx.
import { useState } from "react";
import * as I from "lucide-react";
import { download } from "./Advanced";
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
import { clockText, date, fullDay, left, total } from "./lib";
import { CardHead, PageHead } from "./parts";
import SalesTax from "./SalesTax";
import { useWords } from "./useWords";
import { worded, words } from "./words";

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
export default function Reports(props) {
  const { d, money, table, title, exportCSV, children } = props;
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
      <label className="box">
        Report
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
          {Object.entries(reportsFor(our)).map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="box">
        Period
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
      </label>
      {[
        ["From", start, from],
        ["Until", end, until],
      ].map(([label, day, set]) => (
        <label className="box" key={label}>
          {label}
          <input
            type="date"
            value={day}
            onChange={(e) => {
              name("Dates");
              lend(false);
              set(e.target.value);
            }}
          />
        </label>
      ))}
    </>
  );
  const wrong = end &&
    end < (start || (type === "Availability" ? date() : "")) && (
      <p role="alert">Check the date range.</p>
    );
  return (
    <>
      <PageHead
        eyebrow="Figures"
        title={title}
        action={
          <button onClick={exportCSV}>
            Export orders <I.ArrowDown />
          </button>
        }
      >
        What came in, what was out and the tax, for the dates you choose.
      </PageHead>
      {children}
      {type === "Sales tax" ? (
        <SalesTax
          {...{ d, money, table, download, controls, wrong }}
          title={reportsFor(our)[type]}
          from={start}
          to={end}
        />
      ) : (
        <article className="listing">
          <CardHead
            title={reportsFor(our)[type]}
            note={note}
            action={
              <button
                className="small"
                disabled={!!wrong}
                onClick={() =>
                  download(
                    reportsFor(our)[type],
                    columns,
                    rows.map((r) => r.map(written)),
                  )
                }
              >
                Export report <I.ArrowDown />
              </button>
            }
          />
          <div className="reportFields">{controls}</div>
          {wrong ||
            table(
              columns,
              // The sum of it all is on the page only: a spreadsheet would count it again.
              [...rows, ...(all && rows.length ? [all] : [])].map((r, i) => (
                <tr key={i} className={r === all ? "allRow" : ""}>
                  {r.map((v, j) => (
                    <td key={j} className={v?.cents != null ? "num" : ""}>
                      {r === all && !j ? <b>{v}</b> : shown(v)}
                    </td>
                  ))}
                </tr>
              )),
              "Nothing in this period.",
              "report",
            )}
        </article>
      )}
    </>
  );
}
