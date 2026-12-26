// The list of orders: the four figures, the ways to narrow it down, and one next step for each. How
// an order stands and what its button opens comes from states.js, the figures and the chips from
// attention.js.
import {
  asks,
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
import * as I from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Between from "./Between";
import { canGive, crewOf, crewsOf } from "./stops";
import { searchOrders } from "./find";
import { answerText } from "./questions";
import { labels, quoteFilters } from "./Status";
import { orderFigures, orderViews, under } from "./attention";
import { clockOf, datesOf, fulfillment, nextAction, payment } from "./states";
import { Figures } from "./Overview";
import { Chip, Empty, PageHead, Pill } from "./parts";
import { download } from "./Advanced";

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
  },
  payments = {
    // What went back is open again, and not due unless the store says so (asks).
    "Payment due": (o) => openBalance(o) > 0 && asks(o),
    "Partially paid": (o) => o.paid > 0 && openBalance(o) > 0 && asks(o),
    Paid: (o) => total(o) === o.paid,
    "Deposit held": (o) => o.held,
  },
  legs = {
    Pickup: (o) => !o.delivery,
    Delivery: (o) => !!o.delivery,
  };
// Bookings short since pieces went missing or stay out, and drafts that no longer fit.
const lacking = (d, short, now) => (o) =>
  o.status === "Draft"
    ? !ended(o, now) &&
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
    : short.some((v) => v.o === o);
// What the list shows. Office.jsx keeps it, so that a figure on Overview can open the list
// narrowed down, and the menu opens it whole.
export const whole = {
  view: "all",
  status: "",
  leg: "",
  pay: "",
  from: "",
  until: "",
  sort: "",
  page: 1,
};

// A choice in the shape of a chip. The browser's own list lies over it, so that a phone shows
// its own way to choose.
function PickChip({ label, value, set, children, shown = value, on = value }) {
  return (
    <label className={"chip chipPick" + (on ? " on" : "")}>
      <span aria-hidden="true">{shown || label}</span>
      <I.ChevronDown aria-hidden="true" />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        {children}
      </select>
    </label>
  );
}
// The days: a few that are asked for often, and any two.
function Days({ from, until, today, set }) {
  const [open, show] = useState(false),
    box = useRef(),
    wrong = from && until && until < from,
    weekEnd = date(6, today),
    monthEnd = date(-1, date(32, today.slice(0, 8) + "01").slice(0, 8) + "01"),
    quick = [
      ["Today", today, today],
      ["Next 7 days", today, weekEnd],
      ["This month", today.slice(0, 8) + "01", monthEnd],
    ],
    chosen = quick.find((v) => v[1] === from && v[2] === until)?.[0],
    said =
      chosen ||
      (from || until
        ? datesOf({ start: from || until, end: until || from }, today, "–")
        : "");
  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (e.key === "Escape" || (!e.key && !box.current?.contains(e.target))) {
        show(false);
        if (e.key) box.current?.querySelector("button").focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, [open]);
  return (
    <div className="dayPick" ref={box}>
      <button
        type="button"
        className={"chip chipPick" + (said ? " on" : "")}
        aria-expanded={open}
        aria-label={"Date range" + (said ? ": " + said : "")}
        onClick={() => show(!open)}
      >
        {said || "Date range"}
        <I.ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div className="panel" role="group" aria-label="Date range">
          <div className="row actions">
            {quick.map(([name, a, b]) => (
              <button
                key={name}
                type="button"
                className={chosen === name ? "on" : ""}
                onClick={() => set({ from: a, until: b })}
              >
                {name}
              </button>
            ))}
            {said && (
              <button
                type="button"
                onClick={() => set({ from: "", until: "" })}
              >
                Any day
              </button>
            )}
          </div>
          <Between
            start={from}
            end={until}
            from={(v) => set({ from: v })}
            until={(v) => set({ until: v })}
          >
            Dates from
          </Between>
          {wrong && <p role="alert">Check the date range.</p>}
        </div>
      )}
    </div>
  );
}
function Pages({ page, pages, turn }) {
  if (pages < 2) return null;
  // The first, the last and those around this one.
  const shown = [
    ...new Set([1, page - 1, page, page + 1, pages, page === 1 ? 3 : 1]),
  ]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  return (
    <nav className="pages" aria-label="Pages of the list">
      <button
        type="button"
        aria-label="Page before"
        disabled={page === 1}
        onClick={() => turn(page - 1)}
      >
        <I.ChevronLeft aria-hidden="true" />
      </button>
      {shown.map((n, i) => (
        <span key={n}>
          {i > 0 && n - shown[i - 1] > 1 && <i aria-hidden="true">…</i>}
          <button
            type="button"
            className={n === page ? "on" : ""}
            aria-current={n === page ? "page" : undefined}
            aria-label={"Page " + n}
            onClick={() => turn(n)}
          >
            {n}
          </button>
        </span>
      ))}
      <button
        type="button"
        aria-label="Next page"
        disabled={page === pages}
        onClick={() => turn(page + 1)}
      >
        <I.ChevronRight aria-hidden="true" />
      </button>
    </nav>
  );
}
const Mark = ({ kind, text }) => <Pill kind={kind}>{text}</Pill>;
function OrderTable({ d, our, rows, rights, who, visit, detail }) {
  const { today } = clockOf(d),
    // Amounts in a column all have their cents.
    exact = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: d.settings.currency || "USD",
    }),
    hour = (v) => clockText(v).replace(":00 ", " ");
  return (
    <table className="office orders">
      <thead>
        <tr>
          <th>Order / {our.person}</th>
          <th>{our.Booking} dates</th>
          <th>Fulfillment</th>
          {rights.money && <th>Payment</th>}
          {rights.money && <th>Total</th>}
          <th>Next action</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((o) => {
          const next = nextAction(d, o, undefined, rights),
            pay = payment(d, o, undefined, rights),
            name = `#${o.id} · ${who(o)?.name || o.name || ""}`;
          return (
            <tr key={o.id} onClick={() => detail(o)}>
              <td>
                <button type="button" className="name" data-order={o.id}>
                  {name}
                </button>
                <small>{under(d, o)}</small>
              </td>
              <td>
                {datesOf(o, today)}
                {o.timed && (
                  <small>
                    {hour(o.fromTime)} – {hour(o.toTime)}
                  </small>
                )}
              </td>
              <td>
                <Mark {...fulfillment(d, o)} />
              </td>
              {rights.money && (
                <td>
                  <Mark {...pay} />
                </td>
              )}
              {rights.money && <td>{exact.format(total(o) / 100)}</td>}
              <td>
                <button
                  type="button"
                  className={next.main ? "small primary" : "small"}
                  aria-label={next.words + ": " + name}
                  onClick={(e) => {
                    e.stopPropagation();
                    visit(next.open);
                  }}
                >
                  {next.words}
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
// How many rows stand on a page: a choice of this browser.
const sizes = [8, 25, 100],
  kept = "relay-orders-page",
  sizeOf = () => {
    try {
      const n = Number(localStorage.getItem(kept));
      return sizes.includes(n) ? n : sizes[0];
    } catch {
      return sizes[0];
    }
  };

export default function Orders(props) {
  const { d, our, money, q, search, list, narrow, short, rows: waits } = props,
    { rights, visit, order, may, orders, who } = props,
    { now, today } = clockOf(d),
    [size, resize] = useState(sizeOf),
    // Phones start with the list. The filters open with a button (office.css).
    [filters, expand] = useState(false),
    top = useRef(),
    set = (v) => narrow({ ...list, page: 1, ...v }),
    boxes = useMemo(() => orderFigures(d), [d]),
    views = useMemo(() => orderViews(d, Date.now(), rights, waits), [d, waits]),
    view = views.find((v) => v.key === list.view) || views[0],
    wrong = list.from && list.until && list.until < list.from;
  const states = {
    Upcoming: (o) =>
      o.start >= today && ["Requested", "Reserved"].includes(o.status),
    Late: (o) => isLate(o, now) || notHanded(o, now),
    "With shortage": lacking(d, short, now),
  };
  const found = useMemo(() => {
    const { status, leg, pay, from, until } = list,
      fits = states[status] || quoteFilters[status],
      rows = searchOrders(
        d,
        orders.filter(
          (o) =>
            view.has(o) &&
            (!status || (fits ? fits(o) : o.status === status)) &&
            (!leg || legs[leg](o)) &&
            (!pay || payments[pay](o)) &&
            // Also what comes back on the first of these days.
            (!from || o.end >= from) &&
            (!until || o.start <= until),
        ),
        q,
      );
    // What is still to come starts with the next one, until somebody picks another order.
    const { by } =
      ways[
        list.sort ||
          (["Upcoming", "Late"].includes(status) ? "Earliest" : "Booked")
      ];
    return by ? rows.sort(by) : rows;
  }, [d, waits, list, q]);
  // What the orders below the filters come to, once and not on every page of them.
  const sums = useMemo(() => {
    const owed = found.filter((o) => openBalance(o) != null);
    return {
      things: owed.flatMap((o) => o.lines).reduce((n, l) => n + l.qty, 0),
      paid: found.reduce((n, o) => n + o.paid, 0),
      open: owed.reduce((n, o) => n + (asks(o) ? openBalance(o) : 0), 0),
    };
  }, [found]);
  const pages = Math.max(1, Math.ceil(found.length / size)),
    // The list can get shorter while somebody looks at its end.
    page = Math.min(list.page, pages),
    first = (page - 1) * size,
    narrowed =
      q ||
      Object.keys(whole).some(
        (k) => !["page", "sort"].includes(k) && list[k] !== whole[k],
      ),
    turn = (page) => {
      narrow({ ...list, page });
      top.current?.scrollIntoView({ block: "nearest" });
    },
    count = [list.status, list.leg, list.pay, list.from || list.until].filter(
      Boolean,
    ).length;
  return (
    <>
      <PageHead
        eyebrow="Bookings"
        title="Orders"
        action={
          may("order") && (
            <button type="button" className="primary" onClick={() => order()}>
              <I.Plus /> New order
            </button>
          )
        }
      >
        Search bookings, separate financial issues from fulfillment and take the
        next action.
      </PageHead>
      <Figures list={boxes} visit={visit} />
      <article className="card ordersCard" ref={top}>
        <div className="views chips">
          {views
            .filter((v) => !v.only || v === view)
            .map((v) => (
              <Chip
                key={v.key}
                on={v === view}
                onClick={() => set({ view: v.key })}
              >
                {v.label}
                {v.key !== "archived" && " " + v.count}
              </Chip>
            ))}
          <button
            type="button"
            className="small export"
            disabled={!found.length}
            onClick={() => exportOrders({ ...props, orders: found })}
          >
            Export <I.ArrowDown aria-hidden="true" />
          </button>
        </div>
        <div className={"sift" + (filters ? " open" : "")}>
          <label className="lookup">
            <I.Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Search orders"
              placeholder="Search order #, name, email…"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                if (list.page > 1) set({});
              }}
            />
          </label>
          <button
            type="button"
            className={"chip chipPick moreFilters" + (count ? " on" : "")}
            aria-expanded={filters}
            onClick={() => expand(!filters)}
          >
            Filters{count > 0 && " " + count}
            <I.ChevronDown aria-hidden="true" />
          </button>
          <PickChip
            label="Status"
            value={list.status}
            shown={labels[list.status] || list.status}
            set={(status) => set({ status })}
          >
            <option value="">All statuses</option>
            <optgroup label="Status">
              {Object.keys(labels).map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
              {Object.keys(quoteFilters).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </optgroup>
            <optgroup label="Look for">
              {Object.keys(states).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </optgroup>
          </PickChip>
          <Days {...list} {...{ today, set }} />
          <PickChip
            label="Pickup / delivery"
            value={list.leg}
            set={(leg) => set({ leg })}
          >
            <option value="">Pickup and delivery</option>
            {Object.keys(legs).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </PickChip>
          {rights.money && (
            <PickChip
              label="Payment"
              value={list.pay}
              set={(pay) => set({ pay })}
            >
              <option value="">All payments</option>
              {Object.keys(payments).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </PickChip>
          )}
          <PickChip
            label="Sort by"
            value={list.sort}
            shown={ways[list.sort]?.name}
            set={(sort) => set({ sort })}
          >
            <option value="">Sort by</option>
            {Object.entries(ways).map(([k, v]) => (
              <option key={k} value={k}>
                {v.name}
              </option>
            ))}
          </PickChip>
        </div>
        {found.length && !wrong ? (
          <OrderTable {...props} rows={found.slice(first, first + size)} />
        ) : (
          <Empty
            action={
              narrowed
                ? () => {
                    search("");
                    narrow(whole);
                  }
                : undefined
            }
          >
            {wrong
              ? "Check the date range."
              : narrowed
                ? "No matching orders."
                : "No orders yet. They come from your store, or from New order."}
          </Empty>
        )}
        {found.length > 0 && !wrong && (
          <div className="foot">
            <div role="status">
              Showing {first + 1}–{Math.min(first + size, found.length)} of{" "}
              {found.length} {found.length === 1 ? "booking" : "bookings"}
              {rights.money && (
                <small>
                  {[
                    our.count(sums.things, "thing"),
                    money(sums.paid) + " paid",
                    // Also what is not due yet, and what requests come to.
                    money(sums.open) + " not paid yet",
                  ].join(" · ")}
                </small>
              )}
            </div>
            {found.length > sizes[0] && (
              <PickChip
                label="Rows on a page"
                on={false}
                value={size}
                shown={size + " a page"}
                set={(v) => {
                  resize(Number(v));
                  set({});
                  try {
                    localStorage.setItem(kept, v);
                  } catch {
                    // A browser that keeps nothing asks again next time.
                  }
                }}
              >
                {sizes.map((n) => (
                  <option key={n} value={n}>
                    {n} a page
                  </option>
                ))}
              </PickChip>
            )}
            <Pages {...{ page, pages, turn }} />
          </div>
        )}
      </article>
    </>
  );
}
