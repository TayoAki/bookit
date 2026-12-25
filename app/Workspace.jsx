import { useState, useEffect } from "react";
import { Check, ChevronRight } from "lucide-react";
import {
  awaited,
  cover,
  HOLD_DAYS,
  firstDue,
  holdMayLapse,
  keptFor,
  missingCharge,
  missingDue,
  fullDay,
  fullTime,
} from "./lib";
import { isOver, StillOwed } from "./OrderLife";
import { cash } from "./areas";
import { failedRefunds } from "./refunds";
import { Pill } from "./parts";
import { post } from "./same";
import { saveFile } from "./save";
import { endpoint } from "./here";
import { useWords } from "./useWords";
import { worded } from "./words";
async function request(data, path = "/team") {
  const r = await fetch(
    path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result;
}
// Something about an order that is done elsewhere: Stripe or a signature. Whatever others
// saved meanwhile, it goes through while the order is as the page shows it.
async function about(path, b, d) {
  const { res, data } = await post(
    path,
    { ...b, space: d.workspace.space },
    d,
    async () => {
      const r = await fetch(endpoint(), { cache: "no-store" });
      return r.ok && r.json();
    },
  );
  if (res.ok) return data;
  throw Error(
    data.changed
      ? "Somebody else changed this order meanwhile. Load the page again to see how it is now."
      : data.error,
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
          msg(err.message);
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
      {message && <p role="status">{message}</p>}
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
    } catch (err) {
      msg(err.message);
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
    <div className="teamBox">
      {message && <p role="status">{message}</p>}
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
                  {v.slug}
                </option>
              ))}
            </select>
          </label>
          <a
            href={"/?store=" + w.slug + "&preview"}
            target="_blank"
            rel="noreferrer"
          >
            Preview your store ↗
          </a>
          <details>
            <summary>Add a business</summary>
            <form className="boxes" onSubmit={submit("create")}>
              {business}
              <button disabled={busy}>Create workspace</button>
            </form>
          </details>
          {w.team && (
            <>
              <Cards d={d} />
              <Agreements d={d} />
              <a href="/console">Business setup and billing →</a>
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
              <form className="boxes" onSubmit={submit("prefs")}>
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
              <form className="boxes" onSubmit={submit("invite")}>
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
export function Cards({ d, o, total }) {
  const our = useWords();
  const [message, msg] = useState(""),
    [busy, wait] = useState(false),
    // The refund or the deposit that somebody is about to move.
    [moving, move] = useState(null);
  // What a press on `op` ends with, and the page as it is then.
  async function ask(b) {
    wait(true);
    try {
      const result = await about("/pay", { id: o?.id, ...b }, d);
      if (b.op === "connect" && result.url) location.assign(result.url);
      else if (result.link) {
        prompt(result.message, result.link);
        location.reload();
      } else {
        if (result.message) alert(result.message);
        location.reload();
      }
    } catch (e) {
      msg(e.message);
    } finally {
      wait(false);
    }
  }
  // `start` is the amount the prompt offers first; `max` is the most it can be.
  const button = (op, label, max, start = max) => (
    <button
      type="button"
      key={op}
      disabled={busy}
      onClick={async () => {
        let amount = max;
        if (max && op !== "hold") {
          const input = prompt(
            "Amount in " + (d.settings.currency || "USD"),
            start ? (start / 100).toFixed(2) : "",
          );
          if (!input) return;
          amount = Math.round(Number(input) * 100);
        }
        if (
          confirm(
            label + (amount ? " · " + cash(d.settings, amount) : "") + "?",
          )
        )
          await ask({ op, amount });
      }}
    >
      {label}
    </button>
  );
  // These ask for more than an amount, so they open a form (MoveMoney).
  const opens = (label, v) => (
    <button
      type="button"
      key={v.op + (v.pi || "")}
      disabled={busy}
      onClick={() => {
        msg("");
        move(v);
      }}
    >
      {label}
    </button>
  );
  if (d.workspace.kind !== "Owner") return null;
  // There money can only go back.
  const off = ["Canceled", "Draft"].includes(o?.status),
    waits = Object.fromEntries(
      o ? failedRefunds(o).map((v) => [v.pi, v.left]) : [],
    ),
    // The pieces that did not come back are paid for, so nothing is left to keep a deposit for.
    settled = o && missingCharge(o) > 0 && !missingDue(o),
    remind = o && !off && total(o) - o.paid >= 50 && (
      <>
        {button("remind", "Email a payment link")}
        <small>
          The {our.person} can pay from it any time until the booking is paid.
        </small>
      </>
    );
  return (
    <details className="screenOnly" id={o && "stripe"}>
      <summary>Stripe payments</summary>
      {message && <p role="alert">{message}</p>}
      {!o ? (
        <>
          <p>
            {d.workspace.connected
              ? "Stripe connected. Charges and payouts are enabled."
              : "Stripe is not connected."}
          </p>
          {button(
            "connect",
            d.workspace.connected
              ? "Refresh Stripe status"
              : "Connect or refresh Stripe",
          )}
        </>
      ) : o.awaiting ? (
        <>
          <p role="status">
            Relay asked Stripe to {awaited(o, (v) => cash(d.settings, v))} and
            has no answer yet. It keeps asking. Do not do it in Stripe as well.
          </p>
          {button("sync", "Ask Stripe now")}
        </>
      ) : o.checkout ? (
        <>
          {remind}
          <a href={o.checkout.url} target="_blank" rel="noreferrer">
            Open the current checkout ↗
          </a>
          {button("sync", "Check payment status")}
          {button("expire", "Expire link")}
        </>
      ) : moving ? (
        <MoveMoney
          {...{ d, o, busy, ask }}
          v={moving}
          close={() => move(null)}
        />
      ) : (
        <>
          {!off && total(o) - o.paid >= 50 && (
            <>
              {remind}
              {button(
                "charge",
                "Take a card payment now (30 minutes)",
                total(o) - o.paid,
                firstDue(d.settings, o) || undefined,
              )}
            </>
          )}
          {!off && !!o.deposit && !o.held && !o.kept && holdMayLapse(o) && (
            <p>
              Card holds last about {HOLD_DAYS} days and this {our.booking} ends{" "}
              {fullDay(o.end)}, so a hold placed now may lapse before the
              return.
            </p>
          )}
          {!off &&
            !!o.deposit &&
            !o.held &&
            !o.kept &&
            button("hold", "Authorize deposit", o.deposit)}
          {o.holdAsked && !o.held && !o.kept && (
            <p>
              You asked for the deposit on {fullDay(o.holdAsked)}. The{" "}
              {our.person} has not authorized it yet. The link in that email
              keeps working.
            </p>
          )}
          {o.authorization && (
            <>
              {o.heldAt && (
                <p>
                  Deposit held since {fullDay(o.heldAt)}. Card holds last about{" "}
                  {HOLD_DAYS} days.
                </p>
              )}
              {settled && (
                <p>
                  The missing or broken {our.items} are paid. Release the
                  deposit.
                </p>
              )}
              {opens("Capture deposit", {
                op: "capture",
                max: o.deposit,
                // What is charged for missing pieces and not paid yet, if anything.
                start: missingCharge(o)
                  ? Math.min(o.deposit, missingDue(o))
                  : o.deposit,
                note:
                  settled &&
                  `The missing or broken ${our.items} are paid already. This comes on top.`,
              })}
              {button("release", "Release deposit")}
            </>
          )}
          {o.holdLapsed && !o.held && (
            <p role="alert">
              The deposit hold expired on {fullDay(o.holdLapsed)}. Authorize it
              again if you still need it.
            </p>
          )}
          {o.kept > 0 && (
            <p>
              Security deposit kept · {cash(d.settings, o.kept)}
              {keptFor(o) && " · " + keptFor(o)}
            </p>
          )}
          {o.payments
            ?.filter((p) => p.remaining > 0)
            .map((p) =>
              opens("Refund up to " + cash(d.settings, p.remaining), {
                op: "refund",
                max: p.remaining,
                // The one that failed is what most likely goes back now.
                start: Math.min(p.remaining, waits[p.pi] || Infinity),
                pi: p.pi,
                deposit: p.deposit,
              }),
            )}
        </>
      )}
    </details>
  );
}

// Money that goes back to a card, or a deposit on hold that the store keeps: how much, and
// what the customer has to know about it. `v` is {op, max, start, pi, note, deposit}.
function MoveMoney({ d, o, v, busy, ask, close }) {
  const our = useWords(),
    [amount, type] = useState(v.start ? (v.start / 100).toFixed(2) : ""),
    keeps = v.op === "capture",
    given = Math.round(Number(amount) * 100),
    sum = given > 0 && cash(d.settings, given),
    // What is left of a kept deposit once this went back.
    rest = v.deposit && { ...o, kept: Math.max(0, o.kept - given) };
  if (rest) cover(rest, 0);
  const again = rest && sum && (o.covered || 0) - rest.covered;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        ask({
          op: v.op,
          amount: given,
          pi: v.pi,
          ...(keeps ? { reason: f.get("reason") } : {}),
          ...(f.get("owed") ? { owed: f.get("owed") === "yes" } : {}),
        });
      }}
    >
      {v.note && <p>{v.note}</p>}
      <label>
        Amount in {d.settings.currency || "USD"}
        <input
          type="number"
          inputMode="decimal"
          autoFocus
          required
          min=".01"
          max={v.max / 100}
          step=".01"
          value={amount}
          onChange={(e) => type(e.target.value)}
        />
        <small>Up to {cash(d.settings, v.max)}.</small>
      </label>
      {keeps ? (
        <>
          <label>
            What do you keep it for?
            <input name="reason" required maxLength={150} />
            <small>
              The {our.person} reads this in an email and on their payment page.
            </small>
          </label>
          {given < v.max && sum && (
            <p>
              The other {cash(d.settings, v.max - given)} is let go. It cannot
              be taken later.
            </p>
          )}
        </>
      ) : (
        <>
          {!v.deposit && o.status !== "Canceled" && (
            <StillOwed over={isOver(o)} />
          )}
          {again > 0 && (
            <p>
              The deposit paid for missing or broken {our.items}.{" "}
              {cash(d.settings, again)} of that is then left to pay.
            </p>
          )}
        </>
      )}
      <div className="row actions">
        <button className="primary" disabled={busy}>
          {busy
            ? "Asking Stripe…"
            : (keeps ? "Keep " : "Refund ") +
              (sum || "") +
              (keeps ? "" : " to the card")}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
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
const agreementText = worded((our) => ({
  sent: `Sent, waiting for the ${our.person}`,
  viewed: `The ${our.person} opened it`,
  signed: "Signed",
  declined: `The ${our.person} declined`,
  voided: "Canceled",
  expired: "Expired before it was signed",
}));
const quoteText = worded((our) => ({
  ...agreementText(our),
  sent: `Quote sent, waiting for the ${our.person}`,
  viewed: `The ${our.person} opened the quote`,
  signed: "Accepted",
}));
const paymentText = worded((our) => ({
  pending: `A payment link is on its way to the ${our.person}.`,
  sent: `A payment link was emailed to the ${our.person}.`,
  failed:
    "The payment link could not be created. Create one under Stripe payments.",
}));
// The order's rental agreement, or on a draft its quote: status, and sending, checking
// or canceling it.
export function Agreement({ d, o }) {
  const our = useWords();
  const [busy, wait] = useState(false);
  const [message, msg] = useState("");
  if (!d.workspace.signing || !["Owner", "Manager"].includes(d.workspace.kind))
    return null;
  const a = o.agreement,
    draft = o.status === "Draft",
    quote = draft || a?.kind === "quote",
    open = a && ["sent", "viewed", "expired"].includes(a.status),
    canceled = o.status === "Canceled",
    unbooked = a?.accepted === "unconfirmed" && (draft || canceled),
    inStore = open && a.status !== "expired" && a.delivery === "embedded",
    ended = a && ["declined", "voided", "expired"].includes(a.status);
  const act = (op, label, question) => (
    <button
      disabled={busy}
      onClick={async () => {
        if (question && !confirm(question)) return;
        wait(true);
        try {
          const r = await about("/agreement", { op, id: o.id }, d);
          if (r.message) alert(r.message);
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
  );
  const replace = quote
    ? "Cancel the current quote and email a new one?"
    : "Cancel the current agreement and email a new one?";
  return (
    <details>
      <summary>
        {draft
          ? "Quote for signature"
          : quote
            ? "Quote"
            : `${our.Booking} agreement`}
      </summary>
      {message && <p role="alert">{message}</p>}
      <p>
        {!a
          ? draft
            ? `Email this draft as a quote. When the ${our.person} signs it, the booking is reserved.`
            : "Not sent yet."
          : inStore
            ? `Waiting for the ${our.person} to sign in the store`
            : (quote ? quoteText : agreementText)(our)[a.status] +
              (a.status === "signed" ? " on " + fullDay(a.signedAt) : "") +
              (a.accepted === "reserved" ? ". The booking is reserved." : "") +
              (a.reason ? ": " + a.reason : "") +
              (open && a.validUntil
                ? " (valid until " + fullDay(a.validUntil) + ")"
                : "")}
      </p>
      {unbooked && (
        <p role="alert">
          The {our.person} accepted, but the booking is not reserved.{" "}
          {a.problem}
        </p>
      )}
      {a?.accepted === "reserved" && a.problem && (
        <p role="alert">{a.problem}</p>
      )}
      {a?.payment && paymentText(our)[a.payment] && (
        <p>{paymentText(our)[a.payment]}</p>
      )}
      {a?.outdated && !unbooked && (
        <p role="alert">
          The booking changed after this was sent. Send an updated one if the{" "}
          {our.person} should sign the new terms.
        </p>
      )}
      {draft &&
        (!a || ended || a.outdated || a.accepted === "unconfirmed") &&
        act(
          "quote",
          a ? "Send an updated quote" : "Send quote for signature",
          open ? replace : undefined,
        )}
      {!draft && !canceled && !a && act("send", "Send by email")}
      {!draft &&
        !canceled &&
        a &&
        ["declined", "voided"].includes(a.status) &&
        act("send", "Send a new agreement by email")}
      {!draft &&
        !canceled &&
        inStore &&
        act("send", "Send by email instead", replace)}
      {!draft &&
        !canceled &&
        a?.status === "expired" &&
        act("send", "Send a new agreement by email", replace)}
      {!draft &&
        !canceled &&
        a?.outdated &&
        (a.status === "signed" ||
          (open && !inStore && a.status !== "expired")) &&
        act("send", "Send an updated agreement", replace)}
      {open && act("sync", "Check status")}
      {open &&
        act(
          "void",
          quote ? "Cancel quote" : "Cancel agreement",
          quote ? "Cancel this quote?" : "Cancel this agreement?",
        )}
      {[...(a?.status === "signed" ? [a] : []), ...(o.signedDocs || [])].map(
        (v) => (
          <p key={v.round}>
            <a href={`/agreement?file=signed&id=${o.id}&round=${v.round}`}>
              {v.kind === "quote" ? "Signed quote" : "Signed agreement"}
            </a>
            {" · "}
            <a href={`/agreement?file=certificate&id=${o.id}&round=${v.round}`}>
              Audit certificate
            </a>
            {v !== a && " (" + fullDay(v.signedAt) + ", replaced)"}
          </p>
        ),
      )}
    </details>
  );
}
