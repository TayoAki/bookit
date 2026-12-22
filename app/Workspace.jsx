import { useState, useEffect } from "react";
import { HOLD_DAYS, holdMayLapse } from "./lib";
export const endpoint = (pub) =>
  pub
    ? "/api?shop&store=" +
      encodeURIComponent(
        new URLSearchParams(location.search).get("store") || "",
      ) +
      (new URLSearchParams(location.search).has("preview") ? "&preview" : "")
    : "/api";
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
        required
        pattern="[a-z0-9][a-z0-9\-]{2,39}"
        placeholder="northlight-rentals"
      />
    </label>
  </>
);
export function SignIn() {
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
          else location.replace(r.onboard ? "/console#Setup" : "/");
        } catch (err) {
          msg(err.message);
        } finally {
          wait(false);
        }
      }}
    >
      <h1>{mode === "accept" ? "Access your workspace" : names[mode]}</h1>
      {mode === "signup" && business}
      {mode !== "accept" && (
        <label>
          Work email
          <input type="email" name="email" required />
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
      {mode !== "signup" && (
        <a href="/recover">Lost your authenticator and recovery codes?</a>
      )}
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
    </form>
  );
}
const roles = ["Manager", "Clerk", "Viewer"].map((r) => (
  <option key={r}>{r}</option>
));
export function Workspace({ d, go }) {
  const [w, set] = useState(),
    [message, msg] = useState(""),
    [busy, wait] = useState(false);
  async function act(op, f = {}) {
    wait(true);
    try {
      const data = await request(
        op ? { ...f, op, space: f.space || w?.space } : null,
      );
      if (op === "export") {
        const a = document.createElement("a");
        a.download = data.business + ".json";
        a.href = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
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
            Preview rental store ↗
          </a>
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
              <a href="/console">Business setup and billing →</a>
              <h3>Launch checklist</h3>
              {[
                [
                  d.products.some((p) => p.visible),
                  "Add a visible product",
                  "Inventory",
                ],
                [d.settings.terms, "Set terms, hours and taxes", "Settings"],
                [
                  !d.workspace.privateStore && d.settings.open,
                  "Review launch readiness",
                  "Launch",
                ],
              ].map(([done, n, t]) => (
                <button
                  key={n}
                  onClick={() =>
                    t === "Launch" ? location.assign("/console#Launch") : go(t)
                  }
                >
                  {done ? "✓ " : "○ "}
                  {n}
                </button>
              ))}
              <form onSubmit={submit("prefs")}>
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
                    name="hours"
                    defaultValue={w.prefs.hours || 24}
                    min="1"
                    max="720"
                    required
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    name="notify"
                    defaultChecked={w.prefs.notify !== false}
                  />
                  Booking emails and reminders
                </label>
                <button disabled={busy}>Save preferences</button>
              </form>
              <h3>Staff</h3>
              <p>
                Managers run operations. Clerks manage rentals and customers.
                Viewers have read access to business records.
              </p>
              {w.team.map((t) => (
                <article key={t.who}>
                  <b>{t.email}</b>
                  {t.kind === "Owner" ? (
                    <p>Owner</p>
                  ) : (
                    <div className="row">
                      <select
                        aria-label={"Role for " + t.email}
                        value={t.kind}
                        onChange={(e) =>
                          act("role", { who: t.who, role: e.target.value })
                        }
                      >
                        {roles}
                      </select>
                      <button
                        onClick={() =>
                          act("remove", { who: t.who, role: t.kind })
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
                  {t.email} · {t.role}{" "}
                  <button onClick={() => act("cancel", { email: t.email })}>
                    Cancel invite
                  </button>
                </article>
              ))}
              <form onSubmit={submit("invite")}>
                <label>
                  Invite by email
                  <input name="email" type="email" required />
                </label>
                <label>
                  Role
                  <select name="role" defaultValue="Viewer">
                    {roles}
                  </select>
                </label>
                <button disabled={busy}>Invite staff</button>
              </form>
              <details>
                <summary>Email delivery</summary>
                {w.jobs.map((j, i) => (
                  <p key={i}>
                    {j.subject} ·{" "}
                    {j.sent ? "Sent" : j.tries >= 6 ? "Failed" : "Queued"}
                  </p>
                ))}
              </details>
              <details>
                <summary>Activity log</summary>
                <button onClick={() => act("export")}>
                  Export workspace records
                </button>
                {w.activity.map((a, i) => (
                  <p key={i}>
                    {a.action} · {a.actor}
                    <br />
                    {new Date(a.at).toLocaleString()}
                  </p>
                ))}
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
  const [message, msg] = useState(""),
    [busy, wait] = useState(false);
  const button = (op, label, max, pi) => (
    <button
      type="button"
      key={op + (pi || "")}
      disabled={busy}
      onClick={async () => {
        let amount = max;
        if (max && op !== "hold") {
          const input = prompt(
            "Amount in " + (d.settings.currency || "USD"),
            (max / 100).toFixed(2),
          );
          if (!input) return;
          amount = Math.round(Number(input) * 100);
        }
        if (
          !confirm(
            label + (amount ? " · $" + (amount / 100).toFixed(2) : "") + "?",
          )
        )
          return;
        wait(true);
        try {
          const result = await request(
            { op, space: d.workspace.space, rev: d.rev, id: o?.id, amount, pi },
            "/pay",
          );
          if (op === "connect" && result.url) location.assign(result.url);
          else {
            if (result.message) alert(result.message);
            location.reload();
          }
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
  if (d.workspace.kind !== "Owner") return null;
  return (
    <details>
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
      ) : o.checkout ? (
        <>
          <a href={o.checkout.url} target="_blank" rel="noreferrer">
            Open payment link ↗
          </a>
          {button("sync", "Check payment status")}
          {button("expire", "Expire link")}
        </>
      ) : (
        <>
          {total(o) > o.paid &&
            button("charge", "Create payment link", total(o) - o.paid)}
          {!!o.deposit && !o.held && holdMayLapse(o) && (
            <p>
              Card holds last about {HOLD_DAYS} days and this rental ends{" "}
              {o.end}, so a hold placed now may lapse before the return.
            </p>
          )}
          {!!o.deposit &&
            !o.held &&
            button("hold", "Authorize deposit", o.deposit)}
          {o.authorization && (
            <>
              {o.heldAt && (
                <p>
                  Deposit held since {o.heldAt}. Card holds last about{" "}
                  {HOLD_DAYS} days.
                </p>
              )}
              {button("capture", "Capture deposit", o.deposit)}
              {button("release", "Release deposit")}
            </>
          )}
          {o.holdLapsed && !o.held && (
            <p role="alert">
              The deposit hold expired on {o.holdLapsed}. Authorize it again if
              you still need it.
            </p>
          )}
          {o.kept > 0 && (
            <p>
              Security deposit kept · {d.settings.currency || "USD"}{" "}
              {(o.kept / 100).toFixed(2)}
            </p>
          )}
          {o.payments
            ?.filter((p) => p.remaining > 0)
            .map((p) =>
              button(
                "refund",
                "Refund up to $" + (p.remaining / 100).toFixed(2),
                p.remaining,
                p.pi,
              ),
            )}
        </>
      )}
    </details>
  );
}

// Owner switch: ask guests to sign the rental agreement right after they book.
export function Agreements({ d }) {
  const [busy, wait] = useState(false);
  if (!d.workspace.signing || d.workspace.kind !== "Owner") return null;
  return (
    <details>
      <summary>Rental agreements</summary>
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
        Ask customers to sign the rental agreement after they book
      </label>
      <p>
        The agreement lists the booking and your store terms. Customers sign it
        in your store; you can also send it by email from any order.
      </p>
    </details>
  );
}
const agreementText = {
  sent: "Sent, waiting for the customer",
  viewed: "The customer opened it",
  signed: "Signed",
  declined: "The customer declined",
  voided: "Canceled",
  expired: "Expired before it was signed",
};
// The order's rental agreement: status, and sending, checking or canceling it.
export function Agreement({ d, o }) {
  const [busy, wait] = useState(false);
  const [message, msg] = useState("");
  if (!d.workspace.signing || !["Owner", "Manager"].includes(d.workspace.kind))
    return null;
  const a = o.agreement,
    open = a && ["sent", "viewed", "expired"].includes(a.status),
    canceled = o.status === "Canceled",
    inStore = open && a.status !== "expired" && a.delivery === "embedded";
  const act = (op, label, question) => (
    <button
      disabled={busy}
      onClick={async () => {
        if (question && !confirm(question)) return;
        wait(true);
        try {
          const r = await request(
            { op, space: d.workspace.space, rev: d.rev, id: o.id },
            "/agreement",
          );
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
  const replace = "Cancel the current agreement and email a new one?";
  return (
    <details>
      <summary>Rental agreement</summary>
      {message && <p role="alert">{message}</p>}
      <p>
        {!a
          ? "Not sent yet."
          : inStore
            ? "Waiting for the customer to sign in the store"
            : agreementText[a.status] +
              (a.status === "signed" ? " on " + a.signedAt : "") +
              (a.reason ? ": " + a.reason : "")}
      </p>
      {a?.outdated && (
        <p role="alert">
          The booking changed after this agreement was sent. Send an updated one
          if the customer should sign the new terms.
        </p>
      )}
      {!canceled && !a && act("send", "Send by email")}
      {!canceled &&
        a &&
        ["declined", "voided"].includes(a.status) &&
        act("send", "Send a new agreement by email")}
      {!canceled && inStore && act("send", "Send by email instead", replace)}
      {!canceled &&
        a?.status === "expired" &&
        act("send", "Send a new agreement by email", replace)}
      {!canceled &&
        a?.outdated &&
        (a.status === "signed" ||
          (open && !inStore && a.status !== "expired")) &&
        act("send", "Send an updated agreement", replace)}
      {open && act("sync", "Check status")}
      {open && act("void", "Cancel agreement", "Cancel this agreement?")}
      {a?.status === "signed" && (
        <p>
          <a href={"/agreement?file=signed&id=" + o.id}>Signed agreement</a>
          {" · "}
          <a href={"/agreement?file=certificate&id=" + o.id}>
            Audit certificate
          </a>
        </p>
      )}
    </details>
  );
}
