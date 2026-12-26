import { useState, useEffect } from "react";
import { Check, ChevronRight } from "lucide-react";
import { reach } from "./ask";
import { fullTime } from "./lib";
import Modal from "./Modal";
import { Onward, Pill } from "./parts";
import { post } from "./same";
import { saveFile } from "./save";
import { endpoint } from "./here";
import { useWords } from "./useWords";
async function request(data, path = "/team") {
  const { r, result } = await reach(
    path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  if (!r.ok) throw Error(result.error);
  return result;
}
// Something about an order that is done elsewhere: Stripe or a signature. Whatever others
// saved meanwhile, it goes through while the order is as the page shows it.
export async function about(path, b, d) {
  const { res, data } = await post(
    path,
    { ...b, space: d.workspace.space },
    d,
    async () => {
      const r = await fetch(endpoint(), { cache: "no-store" });
      return r.ok && r.json();
    },
  ).catch(() => {
    // It may have been done all the same: only its answer got lost.
    throw Error(
      "Connection interrupted. Refresh to check whether your change was saved.",
    );
  });
  if (res.ok) return data;
  throw Object.assign(
    Error(
      data.changed
        ? "Somebody else changed this order meanwhile. Load the page again to see how it is now."
        : data.error,
    ),
    { status: res.status },
  );
}
const business = (
  <>
    <label>
      Business name
      <input name="name" required />
    </label>
    <label>
      Store address
      <input
        name="slug"
        autoCapitalize="none"
        required
        pattern="[a-z0-9][a-z0-9\-]{2,39}"
        placeholder="northlight-rentals"
        title="3 to 40 lowercase letters, digits and hyphens"
        aria-describedby="slugHint"
      />
      <small id="slugHint">
        The end of the link to your store. 3 to 40 lowercase letters, digits and
        hyphens, no spaces.
      </small>
    </label>
  </>
);
// With `done` it stands in front of what somebody was doing when their sign-in ended.
export function SignIn({ email, done }) {
  const [key] = useState(() =>
    new URLSearchParams(location.hash.slice(1)).get("key"),
  );
  const [mode, set] = useState(key ? "accept" : "login"),
    [message, msg] = useState(""),
    [fault, fail] = useState(""),
    [busy, wait] = useState(false);
  const names = {
    login: "Sign in",
    signup: "Create business",
    reset: "Reset password",
    accept: "Continue",
  };
  return (
    <form
      key={mode}
      className="boxes"
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        msg("");
        fail("");
        try {
          const r = await request({
            ...Object.fromEntries(new FormData(e.currentTarget)),
            op: mode,
            key: mode === "accept" ? key : undefined,
          });
          if (r.message) msg(r.message);
          else if (done) await done();
          else if (r.onboard) location.replace("/console#Setup");
          // The page they came for, such as #Orders.
          else if (location.hash && !key) location.reload();
          else location.replace("/");
        } catch (err) {
          fail(err.message);
        } finally {
          wait(false);
        }
      }}
    >
      {!done && (
        <h1>{mode === "accept" ? "Access your workspace" : names[mode]}</h1>
      )}
      {mode === "signup" && business}
      {mode !== "accept" && (
        <label>
          Work email
          <input type="email" name="email" defaultValue={email} required />
        </label>
      )}
      {mode === "accept" && (
        <p>
          Choose a password for a new account or reset. Existing team members
          joining another business should enter their current password.
        </p>
      )}
      {["accept", "login"].includes(mode) && (
        <label>
          Password
          <input
            type="password"
            name="password"
            data-focus={done && ""}
            required
            minLength={12}
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
          />
        </label>
      )}
      {["login", "accept"].includes(mode) && (
        <label>
          Authenticator or recovery code (if enabled)
          <input
            name="code"
            autoCapitalize="none"
            autoComplete="one-time-code"
          />
        </label>
      )}
      {message && (
        <p role="status" className="payNote">
          {message}
        </p>
      )}
      {fault && <p role="alert">{fault}</p>}
      <button className="primary" disabled={busy}>
        {names[mode]}
      </button>
      {!done && (
        <div className="entryMore">
          {["login", "signup", "reset"]
            .filter((k) => k !== mode)
            .map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  if (key)
                    history.replaceState(
                      null,
                      "",
                      location.pathname + location.search,
                    );
                  set(k);
                  msg("");
                  fail("");
                }}
              >
                {names[k]}
              </button>
            ))}
          {mode !== "signup" && (
            <a href="/recover">Lost your authenticator and recovery codes?</a>
          )}
        </div>
      )}
    </form>
  );
}
// Somebody with several businesses opened another one in another tab, and a browser is signed in
// to one at a time. `other` is that one, {name, email}, and `stay` goes back to this one, with
// what is open on the page and typed in it.
export function Elsewhere({ d, other, stay }) {
  const [busy, wait] = useState(false),
    { name } = d.settings,
    // Somebody else signed in there: this one is not theirs to go back to.
    mine = other.email === d.workspace.email,
    leave = () => location.replace("/"),
    back = async () => {
      wait(true);
      await stay().catch(leave);
    };
  return (
    <Modal title="You are in another business now" close={mine ? back : leave}>
      <p>
        This page shows {name}, and you opened {other.name} in another tab since
        then. Relay works for one business at a time.
        {mine && ` Going on with ${name} keeps this page as you left it.`}
      </p>
      <div className="row actions">
        {mine && (
          <button className="primary" disabled={busy} onClick={back}>
            Go on with {name}
          </button>
        )}
        <button disabled={busy} onClick={leave}>
          Open {other.name}
        </button>
      </div>
    </Modal>
  );
}
const roles = ["Manager", "Clerk", "Crew", "Viewer"].map((r) => (
  <option key={r}>{r}</option>
));
// Which jobs a Crew sign-in sees: every crew's, or one crew's only.
const onlyFor = (crews, id) =>
  crews.some((c) => c.id === id)
    ? "Only " + crews.find((c) => c.id === id).name
    : "A crew that was removed";
const CrewTie = ({ label, name, crews, value, change }) => (
  <select
    aria-label={label}
    name={name}
    {...(change
      ? { value, onChange: (e) => change(e.target.value) }
      : { defaultValue: "" })}
  >
    <option value="">All jobs</option>
    {crews.map((c) => (
      <option key={c.id} value={c.id}>
        Only {c.name}
      </option>
    ))}
    {value && !crews.some((c) => c.id === value) && (
      <option value={value} disabled>
        {onlyFor(crews, value)}
      </option>
    )}
  </select>
);
export function Workspace({ d, go }) {
  const our = useWords();
  const [w, set] = useState(),
    [message, msg] = useState(""),
    [fault, fail] = useState(""),
    [asked, ask] = useState("Viewer"),
    [busy, wait] = useState(false);
  async function act(op, f = {}) {
    wait(true);
    try {
      const data = await request(
        op ? { ...f, op, space: f.space || w?.space } : null,
      );
      if (op === "export") {
        const text = JSON.stringify(data, null, 2);
        saveFile(data.business + ".json", text, "application/json");
        return;
      }
      if (["switch", "create", "logout"].includes(op)) {
        location.assign(data.onboard ? "/console#Setup" : "/");
        return;
      }
      if (data.space !== d.workspace.space) {
        location.reload();
        return;
      }
      set(data);
      msg(op ? "Saved" : "");
      fail("");
    } catch (err) {
      msg("");
      fail(err.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    act();
  }, []);
  const submit = (op) => (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    act(op, { ...f, hours: Number(f.hours) });
  };
  return (
    <div className="teamBox boxes">
      {message && <p role="status">{message}</p>}
      {fault && (
        <div role="alert">
          {fault}{" "}
          {!w && (
            <button type="button" disabled={busy} onClick={() => act()}>
              Try again
            </button>
          )}
        </div>
      )}
      {!w && !fault && <p role="status">Loading…</p>}
      {w && (
        <>
          <p>
            {w.email} · {w.kind}
          </p>
          <label>
            Current business
            <select
              value={w.space}
              onChange={(e) => act("switch", { space: e.target.value })}
            >
              {w.spaces.map((v) => (
                <option key={v.space} value={v.space}>
                  {/* Two of the same name are told apart by their address. */}
                  {v.name &&
                  w.spaces.filter((x) => x.name === v.name).length < 2
                    ? v.name
                    : [v.name, v.slug].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </label>
          <Onward
            href={"/?store=" + w.slug + "&preview"}
            target="_blank"
            rel="noreferrer"
          >
            Preview your store
          </Onward>
          <details>
            <summary>Add a business</summary>
            <form onSubmit={submit("create")}>
              {business}
              <button disabled={busy}>Create workspace</button>
            </form>
          </details>
          {w.team && (
            <>
              <Cards d={d} />
              <Agreements d={d} />
              <Onward href="/console">Business setup and billing</Onward>
              <h3>Launch checklist</h3>
              <div className="setGroup">
                {[
                  [
                    d.products.some((p) => p.visible),
                    "Add a visible product",
                    "Inventory",
                  ],
                  [d.settings.terms, "Set terms and taxes", "Settings"],
                  [
                    d.settings.opens && d.settings.closes,
                    "Set opening hours",
                    "Hours",
                  ],
                  [
                    !d.workspace.privateStore && d.settings.open,
                    "Review launch readiness",
                    "Launch",
                  ],
                ].map(([done, n, t], i) => (
                  <button
                    key={n}
                    className="setGo"
                    onClick={() =>
                      ["Launch", "Hours"].includes(t)
                        ? location.assign("/console#" + t)
                        : go(t)
                    }
                  >
                    <span
                      className={"stepNo" + (done ? " done" : "")}
                      aria-hidden="true"
                    >
                      {done ? <Check /> : i + 1}
                    </span>
                    <b>{n}</b>
                    {done && <span className="offscreen">, done</span>}
                    <ChevronRight aria-hidden="true" />
                  </button>
                ))}
              </div>
              <h3>Preferences</h3>
              <form onSubmit={submit("prefs")}>
                <div className="two">
                  <label>
                    Business time zone
                    <select
                      name="zone"
                      defaultValue={w.prefs.zone || "America/New_York"}
                    >
                      {Intl.supportedValuesOf("timeZone").map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Unpaid request hold (hours)
                    <input
                      type="number"
                      inputMode="numeric"
                      name="hours"
                      defaultValue={w.prefs.hours || 24}
                      min="1"
                      max="720"
                      required
                    />
                  </label>
                </div>
                <button disabled={busy}>Save preferences</button>
              </form>
              <h3>Staff</h3>
              <p>
                Managers run operations. Clerks manage {our.bookings} and{" "}
                {our.people}. Crew see the jobs, what to bring and what is still
                owed at the door, but no prices, revenue, reports or{" "}
                {our.person} list. Viewers have read access to business records.
                {w.crews.length > 0 &&
                  " Choose a crew for someone to show them only that crew’s jobs."}
              </p>
              <div className="setGroup">
                {w.team.map((t) => (
                  <article key={t.who}>
                    <b>{t.email}</b>
                    {t.kind === "Owner" ? (
                      <span className="pill violet">Owner</span>
                    ) : (
                      <div className="row teamRow">
                        <select
                          aria-label={"Role for " + t.email}
                          value={t.kind}
                          onChange={(e) =>
                            confirm(
                              `Make ${t.email} ${e.target.value} instead of ${t.kind}? They are signed out and have to sign in again.`,
                            ) &&
                            act("role", { who: t.who, role: e.target.value })
                          }
                        >
                          {roles}
                        </select>
                        {t.kind === "Crew" &&
                          (w.crews.length > 0 || t.crew) && (
                            <CrewTie
                              label={"Jobs for " + t.email}
                              crews={w.crews}
                              value={t.crew || ""}
                              change={(crew) =>
                                act("role", { who: t.who, role: "Crew", crew })
                              }
                            />
                          )}
                        <button
                          onClick={() =>
                            confirm(
                              `Remove ${t.email} from your staff? They are signed out at once. To come back they need a new invitation.`,
                            ) && act("remove", { who: t.who, role: t.kind })
                          }
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </article>
                ))}
                {w.pending.map((t) => (
                  <article key={t.email}>
                    {t.email} · {t.role}
                    {t.crew && " · " + onlyFor(w.crews, t.crew)}
                    <p>
                      Invited. The link works until{" "}
                      {new Date(t.expires).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })}
                      .
                    </p>
                    <button
                      onClick={() =>
                        confirm(
                          `Cancel the invitation of ${t.email}? The link they got stops working.`,
                        ) && act("cancel", { email: t.email })
                      }
                    >
                      Cancel invite
                    </button>
                  </article>
                ))}
              </div>
              <form onSubmit={submit("invite")}>
                <div className="two">
                  <label>
                    Invite by email
                    <input name="email" type="email" required />
                  </label>
                  <label>
                    Role
                    <select
                      name="role"
                      value={asked}
                      onChange={(e) => ask(e.target.value)}
                    >
                      {roles}
                    </select>
                  </label>
                </div>
                {asked === "Crew" && w.crews.length > 0 && (
                  <label>
                    Jobs they see
                    <CrewTie name="crew" crews={w.crews} />
                  </label>
                )}
                <button disabled={busy}>Invite staff</button>
              </form>
              <details>
                <summary>Email delivery</summary>
                <ul className="setList">
                  {w.jobs.map((j, i) => (
                    <li key={i}>
                      <b>{j.subject}</b>
                      {j.sent ? (
                        <Pill kind="good">Sent</Pill>
                      ) : j.tries >= 6 ? (
                        <Pill kind="bad">Failed</Pill>
                      ) : (
                        <Pill>Queued</Pill>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
              <details>
                <summary>Activity log</summary>
                <button onClick={() => act("export")}>
                  Export workspace records
                </button>
                <ul className="setList">
                  {w.activity.map((a, i) => (
                    <li key={i}>
                      <span>
                        <b>{a.action}</b>
                        <small>
                          {a.actor} · {fullTime(a.at)}
                        </small>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
          <button onClick={() => act("logout")}>Sign out</button>
        </>
      )}
    </div>
  );
}
// The owner's Stripe account: connecting it, and whether it can take payments. What is done
// with the card of an order is on that order (OrderStripe.jsx).
export function Cards({ d }) {
  const [message, msg] = useState(""),
    [busy, wait] = useState(false),
    { kind, connected } = d.workspace;
  if (kind !== "Owner") return null;
  const label = connected
    ? "Refresh Stripe status"
    : "Connect or refresh Stripe";
  return (
    <details>
      <summary>Stripe payments</summary>
      {message && <p role="alert">{message}</p>}
      <p>
        {connected
          ? "Stripe connected. Charges and payouts are enabled."
          : "Stripe is not connected."}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (!confirm(label + "?")) return;
          wait(true);
          try {
            const result = await about("/pay", { op: "connect" }, d);
            if (result.url) return location.assign(result.url);
            if (result.message) alert(result.message);
            location.reload();
          } catch (e) {
            msg(e.message);
          } finally {
            wait(false);
          }
        }}
      >
        {label}
      </button>
    </details>
  );
}
// Owner switch: ask guests to sign the rental agreement right after they book.
export function Agreements({ d }) {
  const our = useWords(),
    [busy, wait] = useState(false);
  if (!d.workspace.signing || d.workspace.kind !== "Owner") return null;
  return (
    <details>
      <summary>{our.Booking} agreements</summary>
      <label>
        <input
          type="checkbox"
          disabled={busy}
          defaultChecked={d.workspace.agreements}
          onChange={async (e) => {
            wait(true);
            try {
              await request(
                {
                  op: "switch",
                  space: d.workspace.space,
                  enabled: e.target.checked,
                },
                "/agreement",
              );
            } catch (err) {
              alert(err.message);
              e.target.checked = !e.target.checked;
            } finally {
              wait(false);
            }
          }}
        />{" "}
        Ask {our.people} to sign the {our.booking} agreement after they book
      </label>
      <p>
        The agreement lists the booking, then your contracts (Settings →
        Contracts) or, without one, your {our.booking} terms. {our.People} sign
        it in your store; you can also send it by email from any order.
      </p>
    </details>
  );
}
