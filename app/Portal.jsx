import { fullTime, lineText, spanText } from "./lib";
async function challenge(key) {
  if (!window.grecaptcha)
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src =
        "https://www.google.com/recaptcha/api.js?render=" +
        encodeURIComponent(key);
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  await new Promise((resolve) => window.grecaptcha.ready(resolve));
  return window.grecaptcha.execute(key, { action: "register" });
}
import { AddressBook } from "./Customer";
import { offersText } from "./emails";
import { BookingFiles } from "./Photos.jsx";
import PhoneAndTexts from "./AgreeTexts";
import { endpoint, storeSlug } from "./here";
import { useState } from "react";
import { useWords } from "./useWords";
export function Access({ d, x, send }) {
  if (!x.id || !d.settings.accounts || d.settings.accounts === "Off")
    return null;
  return <Members d={d} x={x} send={send} />;
}
function Members({ d, x, send }) {
  const [email, setEmail] = useState(""),
    [label, setLabel] = useState("");
  const members = d.clients.filter((c) => c.cid === x.id),
    pending = d.outbox.filter((m) => m.kind === "Invitation" && m.cid === x.id),
    ready = !!email.trim() && !!label.trim();
  const invite = (email, label) =>
    send({ op: "invite", id: x.id, email, label }, "Invitation queued", true);
  return (
    <section>
      <h3>Store accounts</h3>
      {members.map((c) => (
        <article key={c.login}>
          <b>{c.label || x.name}</b>
          <p>
            {c.email} · {c.enabled ? "Active" : "Disabled"}
          </p>
          <button
            type="button"
            onClick={() =>
              send(
                { op: "access", id: x.id, login: c.login, enabled: !c.enabled },
                "Account access updated",
                true,
              )
            }
          >
            {c.enabled ? "Disable account" : "Restore account"}
          </button>
        </article>
      ))}
      {pending.map((m) => (
        <article key={m.code}>
          <b>
            {m.label} · {m.email}
          </b>
          <p>Invitation pending · Expires {fullTime(m.expires)}</p>
          <button type="button" onClick={() => invite(m.email, m.label)}>
            Replace invitation
          </button>
          <button
            type="button"
            onClick={() =>
              send(
                { op: "cancelInvite", id: x.id, email: m.email },
                "Invitation canceled",
                true,
              )
            }
          >
            Cancel invitation
          </button>
        </article>
      ))}
      {x.email &&
        ![...members, ...pending].some((c) => c.email === x.email) && (
          <button type="button" onClick={() => invite(x.email, x.name)}>
            Create invitation
          </button>
        )}
      <details
        // Enter sends the invitation. It does not save the form around it.
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
          e.preventDefault();
          if (ready) invite(email, label);
        }}
      >
        <summary>Invite another person</summary>
        <label>
          Invitee name
          <input value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label>
          Invitee email
          <input
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <p>This person can access the shared profile and booking history.</p>
        <button
          type="button"
          disabled={!ready}
          onClick={async () => {
            if (!(await invite(email, label))) return;
            setEmail("");
            setLabel("");
          }}
        >
          Send invite
        </button>
      </details>
    </section>
  );
}
// What a link from an email is for, and what its one button does.
const LINKS = {
  Registration: ["Confirm your account at ", "Confirm my account"],
  Invitation: ["Your invitation to ", "Accept invitation"],
  "Password reset": ["A new password for your account at ", "Save my password"],
  "Email address updated": ["Confirm your new email at ", "Confirm my email"],
};
// `start` is what they typed in the checkout before, {name, email}, and `cart` goes along with
// the link that confirms a new account.
export function Portal({ link, d, start, cart, reload, money, close, again }) {
  const u = link ? null : d.profile,
    s = d.settings,
    our = useWords();
  const [mode, set] = useState(u ? "profile" : link ? "redeem" : "signin"),
    [msg, tell] = useState(""),
    [busy, wait] = useState(false),
    [email, mail] = useState(link?.email || start.email || ""),
    [kind, setKind] = useState(link?.kind || "");
  const labels = {
    signin: "Sign in",
    changeEmail: "Update email",
    register: "Create account",
    redeem: "Use code",
    forgot: "Request reset",
    password: "Change password",
    profile: "Save profile",
  };
  // With a link there is nothing to choose or to copy, only a password to think of.
  const [title, confirm] = (mode === "redeem" && LINKS[link?.kind]) || [];
  function go(m) {
    set(m);
    tell("");
  }
  async function act(op, f = {}) {
    if (busy) return;
    wait(true);
    tell("");
    try {
      if (op === "register" && s.captcha) {
        try {
          f.captchaToken = await challenge(s.siteKey);
        } catch {
          return tell("Registration verification unavailable. Try again.");
        }
      }
      const r = await fetch(endpoint(true), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...f,
            op,
            ...(op === "register" && cart.lines.length && { cart }),
          }),
        }),
        result = await r.json();
      if (!r.ok) return tell(result.error);
      // The page of a pay link. It does not open inside another site.
      if (result.url) {
        window.top.location.href = result.url;
        return;
      }
      if (op === "changeEmail") {
        tell(result.message + " Open the link to confirm.");
        return;
      }
      if (
        ["forgot", "register"].includes(op) &&
        result.message !== "Signed in"
      ) {
        setKind(op === "forgot" ? "Password reset" : "Registration");
        set("redeem");
        tell(result.message);
        return;
      }
      await reload(op === "signout");
      if (op === "profile") {
        tell("Profile saved");
        return;
      }
      close();
    } catch {
      tell("Unable to reach the store.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {title && (
        <div>
          <b>{title + s.name}</b>
          <p>{link.email}</p>
          {d.profile && d.profile.email !== link.email && (
            <p>
              You are signed in as {d.profile.email} now. This changes that.
            </p>
          )}
        </div>
      )}
      {u ? (
        <div className="row">
          <button onClick={() => go("profile")}>Profile</button>
          <button onClick={() => go("changeEmail")}>Email</button>
          <button onClick={() => go("password")}>Password</button>
          <button onClick={() => act("signout")}>Sign out</button>
        </div>
      ) : (
        // Of a link only once it did not work.
        (!title || msg) && (
          <div className="row modes">
            {[
              "signin",
              ...(s.registration ? ["register"] : []),
              "redeem",
              "forgot",
            ]
              .filter((k) => k !== mode)
              .map((k) => (
                <button key={k} onClick={() => go(k)}>
                  {labels[k]}
                </button>
              ))}
          </div>
        )
      )}
      <form
        key={mode}
        onSubmit={(e) => {
          e.preventDefault();
          const box = e.currentTarget.elements.texts;
          act(mode, {
            ...Object.fromEntries(new FormData(e.currentTarget)),
            // Left empty says something too, but only where the box was there.
            ...(box && { texts: box.checked }),
          });
        }}
      >
        {["profile", "register"].includes(mode) && (
          <label>
            Full name
            <input
              name="name"
              required
              autoComplete="name"
              defaultValue={u?.name || start.name}
            />
          </label>
        )}
        {title ? (
          <>
            {/* For the browser that keeps the password. */}
            <input
              hidden
              readOnly
              name="email"
              autoComplete="username"
              value={email}
            />
            <input type="hidden" name="code" value={link.code} />
          </>
        ) : !u ? (
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              value={email}
              onChange={(e) => mail(e.target.value)}
            />
          </label>
        ) : (
          <p>
            {u.loginName} · {u.email}
          </p>
        )}
        {mode === "profile" && (
          <>
            <PhoneAndTexts
              value={u.phone}
              texts={d.texts}
              mine={u.texts}
              slug={storeSlug()}
            />
            <AddressBook person={u} home={d.country} />
            <label className="check">
              <input
                type="checkbox"
                name="marketing"
                defaultChecked={u.marketing}
              />
              {offersText(s.name)}
            </label>
          </>
        )}
        {mode === "redeem" && !title && (
          <label>
            One-time code
            <input
              required
              name="code"
              autoCapitalize="none"
              defaultValue={link?.code}
            />
          </label>
        )}
        {mode === "changeEmail" && (
          <label>
            New email
            <input name="email" required type="email" />
          </label>
        )}
        {s.terms &&
          (mode === "register" ||
            (mode === "redeem" &&
              // They accepted them when they registered.
              ![
                "Password reset",
                "Email address updated",
                "Registration",
              ].includes(kind))) && (
            <>
              <p className="asTyped">{s.terms}</p>
              <label className="check">
                <input required type="checkbox" name="consent" />
                {`I accept the ${our.booking} terms`}
              </label>
            </>
          )}
        {["password", "changeEmail"].includes(mode) && (
          <label>
            Current password
            <input
              type="password"
              name="current"
              required
              autoComplete="current-password"
            />
          </label>
        )}
        {!["profile", "forgot", "changeEmail"].includes(mode) &&
          !(mode === "register" && s.verify) && (
            <label>
              {mode === "signin"
                ? "Password"
                : link?.kind === "Registration" && title
                  ? "Choose a password"
                  : "New password"}
              <input
                name="password"
                type="password"
                data-focus={title ? true : undefined}
                minLength={10}
                maxLength={128}
                autoComplete={
                  mode === "signin" ? "current-password" : "new-password"
                }
                required
              />
            </label>
          )}
        {msg && <p role="status">{msg}</p>}
        <button className="primary" disabled={busy}>
          {confirm || labels[mode]}
        </button>
      </form>
      {u && mode === "profile" && (
        <>
          <h3>My bookings</h3>
          {!u.orders.length && <p>No bookings yet.</p>}
          {u.orders.map((o) => (
            <article key={o.id}>
              <b>
                #{o.id} · {o.asking || (o.done ? "Done" : o.status)}
              </b>
              <p>{spanText({ ...o, timed: !!o.fromTime })}</p>
              {o.lines.map((l) => (
                <p key={l.id}>{lineText(l)}</p>
              ))}
              {/* A quote request has no price until the store sends one. */}
              {o.total != null && (
                <p>
                  Total {money(o.total)}
                  {!o.asking && " · Paid " + money(o.paid)}
                </p>
              )}
              {o.sign && <p>Your {our.booking} agreement is not signed yet.</p>}
              <BookingFiles order={o.id} files={o.files} />
              <div className="row actions">
                {(o.sign || o.pay) && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => act("payPage", { id: o.id })}
                  >
                    {o.sign && o.pay
                      ? "Sign and pay"
                      : o.sign
                        ? `Sign the ${our.booking} agreement`
                        : "Pay " + money(o.total - o.paid)}
                  </button>
                )}
                {(!o.asking || o.asking === "Declined") && (
                  <button
                    disabled={
                      !o.lines.every((l) =>
                        d.products.some((p) => p.id === l.id),
                      )
                    }
                    onClick={() => again(o)}
                  >
                    {our.Verb} again
                  </button>
                )}
              </div>
            </article>
          ))}
        </>
      )}
    </>
  );
}
