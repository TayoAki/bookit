// The Connections page: one card for each service outside Relay that a store can use. The
// server (/connections) says which cards a store has and where each stands:
// {cards: {texts: {state, line, …}}}. A card's own part is a component in `views`; it gets
// its card as `v`, act(op, more, tell), which posts to the card and resolves to the reply (a
// refusal goes to the top of the card, or to `tell` where the button is),
// change(card) for one that has a route of its own, refresh(), which looks again without a
// word, and `came`, how it went at a website that sent the owner back.
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { Pill } from "./parts";
import Domain from "./connections/domain";
import CardPayments from "./connections/cards";
import EmailDomain from "./EmailDomain";
import Texts from "./connections/texts";
import VisitorStats from "./connections/visitors";
import QuickBooks from "./connections/quickbooks";
const names = {
  cards: ["Card payments", I.CreditCard],
  texts: ["Texts", I.MessageSquare],
  domain: ["Your store's address", I.Globe],
  email: ["The address your emails come from", I.Mail],
  quickbooks: ["QuickBooks", I.BookOpen],
  visitors: ["Visitor stats", I.ChartNoAxesColumn],
};
const views = {
  cards: CardPayments,
  texts: Texts,
  domain: Domain,
  email: EmailDomain,
  quickbooks: QuickBooks,
  visitors: VisitorStats,
};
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
  if (!r.ok)
    throw Object.assign(
      Error(result.error || "Something went wrong. Try again."),
      // `open`: money is still open where it is refused for that.
      { status: r.status, open: result.open },
    );
  if (!body && result.space !== space)
    throw Error("You switched to another business. Refresh the page.");
  return result;
}
function Card(props) {
  const { id, v, wanted, came, change, refresh, d, money, tell, go, load } =
      props,
    [title, Icon] = names[id],
    [text, tone] = v.test
      ? ["Test mode", "warn"]
      : states[v.state] || states.off,
    View = views[id],
    [busy, wait] = useState(),
    [error, fail] = useState(""),
    // Only at first: a card must not close when what the owner does in it works.
    [open] = useState(
      wanted ||
        v.state === "problem" ||
        // The one thing that a new store needs most.
        (id === "cards" && v.state === "off"),
    ),
    box = useRef(),
    used = useRef(false),
    trouble = useRef();
  // The button that was pressed may be far below what went wrong, on a phone above all.
  useEffect(() => {
    if (error) trouble.current.scrollIntoView({ block: "center" });
  }, [error]);
  useEffect(() => {
    if (wanted) box.current.scrollIntoView({ block: "start" });
  }, []);
  // Whoever works with the keyboard stays in this card when the button they pressed goes away.
  useEffect(() => {
    if (
      busy === false &&
      used.current &&
      document.activeElement === document.body
    )
      box.current.querySelector("summary")?.focus({ preventScroll: true });
  }, [busy]);
  async function act(op, more, say = fail) {
    wait(true);
    fail("");
    try {
      const r = await ask(d.workspace.space, { card: id, op, ...more });
      if ("card" in r) change(r.card);
      if (r.message) tell(r.message);
      return r;
    } catch (e) {
      // Something changed in another window: show it as it is now.
      if (e.status === 409)
        await ask(d.workspace.space).then(
          (r) => r.cards[id] && change(r.cards[id]),
          () => {},
        );
      say(e.message, e);
    } finally {
      wait(false);
    }
  }
  return (
    <article
      className="connection boxes"
      ref={box}
      onClickCapture={() => (used.current = true)}
    >
      <div className="row between">
        <span className="iconBox" aria-hidden="true">
          <Icon />
        </span>
        <div className="grow">
          <h2>{title}</h2>
          {v.line && <p>{v.line}</p>}
        </div>
        {v.state === "locked" ? (
          <a className="pill violet" href="/console">
            {text}
          </a>
        ) : (
          <Pill kind={tone || "quiet"}>{text}</Pill>
        )}
      </div>
      {error && (
        <p role="alert" ref={trouble}>
          {error}
        </p>
      )}
      {View && v.state !== "locked" && (
        <details open={open}>
          <summary>{v.state === "off" ? "Set up" : "Details"}</summary>
          <View
            {...{ v, act, busy, error, d, money, tell, go }}
            {...{ change, refresh, came, load }}
          />
        </details>
      )}
    </article>
  );
}
export default function Connections({ d, money, tell, go, load: again }) {
  const [cards, set] = useState(null),
    [error, fail] = useState(""),
    // Counts what changed here, so that an answer from before a change is not shown after it.
    turn = useRef(0),
    // Another website sends the owner back to the card they came from.
    // QuickBooks sends them with a word for how it went.
    [{ wanted, came }] = useState(() => {
      const from = new URLSearchParams(location.search),
        came = from.get("quickbooks");
      return { wanted: came ? "quickbooks" : from.get("connected"), came };
    });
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
    if (!wanted) return;
    for (const k of ["connected", "quickbooks"]) url.searchParams.delete(k);
    history.replaceState(null, "", url);
  }, []);
  const refresh = () => {
    const now = turn.current;
    if (!document.hidden)
      ask(d.workspace.space).then(
        (r) => now === turn.current && set(r.cards),
        () => {},
      );
  };
  // What a card waits for happens elsewhere, so the page looks again by itself.
  const waiting =
    cards && Object.values(cards).some((v) => v.state === "waiting");
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [waiting]);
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
          {...{ id, d, money, tell, go, refresh }}
          load={again}
          v={cards[id]}
          wanted={wanted === id}
          came={id === "quickbooks" ? came : wanted === id}
          change={(card) => {
            turn.current++;
            set((all) => ({ ...all, [id]: card }));
          }}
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
