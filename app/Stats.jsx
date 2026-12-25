// The four figures above the reports: what came in, what is out and what moves today, each with
// its last two weeks as a line.
import { counted, moneyByDay } from "./figures";
import * as I from "lucide-react";
import { date, spanEnd } from "./lib";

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
export default function Stats(props) {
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
