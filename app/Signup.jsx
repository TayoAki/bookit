// How a store collects email addresses: a card that comes up once people have looked around
// a little, and a form at the foot of the page. What each one says comes from the Emails
// page. The card sits in a corner and never blocks the store. On a phone it would cover half
// of it, so there a slim bar at the bottom opens the form for those who want it.
import { useEffect, useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import "./account.css";
const MONTH = 30 * 86400000,
  PHONE = "(max-width: 720px)";
const promise = (v) => (v.offer ? "Get " + v.offer : v.title);

// `titled` says that what it stands in has its heading.
export function SignupForm({ v, slug, source, demo, joined, titled }) {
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
      className="signup boxes"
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
        {!titled && <h2>{promise(v)}</h2>}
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
// The bar is out of the way too while something is in the cart, a dialog is open or somebody
// types, which only the page knows: account.css hides it then (.signupBar).
export function SignupPopup({ v, slug, busy }) {
  const [open, show] = useState(""), // "card", or on a phone "bar" and from there "form"
    [ready, due] = useState(false),
    [below, pass] = useState(false), // whether the form at the foot of the page is in view
    key = "relay-signup-" + slug;
  useEffect(() => {
    if (quietUntil(key) > Date.now()) return;
    const timer = setTimeout(() => due(true), v.delay * 1000);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!ready || busy || open) return;
    const look = () => {
      const rest = document.documentElement.scrollHeight - innerHeight - 1;
      if (!matchMedia(PHONE).matches) show("card");
      // The first screen of a phone belongs to the store alone. A store with few items may not
      // have a second one: there it is the end of the page, or the time alone where nothing
      // is below.
      else if (
        rest <= 0 ||
        (scrollY > 0 && scrollY >= Math.min(innerHeight, rest))
      )
        show("bar");
    };
    look();
    for (const k of ["scroll", "resize"]) window.addEventListener(k, look);
    return () => {
      for (const k of ["scroll", "resize"]) window.removeEventListener(k, look);
    };
  }, [ready, busy, open]);
  // The bar offers what that form has, and would cover it.
  useEffect(() => {
    const foot = open === "bar" && document.querySelector(".signupFoot");
    if (!foot) return;
    const see = new IntersectionObserver(([v]) => pass(v.isIntersecting));
    see.observe(foot);
    return () => {
      see.disconnect();
      pass(false);
    };
  }, [open]);
  const shut = () => {
    quiet(key, MONTH);
    show("");
    due(false);
  };
  if (!open || busy) return null;
  const form = (
    <SignupForm
      {...{ v, slug }}
      source="Sign-up popup"
      joined={() => quiet(key, 120 * MONTH)}
      titled={open === "form"}
    />
  );
  if (open === "form")
    return (
      <Modal title={promise(v)} close={shut}>
        {form}
      </Modal>
    );
  if (open === "bar")
    return below ? null : (
      <section className="signupBar" aria-label="Join our email list">
        <b>{promise(v)}</b>
        <button className="primary" onClick={() => show("form")}>
          {v.button}
        </button>
        <button aria-label="Close" onClick={shut}>
          <I.X />
        </button>
      </section>
    );
  return (
    <section
      className="signupCard"
      aria-label="Join our email list"
      onKeyDown={(e) => e.key === "Escape" && shut()}
    >
      <button className="signupClose" aria-label="Close" onClick={shut}>
        <I.X />
      </button>
      {form}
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
