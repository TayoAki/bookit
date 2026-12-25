import { useState } from "react";
import * as I from "lucide-react";
import OnWay from "./OnWay";
import { Address, Call, Due, Kind, MainJob, Troubles } from "./CrewJobs";
import { PrintedFields } from "./Fields";
import { PhotosButton } from "./Photos.jsx";
import { AnswerList } from "./Questions.jsx";
import { jobOf, loadOf, packed, timeOf, troubles, whenLines } from "./jobs";
import { spanText } from "./lib";
import { useWords } from "./useWords";
// What is ticked off while loading, until the page is loaded again: a van is loaded between two
// calls and a look at the map.
const ticked = new Map();
// One stop with everything about it: the way there, the customer, what to pack, what they
// answered, and what is still to do here.
export default function CrewStop({ v, order, ...screen }) {
  const our = useWords(),
    { d, today, money, show, who, viewer } = screen,
    { o, leg, key } = v,
    person = who(o) || {},
    phone = (person.phone || "").replace(/[^\d+]/g, ""),
    [ticks, tick] = useState(() => ticked.get(key) || []),
    load = loadOf(v),
    set = (id, on) => {
      const next = on ? [...ticks, id] : ticks.filter((k) => k !== id);
      ticked.set(key, next);
      tick(next);
    },
    has = load.filter((l) => ticks.includes(l.id)).length;
  return (
    <div className="crewStop">
      <div className="row between">
        <span className="eyebrow">
          {(leg === "out" ? "Delivery" : "Collection") +
            " · " +
            (v.done ? "done" : timeOf(v) || "any time")}
        </span>
        <Kind v={v} first />
      </div>
      <h1>{person.name}</h1>
      <p>
        {spanText(o)}
        {whenLines(v, our).map((s) => (
          <span key={s}> · {s}</span>
        ))}
      </p>
      <Address o={o} />
      <Troubles list={troubles(d, v, order, today, our)} />
      <div className="crewActions even">
        <Call person={person} />
        {phone && <OnWay {...{ d, o, leg, person, phone }} />}
        <PhotosButton
          order={o.id}
          d={d}
          open={() => show("Photos #" + o.id, { ...o, leg })}
        />
      </div>
      <article className="card">
        <div className="row between">
          <h2>{leg === "out" ? "Packing list" : "What to collect"}</h2>
          {!v.done && (
            <span
              className={"pill " + (has === load.length ? "good" : "quiet")}
            >
              {has} of {load.length}
            </span>
          )}
        </div>
        {load.map((l) =>
          v.done ? (
            <p key={l.id}>{packed(l)}</p>
          ) : (
            <label className="check" key={l.id}>
              <input
                type="checkbox"
                checked={ticks.includes(l.id)}
                onChange={(e) => set(l.id, e.target.checked)}
              />
              {packed(l)}
            </label>
          ),
        )}
        {!load.length && <p>Nothing comes back from this stop.</p>}
        {o.missing?.length > 0 && (
          <p className="danger">
            Missing or broken: {o.missing.map(packed).join(", ")}
          </p>
        )}
      </article>
      {(o.note || o.answers?.length > 0 || o.fields?.length > 0) && (
        <article className="card">
          <h2>Good to know</h2>
          {o.note && (
            <p className="crewNote">
              <I.StickyNote aria-hidden="true" />
              <span>{o.note}</span>
            </p>
          )}
          <AnswerList list={o.answers} />
          <PrintedFields order={o} kind="Packing slip" />
        </article>
      )}
      <article className="card crewOwed">
        <div>
          <h2>Payment</h2>
          <p>
            {o.due > 0
              ? "Write down here what you take at the stop."
              : "Nothing left to collect."}
          </p>
        </div>
        <Due {...{ o, money }} />
        {o.due > 0 && !viewer && (
          <button
            type="button"
            className="wide"
            onClick={() => show("Payment", o)}
          >
            Add payment
          </button>
        )}
      </article>
      {!viewer && jobOf(v, order, today) && (
        <div className="crewFinish">
          <MainJob {...{ v, order, ...screen }} />
        </div>
      )}
    </div>
  );
}
