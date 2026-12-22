import { useState } from "react";
import * as I from "lucide-react";
import {
  clockText,
  comesBack,
  date,
  days,
  lineText,
  returnable,
  total,
} from "./lib";
import { place } from "./areas";
const maps = "https://www.google.com/maps/";
const at = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
// "8:30 AM" from minutes of the day; a time before midnight belongs to the day before.
const clock = (m) =>
  clockText(
    String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, 0) +
      ":" +
      String((((m % 1440) + 1440) % 1440) % 60).padStart(2, 0),
  ) + (m < 0 ? " the day before" : "");
// The day's stops in order. `ready` is when the customer's rental starts or ends, and
// `there` the latest the crew can arrive: setup is the longest setup on the order, since a
// crew works on its items together. With one crew, an earlier stop also has to leave time
// for the drive to the next one, so those arrivals move earlier. A delivery that cannot be
// reached after a collection is marked `clash`: a rental cannot be collected early.
export function stops(d, day) {
  const store = d.settings.times || {},
    travel = store.travel || 0,
    list = [];
  for (const o of d.orders) {
    if (
      !o.delivery ||
      !["Requested", "Reserved", "Out", "Returned"].includes(o.status)
    )
      continue;
    const setup = Math.max(
      0,
      ...o.lines.map((l) => {
        const p = d.products.find((p) => p.id === l.id);
        // Something made for the customer takes time to put up, like a rental.
        return p?.service && !p.keep ? 0 : (p?.times || store).setup || 0;
      }),
    );
    if (o.start === day) {
      const ready = o.timed ? at(o.fromTime) : null;
      list.push({
        o,
        kind: "Deliver",
        done: ["Out", "Returned"].includes(o.status),
        ready,
        setup,
        there: ready == null ? null : ready - setup,
      });
    }
    if (o.end === day && o.status !== "Requested" && returnable(o)) {
      const ready = o.timed ? at(o.toTime) : null;
      list.push({
        o,
        kind: "Collect",
        done: o.status === "Returned",
        ready,
        setup: 0,
        there: ready,
      });
    }
  }
  list.sort((a, b) => (a.there ?? 9999) - (b.there ?? 9999) || a.o.id - b.o.id);
  let next = null;
  for (const v of list.filter((v) => !v.done && v.there != null).reverse()) {
    if (next?.kind === "Deliver") {
      const latest = next.there - travel - v.setup;
      if (latest < v.there) {
        if (v.kind === "Deliver") v.there = latest;
        else next.clash = true;
      }
    }
    next = v;
  }
  return list.map((v) => ({
    ...v,
    leave: v.there == null ? null : v.there - travel,
  }));
}
export default function Run({ d, money, send, busy, show, detail, who }) {
  const [day, set] = useState(date());
  const list = stops(d, day),
    todo = list.filter((v) => !v.done && place(v.o)),
    all = [...new Set(todo.map((v) => place(v.o)))],
    // Google Maps takes a route as a plain link, with up to nine stops on the way to the
    // last one, or three in a phone's browser. Finished stops drop off the route.
    points = all.slice(0, matchMedia("(pointer: coarse)").matches ? 4 : 10),
    s = d.settings;
  const route =
    maps +
    "dir/?" +
    new URLSearchParams({
      api: 1,
      ...(s.pickup ? { origin: s.pickup } : {}),
      destination: points.at(-1) || "",
      ...(points.length > 1
        ? { waypoints: points.slice(0, -1).join("|") }
        : {}),
      travelmode: "driving",
    });
  const label =
    { "-1": "Yesterday", 0: "Today", 1: "Tomorrow" }[days(date(), day)] ||
    new Date(day + "T12:00:00").toLocaleDateString("en-US", {
      weekday: "long",
    });
  return (
    <article className="pad sheet">
      <div className="row between">
        <h2>
          {label},{" "}
          {new Date(day + "T12:00:00").toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
          })}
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
      {!list.length ? (
        <p>
          No deliveries or collections this day. Orders marked for delivery show
          up here.
        </p>
      ) : (
        <>
          <div className="row between">
            <span>
              {list.filter((v) => v.kind === "Deliver").length} to deliver ·{" "}
              {list.filter((v) => v.kind === "Collect").length} to collect ·{" "}
              {list.filter((v) => v.done).length} done
            </span>
            <div className="row actions">
              {points.length > 0 && (
                <a
                  className="button"
                  href={route}
                  target="_blank"
                  rel="noreferrer"
                >
                  <I.Route size={16} />{" "}
                  {points.length < all.length
                    ? "Next " + points.length + " stops in Google Maps"
                    : "Open route in Google Maps"}
                </a>
              )}
              <button onClick={() => window.print()}>
                <I.Printer size={16} /> Print
              </button>
            </div>
          </div>
          {list.some((v) => v.there != null) && (
            <small>
              Arrive by the time shown to be ready for every customer with one
              crew, using the setup and travel times in Settings.
            </small>
          )}
          <ol className="stops">
            {list.map(({ o, kind, done, ready, there, leave, clash }) => {
              const c = who(o) || {},
                // A crew is only sent what is left to collect (app/api/crew.js).
                due = o.due ?? total(o) - o.paid,
                phone = (c.phone || "").replace(/[^\d+]/g, "");
              return (
                <li key={kind + o.id} className={done ? "done" : ""}>
                  <div className="stopTime">
                    <b>{ready == null ? "Any time" : clock(there)}</b>
                    <span className={"kind " + kind}>
                      {done
                        ? kind === "Deliver"
                          ? "Delivered"
                          : "Collected"
                        : kind}
                    </span>
                  </div>
                  <div className="grow">
                    <div className="row between">
                      <button className="link" onClick={() => detail(o)}>
                        <b>{c.name}</b> · #{o.id}
                      </button>
                      {kind === "Deliver" && (
                        <b className={due > 0 ? "danger" : "paid"}>
                          {due > 0 ? money(due) + " due" : "Paid"}
                        </b>
                      )}
                    </div>
                    {ready != null && (
                      <small>
                        {kind === "Deliver"
                          ? "Ready by " + clock(ready)
                          : "Rental ends " + clock(ready)}
                        {leave !== there && " · leave by " + clock(leave)}
                      </small>
                    )}
                    <p>
                      {o.lines
                        .filter((l) => kind === "Deliver" || comesBack(l))
                        .map(lineText)
                        .join(", ")}
                    </p>
                    {place(o) ? (
                      <a
                        href={
                          maps +
                          "search/?" +
                          new URLSearchParams({ api: 1, query: place(o) })
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        {place(o)}
                      </a>
                    ) : (
                      <p className="danger">No address on this order.</p>
                    )}
                    {o.answer && (
                      <p>
                        {o.question} — <b>{o.answer}</b>
                      </p>
                    )}
                    {o.note && <p>Note: {o.note}</p>}
                    {clash && !done && (
                      <p className="danger">
                        Too tight for one crew after the collection before it.
                        Collect that one later, or send a second crew.
                      </p>
                    )}
                    {kind === "Deliver" &&
                      d.workspace?.agreements &&
                      o.agreement?.status !== "signed" && (
                        <p className="danger">Rental agreement not signed.</p>
                      )}
                    {o.status === "Requested" && (
                      <p className="danger">
                        Not confirmed yet. Open the order to reserve it.
                      </p>
                    )}
                    <div className="row actions">
                      {phone && (
                        <>
                          <a className="button" href={"tel:" + phone}>
                            <I.Phone size={16} /> Call
                          </a>
                          <a
                            className="button"
                            href={
                              "sms:" +
                              phone +
                              "?&body=" +
                              encodeURIComponent(
                                "Hi " +
                                  (c.name || "").split(" ")[0] +
                                  ", this is " +
                                  s.name +
                                  ". We are on our way to " +
                                  (kind === "Deliver"
                                    ? "set up your rental."
                                    : "collect the rental."),
                              )
                            }
                          >
                            <I.MessageSquare size={16} /> Text “on our way”
                          </a>
                        </>
                      )}
                      {due > 0 && (
                        <button onClick={() => show("Payment", o)}>
                          Add payment
                        </button>
                      )}
                      {!done &&
                        (kind === "Deliver"
                          ? o.status === "Reserved"
                          : o.status === "Out") && (
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() =>
                              kind === "Deliver"
                                ? send(
                                    { op: "status", id: o.id, status: "Out" },
                                    "Marked delivered",
                                  )
                                : show("Count back in #" + o.id, o)
                            }
                          >
                            {kind === "Deliver"
                              ? "Mark delivered"
                              : "Count and collect"}
                          </button>
                        )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </article>
  );
}
