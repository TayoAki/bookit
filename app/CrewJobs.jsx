import { useState } from "react";
import * as I from "lucide-react";
import { said } from "./OnWay";
import { PhotosButton } from "./Photos.jsx";
import { AnswerList } from "./Questions.jsx";
import { PrintedFields } from "./Fields";
import { place } from "./areas";
import {
  doneLine,
  jobOf,
  loadLine,
  loadOf,
  nextLine,
  packed,
  stopLine,
  timeOf,
  troubles,
  whenLines,
} from "./jobs";
import { date, days } from "./lib";
import { dayStops, mapsPlace, mapsRoute, runLine } from "./stops";
import { useWords } from "./useWords";
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
const write = (day, style) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    ...style,
    timeZone: "UTC",
  });
const named = (day, today) =>
  ({ "-1": "Yesterday", 0: "Today", 1: "Tomorrow" })[days(today, day)] ||
  write(day, { weekday: "long" });
// What is owed at the door, the only amount a crew ever sees, or that nothing is.
export const Due = ({ o, money }) =>
  o.due > 0 ? (
    <span className="pill warn">{money(o.due)} due</span>
  ) : (
    <span className="pill good">Paid</span>
  );
export const Kind = ({ v, first }) => (
  <span
    className={
      "pill " +
      (v.done ? "good" : v.overdue ? "bad" : first ? "warn" : "violet")
    }
  >
    {v.done
      ? v.leg === "out"
        ? "Delivered"
        : "Collected"
      : v.overdue
        ? "Late"
        : v.kind}
  </span>
);
export const Troubles = ({ list }) =>
  list.map(({ text, bad }) => (
    <p key={text} className={bad ? "danger" : "aside"}>
      {text}
    </p>
  ));
// Where a stop is, and the way there.
export const Address = ({ o }) =>
  place(o) && (
    <a
      className="crewPlace"
      href={mapsPlace(place(o))}
      target="_blank"
      rel="noreferrer"
    >
      <I.MapPin aria-hidden="true" />
      <span>
        <b>{place(o)}</b>
        <small>Open in Maps ↗</small>
      </span>
    </a>
  );
export const Call = ({ person }) => {
  const phone = (person.phone || "").replace(/[^\d+]/g, "");
  return (
    phone && (
      <a className="button" href={"tel:" + phone}>
        <I.Phone aria-hidden="true" /> Call
      </a>
    )
  );
};
export const MainJob = ({ v, order, today, busy, show }) => {
  const job = jobOf(v, order, today);
  return (
    job && (
      <button
        type="button"
        className="primary crewMain"
        disabled={busy}
        onClick={() => show(job.title, v.o)}
      >
        <I.Check aria-hidden="true" /> {job.text}
      </button>
    )
  );
};
// The stop they drive to now, with all it takes to get there and do it.
function Next({ v, order, ...screen }) {
  const our = useWords(),
    { d, today, money, show, who, viewer, look } = screen,
    { o } = v,
    person = who(o) || {},
    text = said(d, o, v.leg),
    more = [
      "packing list",
      (o.answers?.length > 0 || o.fields?.length > 0) && "answers",
    ].filter(Boolean);
  return (
    <article className="card crewNext">
      <div className="row between">
        <span className="eyebrow">{stopLine(v, true)}</span>
        <Kind v={v} first />
      </div>
      <h2>
        <button
          type="button"
          className="crewName"
          onClick={() => look(v, order)}
        >
          {person.name}
        </button>
      </h2>
      <p>
        Order #{o.id} · {plural(loadOf(v).length, our.booking + " line")}
        {whenLines(v, our)
          // The time itself is above the name already.
          .filter((s) => !(timeOf(v) && s.endsWith("ends " + timeOf(v))))
          .map((s) => (
            <span key={s}> · {s}</span>
          ))}
      </p>
      <Address o={o} />
      <Troubles list={troubles(d, v, order, today, our)} />
      <button
        type="button"
        className="crewLoad"
        aria-label={"Packing list of order #" + o.id}
        onClick={() => look(v, order)}
      >
        <I.Box aria-hidden="true" />
        <span>
          <b>{loadLine(v)}</b>
          <small>
            Tap {our.person} to view {more.join(" and ")}
          </small>
        </span>
      </button>
      {o.note && (
        <p className="crewNote">
          <I.StickyNote aria-hidden="true" />
          <span>{o.note}</span>
        </p>
      )}
      {text && <p className={text.bad ? "danger" : "aside"}>{text.text}</p>}
      <hr />
      <div className="crewActions">
        <Due {...{ o, money }} />
        <span className="grow" />
        <Call person={person} />
        <PhotosButton
          order={o.id}
          d={d}
          open={() => show("Photos #" + o.id, { ...o, leg: v.leg })}
        />
      </div>
      {o.due > 0 && !viewer && (
        <button
          type="button"
          className="wide"
          onClick={() => show("Payment", o)}
        >
          Add payment
        </button>
      )}
      {!viewer && <MainJob {...{ v, order, ...screen }} />}
    </article>
  );
}
function Later({ v, order, d, today, who, look }) {
  const our = useWords(),
    { o } = v,
    bad = troubles(d, v, order, today, our).filter((t) => t.bad);
  return (
    <article className="card crewLater">
      <div className="row between">
        <span className="eyebrow">{stopLine(v)}</span>
        <Kind v={v} />
      </div>
      <h3>
        {who(o)?.name} · #{o.id}
      </h3>
      <p>{[loadLine(v), place(o)].filter(Boolean).join(" · ")}</p>
      <Troubles list={bad} />
      <button
        type="button"
        className="wide"
        aria-label={"Open stop, order #" + o.id}
        onClick={() => look(v, order)}
      >
        Open stop
      </button>
    </article>
  );
}
// Paper has no buttons: every stop with all that is known about it.
const Paper = ({ stops, order, d, today, money, who }) => {
  const our = useWords();
  return (
    <ol className="crewPaper">
      {stops.map((v) => (
        <li key={v.key}>
          <b>
            {v.done ? "Done" : timeOf(v) || "Any time"} · {v.kind} ·{" "}
            {who(v.o)?.name} · #{v.o.id}
          </b>
          <p>
            {place(v.o)}
            {who(v.o)?.phone && " · Phone: " + who(v.o).phone}
          </p>
          <p>{loadOf(v).map(packed).join(", ")}</p>
          <AnswerList list={v.o.answers} />
          <PrintedFields order={v.o} kind="Packing slip" />
          {v.o.note && <p>Note: {v.o.note}</p>}
          <Troubles list={troubles(d, v, order, today, our)} />
          <p>{v.o.due > 0 ? money(v.o.due) + " due" : "Paid"}</p>
        </li>
      ))}
    </ol>
  );
};
// One crew's day: how far it is, the next stop, the ones after it and what is done.
function Day({ name, run, ...screen }) {
  const { d, day, today, who, look } = screen,
    order = run.stops.map((v) => v.key),
    done = run.stops.filter((v) => v.done),
    [next, ...later] = run.stops.filter((v) => !v.done),
    all = run.stops.length,
    link = mapsRoute(
      run.stops,
      day === today && done.length
        ? ""
        : d.settings.start?.address || d.settings.pickup,
      matchMedia("(pointer: coarse)").matches ? 4 : 10,
    );
  return (
    <section className="crewDay" aria-label={name || undefined}>
      {name && <h2 className="crewWho">{name}</h2>}
      <article className="card crewFar">
        <div className="row between">
          <div>
            <h2>
              {done.length} of {plural(all, "stop")} complete
            </h2>
            <p>{nextLine(run.stops)}</p>
          </div>
          <span className="pill violet">{named(day, today)}</span>
        </div>
        <div className="crewBar" aria-hidden="true">
          <i style={{ width: (done.length / all) * 100 + "%" }} />
        </div>
        {link.count > 0 && (
          <a
            className="button tinted"
            href={link.url}
            target="_blank"
            rel="noreferrer"
          >
            <I.MapPin aria-hidden="true" />{" "}
            {link.count < link.all
              ? `Open next ${link.count} stops`
              : done.length
                ? "Open remaining route"
                : "Open route"}
          </a>
        )}
      </article>
      {next && <Next key={next.key} v={next} {...{ order, ...screen }} />}
      {later.map((v) => (
        <Later key={v.key} {...{ v, order, ...screen }} />
      ))}
      {done.map((v) => (
        <button
          type="button"
          key={v.key}
          className="crewDone"
          aria-label={
            "Open stop, order #" + v.o.id + ", " + doneLine(d, v, day)
          }
          onClick={() => look(v, order)}
        >
          <span className="pill good">
            <I.Check aria-hidden="true" /> {doneLine(d, v, day)}
          </span>
          <span>
            {who(v.o)?.name} · #{v.o.id}
          </span>
        </button>
      ))}
      <p className="crewPlan">
        {runLine(d, run)}.{run.byHand && " In the order the office chose."}
        {run.lost < all &&
          " Times and distances are estimates from postal codes, without traffic."}
        {run.lost > 0 &&
          run.lost < all &&
          ` ${plural(run.lost, "stop")} ${run.lost === 1 ? "has" : "have"} no postal code we know.`}
      </p>
      <Paper stops={run.stops} {...{ order, ...screen }} />
    </section>
  );
}
export default function Jobs({
  runs,
  groups,
  choice,
  name,
  days,
  pick,
  ...screen
}) {
  const { d, day, today } = screen,
    some = groups.length > 2;
  return (
    <>
      <div className="crewTitle">
        <div>
          <span className="eyebrow">
            Crew{(name || some) && " · " + (name || "All crews")}
          </span>
          <h1>Your jobs</h1>
          <p>
            {write(day, {
              weekday: "long",
              month: "short",
              day: "numeric",
            }).replace(/\u202f/g, " ")}{" "}
            · Store-local times
          </p>
        </div>
        <button type="button" aria-label="Other days" onClick={days}>
          <I.Calendar />
        </button>
      </div>
      {!d.workspace.crew && some && (
        <div className="crewPicks" role="group" aria-label="Crew">
          {[{ id: "", name: "All crews" }, ...groups].map((g) => {
            const id = g.id ?? "none",
              on = choice ? choice === g : id === "";
            return (
              <button
                key={id}
                type="button"
                className="chip"
                aria-pressed={on}
                onClick={() => pick(id)}
              >
                {g.name}
              </button>
            );
          })}
        </div>
      )}
      {runs.map((g) => (
        <Day
          key={day + g.id}
          name={runs.length > 1 ? g.name : ""}
          run={g.run}
          {...screen}
        />
      ))}
      {!runs.length && (
        <article className="card crewNone">
          <I.CalendarCheck aria-hidden="true" />
          <h2>No stops {day === today ? "today" : "on this day"}</h2>
          <p>
            {choice?.id === null
              ? "Every stop this day has a crew."
              : "Deliveries and collections show up here once the office has them."}
          </p>
          <button type="button" onClick={days}>
            See other days
          </button>
        </article>
      )}
    </>
  );
}
// Yesterday, today and the week after, with what there is to do, and any other day.
export function Days({ d, day, today, tie, choice, go, print }) {
  // Not at once: the wheel of a phone passes other days on its way to one.
  const [typed, type] = useState(day),
    rows = [...Array(9)].map((_, i) => date(i - 1, today));
  return (
    <div className="crewDays">
      <ul>
        {rows.map((v) => {
          const stops = dayStops({ ...d, today }, v).filter((s) =>
              tie ? s.crew === tie : !choice || s.crew === choice.id,
            ),
            done = stops.filter((s) => s.done).length;
          return (
            <li key={v}>
              <button
                type="button"
                aria-current={v === day ? "date" : undefined}
                onClick={() => go(v)}
              >
                <span className="grow">
                  <b>{named(v, today)}</b>
                  <small>{write(v, { month: "short", day: "numeric" })}</small>
                </span>
                <span>
                  {stops.length
                    ? plural(stops.length, "stop") +
                      (done ? ", " + done + " done" : "")
                    : "No stops"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <form
        className="row crewDate"
        onSubmit={(e) => {
          e.preventDefault();
          go(typed);
        }}
      >
        <label className="grow">
          Another day
          <input
            type="date"
            required
            value={typed}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <button>Show</button>
      </form>
      <button type="button" onClick={print}>
        <I.Printer aria-hidden="true" /> Print this day
      </button>
    </div>
  );
}
