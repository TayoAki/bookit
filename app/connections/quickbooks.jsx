// The QuickBooks card: connecting a company, the questions before anything is sent, the
// bookings and what became of each. It asks /quickbooks (server/quickbooks-page.mjs) by
// itself, and tells the card around it how things stand.
import { useEffect, useMemo, useRef, useState } from "react";
import * as I from "lucide-react";
import { byCard, cardName, cardsBy, isTest } from "../cards";
import { Pill } from "../parts";
import Fold from "../Fold";
import { useWords } from "../useWords";
const day = (v) =>
    new Date(v).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  clock = (v) =>
    new Date(v).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }),
  soon = (v) =>
    day(v) === day(Date.now()) ? "at " + clock(v) : day(v) + " at " + clock(v),
  bookings = (n) => n + (n === 1 ? " booking" : " bookings");
// The companies that take or took cards for this store, "Stripe", "Square" or both. Test money of
// Square never goes to QuickBooks.
const takers = ({ orders, workspace: w }) =>
  [
    ...new Set([
      ...(w.connected ? [cardName(w.by)] : []),
      ...orders.flatMap((o) =>
        (o.payments || [])
          .filter((p) => byCard(p) && !isTest(p.pi))
          .map((p) => cardsBy(p.pi)),
      ),
    ]),
  ].sort();
// What the owner came back with from Intuit's page.
const words = {
  denied: "You did not allow it, so nothing is connected.",
  expired: "That took too long or was opened somewhere else. Connect again.",
  country:
    "Relay works with QuickBooks Online in the United States only. Nothing is connected.",
  currency:
    "This QuickBooks company keeps its books in another currency than your store. Nothing is connected.",
  taken:
    "Another business on Relay already sends to this QuickBooks company. Disconnect it there first.",
  failed: "QuickBooks could not be connected. Try again.",
};
const lists = {
  "": ["All", null],
  waiting: ["Waiting", null],
  problem: ["Needs a look", "bad"],
  sent: ["In QuickBooks", "good"],
  left: ["Left out", null],
};
// Whether it stands as was asked for: after a lost answer or from a second window it often
// does, and then there is nothing to try again.
const aims = { start: "on", pause: "paused", disconnect: "off" },
  stands = (op, more, r) =>
    (op === "save" || (aims[op] && r?.state === aims[op])) &&
    Object.entries(more || {}).every(([k, x]) => r?.settings?.[k] === x);
async function ask(space, body, query = "") {
  const r = await fetch(
      "/quickbooks" + query,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ space, ...body }),
          }
        : { cache: "no-store" },
    ).catch(() => {
      throw Error("Relay could not be reached. Try again.");
    }),
    result = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Object.assign(
      Error(result.error || "Something went wrong. Try again."),
      { status: r.status },
    );
  if (!body && result.space !== space)
    throw Error("You switched to another business. Refresh the page.");
  return result;
}
export default function QuickBooks({ d, money, tell, change, came }) {
  const our = useWords(),
    { space, kind } = d.workspace,
    owner = kind === "Owner",
    [v, set] = useState(null),
    // Which button is at work, by its op and booking.
    [busy, wait] = useState(""),
    [error, fail] = useState(Object.hasOwn(words, came) ? words[came] : ""),
    // Why the list could not be read. It goes by itself once that works again.
    [missed, miss] = useState(""),
    [status, pick] = useState(""),
    [text, find] = useState(""),
    [page, turnTo] = useState(1),
    turn = useRef(0),
    trouble = useRef(),
    box = useRef(),
    acted = useRef(false),
    // What was asked without a clear answer: [op, more].
    asked = useRef(),
    query =
      "?" +
      new URLSearchParams({
        status,
        page,
        ...(text.trim() ? { q: text } : {}),
      }),
    // As it is now: the list may be searched while a button is still at work.
    latest = useRef();
  latest.current = query;
  // Only the answer to the last question counts, and none from before a button was pressed.
  const load = async (quietly) => {
    const mine = ++turn.current;
    try {
      const r = await ask(space, null, latest.current);
      if (mine !== turn.current) return;
      set(r);
      miss("");
      change(r.card);
      if (asked.current && stands(...asked.current, r)) {
        asked.current = null;
        fail("");
      }
      // The last page can be gone by now.
      if (!r.rows?.length && r.page > 1) turnTo(1);
    } catch (e) {
      if (mine === turn.current && quietly !== true) miss(e.message);
    }
  };
  useEffect(() => {
    const timer = setTimeout(load, text ? 300 : 0);
    return () => clearTimeout(timer);
  }, [query]);
  // The worker sends in the background, so the page looks again by itself.
  const moving = v?.state === "on" && v.counts.waiting > 0;
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(
      () => !document.hidden && !busy && load(true),
      30000,
    );
    return () => clearInterval(timer);
  });
  useEffect(() => {
    if (error || missed) trouble.current?.scrollIntoView({ block: "center" });
  }, [error, missed]);
  // Back from Intuit's page with the browser's own button: the page is as it was left, with
  // its buttons off.
  useEffect(() => {
    const again = (e) => e.persisted && (wait(""), load());
    addEventListener("pageshow", again);
    return () => removeEventListener("pageshow", again);
  });
  // Whoever works with the keyboard stays in this card when the button they pressed goes away.
  useEffect(() => {
    if (!busy && acted.current && document.activeElement === document.body)
      box.current
        ?.closest("details")
        .querySelector("summary")
        .focus({ preventScroll: true });
  }, [busy]);
  async function act(op, more) {
    acted.current = true;
    asked.current = null;
    turn.current++;
    wait(op + (more?.booking || ""));
    fail("");
    try {
      const r = await ask(space, { op, ...more });
      if (r.url) {
        // Stays busy: the page is about to go to Intuit.
        location.assign(r.url);
        return r;
      }
      if (r.message) tell(r.message);
      change(r.card);
      await load();
      wait("");
      return r;
    } catch (e) {
      fail(e.message);
      // Something changed in another window or the answer got lost: show it as it is now.
      if (!e.status || e.status === 409) {
        asked.current = [op, more];
        await load();
      }
      wait("");
    }
  }
  if (!v)
    return missed ? (
      <p role="alert" ref={trouble}>
        {missed}{" "}
        <button
          type="button"
          onClick={() => {
            miss("");
            load();
          }}
        >
          Try again
        </button>
      </p>
    ) : (
      <p role="status">Loading…</p>
    );
  const { state, counts, allowed } = v,
    on = state === "on",
    running = on || state === "paused",
    broken = ["stuck", "lost"].includes(state),
    connect = (
      <Connect {...{ busy, image: v.button }} go={() => act("connect")}>
        {state === "off" ? "Connect to QuickBooks" : "Connect again"}
      </Connect>
    ),
    check = (
      <button type="button" disabled={!!busy} onClick={() => act("check")}>
        {busy === "check" ? "Checking…" : "Check again"}
      </button>
    );
  return (
    <div className="fields books" ref={box}>
      {(error || missed) && (
        <p role="alert" ref={trouble}>
          {error || missed}
        </p>
      )}
      {state === "off" ? (
        !owner ? (
          <p>Ask the owner to connect it.</p>
        ) : !allowed ? (
          <p>
            Your plan needs attention first. <a href="/console">Open Plan</a>
          </p>
        ) : (
          <>
            <p>
              Each booking becomes an invoice in QuickBooks, with its payments,
              refunds and the sales tax you charged. Each {our.person}’s name,
              email and phone go with it. You choose which bookings go over
              before anything is sent.
            </p>
            <div className="row">{connect}</div>
            <small>
              For QuickBooks Online in the United States. You sign in at Intuit,
              the company behind QuickBooks. Relay never sees your password.
            </small>
          </>
        )
      ) : (
        <>
          {state === "setup" &&
            allowed &&
            (owner ? (
              <Questions
                first
                {...{ d, v, busy, act, check, space, load }}
                key={v.company}
              />
            ) : (
              <p>
                The owner still has to answer a few questions before anything is
                sent.
              </p>
            ))}
          {running && (
            <>
              <p className="row booksSum">
                {!counts.waiting && !counts.problem ? (
                  <Pill kind="good">Up to date</Pill>
                ) : (
                  <>
                    {counts.waiting > 0 && (
                      <Pill>{counts.waiting} waiting</Pill>
                    )}
                    {counts.problem > 0 && (
                      <Pill kind="bad">
                        {counts.problem} need{counts.problem === 1 && "s"} a
                        look
                      </Pill>
                    )}
                    {on && allowed && counts.waiting > 0 && (
                      <button
                        type="button"
                        className="primary"
                        disabled={!!busy}
                        onClick={() => act("now")}
                      >
                        {busy === "now" ? "Sending…" : "Send now"}
                      </button>
                    )}
                  </>
                )}
              </p>
              {on && v.quiet && allowed && (
                <p>
                  QuickBooks is not answering. Relay tries again {soon(v.quiet)}
                  .
                </p>
              )}
              {on && !v.quiet && allowed && counts.waiting > 0 && (
                <small>
                  Bookings go over about 15 minutes after their last change, a
                  few at a time.
                </small>
              )}
            </>
          )}
          {broken && allowed && (
            <>
              {owner ? (
                ["account", "rate"].includes(v.problem.code) ? (
                  <Questions
                    {...{ d, v, busy, act, check, space, load }}
                    open
                  />
                ) : (
                  <div className="row actions">
                    {state === "lost" || v.problem.code === "rights"
                      ? connect
                      : check}
                  </div>
                )
              ) : (
                <p>Only the owner can put this right.</p>
              )}
            </>
          )}
          {(running || v.run) && (
            <List
              {...{ v, busy, act, money, status, text, page, turnTo }}
              pick={(s) => (turnTo(1), pick(s))}
              find={(s) => (turnTo(1), find(s))}
            />
          )}
          {running && owner && (
            <Fold title="Settings">
              <Questions {...{ d, v, busy, act, check, space, load }} />
            </Fold>
          )}
          <div className="row actions">
            {owner && !allowed && (
              <a className="button primary" href="/console">
                Open Plan
              </a>
            )}
            {owner && on && allowed && (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => act("pause")}
              >
                {busy === "pause" ? "Pausing…" : "Pause sending"}
              </button>
            )}
            {owner && state === "paused" && allowed && (
              <button
                type="button"
                className="primary"
                disabled={!!busy}
                onClick={() => act("start")}
              >
                {busy === "start" ? "Turning on…" : "Turn back on"}
              </button>
            )}
            {owner && (
              <button
                type="button"
                disabled={!!busy}
                onClick={() =>
                  confirm(
                    "Stop sending to QuickBooks? What is already there stays. If you connect the same company again, nothing is sent twice.",
                  ) && act("disconnect")
                }
              >
                {busy === "disconnect"
                  ? "Disconnecting…"
                  : "Disconnect from QuickBooks"}
              </button>
            )}
          </div>
          {v.by && owner && <small>Connected by {v.by}.</small>}
        </>
      )}
    </div>
  );
}
// Intuit wants its own picture on this button. Without the file it is a plain one.
function Connect({ image, busy, go, children }) {
  return (
    <button
      type="button"
      className={image ? "imageButton" : "primary"}
      disabled={!!busy}
      onClick={go}
    >
      {busy === "connect" ? (
        "Opening QuickBooks…"
      ) : image ? (
        <img src={image} alt={children} />
      ) : (
        children
      )}
    </button>
  );
}

// The four questions. Before the start every answer is kept at once, so nothing is lost when
// the owner looks something up in QuickBooks; later they are saved with a button.
function Questions({ d, v, busy, act, check, space, load, first, open }) {
  const our = useWords(),
    [f, set] = useState(v.settings),
    [reach, count] = useState({ count: v.count, taxed: v.taxed }),
    [error, fail] = useState(""),
    [asking, wait] = useState(false),
    turn = useRef(0),
    { income, deposit, tax, usesTax } = v.choices,
    cards = useMemo(() => takers(d), [d]);
  // What was not touched here follows what was saved in another window. An answer that is not
  // on the list any more is asked again.
  const given = useRef(v.settings);
  useEffect(() => {
    const before = given.current;
    given.current = v.settings;
    set((f) =>
      Object.fromEntries(
        Object.entries(v.settings).map(([k, x]) => [
          k,
          f[k] === before[k] || v.choices[k]?.every((a) => a.id !== f[k])
            ? x
            : f[k],
        ]),
      ),
    );
  }, [JSON.stringify([v.choices, v.settings])]);
  const real = (f) =>
    /^\d{4}-/.test(f.since) && f.since >= v.range.from && f.since <= v.range.to;
  async function put(k, value) {
    const next = { ...f, [k]: value };
    set(next);
    if (!first) return;
    const mine = ++turn.current;
    if (!real(next)) return wait(false);
    wait(true);
    // A day is typed in three parts.
    await new Promise((done) => setTimeout(done, 400));
    if (mine !== turn.current) return;
    try {
      const r = await ask(space, { op: "save", first: true, ...next });
      if (mine === turn.current) (count(r), fail(""));
    } catch (e) {
      if (mine === turn.current) fail(e.message);
      // Started or disconnected in another window: show it as it is now.
      if (e.status === 409) load();
    }
    if (mine === turn.current) wait(false);
  }
  const choose = (k, list, more) => (
      <select
        value={f[k]}
        onChange={(e) => put(k, e.target.value)}
        required
        {...more}
      >
        {!list.some((a) => a.id === f[k]) && (
          <option value="" disabled>
            Choose
          </option>
        )}
        {list.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    ),
    asksTax = !first || reach.taxed,
    same = ["since", "income", "deposit", "tax"].every(
      (k) => f[k] === v.settings[k],
    ),
    drawer = deposit.find((a) => a.drawer),
    needs = !income.length || !deposit.length;
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        turn.current++;
        act(first ? "start" : "save", f);
      }}
    >
      <label>
        Which account is your {our.booking} income in?
        {choose("income", income, { disabled: v.locked })}
        {v.locked ? (
          <small>
            To change it, edit the products ending in (Relay) in QuickBooks.
          </small>
        ) : (
          !income.length && (
            <small>
              There is no income account in QuickBooks. Add one there, then
              choose Check again.
            </small>
          )
        )}
      </label>
      <label>
        Where do payments land?
        {choose("deposit", deposit)}
        <small>
          {deposit.length
            ? (drawer
                ? drawer.name +
                  " is right if you match bank deposits in QuickBooks. "
                : "") +
              (cards.length > 1
                ? `${cards.join(" and ")} pay you after taking their fee, so add the fee there when you match a deposit.`
                : cards.length
                  ? `${cards[0]} pays you after taking its fee, so add the fee there when you match a deposit.`
                  : "")
            : "There is no bank account in QuickBooks. Add one there, then choose Check again."}
        </small>
      </label>
      {asksTax &&
        (!usesTax ? (
          <p>
            Sales tax is off in QuickBooks, so tax goes over as its own line.
            Ask your accountant where it belongs, or turn sales tax on there and
            choose Check again.
          </p>
        ) : (
          <label>
            Which QuickBooks tax rate is your sales tax?
            {choose("tax", tax, {
              required: !!first || v.problem?.code === "rate",
            })}
            <small>
              {tax.length
                ? "Relay sends the exact tax you charged. This decides which tax office it is listed under."
                : "There is no sales tax rate in QuickBooks yet. Add one there, then choose Check again."}
            </small>
          </label>
        ))}
      <label>
        Send bookings that start on or after
        <input
          type="date"
          value={f.since}
          min={v.range.from}
          max={v.range.to}
          onChange={(e) => put("since", e.target.value)}
          required
        />
        {first ? (
          <small aria-live="polite">
            {!real(f)
              ? "Choose a day between two years ago and a year from now."
              : asking
                ? "Counting…"
                : reach.count
                  ? "That is " +
                    bookings(reach.count) +
                    " so far. Payments already taken on them go over too, with the day they were paid. If you typed any of these into QuickBooks yourself, pick a later day."
                  : "None yet. A booking goes over once money comes in or its first day has come."}
          </small>
        ) : (
          <small>
            Bookings that are in QuickBooks already stay there, whatever day you
            choose.
          </small>
        )}
      </label>
      {first && (
        <p>
          If another app already sends your {cards.join(" and ") || "card"}{" "}
          sales to QuickBooks, turn that off, or they will count twice.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="row actions">
        <button
          className={first || open || !same ? "primary" : ""}
          disabled={
            !!busy || asking || needs || !real(f) || (!first && !open && same)
          }
        >
          {first
            ? busy === "start"
              ? "Starting…"
              : "Start sending"
            : busy === "save"
              ? "Saving…"
              : "Save"}
        </button>
        {check}
      </div>
    </form>
  );
}

function List({ v, busy, act, money, status, pick, text, find, page, turnTo }) {
  const { rows, counts, found, allowed } = v,
    all = Object.values(counts).reduce((a, b) => a + b, 0),
    pages = Math.ceil(found / 50),
    go = v.state === "on" && allowed,
    top = useRef(),
    shown = useRef(v.page);
  // Another page starts at its first booking.
  useEffect(() => {
    if (shown.current !== v.page) top.current?.scrollIntoView();
    shown.current = v.page;
  }, [v.page]);
  if (!all)
    return (
      <p>
        {v.state === "on"
          ? "Bookings show up here once money comes in or their first day has come."
          : "No bookings here yet."}
      </p>
    );
  return (
    <section className="booksList" aria-label="Bookings" ref={top}>
      <div className="row booksFind">
        <div className="lookup">
          <I.Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Find a booking by number or name"
            placeholder="Number or name"
            value={text}
            onChange={(e) => find(e.target.value)}
          />
        </div>
        <select
          aria-label="Which bookings"
          value={status}
          onChange={(e) => pick(e.target.value)}
        >
          {Object.entries(lists).map(([k, [label]]) => (
            <option key={k} value={k}>
              {label} ({k ? counts[k] : all})
            </option>
          ))}
        </select>
        {counts.problem > 1 && go && (
          <button type="button" disabled={!!busy} onClick={() => act("retry")}>
            {busy === "retry" ? "Trying…" : "Try all again"}
          </button>
        )}
      </div>
      {rows.map((r) => (
        <Row key={r.booking} {...{ r, busy, act, money, go }} />
      ))}
      {!rows.length && <p>No booking here{text.trim() && " like that"}.</p>}
      {pages > 1 && (
        <div className="row between">
          <button
            type="button"
            disabled={page < 2}
            onClick={() => turnTo(page - 1)}
          >
            Previous
          </button>
          <span>
            Page {v.page} of {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => turnTo(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
function Row({ r, busy, act, money, go }) {
  const [label, tone] = lists[r.status],
    button = (op, name, doing, question) => (
      <button
        type="button"
        disabled={!!busy}
        aria-label={name + ", booking " + r.booking}
        onClick={() =>
          (!question || confirm(question)) &&
          act(op, { booking: r.booking, twin: r.twin })
        }
      >
        {busy === op + r.booking ? doing : name}
      </button>
    ),
    leave = button(
      "leave",
      "Leave it out",
      "Leaving out…",
      r.there
        ? "Leave booking " +
            r.booking +
            " out? Relay stops updating it. What is in QuickBooks stays."
        : "Leave booking " +
            r.booking +
            " out? It does not go to QuickBooks unless you send it later.",
    );
  return (
    <div className="mailRow booksRow">
      <span className="grow">
        <b>
          #{r.booking}
          {r.name && " · " + r.name}
        </b>
        {r.total !== null && <small>{money(r.total)}</small>}
      </span>
      <Pill kind={tone || "quiet"}>
        {r.status === "sent" ? day(r.sent) : label}
        {r.status === "sent" && <span className="offscreen">, {label}</span>}
      </Pill>
      {r.problem && (
        <span className="booksWhy">
          {r.problem}
          {r.tid && <small>Reference: {r.tid}</small>}
        </span>
      )}
      {r.status === "problem" && (
        <span className="row booksDo">
          {go &&
            r.code === "twin" &&
            button("same", "Yes, use it", "Matching…")}
          {go &&
            r.code === "twin" &&
            button("apart", "No, send a new one", "Sending…")}
          {go && r.code !== "twin" && button("retry", "Try again", "Trying…")}
          {go &&
            r.code === "hand" &&
            button(
              "replace",
              "Use Relay's version",
              "Sending…",
              "Put Relay's version of this invoice in QuickBooks? Its lines, tax, total and day there are replaced.",
            )}
          {go && r.anew && button("replace", "Send a new one", "Sending…")}
          {leave}
        </span>
      )}
      {r.status === "waiting" && <span className="row booksDo">{leave}</span>}
      {r.status === "left" && go && (
        <span className="row booksDo">
          {button("send", "Send it after all", "Sending…")}
        </span>
      )}
    </div>
  );
}
