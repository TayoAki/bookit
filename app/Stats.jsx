// The four figures above the reports: what came in, what is out and what moves today, each with
// its last two weeks as a line.
import { comesIn, goesOut } from "./attention";
import { counted, moneyByDay } from "./figures";
import * as I from "lucide-react";
import { useId } from "react";
import { date, spanEnd } from "./lib";
import { clockOf } from "./states";

function Spark({ values }) {
  // Each drawing has a shade of its own: with one name for all, the others show none as soon
  // as the first is hidden.
  const shade = useId();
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
    <svg className="spark" viewBox="0 0 96 36" aria-hidden="true">
      <defs>
        <linearGradient id={shade} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".18" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + " L94 36H2Z"} fill={`url(#${shade})`} />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
function figures(props) {
  const { d, s, activeOrders } = props,
    clock = clockOf(d),
    // The same bookings as in the figures of the overview: what is done stays on the day.
    queue = [
      [(o) => goesOut(o, clock.today), ["Out", "Returned"]],
      [(o) => comesIn(o, clock), ["Returned"]],
    ].map(([on, done]) => {
      const all = d.orders.filter(on);
      return [
        all.length,
        `Today, ${all.filter((o) => done.includes(o.status)).length} done`,
      ];
    });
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
    [handing[0], queue[0][0], I.ArrowUpRight, queue[0][1]],
    [handing[1], queue[1][0], I.ArrowDownLeft, queue[1][1]],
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
