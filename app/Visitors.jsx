// The Visitors page: how many people come to the store, from where, and how many of them
// book. All of it comes counted from the server (/visitors, server/stats.mjs).
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { Value } from "./DnsRecord";
import { useWords } from "./useWords";
const count = (n) => n.toLocaleString("en-US"),
  day = (v, more) =>
    new Date(v + "T12:00:00").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...more,
    }),
  people = (n) => count(n) + (n === 1 ? " visitor" : " visitors");
// Never "0%" for somebody, nor "100%" for nearly all.
const percent = (n, all) => {
  const v = all ? (100 * n) / all : 0;
  return v > 0 && v < 1
    ? "Under 1%"
    : (v < 100 && v > 99 ? 99 : Math.min(100, Math.round(v))) + "%";
};
function compared(r, n, before) {
  if (r.since) return "Since " + day(r.since);
  if (!r.compare) return "In the last " + r.days + " days";
  const more = n - before,
    than = " the " + r.days + " days before";
  return more
    ? count(Math.abs(more)) + (more > 0 ? " more than" : " fewer than") + than
    : "The same as" + than;
}
// Days, or weeks where the days would be too many to tell apart. The last week ends today.
function bars(r) {
  if (r.days < 90) return r.series.map((v) => ({ ...v, name: day(v.day) }));
  const weeks = [];
  for (let end = r.series.length; end > 0; end -= 7) {
    const list = r.series.slice(Math.max(0, end - 7), end),
      seen = list.filter((v) => v.visitors != null),
      sum = (k) => seen.reduce((n, v) => n + v[k], 0);
    weeks.unshift({
      day: list[0].day,
      name:
        list.length > 1
          ? day(list[0].day) +
            " to " +
            (list[0].day.slice(0, 7) === list.at(-1).day.slice(0, 7)
              ? +list.at(-1).day.slice(8)
              : day(list.at(-1).day))
          : day(list[0].day),
      ...(seen.length && {
        visitors: sum("visitors"),
        bookings: sum("bookings"),
      }),
    });
  }
  return weeks;
}
function Days({ r, word }) {
  const list = bars(r),
    weeks = r.days === 90,
    most = Math.max(1, ...list.map((v) => v.visitors || 0)),
    // Not every bar has room for its date.
    every = { 7: 1, 30: 7, 90: 4 }[r.days],
    counted = list.filter((v) => v.visitors != null);
  return (
    <article className="visits">
      <div className="row between">
        <h2>Visitors by {weeks ? "week" : "day"}</h2>
        <small>
          Most in a {weeks ? "week" : "day"}:{" "}
          {count(Math.max(0, ...counted.map((v) => v.visitors)))}
        </small>
      </div>
      <div className="bars" role="list">
        {list.map((v, i) => (
          <div
            key={v.day}
            role="listitem"
            title={
              v.name +
              " · " +
              (v.visitors == null ? "Not counted yet" : people(v.visitors))
            }
          >
            <span className="offscreen">
              {v.name}:{" "}
              {v.visitors == null ? "not counted yet" : people(v.visitors)}
            </span>
            {v.visitors != null && (
              <i style={{ height: (100 * v.visitors) / most + "%" }} />
            )}
            {(list.length - 1 - i) % every === 0 && (
              <small aria-hidden="true">
                {r.days === 7
                  ? new Date(v.day + "T12:00:00").toLocaleDateString("en-US", {
                      weekday: "short",
                    })
                  : day(v.day)}
              </small>
            )}
          </div>
        ))}
      </div>
      <small>
        Someone who comes on two days counts on both days here, and once in the
        number above.
      </small>
      <details>
        <summary>Show as a table</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{weeks ? "Week" : "Day"}</th>
                <th scope="col" className="num">
                  Visitors
                </th>
                <th scope="col" className="num">
                  {word}
                </th>
              </tr>
            </thead>
            <tbody>
              {[...counted].reverse().map((v) => (
                <tr key={v.day}>
                  <th scope="row">{v.name}</th>
                  <td className="num">{count(v.visitors)}</td>
                  <td className="num">{count(v.bookings)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </article>
  );
}
// Rows with a number, and a bar behind them for how much of the whole that is.
function Rows({ title, list, all, text, none, children }) {
  return (
    <article>
      <h2>{title}</h2>
      {list.length ? (
        <ul className="shares">
          {list.map(({ name, n }) => (
            <li key={name}>
              <i
                aria-hidden="true"
                style={{ width: Math.min(100, (100 * n) / (all || 1)) + "%" }}
              />
              <span>{name}</span>
              <b>{text(n)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p>{none}</p>
      )}
      {children}
    </article>
  );
}
const asking = {
  law: "In your country Relay asks visitors first. Only people who allowed it on your store’s policies page are counted, so these numbers are low.",
  unknown:
    "Relay does not know the country of your store, so it only counts people who allowed it on your store’s policies page. An owner can write the country in English under Business, Business profile.",
};
export default function Visitors({ d }) {
  const our = useWords(),
    [days, choose] = useState(30),
    [r, set] = useState(null),
    [error, fail] = useState(""),
    [asked, ask] = useState(false),
    // Counts the questions, so that a late answer never covers a newer one.
    turn = useRef(0);
  async function load(quiet) {
    const now = ++turn.current;
    if (!quiet) ask(true);
    try {
      const res = await fetch("/visitors?days=" + days, { cache: "no-store" }),
        body = await res.json().catch(() => ({}));
      if (now !== turn.current) return;
      if (!res.ok)
        throw Error(body.error || "Something went wrong. Try again.");
      if (body.space !== d.workspace.space)
        throw Error("You switched to another business. Refresh the page.");
      set(body);
      fail("");
    } catch (e) {
      if (now === turn.current && !quiet)
        fail(
          e instanceof TypeError
            ? "Relay could not be reached. Try again."
            : e.message,
        );
    } finally {
      if (now === turn.current) ask(false);
    }
  }
  useEffect(() => {
    load();
    const timer = setInterval(() => !document.hidden && load(true), 60000);
    return () => {
      turn.current++;
      clearInterval(timer);
    };
  }, [days]);
  const again = (
      <button type="button" disabled={asked} onClick={() => load()}>
        {asked ? "Asking…" : "Try again"}
      </button>
    ),
    quotes = r?.quotes === "Instead",
    word = quotes ? "Quote requests" : "Online bookings",
    made = r && (quotes ? r.asked : r.bookings),
    all = r?.devices?.reduce((n, v) => n + v.n, 0);
  return (
    <div className="visitors" aria-busy={asked}>
      {!r?.waiting && (
        <div className="row between">
          <div className="segments" role="group" aria-label="Period">
            {[7, 30, 90].map((n) => (
              <button
                key={n}
                type="button"
                className={days === n ? "on" : ""}
                aria-pressed={days === n}
                onClick={() => choose(n)}
              >
                {n} days
              </button>
            ))}
          </div>
          <span role="status">
            {asked && r
              ? "Loading…"
              : r?.now > 0 &&
                (r.now === 1
                  ? "1 person is in your store now."
                  : count(r.now) + " people are in your store now.")}
          </span>
        </div>
      )}
      {error ? (
        <p role="alert">
          {error} {again}
        </p>
      ) : !r ? (
        <p role="status">Loading…</p>
      ) : r.waiting ? (
        <div className="empty">
          <I.Eye />
          {r.waiting}
        </div>
      ) : r.down ? (
        <div className="empty">
          <I.Eye />
          <div role="status">
            Visitor stats are not answering. Your store is not affected.
          </div>
          {again}
        </div>
      ) : (
        <>
          {r.asks && <p>{asking[r.asks]}</p>}
          {!r.visitors && !made ? (
            <div className="empty">
              <I.Eye />
              <div>
                {r.since || !r.compare
                  ? "No visits yet."
                  : "No visits in the last " + r.days + " days."}{" "}
                Share your store link.
              </div>
              <dl className="record words">
                <Value label="Your store link" value={r.store} />
              </dl>
            </div>
          ) : (
            <>
              <section className="stats three">
                {[
                  [
                    "Visitors",
                    I.Eye,
                    count(r.visitors),
                    compared(r, r.visitors, r.before),
                  ],
                  [
                    word,
                    quotes ? I.MessageSquareQuote : I.ShoppingBag,
                    count(made),
                    compared(
                      r,
                      made,
                      quotes ? r.askedBefore : r.bookingsBefore,
                    ),
                  ],
                  [
                    quotes ? "Share who asked" : "Share who booked",
                    I.Percent,
                    r.share == null
                      ? "Too few to say"
                      : percent(r.booked, r.visitors),
                    r.share == null
                      ? "From 20 visitors on"
                      : count(r.booked) + " of " + people(r.visitors),
                  ],
                ].map(([title, Icon, value, more]) => (
                  <div key={title}>
                    <span className="row">
                      <Icon size={18} />
                      {title}
                    </span>
                    <strong className={/^T/.test(value) ? "few" : ""}>
                      {value}
                    </strong>
                    <small>{more}</small>
                  </div>
                ))}
              </section>
              <Days {...{ r, word }} />
              <div className="cbcharts">
                <Rows
                  title={
                    quotes ? "Steps to a quote request" : "Steps to a booking"
                  }
                  list={r.steps.map((v) => ({ name: v.label, n: v.n }))}
                  all={r.visitors}
                  text={(n) => count(n) + " · " + percent(n, r.visitors)}
                />
                <Rows
                  title="Where they came from"
                  list={r.origins}
                  all={r.visitors}
                  text={count}
                  none="Nothing to show yet."
                />
                <Rows
                  title={`Most viewed ${our.items}`}
                  list={r.items}
                  all={r.items[0]?.n}
                  text={count}
                  none="Nobody has opened or added an item yet."
                />
                <Rows
                  title="Devices"
                  list={r.devices}
                  all={all}
                  text={(n) => percent(n, all)}
                  none="Nothing to show yet."
                />
              </div>
            </>
          )}
          <small>
            A person counts once a month. Your own visits while signed in to
            Relay, bots, and people who{" "}
            {r.asks ? "did not agree" : "asked not to be counted"} are left out,
            so bookings can be higher than the steps show.
          </small>
        </>
      )}
    </div>
  );
}
