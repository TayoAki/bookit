// How a store collects email addresses: a card that comes up once people have looked around
// a little, and a form at the foot of the page. What each one says comes from the Emails
// page. The card sits in a corner (at the bottom on a phone) and never blocks the store.
import { useEffect, useState } from "react";
import * as I from "lucide-react";
const MONTH = 30 * 86400000;

export function SignupForm({ v, slug, source, demo, joined }) {
  const [message, say] = useState(""),
    [bad, fail] = useState(""),
    [busy, wait] = useState(false);
  if (message)
    return (
      <p role="status" className="signupDone">
        <I.Check /> <span>{message}</span>
      </p>
    );
  return (
    <form
      className="signup"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        if (demo) return;
        wait(true);
        fail("");
        try {
          const r = await fetch("/list", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ op: "signup", slug, source, ...f }),
          });
          const result = await r.json().catch(() => ({}));
          if (!r.ok) throw Error(result.error);
          say(result.message);
          joined?.();
        } catch (e) {
          fail(e.message || "Could not reach the store. Try again.");
        }
        wait(false);
      }}
    >
      <div>
        <h2>{v.offer ? "Get " + v.offer : v.title}</h2>
        <p>
          {v.offer && v.title.replace(/[^.!?]$/, "$&.") + " "}
          {v.text}
        </p>
      </div>
      <label>
        Email
        <input
          type="email"
          name="email"
          required
          maxLength={150}
          autoComplete="email"
          placeholder="you@example.com"
        />
      </label>
      {/* Hidden from people. A robot that fills in every field gives itself away. */}
      <input
        className="offscreen"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />
      <button className="primary" disabled={busy}>
        {busy ? "One moment…" : v.button}
      </button>
      {bad && <p role="alert">{bad}</p>}
      <small>{v.consent}</small>
    </form>
  );
}

// `busy` is while something else has the visitor's attention: the cart, or a booking they
// just made. A visitor who closed the card or signed up is left alone afterwards.
export function SignupPopup({ v, slug, busy }) {
  const [open, show] = useState(false),
    [ready, due] = useState(false),
    key = "relay-signup-" + slug;
  useEffect(() => {
    if (quietUntil(key) > Date.now()) return;
    const timer = setTimeout(() => due(true), v.delay * 1000);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (ready && !busy) show(true);
  }, [ready, busy]);
  const shut = () => {
    quiet(key, MONTH);
    show(false);
    due(false);
  };
  if (!open || busy) return null;
  return (
    <section
      className="signupCard"
      aria-label="Join our email list"
      onKeyDown={(e) => e.key === "Escape" && shut()}
    >
      <button className="signupClose" aria-label="Close" onClick={shut}>
        <I.X />
      </button>
      <SignupForm
        {...{ v, slug }}
        source="Sign-up popup"
        joined={() => quiet(key, 120 * MONTH)}
      />
    </section>
  );
}
// Until when to leave this visitor alone. Storage can be off, or shut to a store shown
// inside another site; then the card comes up on each visit.
const quietUntil = (key) => {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};
const quiet = (key, time) => {
  try {
    localStorage.setItem(
      key,
      String(Math.max(quietUntil(key), Date.now() + time)),
    );
  } catch {}
};
