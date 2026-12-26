// How somebody gets into Relay: signing in, starting a business, a new password, and what the
// links in Relay's emails lead to. One simple form, and on a computer beside it what Relay is for.
import { useEffect, useRef, useState } from "react";
import { MailCheck } from "lucide-react";
import { Logo } from "./parts";
import { slugFor } from "./slug";
import { request } from "./Workspace";
const LOST = <a href="/recover">Lost your authenticator and recovery codes?</a>;
// Sends what a form has. Returns what the form shows of it. `code` is there once Relay asks for
// the code of an authenticator, which most people do not have.
function useEntry(done) {
  const [busy, wait] = useState(false),
    [fault, fail] = useState(""),
    [code, ask] = useState(false);
  const send = (more) => async (e) => {
    e.preventDefault();
    const typed = Object.fromEntries(new FormData(e.currentTarget));
    wait(true);
    fail("");
    try {
      await done(await request({ ...typed, ...more }), typed);
    } catch (err) {
      // Asked for the first time it is the next step, and nothing that went wrong.
      if (!err.told?.code || code) fail(err.message);
      if (err.told?.code) ask(true);
      return err.told;
    } finally {
      wait(false);
    }
  };
  return { ...{ busy, fault, fail, code, ask, send } };
}
// The code of an authenticator. It takes the keyboard when it appears.
function Code({ label = "Code from your authenticator app" }) {
  const field = useRef();
  useEffect(() => field.current.focus(), []);
  return (
    <label>
      {label}
      <input
        ref={field}
        name="code"
        autoCapitalize="none"
        autoComplete="one-time-code"
        required
      />
      <small>Or one of your recovery codes.</small>
    </label>
  );
}
// In front of what somebody was doing when their sign-in ended. `done` goes on with that.
export function SignIn({ email, done }) {
  const { busy, fault, code, send } = useEntry(done);
  return (
    <form className="boxes" onSubmit={send({ op: "login" })}>
      <label>
        Email address
        <input type="email" name="email" defaultValue={email} required />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          data-focus=""
          required
          minLength={12}
          autoComplete="current-password"
        />
      </label>
      {code && <Code />}
      {fault && <p role="alert">{fault}</p>}
      <button className="primary" disabled={busy}>
        Sign in
      </button>
    </form>
  );
}
function Password({ label = "Password", fresh, beside }) {
  const [seen, show] = useState(false);
  return (
    <div className="entryField">
      <div className="entryLabel">
        <label htmlFor="entryPassword">{label}</label>
        {beside}
      </div>
      <div className="entrySecret">
        <input
          id="entryPassword"
          type={seen ? "text" : "password"}
          name="password"
          required
          minLength={12}
          maxLength={128}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete={fresh ? "new-password" : "current-password"}
          aria-describedby={fresh ? "entryRule" : undefined}
        />
        <button type="button" onClick={() => show(!seen)}>
          {seen ? "Hide" : "Show"}
          <span className="offscreen"> what you type</span>
        </button>
      </div>
      {fresh && <small id="entryRule">At least 12 characters.</small>}
    </div>
  );
}
const Email = ({ value }) => (
  <label>
    Email address
    <input
      type="email"
      name="email"
      defaultValue={value}
      placeholder="you@company.com"
      autoComplete="username"
      required
    />
  </label>
);
// The name of the business, and the address of its store, which follows from it.
function Company({ value, address, pick }) {
  const [name, call] = useState(value || "");
  return (
    <>
      <label>
        Company name
        <input
          name="name"
          value={name}
          onChange={(e) => call(e.target.value)}
          placeholder="Your rental company"
          autoComplete="organization"
          maxLength={150}
          required
        />
      </label>
      {address != null ? (
        <label>
          Store address
          <input
            name="slug"
            defaultValue={address}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            pattern="[a-z0-9][a-z0-9\-]{2,39}"
            title="3 to 40 lowercase letters, digits and hyphens"
            aria-describedby="slugHint"
          />
          <small id="slugHint">
            The end of the link to your store. 3 to 40 lowercase letters, digits
            and hyphens.
          </small>
        </label>
      ) : (
        name.trim() && (
          <p className="entrySlug">
            <span>
              The link to your store will end in <b>{slugFor(name)}</b>.
            </span>{" "}
            <button
              type="button"
              className="quiet"
              onClick={() => pick(slugFor(name))}
            >
              Change
            </button>
          </p>
        )
      )}
    </>
  );
}
// What an email with a link was for. `v` is what the server says of it.
const linkSays = (v) =>
  v.purpose === "reset"
    ? {
        title: "Choose a new password",
        text: `For ${v.email}. You are signed out everywhere else then.`,
        label: "New password",
        go: "Save and sign in",
      }
    : v.purpose === "invite"
      ? {
          title: `Join ${v.name || "the team"}`,
          text: v.known
            ? `Your role: ${v.role}. Sign in with the Relay password of ${v.email}.`
            : `Your role: ${v.role}. Choose a password for ${v.email}.`,
          go: "Join",
        }
      : {
          title: v.ready ? "Welcome to Relay" : `Open ${v.name}`,
          text: v.ready
            ? `Open ${v.name} as ${v.email}.`
            : v.known
              ? `Sign in with the Relay password of ${v.email}.`
              : v.chosen
                ? `You started in another browser. To keep your account safe, choose your password for ${v.email} here once more.`
                : `Choose a password for ${v.email}.`,
          go: "Open my business",
        };
// The things to rent that stand beside the form, each with a photo in public/rent.
const RENTS = [
  ["bounce-house", "Bounce houses"],
  ["tent", "Tents"],
  ["balloon-arch", "Balloon decor"],
  ["table-round", "Tables"],
  ["water-slide", "Water slides"],
  ["chairs-gold", "Chairs"],
  ["popcorn", "Concessions"],
  ["giant-games", "Giant games"],
  ["linens", "Linens"],
  ["photo-booth", "Photo booths"],
  ["string-lights", "Lights"],
  ["speaker", "Speakers"],
];
const Rents = () => (
  <section className="entryRents" aria-labelledby="entryRents">
    <h2 id="entryRents">Made for party and event rentals</h2>
    <p>Online booking, payments, deposits and deliveries in one place.</p>
    <ul>
      {RENTS.map(([file, name]) => (
        <li key={file}>
          <img
            src={`/rent/${file}.webp`}
            alt=""
            width="440"
            height="300"
            loading="lazy"
          />
          <span>{name}</span>
        </li>
      ))}
    </ul>
  </section>
);
// Which form the address names. Going back in the browser goes back between them.
const modeIn = (alone) =>
  location.hash.startsWith("#key=")
    ? "link"
    : location.hash === "#signup" && !alone
      ? "signup"
      : location.hash === "#reset"
        ? "reset"
        : "login";
// The page for whoever is not signed in. `signups` is false where Relay cannot confirm a new
// account by email. `ended`: they were signed in until now. `alone` stands in front of a store
// that only its staff may see: it says nothing of Relay, on an address of the store's own (`own`)
// not even the name.
export function Entry({ signups, ended, alone, own, children }) {
  const [mode, set] = useState(() => modeIn(alone)),
    [sent, tell] = useState(""),
    // What they typed, for when they come back from "Check your email".
    [was, keep] = useState({}),
    [address, pick] = useState(null),
    [link, read] = useState(null),
    [tries, again] = useState(0),
    head = useRef();
  const key = () => new URLSearchParams(location.hash.slice(1)).get("key"),
    // It ends with another page. The button stays off until that is there: a link works once.
    enter = (r) => {
      if (r.onboard) location.replace("/console#Setup");
      // The page they came for, such as #Orders.
      else if (location.hash && mode === "login") location.reload();
      else location.replace("/");
      return new Promise(() => {});
    },
    { busy, fault, fail, code, ask, send } = useEntry(
      (r, { email, name, slug }) => {
        if (!r.message) return enter(r);
        keep({ email, name });
        if (slug) pick(slug);
        tell(r.message);
      },
    );
  const go = (to) => (e) => {
    e?.preventDefault();
    history.pushState(
      null,
      "",
      location.pathname + location.search + (to === "login" ? "" : "#" + to),
    );
    turn();
  };
  function turn() {
    // Another link in the same tab.
    if (modeIn(alone) === "link") return location.reload();
    set(modeIn(alone));
    tell("");
    fail("");
    ask(false);
  }
  // The heading of what stands there now is read out, but not when the page opens.
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) head.current?.focus();
    shown.current = true;
  }, [mode, !!sent, link?.dead]);
  useEffect(() => {
    addEventListener("popstate", turn);
    return () => removeEventListener("popstate", turn);
  }, []);
  useEffect(() => {
    if (mode !== "link") return;
    let here = true;
    read(null);
    fail("");
    request({ op: "link", key: key() })
      .catch((e) => (e.told?.dead ? e.told : { lost: e.message }))
      .then((v) => here && read(v));
    return () => {
      here = false;
    };
  }, [mode, tries]);
  const submit = (op) => async (e) => {
    const no = await send({
      op,
      ...(op === "accept" && { key: key() }),
    })(e);
    if (no?.dead) read(no);
  };
  const says = link && !link.dead && !link.lost && linkSays(link),
    title = (text) => (
      <h1 ref={head} tabIndex={-1}>
        {text}
      </h1>
    ),
    // What went wrong, and the button.
    end = (label, off) => (
      <>
        {fault && <p role="alert">{fault}</p>}
        <button className="primary" disabled={busy || off}>
          {label}
        </button>
      </>
    ),
    to = (where, text, look) => (
      <a
        href={where === "login" ? "/" : "#" + where}
        className={look}
        onClick={go(where)}
      >
        {text}
      </a>
    );
  return (
    <main className={"entry split" + (alone ? " alone" : "")}>
      <div className="entryMain">
        <header>
          {!own && <Logo />}
          {!alone &&
            (mode === "login"
              ? to("signup", "Start free trial")
              : to("login", "Sign in"))}
        </header>
        <div className="entryForm">
          {sent ? (
            <div className="entrySent" key="sent">
              <MailCheck aria-hidden="true" />
              {title("Check your email")}
              <p>{sent}</p>
              <button type="button" onClick={() => tell("")}>
                Change the email or send it again
              </button>
            </div>
          ) : mode === "login" ? (
            <form key="login" onSubmit={submit("login")}>
              {title("Sign in")}
              {ended && (
                <p role="status">You have been signed out. Sign in to go on.</p>
              )}
              <Email />
              <Password beside={to("reset", "Forgot password?")} />
              {code && <Code />}
              {end("Sign in")}
              {code && LOST}
            </form>
          ) : mode === "signup" ? (
            <form key="signup" onSubmit={submit("signup")}>
              {title("Start your free 30-day trial")}
              <p className="entryPill">No credit card required</p>
              {signups === false && (
                <p role="note" className="entryNote">
                  New accounts are not open here yet, because this site cannot
                  send emails so far.
                </p>
              )}
              <Email value={was.email} />
              <Password fresh />
              <hr />
              <Company value={was.name} {...{ address, pick }} />
              {end("Start free trial", signups === false)}
            </form>
          ) : mode === "reset" ? (
            <form key="reset" onSubmit={submit("reset")}>
              {title("Reset your password")}
              <p>We send you a link to choose a new one.</p>
              <Email value={was.email} />
              {end("Send me the link")}
            </form>
          ) : link?.dead ? (
            <div key="dead" className="entrySent">
              {title("This link does not work any more")}
              <p>
                It was used already, or it is too old. Sign in, or ask for a new
                one.
              </p>
              <a className="button primary" href="/" onClick={go("login")}>
                Sign in
              </a>
              {to("reset", "Reset your password")}
            </div>
          ) : link?.lost ? (
            <div key="lost" className="entrySent">
              <p role="alert">{link.lost}</p>
              <button type="button" onClick={() => again(tries + 1)}>
                Try again
              </button>
            </div>
          ) : !says ? (
            <p role="status">Opening your link…</p>
          ) : (
            <form key="link" onSubmit={submit("accept")}>
              {title(says.title)}
              <p>{says.text}</p>
              {/* So that the browser keeps the password with the right name. */}
              <input
                type="email"
                value={link.email}
                autoComplete="username"
                readOnly
                hidden
              />
              {!link.ready && (
                <Password
                  label={says.label}
                  fresh={!link.known || link.purpose === "reset"}
                />
              )}
              {code && <Code />}
              {end(says.go)}
              {code && LOST}
            </form>
          )}
          {children}
        </div>
      </div>
      {!alone && <Rents />}
    </main>
  );
}
