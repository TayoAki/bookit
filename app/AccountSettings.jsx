// Settings, Customer accounts: who may have one and must sign in, and the emails about it.
import { useState } from "react";
import { UserRound } from "lucide-react";
import { accountRules } from "./api/settings";
import { fullTime } from "./lib";
import Part from "./Part.jsx";
import { accountText, defaultsFor } from "./templates";
import { useNewer } from "./Unsaved";
import { useWords } from "./useWords";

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
export default function AccountSettings({ d }) {
  const s = d.settings,
    rules = accountRules(s),
    our = useWords();
  return (
    <Part
      icon={UserRound}
      title={our.Person + " accounts"}
      now={
        {
          Optional: "Optional with guest checkout",
          Checkout: "Required to check out",
          Browse: "Required to browse",
        }[s.accounts] || "Off"
      }
    >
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
    </Part>
  );
}
