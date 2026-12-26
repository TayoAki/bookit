// The first page of the office: the four figures, what needs somebody, what the crews drive and
// what goes out and comes back today, and below that the money of the last 30 days. The rows come
// from attention.js, each with the button of its next step.
import * as I from "lucide-react";
import { icons } from "./icons";
import { useMemo, useRef, useState } from "react";
import {
  figures,
  firstStops,
  greeting,
  toDoToday,
  todaysStops,
} from "./attention";
import { moneyByDay } from "./figures";
import { date } from "./lib";
import { fmt } from "./written";
import { CardHead, ListRow, Onward, PageHead, Pill } from "./parts";
import FirstSteps from "./FirstSteps";
import Standing from "./Standing";

// The figures on top of Overview and Orders. Each opens what it counts.
export const Figures = ({ list, visit }) => (
  <div className="figures">
    {list.map((v) => (
      <button
        key={v.key}
        type="button"
        className={"figure" + (v.alert ? " urgent" : "")}
        onClick={() => visit(v.open)}
      >
        <span>{v.label}</span>
        <strong style={{ "--signs": String(v.value).length }}>{v.value}</strong>
        <small>{v.line}</small>
      </button>
    ))}
  </div>
);
// So many rows are there at once: the stops are higher, and both cards end at the same place.
const few = 5,
  fewStops = 4;
// One thing to do, or one stop: what it is, how it stands and the button that opens it.
const Row = ({ r, icon, visit }) => (
  <ListRow icon={icon} title={r.title} note={r.line}>
    <Pill kind={r.pill.kind}>{r.pill.text}</Pill>
    <button
      type="button"
      className="small"
      aria-label={r.words + ": " + r.title}
      data-order={r.id ?? r.o?.id}
      onClick={() => visit(r.open)}
    >
      {r.words}
    </button>
  </ListRow>
);
function Attention({ rows, visit, all, show, box }) {
  return (
    <article className="card todo" ref={box} tabIndex={-1}>
      <CardHead
        title={
          <>
            Needs attention{" "}
            {rows.length > 0 && <Pill kind="warn">{rows.length}</Pill>}
          </>
        }
        note="Decisions first, in priority order"
        action={
          rows.length > few && (
            <Onward aria-expanded={all} onClick={() => show(!all)}>
              {all ? "Show fewer" : "Show all"}
            </Onward>
          )
        }
      />
      {(all ? rows : rows.slice(0, few)).map((r) => (
        <Row key={r.key} r={r} icon={icons[r.icon]} visit={visit} />
      ))}
      {!rows.length && <p className="calm">Nothing is waiting for you.</p>}
    </article>
  );
}
function Stops({ day, visit }) {
  const run = () => visit({ tab: "Delivery run" });
  const shown = firstStops(day.rows, fewStops);
  return (
    <article className="card todaysStops">
      <CardHead
        title="Today’s stops"
        note={
          day.line +
          (shown.length < day.rows.length
            ? ` · ${shown.length} of ${day.rows.length} stops`
            : "")
        }
        action={<Onward onClick={run}>Delivery run</Onward>}
      />
      {shown.map((r) => (
        <Row key={r.key} r={r} icon={I.Truck} visit={visit} />
      ))}
      {!shown.length && (
        <p className="calm">Nothing is delivered or collected today.</p>
      )}
    </article>
  );
}
function ToDo({ rows, stops, our, visit }) {
  return (
    <article className="card toDo">
      <CardHead
        title="To do today"
        action={
          <Onward onClick={() => visit({ tab: "Orders" })}>All orders</Onward>
        }
      />
      {rows.length ? (
        <table className="office">
          <thead>
            <tr>
              <th>Time</th>
              <th>Order</th>
              <th>{our.Person}</th>
              <th>Action</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} onClick={() => visit(r.open)}>
                <td>{r.time}</td>
                <td>
                  {/* For the keyboard. A press anywhere in the row does the same. */}
                  <button type="button" className="name" data-order={r.id}>
                    #{r.id}
                  </button>
                </td>
                <td>{r.name}</td>
                <td>{r.action}</td>
                <td>
                  <Pill kind={r.pill.kind}>{r.pill.text}</Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="calm">
          Nothing {stops ? "else " : ""}to hand over or take back.
        </p>
      )}
    </article>
  );
}
// What came in, by the day it was paid. Reports has the rest.
function Money({ d, our, money, visit }) {
  const income = useMemo(() => moneyByDay(d), [d]),
    cameIn = (from, days) => {
      let sum = 0;
      for (let i = 0; i < days; i++) sum += income.get(date(i, from)) || 0;
      return sum;
    },
    bars = Array.from({ length: 10 }, (_, i) => {
      const day = date(-29 + i * 3);
      return { day, value: cameIn(day, 3) };
    }),
    most = Math.max(1, ...bars.map((v) => v.value)),
    all = cameIn(date(-29), 30);
  return (
    <article className="card lately">
      <CardHead
        title={our.Booking + " revenue"}
        note="Last 30 days, by the day it was paid"
        action={
          <Onward onClick={() => visit({ tab: "Reports" })}>Reports</Onward>
        }
      />
      <div>
        <p>
          <strong>{money(all)}</strong>
          {!all && <small>Nothing was paid in this time.</small>}
        </p>
        <div className="bars">
          {bars.map(({ day, value }) => (
            <div key={day} title={fmt(day) + " · " + money(value)}>
              <i style={{ height: Math.max(2, (100 * value) / most) + "%" }} />
              <small>{fmt(day)}</small>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}
export default function Overview(props) {
  const { d, s, our, money, rows, rights, visit, standing } = props,
    { may, order } = props,
    { day, title, line } = greeting(d),
    // By the store's own clock, whatever this computer says.
    list = useMemo(() => figures(d, Date.now(), rights, rows), [d, rows]),
    stops = useMemo(() => todaysStops(d, Date.now(), rights), [d]),
    todo = useMemo(() => toDoToday(d), [d]),
    [all, showAll] = useState(false),
    box = useRef(),
    // A figure whose card stands on this page opens all of it.
    see = (open) => {
      if (!open.card) return visit(open);
      showAll(true);
      box.current.scrollIntoView({ block: "start" });
      box.current.focus({ preventScroll: true });
    },
    drives = !!s.delivery || !!s.deliveryOnly || stops.rows.length > 0;
  return (
    <>
      <PageHead
        eyebrow={day}
        title={title}
        action={
          <>
            {/* On a computer it stands in the head of every page. */}
            {may("order") && (
              <button
                type="button"
                className="primary newOrder"
                onClick={() => order()}
              >
                <I.Plus /> New order
              </button>
            )}
            <button type="button" onClick={() => visit({ tab: "Schedule" })}>
              <I.Calendar /> View schedule
            </button>
          </>
        }
      >
        {line}
      </PageHead>
      <Figures list={list} visit={see} />
      <FirstSteps {...props} />
      <div className={"now" + (drives ? "" : " one")}>
        <Attention {...{ rows, visit, all, box }} show={showAll} />
        {drives && <Stops day={stops} visit={visit} />}
      </div>
      <ToDo
        // What the crews drive stands above.
        rows={drives ? todo.filter((r) => !r.delivery) : todo}
        stops={stops.rows.length > 0}
        {...{ our, visit }}
      />
      {rights.money && <Money {...{ d, our, money, visit }} />}
      {/* A plan that ends some day is no news. One that ends soon stands on top (Office.jsx). */}
      {standing && !standing.over && !standing.soon && <Standing d={d} />}
    </>
  );
}
