// The week: which item is with whom on which day. The delivery run is a page of its own in the
// menu, and stands here because both are about a day's work.
import * as I from "lucide-react";
import Art from "./Art";
import {
  busy as tiedUp,
  clockText,
  date,
  days,
  freeFrom,
  holding,
  isLate,
  spanEnd,
} from "./lib";
import { has } from "./find";
import { DayLoad } from "./Limit.jsx";
import { countsBy } from "./limit";
import { labels } from "./Status";
import { fmt, when } from "./written";
import { Empty } from "./parts";
import { lineWork } from "./lines";
import DayBar from "./DayBar";
import { Lookup } from "./Table";

export default function Schedule(props) {
  const {
      d,
      s,
      our,
      money,
      show,
      may,
      q,
      search,
      offset,
      inv,
      go,
      products,
      today,
      who,
      activeOrders,
      detail,
      item,
      blank,
    } = props,
    { full = false } = props,
    { add } = lineWork({ d, money, today });
  const start = date(offset),
    end = date(offset + 7),
    week = Array.from({ length: 7 }, (_, i) => date(i, start)),
    jobs = countsBy(d, { since: start }),
    shown = products
      .filter((p) => has(q, p.name, p.category, p.barcode, p.sku))
      .slice(0, full ? undefined : 5);
  return (
    <article className="schedule">
      {!full && (
        <div className="row between head">
          <h2>{`${our.Booking} schedule`}</h2>
          <button className="link" onClick={() => go("Schedule")}>
            Full schedule <I.ArrowRight />
          </button>
        </div>
      )}
      <div className="scroll">
        <div className="grid">
          <div className="track days">
            <div>{our.Things}</div>
            {week.map((a) => (
              <div className={a === today ? "today" : ""} key={a}>
                {fmt(a, { weekday: "short" })} <b>{Number(a.slice(-2))}</b>
                <DayLoad limit={s.limit} day={a} n={jobs[a]} />
              </div>
            ))}
          </div>
          {shown.map((p) => {
            let lanes = [],
              events = [
                ...activeOrders,
                ...d.blocks.map((b) => ({
                  ...b,
                  end: freeFrom(b),
                  status: "Downtime",
                  id: "d" + b.id,
                })),
              ]
                .filter((o) => holding(o, p).length)
                .map((o) => {
                  // The days the item is tied up, setup and cleaning included.
                  const b =
                    o.status === "Downtime"
                      ? { from: o.start + "T00:00", until: o.end + "T00:00" }
                      : tiedUp(d, p, o);
                  const until = b.until.slice(0, 10);
                  return {
                    o,
                    b,
                    first: b.from.slice(0, 10),
                    last: b.until.endsWith("T00:00") ? until : date(1, until),
                  };
                })
                .filter((e) => e.first < end && e.last > start)
                .sort((a, b) => a.b.from.localeCompare(b.b.from))
                .map((e) => {
                  let j = lanes.findIndex((a) => a <= e.first);
                  if (j < 0) j = lanes.length;
                  lanes[j] = e.last;
                  return { ...e, j };
                });
            // Late, an order is still out today, and its bar says so.
            const ends = (o) => (isLate(o) ? date(1, today) : spanEnd(o));
            // Where a stretch of days sits across the week shown.
            const across = (from, to) => ({
              left:
                "calc(" +
                (Math.max(0, days(start, from)) * 100) / 7 +
                "% + 5px)",
              width:
                "calc(" +
                ((Math.min(7, days(start, to)) -
                  Math.max(0, days(start, from))) *
                  100) /
                  7 +
                "% - 10px)",
            });
            // The bars start at the top, so that under them each day keeps a strip that is
            // big enough to press.
            const top = (lane) => 3 + lane * 38;
            return (
              <div
                className="track"
                key={p.id}
                style={{
                  minHeight: lanes.length ? top(lanes.length) + 22 : 56,
                }}
              >
                <button className="asset" onClick={() => item(p)}>
                  <Art p={p} />
                  <span>{p.name}</span>
                </button>
                <div className="time">
                  {week.map((a) => (
                    <button
                      className={a === today ? "today" : ""}
                      key={a}
                      aria-label={"Book " + p.name + " " + a}
                      disabled={!may("order")}
                      onClick={() =>
                        show("New order", add(blank(a, "", p), p, 1))
                      }
                    />
                  ))}
                  {events.map(
                    ({ o, j, first, last }) =>
                      (first < o.start || last > ends(o)) && (
                        <span
                          key={"p" + o.id}
                          className="prep"
                          aria-hidden="true"
                          style={{
                            ...across(first, last),
                            top: top(j),
                          }}
                        />
                      ),
                  )}
                  {events
                    .filter(({ o }) => o.start < end && ends(o) > start)
                    .map(({ o, j, b }) => (
                      <button
                        key={o.id}
                        title={
                          (o.status === "Downtime" ? o.name : who(o).name) +
                          " · " +
                          (labels[o.status] || o.status) +
                          " #" +
                          o.id +
                          (o.status !== "Downtime" &&
                          (b.from < o.start + "T" + (o.fromTime || "00:00") ||
                            b.until > o.end + "T" + (o.toTime || "00:00"))
                            ? " · tied up " +
                              when(b.from) +
                              " to " +
                              when(b.until)
                            : "")
                        }
                        onClick={() =>
                          o.status === "Downtime"
                            ? (go("Inventory"), inv("Downtime"))
                            : detail(o)
                        }
                        className={"event " + o.status}
                        style={{
                          ...across(o.start, ends(o)),
                          top: top(j),
                        }}
                      >
                        <i />
                        {o.timed &&
                          clockText(o.fromTime).replace(":00", "") + " "}
                        {o.status === "Downtime" ? o.name : who(o).name}
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {!shown.length &&
        (q ? (
          <Empty action={() => search("")}>No matching {our.things}.</Empty>
        ) : (
          <Empty action={() => go("Inventory")} text="Open Inventory">
            Nothing to show yet. What you add under Inventory gets a line here.
          </Empty>
        ))}
      <div className="row between legend">
        <div className="row">
          {["Reserved", "Out", "Requested"].map((n) => (
            <span className={n} key={n}>
              <i />
              {labels[n]}
            </span>
          ))}
          {s.times && (
            <span className="prepKey">
              <i />
              Setup, travel and cleaning
            </span>
          )}
          {s.limit?.day && <span>1/{s.limit.day}: jobs that day</span>}
        </div>
      </div>
    </article>
  );
}
// The day the week starts with once "Today" is pressed: with what went out before, where there
// is room for it.
const first = () => (window.innerWidth < 720 ? 0 : -2);
export function SchedulePage(props) {
  const { our, q, search, offset, shift, go } = props;
  return (
    <div className="board">
      <DayBar
        what="week"
        text={fmt(date(offset)) + " – " + fmt(date(offset + 6))}
        step={(n) => shift(offset + 7 * n)}
        now={offset === first()}
        today={() => shift(first())}
      >
        <Lookup what={`Find ${our.things}…`} {...{ q, search }} />
        <button className="toRun" onClick={() => go("Delivery run")}>
          <I.Truck size={16} /> Delivery run
        </button>
      </DayBar>
      <Schedule {...props} full />
    </div>
  );
}
