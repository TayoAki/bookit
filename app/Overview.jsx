// The first page of the staff: the figures, what needs somebody, what goes out and comes back
// today, the week and the money of the last 30 days.
import { counted, moneyByDay } from "./figures";
import * as I from "lucide-react";
import { date, spanEnd } from "./lib";
import { todo } from "./waits";
import { fmt } from "./written";
import Todo from "./Todo";
import { OrderTable } from "./Orders";
import Schedule from "./Schedule";

function Spark({ values, color }) {
  let peak = Math.max(1, ...values),
    points = values.map((v, i) => [
      2 + (i * 92) / (values.length - 1),
      30 - (v / peak) * 25,
    ]);
  let d =
    "M" +
    points[0] +
    points
      .slice(1)
      .map(
        ([x, y], i) =>
          " C" +
          (x - 4) +
          " " +
          points[i][1] +
          "," +
          (x - 4) +
          " " +
          y +
          "," +
          x +
          " " +
          y,
      )
      .join("");
  return (
    <svg
      className="spark"
      viewBox="0 0 96 36"
      aria-hidden="true"
      style={{ color }}
    >
      <defs>
        <linearGradient id={color.slice(1)} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".18" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + " L94 36H2Z"} fill={"url(" + color + ")"} />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
function figures(props) {
  const { d, s, today, activeOrders } = props;
  const queue = activeOrders.filter(
    (o) =>
      o.status !== "Requested" &&
      (o.status === "Out" ? o.end <= today : o.start === today),
  );
  // Money that came in on these days, whatever its bookings are for and became.
  let income;
  const cameIn = (from, days) => {
    income ??= moneyByDay(d);
    let sum = 0;
    for (let i = 0; i < days; i++) sum += income.get(date(i, from)) || 0;
    return sum;
  };
  const inUse = activeOrders.filter((o) => o.status === "Out");

  // A store that delivers everything has no pickups or returns.
  const handing = s.deliveryOnly
    ? ["Deliveries", "Collections"]
    : ["Pickups", "Returns"];
  return { queue, cameIn, inUse, handing };
}
export function Stats(props) {
  const { money, orders } = props,
    { queue, cameIn, inUse, handing } = figures(props);
  let metrics = [
    ["Revenue", money(cameIn(date(-29), 30)), I.Wallet, "Paid, last 30 days"],
    ["Out", inUse.length, I.Box, "Active orders"],
    [
      handing[0],
      queue.filter((o) => o.status === "Reserved").length,
      I.ArrowUpRight,
      "Due today",
    ],
    [
      handing[1],
      queue.filter((o) => o.status === "Out").length,
      I.ArrowDownLeft,
      "Due or overdue",
    ],
  ];
  return (
    <section className="stats">
      {metrics.map(([t, v, Icon, desc], i) => (
        <div key={t}>
          <span className="row">
            <Icon size={18} />
            {t}
          </span>
          <strong>{v}</strong>
          <small>{desc}</small>
          <Spark
            color="#1d4fd7"
            values={Array.from({ length: 14 }, (_, j) => {
              let a = date(j - 13);
              if (!i) return Math.max(0, cameIn(a, 1));
              return orders.filter(
                (o) =>
                  counted(o) &&
                  (i === 1
                    ? o.start <= a && spanEnd(o) > a
                    : i === 2
                      ? o.start === a
                      : o.end === a),
              ).length;
            })}
          />
        </div>
      ))}
    </section>
  );
}
export default function Overview(props) {
  const {
      d,
      our,
      money,
      handoff,
      switchHandoff,
      trouble,
      go,
      short,
      activeOrders,
      detail,
    } = props,
    { queue, cameIn, inUse, handing } = figures(props);
  return (
    <>
      <Stats {...props} />
      <Todo
        rows={todo(d, { short, trouble }).map(({ text, tab, o }) => ({
          text,
          open: () => (tab ? go(tab) : detail(o)),
        }))}
      />
      <article>
        <div className="row between head">
          <h2>To do today</h2>
          <div className="segments">
            {["Today", "Pickups", "Returns"].map((n) => (
              <button
                key={n}
                className={handoff === n ? "on" : ""}
                onClick={() => switchHandoff(n)}
              >
                {{ Pickups: handing[0], Returns: handing[1] }[n] || "All"}
              </button>
            ))}
          </div>
        </div>
        <OrderTable
          {...props}
          rows={queue.filter(
            (o) =>
              handoff === "Today" ||
              (handoff === "Returns") === (o.status === "Out"),
          )}
          none="Nothing to hand over or take back."
        />
      </article>
      <Schedule {...props} />
      <div className="cbcharts">
        <article className="trend">
          <div className="row between">
            <h2>{our.Booking} revenue</h2>
            <small>Last 30 days · by the day it was paid</small>
          </div>
          <div className="bars">
            {Array.from({ length: 10 }, (_, i) => {
              const day = date(-29 + i * 3);
              return { day, value: cameIn(day, 3) };
            }).map(({ day, value }, i, all) => (
              <div key={day} title={fmt(day) + " · " + money(value)}>
                <i
                  style={{
                    height:
                      Math.max(
                        2,
                        (100 * value) / Math.max(1, ...all.map((x) => x.value)),
                      ) + "%",
                  }}
                />
                <small>{fmt(day)}</small>
              </div>
            ))}
          </div>
          {!cameIn(date(-29), 30) && <p>Nothing was paid in this time.</p>}
        </article>
        <article>
          <h2>Order activity</h2>
          <div className="ringrow">
            <div
              className="ring"
              style={{
                "--ratio":
                  (100 * inUse.length) / Math.max(1, activeOrders.length) + "%",
              }}
            >
              <strong>{activeOrders.length}</strong>
              <span>Active orders</span>
            </div>
            <div>
              <b>Out</b>
              <strong>{inUse.length}</strong>
              <b>Other active</b>
              <strong>{activeOrders.length - inUse.length}</strong>
            </div>
          </div>
        </article>
      </div>
    </>
  );
}
