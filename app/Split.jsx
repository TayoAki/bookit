import { useMemo, useState } from "react";
import Modal from "./Modal";
import { place, postalIn } from "./areas";
import {
  aboutTime,
  byAbout,
  clock24,
  crewsOf,
  planRun,
  runLine,
  splitDay,
} from "./stops";
const chosen = (d, v) =>
  crewsOf(d.settings).some((c) => c.id === v.o.crew?.[v.leg]);
// "Split the day": Relay proposes who takes which stop, staff change what they know better,
// and nothing is saved before they say so.
export default function Split({
  d,
  day,
  list,
  send,
  busy,
  warning,
  who,
  close,
}) {
  const crews = crewsOf(d.settings),
    [out, leave] = useState([]),
    [all, include] = useState(false),
    [own, change] = useState({}),
    going = crews.filter((c) => !out.includes(c.id)),
    // Stops without a crew of their own; the ones staff gave away already stay there.
    free = (v) => !v.done && (all || !chosen(d, v)),
    given = list.filter((v) => !v.done && chosen(d, v)).length;
  const proposal = useMemo(
    () =>
      splitDay(
        d,
        list.map((v) => (free(v) ? v : { ...v, fixed: true })),
        going.map((c) => c.id),
      ),
    [d, list, all, out.join()],
  );
  const crewFor = (v) => (free(v) ? (own[v.key] ?? proposal[v.key]) : v.crew),
    playing = list.filter(free),
    runs = useMemo(
      () =>
        crews
          .map((c) => ({
            ...c,
            run: planRun(
              d,
              list
                .filter((v) => crewFor(v) === c.id)
                // Saving takes these out of an order chosen by hand.
                .map((v) => (free(v) ? { ...v, turn: null } : v)),
            ),
          }))
          .filter((c) => c.run.stops.length || !out.includes(c.id)),
      [d, list, proposal, own, all],
    ),
    late = runs.flatMap((c) =>
      c.run.stops.filter((v) => v.late > 0 && !v.done).map((v) => [c, v]),
    );
  return (
    <Modal
      title="Split the day"
      close={() => !busy && close()}
      typed={[out, all, own]}
    >
      <p>
        Relay shares the stops so nobody is late, then evens out the work and
        the driving. Nothing changes until you save.
      </p>
      <fieldset className="crewTicks">
        <legend>Crews working this day</legend>
        {crews.map((c) => (
          <label className="check" key={c.id}>
            <input
              type="checkbox"
              checked={!out.includes(c.id)}
              disabled={going.length === 1 && going[0].id === c.id}
              onChange={(e) => {
                leave(
                  e.target.checked
                    ? out.filter((id) => id !== c.id)
                    : [...out, c.id],
                );
                change({});
              }}
            />
            {c.name}
          </label>
        ))}
      </fieldset>
      {given > 0 && (
        <label className="check">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => {
              include(e.target.checked);
              change({});
            }}
          />
          Also move stops you already gave to a crew
        </label>
      )}
      {!playing.length && (
        <p role="status">Every stop of this day already has its crew.</p>
      )}
      <div aria-live="polite" className="lateList">
        {late.map(([c, v]) => (
          <p className="danger" key={v.key}>
            {c.name} would be about {aboutTime(v.late, Math.ceil)} late for
            order #{v.o.id}.
          </p>
        ))}
      </div>
      {runs.map((c) => (
        <section className="splitRun" key={c.id}>
          <h3>{c.name}</h3>
          <small>
            {c.run.stops.length
              ? runLine(d, c.run, clock24)
              : "No stops for this crew."}
          </small>
          <ul>
            {c.run.stops.map((v) => (
              <li key={v.key} className="row between">
                <span className="grow">
                  <b>
                    {v.ready == null
                      ? "Any time"
                      : v.leg === "out"
                        ? byAbout(v.by, clock24)
                        : "From " + clock24(v.open)}
                  </b>{" "}
                  · {v.kind} · {who(v.o)?.name} · #{v.o.id}
                  {(v.o.zip || postalIn(place(v.o))) &&
                    " · " + (v.o.zip || postalIn(place(v.o)))}
                </span>
                {free(v) ? (
                  <select
                    aria-label={
                      "Crew for order #" + v.o.id + ", " + v.kind.toLowerCase()
                    }
                    value={c.id}
                    onChange={(e) =>
                      change({ ...own, [v.key]: e.target.value })
                    }
                  >
                    {crews.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <small>{v.done ? "Done" : "Already given"}</small>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {warning}
      <div className="row actions">
        <button
          className="primary"
          disabled={busy || !playing.length}
          onClick={async () =>
            (await send(
              {
                op: "assign",
                jobs: playing.map((v) => ({
                  id: v.o.id,
                  leg: v.leg,
                  crew: crewFor(v),
                })),
              },
              "Split saved",
            )) && close()
          }
        >
          {busy ? "Saving…" : "Save this split"}
        </button>
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
