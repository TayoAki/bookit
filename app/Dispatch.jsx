// "Delivery run": the board from which the office sends out its crews. Each crew has a card
// with its stops of the day in their order, beside them the drawing of the route and the stops
// that nobody has yet. What a stop needs is worked out in board.js, the order in stops.js. A
// crew member has an app of their own (Crew.jsx).
import { useEffect, useMemo, useRef, useState } from "react";
import * as I from "lucide-react";
import { date, total } from "./lib";
import { place } from "./areas";
import {
  boardOf,
  dayLine,
  hourOf,
  inOrder,
  loadText,
  remarks,
  stopPill,
  subLine,
  timing,
  unmarked,
} from "./board";
import { crewLook, crewRoute, drawn } from "./placing";
import { answersOf } from "./questions";
import { clockOf } from "./states";
import { clock24, crewsOf, effort, mapsPlace } from "./stops";
import { AnswerList } from "./Questions.jsx";
import DayBar from "./DayBar";
import OnWay from "./OnWay";
import { PageHead, Pill } from "./parts";
import { PhotosButton } from "./Photos.jsx";
import RouteMap from "./RouteMap";
import Split from "./Split";
const stopsText = (n) => n + (n === 1 ? " stop" : " stops"),
  minuteOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3)),
  written = (day, options) =>
    new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC",
      ...options,
    });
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
// All there is to know and to do at a stop, below its row. It is always in the page, as the
// printed run has it for each stop.
function More({ d, v, act, note, open, id }) {
  const { money, send, busy, show, detail, who, office, viewer } = act,
    { o, leg, done } = v,
    c = who(o) || {},
    out = leg === "out",
    crews = crewsOf(d.settings),
    due = total(o) - o.paid,
    phone = (c.phone || "").replace(/[^\d+]/g, ""),
    lost = unmarked(d, v, act.order(v));
  return (
    <div className="stopMore" id={id} hidden={!open}>
      {timing(d, v) && <p>{timing(d, v)}</p>}
      <p>
        <b>{out ? "Bring" : "Collect"}</b> {loadText(v)}
      </p>
      {place(o) && (
        <a href={mapsPlace(place(o))} target="_blank" rel="noreferrer">
          {place(o)}
        </a>
      )}
      {c.phone && <p className="printOnly">Phone: {c.phone}</p>}
      <AnswerList list={answersOf(o, d.settings)} />
      {o.note && <p>Note: {o.note}</p>}
      {note.more.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {note.due.map((text) => (
        <p key={text} className="stopBad">
          {text}
        </p>
      ))}
      {note.deposit && (
        <p className="stopBad">
          Security deposit of {money(o.deposit)} not taken yet.
        </p>
      )}
      {(out || due > 0) && (
        <p className={due > 0 ? "stopBad" : "stopPaid"}>
          {due > 0 ? money(due) + " due" : "Paid"}
        </p>
      )}
      {office && crews.length > 0 && !done && v.crew && (
        <label className="stopCrew">
          Crew
          <select
            value={v.crew}
            disabled={busy}
            onChange={(e) => act.assign(v, e.target.value || null)}
          >
            {!crews.some((x) => x.first) && (
              <option value="">No crew yet</option>
            )}
            {crews.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="row actions">
        {!done &&
          !viewer &&
          (lost || o.status === (out ? "Reserved" : "Out")) && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                show(
                  (out || lost ? "Mark delivered #" : "Count back in #") + o.id,
                  o,
                )
              }
            >
              {out || lost ? "Mark delivered" : "Count and collect"}
            </button>
          )}
        {phone && (
          <>
            <a className="button" href={"tel:" + phone}>
              <I.Phone size={16} /> Call
            </a>
            <OnWay {...{ d, o, phone, leg }} person={c} />
          </>
        )}
        <PhotosButton
          order={o.id}
          d={d}
          open={() => show("Photos #" + o.id, { ...o, leg })}
        />
        {due > 0 && !viewer && (
          <button onClick={() => show("Payment", o)}>Add payment</button>
        )}
        <button onClick={() => detail(o)}>Order #{o.id}</button>
      </div>
    </div>
  );
}
function Stop({ d, v, at, act, moving, next }) {
  const { o, leg, done } = v,
    { opened, turn, who } = act,
    order = act.order(v),
    note = remarks(d, v, order, act.short),
    pill = stopPill(d, v, next),
    open = opened.has(v.key),
    id = "stop-" + v.key;
  return (
    <li className={"stop" + (done ? " done" : "")}>
      <span className="stopIcon" aria-hidden="true">
        {done ? <I.Check /> : <I.Truck />}
      </span>
      <div className="stopText">
        <b>
          {hourOf(v) || (v.overdue && !done ? "Late" : "Any time")} · #{o.id}{" "}
          {who(o)?.name}
        </b>
        <small>{subLine(d, v)}</small>
        {note.now.map((text) => (
          <small key={text} className="stopBad">
            {text}
          </small>
        ))}
      </div>
      {moving ? (
        <div className="stopMove">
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
              <Arrow />
            </button>
          ))}
        </div>
      ) : (
        <>
          <Pill kind={pill.kind}>{pill.text}</Pill>
          <button
            className="stopOpen"
            aria-expanded={open}
            aria-controls={id}
            aria-label={
              (open ? "Close" : "Open") +
              " stop, order #" +
              o.id +
              (leg === "out" ? ", delivery" : ", collection")
            }
            onClick={() => turn(v.key)}
          >
            {open ? "Close" : "Open"}
          </button>
        </>
      )}
      <More {...{ d, v, act, note, id }} open={open && !moving} />
    </li>
  );
}
// One crew's stops of the day, in the best order Relay finds or the one staff chose.
function CrewCard({ d, day, r, act, next, keys, arrange, mapped }) {
  const { send, busy, office } = act,
    s = d.settings,
    { run, id: crew } = r,
    { stops } = run,
    order = stops.map((v) => v.key),
    started = stops.some((v) => v.done),
    leave = minuteOf(s.start?.leave || "08:00"),
    done = stops.filter((v) => v.done).length,
    // While the drawing is there, it has the links to the roads.
    link =
      !mapped &&
      crewRoute(
        d,
        day,
        stops,
        matchMedia("(pointer: coarse)").matches ? 4 : 10,
      ),
    line = effort(d, run, clock24),
    moved = useRef(null),
    change = useRef(null),
    was = useRef(false);
  // The button that moved a stop keeps the focus. At either end of the list it is off, and
  // the other one takes over.
  useEffect(() => {
    if (moved.current) {
      const { key, way } = moved.current,
        button = (w) => document.getElementById("move-" + w + "-" + key),
        other = button(way)?.disabled ? (way === "up" ? "down" : "up") : way;
      button(other)?.focus();
      moved.current = null;
    } else if (was.current && !keys) change.current?.focus();
    was.current = !!keys;
  }, [keys]);
  const move = (at, step, way) => {
    const list = [...order];
    list.splice(at + step, 0, ...list.splice(at, 1));
    moved.current = { key: order[at], way };
    arrange(list);
  };
  const save = (stops, message) =>
    send({ op: "sequence", day, run: crew, stops }, message);
  return (
    <article className="runCard">
      <div className={"runHead" + (keys ? " moving" : "")}>
        <span
          className="runMark"
          data-crew={crewLook(s, crew)?.color ?? "none"}
          aria-hidden="true"
        >
          {r.name ? [...r.name.trim()][0].toUpperCase() : <I.Truck size={18} />}
        </span>
        <div className="grow">
          <h2>
            {r.name || "The day’s run"}
            <span className="printOnly">
              {" · "}
              {written(day, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </span>
          </h2>
          <small>
            {stopsText(stops.length)}
            {done > 0 && " · " + done + " completed"}
          </small>
        </div>
        {keys ? (
          <div className="row">
            <button onClick={() => arrange(null)}>Cancel</button>
            <button
              className="primary"
              disabled={busy}
              onClick={async () =>
                (await save(
                  stops.map((v) => ({ id: v.o.id, leg: v.leg })),
                  "Order saved",
                )) && arrange(null)
              }
            >
              {busy ? "Saving…" : "Save order"}
            </button>
          </div>
        ) : (
          office &&
          stops.length > 1 && (
            <button
              ref={change}
              aria-label={"Change order" + (r.name ? ", " + r.name : "")}
              onClick={() => arrange(order)}
            >
              Change order
            </button>
          )
        )}
      </div>
      {office && !started && run.start != null && run.start < leave && (
        <small className="stopBad">
          This day has to start before {clock24(leave)}, when your first crew
          leaves.
          {crewsOf(s).length > 1 && " Another crew could take some stops."}
        </small>
      )}
      <ol className="runStops">
        {stops.map((v, i) => (
          <Stop
            key={v.key}
            {...{ d, v, act, next }}
            at={i}
            moving={keys && move}
          />
        ))}
      </ol>
      {(line || link?.count > 0 || (run.byHand && !keys)) && (
        <div className="runFoot">
          {line && <small>{line[0].toUpperCase() + line.slice(1)}</small>}
          {run.byHand && !keys && (
            <small>
              In the order you chose.{" "}
              {office && (
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => save([], "Back to the suggested order")}
                >
                  Use suggested order
                </button>
              )}
            </small>
          )}
          {link?.count > 0 && !keys && (
            <a href={link.url} target="_blank" rel="noreferrer">
              <I.Route size={16} aria-hidden="true" />
              {link.count < link.all
                ? "Next " + stopsText(link.count) + " in Google Maps"
                : "Open route in Google Maps"}
            </a>
          )}
        </div>
      )}
    </article>
  );
}
// The stops that no crew has yet, each with the crews to choose from.
function Free({ d, day, free, act }) {
  const [asking, ask] = useState(""),
    first = useRef(null),
    { stops } = free.run,
    crews = crewsOf(d.settings),
    { office, busy, opened, turn, who } = act;
  useEffect(() => {
    if (asking) first.current?.focus();
  }, [asking]);
  return (
    <article className="runCard freeCard" id="unassigned" tabIndex={-1}>
      <h2>
        Unassigned · {stopsText(stops.length)}
        <span className="printOnly">
          {" · "}
          {written(day, { weekday: "long", month: "long", day: "numeric" })}
        </span>
      </h2>
      <ul>
        {stops.map((v) => {
          const { o, leg } = v,
            note = remarks(d, v, act.order(v), act.short),
            open = opened.has(v.key),
            id = "stop-" + v.key,
            what = leg === "out" ? "Delivery" : "Collection";
          return (
            <li key={v.key}>
              <div className="stopText">
                <button
                  className="link"
                  aria-expanded={open}
                  aria-controls={id}
                  onClick={() => turn(v.key)}
                >
                  <span>
                    {hourOf(v) || "Any time"} · #{o.id}
                    {stops.length > 1 && " " + (who(o)?.name || "")} · {what}{" "}
                    {v.done ? "done" : "not assigned"}
                  </span>
                  <I.ChevronDown size={15} aria-hidden="true" />
                </button>
                {note.now.map((text) => (
                  <small key={text} className="stopBad">
                    {text}
                  </small>
                ))}
              </div>
              {office && !v.done && (
                <button
                  className="primary"
                  disabled={busy}
                  aria-expanded={asking === v.key}
                  aria-label={
                    "Assign crew, order #" + o.id + ", " + what.toLowerCase()
                  }
                  onClick={() => ask(asking === v.key ? "" : v.key)}
                >
                  Assign crew
                </button>
              )}
              {asking === v.key && (
                <div
                  className="row actions freeCrews"
                  role="group"
                  aria-label="Crew"
                >
                  {crews.map((c, i) => (
                    <button
                      key={c.id}
                      ref={i ? undefined : first}
                      disabled={busy}
                      onClick={() => act.assign(v, c.id)}
                    >
                      <i data-crew={crewLook(d.settings, c.id).color} />
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
              <More {...{ d, v, act, note, open, id }} />
            </li>
          );
        })}
      </ul>
    </article>
  );
}
export default function Dispatch(props) {
  const { d: given, busy, send, warning, go, who } = props,
    { today, now } = clockOf(given),
    // The store's day, not the one where this browser stands.
    d = useMemo(() => ({ ...given, today, now }), [given, today, now]),
    [day, set] = useState(today),
    [picked, pick] = useState(kept.get),
    [splitting, split] = useState(false),
    // While staff change the order, its keys are here, by crew. A stop that comes in
    // meanwhile goes where it fits, and one that left drops out.
    [orders, arrange] = useState({}),
    [opened, turn] = useState(() => new Set()),
    crews = crewsOf(d.settings),
    { kind, standing } = d.workspace,
    // Once the plan is over nobody can change anything.
    viewer = kind === "Viewer" || !!standing?.over,
    office = !viewer && ["Owner", "Manager", "Clerk"].includes(kind),
    board = useMemo(() => boardOf(d, day), [d, day]),
    { list, free } = board,
    ids = [...crews.map((c) => c.id), "none"],
    chosen = ids.includes(picked) && crews.length > 1 ? picked : "",
    shows = (id) => !chosen || chosen === (id || "none"),
    runs = useMemo(
      () =>
        board.runs
          .filter((r) => shows(r.id))
          .map((r) => inOrder(d, r, orders[r.id])),
      [board, orders, chosen],
    ),
    some = free && shows(null) ? free : null,
    onMap = useMemo(() => (some ? [...runs, some] : runs), [runs, some]),
    mapped = drawn(onMap, d.route?.start),
    open = list.filter((v) => !v.done).length,
    keyList = new Map(onMap.map((r) => [r.id, r.run.stops.map((v) => v.key)])),
    change = (id, keys) =>
      arrange((was) => ({ ...was, [id]: keys || undefined })),
    still = office
      ? runs.filter((r) => r.run.stops.length > 1 && !orders[r.id])
      : [],
    lost = runs.reduce((n, r) => n + r.run.lost, 0),
    to = (v) => {
      arrange({});
      turn(new Set());
      set(v);
    };
  const act = {
    ...props,
    office,
    viewer,
    opened,
    turn: (key) =>
      turn((was) => {
        const next = new Set(was);
        next[was.has(key) ? "delete" : "add"](key);
        return next;
      }),
    order: (v) => keyList.get(v.crew) || [],
    assign: (v, crew) =>
      send(
        { op: "assign", jobs: [{ id: v.o.id, leg: v.leg, crew }] },
        crew
          ? crews.find((c) => c.id === crew).name + " has this stop"
          : "This stop has no crew",
      ),
  };
  const nothing = !runs.length && !some;
  return (
    <div className="board">
      <PageHead
        eyebrow={
          <>
            <button className="link" onClick={() => go("Schedule")}>
              Schedule
            </button>{" "}
            / Delivery run
          </>
        }
        title="Dispatch board"
        action={
          <div className="row actions">
            {still.length > 0 && (
              <button
                onClick={() =>
                  arrange(
                    Object.fromEntries(
                      runs
                        .filter((r) => r.run.stops.length > 1)
                        .map((r) => [r.id, r.run.stops.map((v) => v.key)]),
                    ),
                  )
                }
              >
                Change order
              </button>
            )}
            {office && crews.length > 1 && day >= today && open > 1 && (
              <button className="primary" onClick={() => split(true)}>
                <I.Truck size={18} /> Split the day
              </button>
            )}
          </div>
        }
      >
        {dayLine(d, day, board)}
      </PageHead>
      {warning}
      <DayBar
        what="day"
        text={written(day, {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
        })}
        step={(n) => to(date(n, day))}
        now={day === today}
        today={() => to(today)}
        pick={to}
        day={day}
      >
        {list.length > 0 && (
          <div className="row boardTools">
            {crews.length > 1 && (
              <select
                aria-label="Crew"
                value={chosen}
                onChange={(e) => {
                  pick(e.target.value);
                  kept.set(e.target.value);
                }}
              >
                <option value="">All crews</option>
                {crews.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({list.filter((v) => v.crew === c.id).length})
                  </option>
                ))}
                {(free || chosen === "none") && (
                  <option value="none">
                    No crew yet ({free?.list.length || 0})
                  </option>
                )}
              </select>
            )}
            <button onClick={() => window.print()}>
              <I.Printer size={16} /> Print
            </button>
          </div>
        )}
        <div className="row boardCounts">
          {board.out > 0 && (
            <Pill kind="good">
              {board.out + (board.out === 1 ? " delivery" : " deliveries")}
            </Pill>
          )}
          {board.back > 0 && (
            <Pill kind="violet">
              {board.back + (board.back === 1 ? " collection" : " collections")}
            </Pill>
          )}
          {free && (
            <button
              className="pill warn"
              onClick={() => {
                if (!some) return (pick(""), kept.set(""));
                const card = document.getElementById("unassigned");
                card?.scrollIntoView({ block: "center" });
                card?.focus({ preventScroll: true });
              }}
            >
              {free.list.length} unassigned
            </button>
          )}
        </div>
      </DayBar>
      {nothing ? (
        <article className="boardNone">
          <I.Truck aria-hidden="true" />
          <h2>
            {!list.length
              ? "No stops this day"
              : chosen === "none"
                ? "Every stop this day has a crew"
                : "No stops for " +
                  crews.find((c) => c.id === chosen).name +
                  " this day"}
          </h2>
          <p>
            {list.length
              ? "Other crews are out. Choose “All crews” to see them."
              : "Orders marked for delivery show up here on the day they go out and the day they come back."}
          </p>
        </article>
      ) : (
        <div className="boardCols">
          <div className="boardRuns">
            {runs.map((r) => (
              <CrewCard
                key={day + r.id}
                {...{ d, day, r, act, mapped }}
                next={board.next}
                keys={orders[r.id]}
                arrange={(keys) => change(r.id, keys)}
              />
            ))}
            {!runs.length && (
              <article className="boardNone">
                <h2>No crew has a stop yet</h2>
                <p>
                  Choose a crew for each stop
                  {crews.length > 1 && open > 1 && office
                    ? ", or let Relay propose it with “Split the day”"
                    : ""}
                  .
                </p>
              </article>
            )}
            {(mapped || lost > 0) && (
              <div className="boardNotes">
                {onMap.some((r) => r.run.lost < r.list.length) && (
                  <small>
                    Times and distances are estimates from postal codes, without
                    traffic.
                  </small>
                )}
                {lost > 0 && lost < list.length && (
                  <small>
                    {stopsText(lost)} {lost === 1 ? "has" : "have"} no postal
                    code we know.{" "}
                    {lost === 1 ? "Its drive uses" : "Their drives use"} the
                    travel time from Settings.
                  </small>
                )}
                {!d.route?.start && office && (
                  <small>
                    Add the postal code your crews start from in Settings to
                    plan the drives.
                  </small>
                )}
              </div>
            )}
          </div>
          <div className="boardSide">
            <RouteMap d={d} day={day} runs={onMap} />
            {some && <Free {...{ d, day, act }} free={some} />}
            {!crews.length && (
              <article className="runCard freeCard screenOnly">
                <h2>No crews yet</h2>
                <p>
                  Every stop is on one run. Add a crew for each van or team that
                  goes out on its own, and give each one its stops here.
                </p>
                {kind === "Owner" && (
                  <button onClick={() => go("Settings")}>Add crews</button>
                )}
              </article>
            )}
          </div>
        </div>
      )}
      {splitting && (
        <Split
          {...{ d, day, list, send, busy, warning, who }}
          close={() => split(false)}
        />
      )}
    </div>
  );
}
