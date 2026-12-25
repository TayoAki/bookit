import { useEffect, useMemo, useRef, useState } from "react";
import * as I from "lucide-react";
import { comesBack, date, days, lineText, total } from "./lib";
import { stillLines } from "./lib";
import { shortages, shortLine } from "./ops";
import { place } from "./areas";
import { dayText } from "./limit";
import {
  aboutTime,
  byAbout,
  clock,
  crewsOf,
  dayStops,
  mapsPlace,
  mapsRoute,
  planRun,
  runLine,
} from "./stops";
import Split from "./Split";
import { PhotosButton } from "./Photos.jsx";
import OnWay from "./OnWay";
import { AnswerList } from "./Questions.jsx";
import { answersOf } from "./questions";
import { useWords } from "./useWords";
const minuteOf = (time) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
// The crew somebody chose to look at stays chosen on their phone.
const kept = {
  get: () => {
    try {
      return localStorage.relayCrew || "";
    } catch {
      return "";
    }
  },
  set: (id) => {
    try {
      localStorage.relayCrew = id;
    } catch {}
  },
};
// The pieces this delivery uses come back earlier the same day: from which order, and
// whether that happens in time and by the same crew.
function Waits({ d, v, place: at, order }) {
  return v.waits.map(({ id, crew, done }) => {
    const where = order.indexOf("back" + id),
      name = crewsOf(d.settings).find((c) => c.id === crew)?.name;
    const [text, bad] = done
      ? ["Uses pieces that were collected from order #" + id + "."]
      : where >= 0
        ? where < at
          ? ["Uses pieces collected from order #" + id + " first."]
          : [
              "Collect order #" +
                id +
                " before this one. It needs the same pieces.",
              true,
            ]
        : [
            "Needs pieces from order #" +
              id +
              ", which " +
              (name ? name + " collects that day." : "has no crew yet."),
            true,
          ];
    return (
      <p key={id} className={bad ? "danger" : ""}>
        {text}
      </p>
    );
  });
}
function Stop({ d, v, at, order, moving, act }) {
  const our = useWords(),
    { money, send, busy, show, detail, who, office, viewer, short } = act,
    { o, kind, done, ready, by } = v,
    c = who(o) || {},
    out = v.leg === "out",
    crews = crewsOf(d.settings),
    first = crews.some((x) => x.first),
    // A crew is only sent what is left to collect (app/api/crew.js).
    due = o.due ?? total(o) - o.paid,
    // Nobody marked the delivery, and here they stand to collect it.
    unmarked =
      !out &&
      o.status === "Reserved" &&
      o.end <= date() &&
      !order.includes("out" + o.id),
    phone = (c.phone || "").replace(/[^\d+]/g, "");
  const when = v.overdue
    ? ["Was due back " + dayText(o.end)]
    : out
      ? ready != null && [
          "Ready by " + clock(ready),
          v.leave !== by &&
            (v.drive == null
              ? "leave by "
              : "about " + v.drive + " min drive, leave by ") +
              byAbout(v.leave),
        ]
      : ready != null && [
          `${our.Booking} ends ` + clock(ready),
          by > v.open && "by " + byAbout(by) + " keeps the next stop on time",
        ];
  return (
    <li className={done ? "done" : ""}>
      <div className="stopTime">
        <b>
          {ready == null
            ? "Any time"
            : out
              ? byAbout(by)
              : "From " + clock(v.open)}
        </b>
        <span className={"kind " + kind}>
          {done ? (out ? "Delivered" : "Collected") : kind}
        </span>
      </div>
      <div className="grow">
        <div className="row between">
          <button className="link" onClick={() => detail(o)}>
            <b>{c.name}</b> · #{o.id}
          </button>
          {(out || due > 0) && (
            <b className={due > 0 ? "danger" : "paid"}>
              {due > 0 ? money(due) + " due" : "Paid"}
            </b>
          )}
        </div>
        {(when || by != null) && (
          <small>
            {when
              ? when.filter(Boolean).join(" · ")
              : "By " + byAbout(by) + " keeps the next stop on time"}
          </small>
        )}
        {!moving && (
          <p>
            {(out || done
              ? o.lines.filter((l) => out || comesBack(l))
              : stillLines(o)
            )
              .map(lineText)
              .join(", ")}
          </p>
        )}
        {!place(o) ? (
          <p className="danger">No address on this order.</p>
        ) : moving ? (
          <p>{place(o)}</p>
        ) : (
          <a href={mapsPlace(place(o))} target="_blank" rel="noreferrer">
            {place(o)}
          </a>
        )}
        {c.phone && <p className="printOnly">Phone: {c.phone}</p>}
        {!moving && <AnswerList list={answersOf(o, d.settings)} />}
        {!moving && o.note && <p>Note: {o.note}</p>}
        {!done && <Waits {...{ d, v, order }} place={at} />}
        {out &&
          !done &&
          short(o).map((v) => (
            <p className="danger" key={v.line.id}>
              Not enough for this stop. {shortLine(v)}
            </p>
          ))}
        {unmarked && (
          <p className="danger">
            Nobody marked this as delivered. If it is there, mark it delivered
            now, then count it back in.
          </p>
        )}
        {v.late > 0 && !done && (
          <p className="danger">
            The crew would get here about {aboutTime(v.late, Math.ceil)} late.
            Change the order, agree another time, or send another crew.
          </p>
        )}
        {!moving &&
          out &&
          d.workspace?.agreements &&
          o.agreement?.status !== "signed" && (
            <p className="danger">{our.Booking} agreement not signed.</p>
          )}
        {/* A crew is not sent what the deposit is. */}
        {!moving && out && !done && o.deposit > 0 && !o.held && (
          <p className="danger">
            Security deposit of {money(o.deposit)} not taken yet.
          </p>
        )}
        {!moving && o.status === "Requested" && (
          <p className="danger">
            Not confirmed yet. Open the order to reserve it.
          </p>
        )}
        {!moving && office && crews.length > 0 && !done && (
          <label className="crewPick">
            Crew
            <select
              value={v.crew || ""}
              disabled={busy}
              onChange={(e) => {
                const crew = e.target.value || null;
                send(
                  { op: "assign", jobs: [{ id: o.id, leg: v.leg, crew }] },
                  crew
                    ? crews.find((x) => x.id === crew).name + " has this stop"
                    : "This stop has no crew",
                );
              }}
            >
              {!first && <option value="">No crew yet</option>}
              {crews.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row actions">
          {moving ? (
            <>
              {[
                ["up", -1, I.ArrowUp],
                ["down", 1, I.ArrowDown],
              ].map(([way, step, Arrow]) => (
                <button
                  key={way}
                  id={"move-" + way + "-" + v.key}
                  aria-label={"Move " + way + ", order #" + o.id}
                  disabled={at + step < 0 || at + step >= order.length}
                  onClick={() => moving(at, step, way)}
                >
                  <Arrow /> Move {way}
                </button>
              ))}
            </>
          ) : (
            <>
              {phone && (
                <>
                  <a className="button" href={"tel:" + phone}>
                    <I.Phone size={16} /> Call
                  </a>
                  <OnWay {...{ d, o, phone }} leg={v.leg} person={c} />
                </>
              )}
              <PhotosButton
                order={o.id}
                d={d}
                open={() => show("Photos #" + o.id, { ...o, leg: v.leg })}
              />
              {due > 0 && !viewer && (
                <button onClick={() => show("Payment", o)}>Add payment</button>
              )}
              {!done &&
                !viewer &&
                (unmarked || o.status === (out ? "Reserved" : "Out")) && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      show(
                        (out || unmarked
                          ? "Mark delivered #"
                          : "Count back in #") + o.id,
                        o,
                      )
                    }
                  >
                    {out || unmarked ? "Mark delivered" : "Count and collect"}
                  </button>
                )}
            </>
          )}
        </div>
      </div>
    </li>
  );
}
// One crew's stops of the day, in the best order Relay finds or the one staff chose.
function CrewRun({ d, day, title, crew, list, date: dayText, act }) {
  const our = useWords(),
    { send, busy, office } = act,
    s = d.settings,
    // While staff change the order, its keys are here. A stop that comes in meanwhile
    // goes where it fits, and one that left drops out.
    [keys, arrange] = useState(null),
    moved = useRef(null),
    run = useMemo(() => planRun(d, list, keys || undefined), [d, day, keys]),
    order = run.stops.map((v) => v.key),
    started = run.stops.some((v) => v.done),
    leave = minuteOf(s.start?.leave || "08:00"),
    located = run.lost < list.length,
    link = mapsRoute(
      run.stops,
      day === date() && started ? "" : s.start?.address || s.pickup,
      matchMedia("(pointer: coarse)").matches ? 4 : 10,
    );
  // The button that moved a stop keeps the focus. At either end of the list it is off, and
  // the other one takes over.
  useEffect(() => {
    if (!moved.current) return;
    const { key, way } = moved.current,
      button = (w) => document.getElementById("move-" + w + "-" + key),
      next = button(way)?.disabled ? (way === "up" ? "down" : "up") : way;
    button(next)?.focus();
    moved.current = null;
  }, [keys]);
  const move = (at, step, way) => {
    const next = [...order];
    next.splice(at + step, 0, ...next.splice(at, 1));
    moved.current = { key: order[at], way };
    arrange(next);
  };
  const save = (stops, message) =>
    send({ op: "sequence", day, run: crew, stops }, message);
  return (
    <section className="run">
      {title && (
        <h3 className={d.workspace.crew ? "printOnly" : ""}>
          {title}
          <span className="printOnly"> · {dayText}</span>
        </h3>
      )}
      <div className="row between runTop">
        <span className="grow">{runLine(d, run)}</span>
        <div className="row actions">
          {link.count > 0 && !keys && (
            <a
              className="button"
              href={link.url}
              target="_blank"
              rel="noreferrer"
            >
              <I.Route size={16} />{" "}
              {link.count < link.all
                ? "Next " + plural(link.count, "stop") + " in Google Maps"
                : "Open route in Google Maps"}
            </a>
          )}
          {office && list.length > 1 && !keys && (
            <button onClick={() => arrange(order)}>
              <I.ArrowUpDown size={16} /> Change order
            </button>
          )}
        </div>
      </div>
      {title && !crew && office && (
        <p className="danger">
          Choose a crew for these stops. People who only see one crew’s jobs
          cannot see them.
        </p>
      )}
      {office && !started && run.start != null && run.start < leave && (
        <p className="danger">
          This day has to start before {clock(leave)}, when your first crew
          leaves.
          {crewsOf(s).length > 1 && " Another crew could take some stops."}
        </p>
      )}
      {run.byHand && !keys && (
        <div className="row byHand">
          <small>In the order you chose.</small>
          {office && (
            <button
              className="link"
              disabled={busy}
              onClick={() => save([], "Back to the suggested order")}
            >
              Use suggested order
            </button>
          )}
        </div>
      )}
      {located ? (
        <>
          <small>
            Times and distances are estimates from postal codes, without
            traffic.
          </small>
          {run.lost > 0 && (
            <small>
              {plural(run.lost, "stop")} {run.lost === 1 ? "has" : "have"} no
              postal code we know.{" "}
              {run.lost === 1 ? "Its drive uses" : "Their drives use"} the
              travel time from Settings.
            </small>
          )}
          {!d.route?.start && office && (
            <small>
              Add the postal code your crews start from in Settings to plan the
              drives.
            </small>
          )}
        </>
      ) : (
        run.stops.some((v) => v.ready != null) && (
          <small>
            Arrive by the time shown to be ready for every {our.person}, using
            the setup and travel times in Settings.
          </small>
        )
      )}
      {keys && (
        <div className="row orderBar">
          <button
            className="primary"
            disabled={busy}
            onClick={async () =>
              (await save(
                run.stops.map((v) => ({ id: v.o.id, leg: v.leg })),
                "Order saved",
              )) && arrange(null)
            }
          >
            {busy ? "Saving…" : "Save order"}
          </button>
          <button onClick={() => arrange(null)}>Cancel</button>
        </div>
      )}
      <ol className="stops">
        {run.stops.map((v, i) => (
          <Stop
            key={v.key}
            {...{ d, v, order, act }}
            at={i}
            moving={keys && move}
          />
        ))}
      </ol>
    </section>
  );
}
export default function Run(props) {
  const { d, busy, send, warning } = props,
    [day, set] = useState(date()),
    [picked, pick] = useState(kept.get),
    [splitting, split] = useState(false),
    crews = crewsOf(d.settings),
    { kind, crew: tie } = d.workspace,
    // A crew is told by the server, as it does not see the other orders.
    missing = useMemo(() => (kind === "Crew" ? [] : shortages(d)), [d]),
    act = {
      ...props,
      short: (o) =>
        o.short
          ? o.short.map(({ id, have }) => ({
              line: o.lines.find((l) => l.id === id),
              have,
            }))
          : missing.filter((v) => v.o === o),
      office: ["Owner", "Manager", "Clerk"].includes(kind),
      viewer: kind === "Viewer",
    },
    list = useMemo(
      () => dayStops(d, day).filter((v) => !tie || v.crew === tie),
      [d, day, tie],
    ),
    of = (id) => list.filter((v) => v.crew === id),
    groups = crews.length
      ? [...crews, { id: null, name: "No crew yet" }]
      : [{ id: null }],
    chosen = tie || (groups.some((g) => (g.id || "none") === picked) && picked),
    open = list.filter((v) => !v.done).length;
  const shown = groups.filter(
      (g) => (!chosen || (g.id || "none") === chosen) && of(g.id).length,
    ),
    longDay = new Date(day + "T12:00:00").toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
    }),
    weekday = new Date(day + "T12:00:00").toLocaleDateString("en-US", {
      weekday: "long",
    }),
    label =
      { "-1": "Yesterday", 0: "Today", 1: "Tomorrow" }[days(date(), day)] ||
      weekday;
  return (
    <article className="pad sheet">
      <div className="row between">
        <h2>
          {label}, {longDay}
        </h2>
        <div className="row controls">
          <button aria-label="Previous day" onClick={() => set(date(-1, day))}>
            <I.ChevronLeft />
          </button>
          <input
            type="date"
            aria-label="Delivery day"
            required
            value={day}
            onChange={(e) => e.target.value && set(e.target.value)}
          />
          <button aria-label="Next day" onClick={() => set(date(1, day))}>
            <I.ChevronRight />
          </button>
        </div>
      </div>
      {(list.length > 0 || (crews.length > 0 && !tie)) && (
        <div className="row between">
          {crews.length > 0 && !tie ? (
            <select
              className="crewShown"
              aria-label="Crew"
              value={chosen || ""}
              onChange={(e) => {
                pick(e.target.value);
                kept.set(e.target.value);
              }}
            >
              <option value="">All crews</option>
              {groups
                .filter((g) => g.id || of(null).length || chosen === "none")
                .map((g) => (
                  <option key={g.id || "none"} value={g.id || "none"}>
                    {g.name} ({of(g.id).length})
                  </option>
                ))}
            </select>
          ) : (
            <span />
          )}
          <div className="row actions">
            {act.office && crews.length > 1 && day >= date() && open > 1 && (
              <button onClick={() => split(true)}>
                <I.Split size={16} /> Split the day
              </button>
            )}
            {list.length > 0 && (
              <button onClick={() => window.print()}>
                <I.Printer size={16} /> Print
              </button>
            )}
          </div>
        </div>
      )}
      {!shown.length && (
        <p>
          {chosen && (tie || list.length > 0)
            ? chosen === "none"
              ? "Every stop this day has a crew."
              : "No stops for " +
                (crews.find((c) => c.id === chosen)?.name || "this crew") +
                " this day."
            : "No deliveries or collections this day. Orders marked for delivery show up here."}
        </p>
      )}
      {shown.map((g) => (
        <CrewRun
          key={day + g.id}
          {...{ d, day, act }}
          crew={g.id}
          title={g.name}
          // On paper "today" would soon be wrong.
          date={weekday + ", " + longDay}
          list={of(g.id)}
        />
      ))}
      {splitting && (
        <Split
          {...{ d, day, list, send, busy, warning }}
          who={props.who}
          close={() => split(false)}
        />
      )}
    </article>
  );
}
