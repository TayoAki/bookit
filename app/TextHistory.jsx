// The texts about one order, with the buttons to send one, or with one customer, with what
// they said about getting any. The server side is server/text-pages.mjs. `loaded` hears the
// list each time it comes in.
import { useEffect, useRef, useState } from "react";
import { Pill } from "./parts";
import { askTexts as ask, looks, moving, went } from "./OnWay";
const day = (v) =>
    new Date(v).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  moment = (v) =>
    new Date(v).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
const states = {
  queued: ["Waiting", ""],
  sending: ["Sending", ""],
  sent: ["Sent", ""],
  delivered: ["Delivered", "good"],
  failed: ["Did not arrive", "bad"],
  skipped: ["Not sent", ""],
  received: ["Received", ""],
};
function Text({ m }) {
  const [text, tone] = states[m.state] || [m.state, ""],
    why = m.due ? "Goes out at " + m.due + "." : m.why;
  return (
    <details className="mail">
      <summary>
        <span className="grow">
          <b>{m.name}</b>
          <small>{moment(m.at)}</small>
        </span>
        <Pill kind={tone || "quiet"}>{text}</Pill>
      </summary>
      {why && <p className="mailWhy">{why}</p>}
      {m.body && <pre>{m.body}</pre>}
    </details>
  );
}
// What their number said about texts: a title and what is known about it.
const answers = {
  yes: () => "Can get texts",
  ask: () => "Not asked about texts yet",
  no: () => "Does not want texts",
  stop: () => "They replied STOP",
  none: () => "No phone number for texts",
  unread: () => "Relay cannot read this phone number",
};
function about(v) {
  if (v.answer === "stop")
    return "They have to text START to " + v.number + " to get texts again.";
  if (v.answer === "none") return "Add their phone number above and save.";
  if (v.answer === "unread")
    return "Write it with its area code, and without an extension.";
  if (v.answer === "ask") return v.phone + " gets no texts until they agree.";
  // The number itself: in the form around this another one may be typed and not saved yet.
  return [
    v.phone,
    v.source,
    v.by,
    day(v.since),
    v.wording && "“" + v.wording + "”",
  ]
    .filter(Boolean)
    .join(" · ");
}
export default function TextHistory({ order, customer, loaded }) {
  const [v, set] = useState(null),
    [error, fail] = useState(""),
    [how, note] = useState(null),
    [busy, wait] = useState(""),
    [asked, count] = useState(0),
    box = useRef(),
    used = useRef(false),
    query = order ? "?order=" + order : "?customer=" + customer;
  const show = (r) => {
    set(r);
    loaded?.(r.list);
  };
  const load = () =>
    ask(query).then(
      (r) => {
        show(r);
        fail("");
      },
      (e) => fail(e.message),
    );
  useEffect(() => {
    load();
  }, [query]);
  // One that is on its way now arrives, or does not, while somebody looks at it.
  const open =
    asked < looks.length &&
    !!v?.list.some(
      (m) =>
        moving(m) && !m.due && Date.now() - new Date(m.at) < 10 * 60 * 1000,
    );
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(
      () =>
        ask(query)
          .then(show, () => {})
          .then(() => count(asked + 1)),
      looks[asked] * 1000,
    );
    return () => clearTimeout(timer);
  }, [open, asked, query]);
  // Whoever works with the keyboard stays here when what they pressed or typed in goes away.
  useEffect(() => {
    if (how != null || busy) used.current = true;
    else if (used.current && document.activeElement === document.body)
      box.current?.focus({ preventScroll: true });
  }, [how, busy]);
  const act = async (op, more) => {
    wait(op);
    fail("");
    try {
      await ask("", {
        op,
        space: v.space,
        ...(order ? { id: order } : { customer, phone: v.phone }),
        ...more,
      });
      note(null);
      count(0);
      await load();
    } catch (e) {
      fail(e.message);
      box.current?.scrollIntoView({ block: "nearest" });
    }
    wait("");
  };
  if (error && !v)
    return (
      <p role="alert">
        {error}{" "}
        <button type="button" onClick={load}>
          Try again
        </button>
      </p>
    );
  // A store that never sent a text has nothing to see here.
  if (!v || !(v.list.length || v.ask || v.onway || v.balance)) return null;
  const save = () => how.trim() && act("agree", { how });
  return (
    <section className="mails" ref={box} tabIndex={-1}>
      <h3>Texts</h3>
      {v.ask && (
        <div className="offersBox">
          <span>
            <b>{answers[v.answer]()}</b>
            <small>{about(v)}</small>
          </span>
          {v.edit && (
            <span className="row">
              {["ask", "no"].includes(v.answer) && how == null && (
                <button type="button" onClick={() => note("")}>
                  They agreed to texts
                </button>
              )}
              {["ask", "yes"].includes(v.answer) && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => act("refuse")}
                >
                  They do not want texts
                </button>
              )}
            </span>
          )}
          {how != null && (
            <div className="row">
              <input
                autoFocus
                aria-label="How they agreed"
                placeholder="How did they agree? For example: said yes on the phone"
                value={how}
                maxLength={300}
                onChange={(e) => note(e.target.value)}
                onKeyDown={(e) => {
                  // The customer's own form is around this one.
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (!busy) save();
                }}
              />
              <button
                type="button"
                disabled={!!busy || !how.trim()}
                onClick={save}
              >
                Save
              </button>
              <button type="button" onClick={() => note(null)}>
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
      {[
        [v.onway, "onway", "Text them we are on our way"],
        [v.balance, "balance", "Text the balance"],
      ]
        .filter(([now]) => now)
        .map(([now, op, label]) => (
          <div className="row textNow" key={op}>
            {now.sent ? (
              <span role="status">
                {op === "onway" ? "On our way" : "Balance"}:{" "}
                {went(now.sent)
                  ? "texted " + now.sent.at + "."
                  : now.sent.state === "queued"
                    ? "the text has not gone out yet."
                    : "the text did not arrive. " + now.sent.why}
              </span>
            ) : v.edit && !now.why ? (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => act(op, { leg: now.leg })}
              >
                {busy === op ? "Sending…" : label}
              </button>
            ) : (
              v.edit && (
                <small>
                  {label}: {now.why}
                </small>
              )
            )}
          </div>
        ))}
      {error && <p role="alert">{error}</p>}
      {v.list.length ? (
        v.list.map((m) => <Text key={m.id} m={m} />)
      ) : (
        <p>No texts yet.</p>
      )}
    </section>
  );
}
