// The Connections page: one card for each service outside Relay that a store can use. The
// server (/connections) says which cards a store has and where each stands:
// {cards: {texts: {state, line, …}}}. A card's own part is a component in `views`; it gets
// its card as `v`, and act(op, more), which posts to the card and resolves to the reply.
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
const names = {
  texts: ["Texts", I.MessageSquare],
  domain: ["Your store's address", I.Globe],
  email: ["The address your emails come from", I.Mail],
  quickbooks: ["QuickBooks", I.BookOpen],
  visitors: ["Visitor stats", I.ChartNoAxesColumn],
};
const views = {};
const states = {
  off: ["Not set up", ""],
  waiting: ["In progress", ""],
  on: ["On", "good"],
  problem: ["Needs attention", "bad"],
  paused: ["Paused", ""],
  locked: ["Growth or Pro", ""],
};
async function ask(space, body) {
  const r = await fetch(
    "/connections",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ space, ...body }),
        }
      : { cache: "no-store" },
  ).catch(() => {
    throw Error("Relay could not be reached. Try again.");
  });
  // A server without any of these services has nothing at this address.
  if (r.status === 404 && !body) return { cards: {} };
  const result = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(result.error || "Something went wrong. Try again.");
  return result;
}
function Card({ id, v, wanted, change, d, money, tell, go }) {
  const [title, Icon] = names[id],
    [text, tone] = states[v.state] || states.off,
    View = views[id],
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    // Only at first: a card must not close when what the owner does in it works.
    [open] = useState(wanted || v.state === "problem"),
    box = useRef();
  useEffect(() => {
    if (wanted) box.current.scrollIntoView({ block: "start" });
  }, []);
  async function act(op, more) {
    wait(true);
    fail("");
    try {
      const r = await ask(d.workspace.space, { card: id, op, ...more });
      if ("card" in r) change(r.card);
      if (r.message) tell(r.message);
      return r;
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <article className="pad connection" ref={box}>
      <div className="row between">
        <h2 className="row">
          <Icon aria-hidden="true" />
          {title}
        </h2>
        {v.state === "locked" ? (
          <a className="mailState" href="/console">
            {text}
          </a>
        ) : (
          <span className={"mailState " + tone}>{text}</span>
        )}
      </div>
      {v.line && <p>{v.line}</p>}
      {error && <p role="alert">{error}</p>}
      {View && v.state !== "locked" && (
        <details open={open}>
          <summary>{v.state === "off" ? "Set up" : "Details"}</summary>
          <View {...{ v, act, busy, error, d, money, tell, go }} />
        </details>
      )}
    </article>
  );
}
export default function Connections({ d, money, tell, go }) {
  const [cards, set] = useState(null),
    [error, fail] = useState(""),
    // Another website sends the owner back to the card they came from.
    [wanted] = useState(() =>
      new URLSearchParams(location.search).get("connected"),
    );
  const load = () => {
    fail("");
    ask(d.workspace.space).then(
      (r) => set(r.cards),
      (e) => fail(e.message),
    );
  };
  useEffect(() => {
    load();
    const url = new URL(location.href);
    if (!url.searchParams.has("connected")) return;
    url.searchParams.delete("connected");
    history.replaceState(null, "", url);
  }, []);
  if (error)
    return (
      <p role="alert">
        {error}{" "}
        <button type="button" onClick={load}>
          Try again
        </button>
      </p>
    );
  if (!cards) return <p role="status">Loading…</p>;
  const shown = Object.keys(names).filter((id) => cards[id]);
  return shown.length ? (
    <div className="connections">
      {shown.map((id) => (
        <Card
          key={id}
          {...{ id, d, money, tell, go }}
          v={cards[id]}
          wanted={wanted === id}
          change={(card) => set((all) => ({ ...all, [id]: card }))}
        />
      ))}
    </div>
  ) : (
    <div className="empty">
      <I.Cable />
      Nothing to connect on this server yet.
    </div>
  );
}
