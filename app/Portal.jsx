// Who may open the account of one customer in the store: the staff's side, on the customer's
// record. What the customers see is in Account.jsx, and what the store decides about accounts
// in AccountSettings.jsx.
import { useState } from "react";
import { fullTime } from "./lib";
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
