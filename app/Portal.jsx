// What the store decides about the accounts of its customers, and who may open which. What the
// customers see is in Account.jsx.
import { accountRules } from "./api/settings";
import { accountText, defaultsFor } from "./templates";
import { fullTime } from "./lib";
import { useState } from "react";
import { useWords } from "./useWords";
import { useNewer } from "./Unsaved";
// One email about an account, in today's words until the owner writes their own.
function AccountEmail({ kind, i, saved }) {
  const load = () => ({ subject: saved[0], body: saved[1] }),
    [v, set] = useState(load),
    write = (e) => set({ ...v, [e.target.name.slice(0, -1)]: e.target.value });
  useNewer(saved, v, load, set);
  return (
    <details>
      <summary>{kind}</summary>
      <label>
        Subject
        <input name={"subject" + i} value={v.subject} onChange={write} />
      </label>
      <label>
        Message
        <textarea rows={5} name={"body" + i} value={v.body} onChange={write} />
      </label>
    </details>
  );
}
export function AccountSettings({ d }) {
  const s = d.settings,
    rules = accountRules(s),
    our = useWords();
  return (
    <details>
      <summary>{our.Person} accounts</summary>
      <label>
        Account access
        <select
          name="accounts"
          defaultValue={s.accounts || "Off"}
          data-saved={s.accounts || "Off"}
        >
          <option>Off</option>
          <option value="Optional">Optional with guest checkout</option>
          <option value="Checkout">Required to check out</option>
          <option value="Browse">Required to browse</option>
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="registration"
          defaultChecked={rules.registration}
        />
        {our.People} can create accounts
      </label>
      <label className="check">
        <input type="checkbox" name="verify" defaultChecked={rules.verify} />
        Require a verification code
      </label>
      <label className="check">
        <input name="captcha" type="checkbox" defaultChecked={s.captcha} />
        Require Google reCAPTCHA v3 on registration
      </label>
      {!d.configuredCaptcha && (
        <small>Set both reCAPTCHA keys on the server before enabling.</small>
      )}
      <h3>Account emails</h3>
      <p>
        Use {"{name}"} and {"{store}"} for personalization. Keep {"{link}"} in
        action emails.
      </p>
      {Object.keys(defaultsFor(our)).map((k, i) => (
        <AccountEmail
          key={k}
          kind={k}
          i={i}
          saved={accountText(d.mail, k, our)}
        />
      ))}
      <h3>{d.delivery ? "Email delivery enabled" : "Local outbox"}</h3>
      <p>
        {d.delivery
          ? "Delivery via Resend."
          : "No email is sent. Share codes privately."}{" "}
        Links expire after one hour.
      </p>
      {d.outbox?.length ? (
        d.outbox.map((v) => (
          <article key={v.code}>
            <b>
              {v.kind} · {v.email}
            </b>
            <p>{v.subject}</p>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {v.body}
            </p>
            {v.kind !== "Password updated" && !d.delivery && (
              <label>
                One-time code
                <input
                  readOnly
                  value={v.code}
                  onFocus={(e) => e.target.select()}
                />
              </label>
            )}
            <small>Expires {fullTime(v.expires)}</small>
          </article>
        ))
      ) : (
        <p>Outbox empty</p>
      )}
    </details>
  );
}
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
