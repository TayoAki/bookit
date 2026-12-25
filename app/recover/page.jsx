"use client";
import { useState, useEffect } from "react";
import * as I from "lucide-react";
import { Logo } from "../parts";
import "../account.css";
const flows = {
  request: ["Recover access", "Request verification", "recover"],
  verify: ["Verify your work email", "Send to support", "verifyRecovery"],
  cancel: ["Cancel this request", "Cancel recovery", "cancelRecovery"],
  finish: ["Enter the callback code", "Set up a replacement", "beginRecovery"],
  setup: ["Replace your authenticator", "Complete recovery", "finishRecovery"],
};
export default function Recover() {
  const [step, setStep] = useState("request"),
    [data, setData] = useState({}),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    for (const s of ["verify", "finish", "cancel"])
      if (params.has(s)) {
        setStep(s);
        setData({ key: params.get(s) });
        history.replaceState(null, "", "/recover");
        break;
      }
  }, []);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const res = await fetch("/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, op: flows[step][2], key: data.key }),
      });
      const value = await res.json();
      if (value.error || !res.ok)
        throw Error(value.error || "Please try again.");
      setData(value);
      setStep(value.qr ? "setup" : "done");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="beside">
      <header className="screenHead">
        <a className="iconButton" href="/" aria-label="Back to the sign-in">
          <I.ChevronLeft aria-hidden="true" />
        </a>
        <Logo />
      </header>
      <div className="besideBody small">
        <article className="card">
          {step === "done" ? (
            data.codes ? (
              <>
                <h1>Access restored</h1>
                <p>
                  Save these new single-use recovery codes now. Your previous
                  codes and sessions are invalid. Sign in with your new password
                  and the next authenticator code.
                </p>
                <pre className="besideCodes">{data.codes.join("\n")}</pre>
                <a className="button primary" href="/">
                  I saved my codes. Sign in
                </a>
              </>
            ) : (
              <>
                <span className="besideMark done">
                  <I.Check aria-hidden="true" />
                </span>
                <p role="status">{data.message}</p>
              </>
            )
          ) : (
            <form key={step} className="boxes" onSubmit={submit}>
              <h1>{flows[step][0]}</h1>
              {step === "request" && (
                <>
                  <p>
                    Lost both your authenticator and your recovery codes? Verify
                    your work email first. Support will use an existing trusted
                    contact channel to confirm your identity. Never send
                    passwords, authenticator codes or identity documents here.
                  </p>
                  <label>
                    Work email
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      required
                    />
                  </label>
                </>
              )}
              {step === "verify" && (
                <p>
                  Continue only if you requested access. Your current sign-in
                  will still work during review.
                </p>
              )}
              {step === "cancel" && (
                <p>
                  This closes the pending case and invalidates its links. Your
                  current credentials stay unchanged.
                </p>
              )}
              {step === "finish" && (
                <>
                  <p>
                    Use the 16-character code supplied during your verified
                    support callback. Five incorrect attempts close the case.
                  </p>
                  <label>
                    Callback code
                    <input name="handoff" autoComplete="off" required />
                  </label>
                </>
              )}
              {step === "setup" && (
                <>
                  <p>
                    Scan this QR code or add the key manually. Finish in ten
                    minutes without reloading. Your existing credentials work
                    until you complete this step.
                  </p>
                  <img
                    className="besideQr"
                    src={data.qr}
                    alt="Replacement authenticator QR"
                  />
                  <code>{data.secret}</code>
                  <label>
                    New password
                    <input
                      type="password"
                      name="password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                    />
                  </label>
                  <label>
                    New authenticator code
                    <input
                      name="code"
                      required
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                    />
                  </label>
                </>
              )}
              {err && <p role="alert">{err}</p>}
              <button disabled={busy} className="primary">
                {flows[step][1]}
              </button>
            </form>
          )}
        </article>
      </div>
    </main>
  );
}
