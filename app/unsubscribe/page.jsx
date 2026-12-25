"use client";
// Where the unsubscribe link of an offer leads. It takes one press rather than happening
// on its own, because mail scanners open every link in an email before people do.
import { useEffect, useState } from "react";
import * as I from "lucide-react";
import Beside from "../Beside";
const ask = async (b) => {
  const r = await fetch("/list", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b),
  });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(v.error || "Could not reach the store. Try again.");
  return v;
};
export default function Unsubscribe() {
  const [k, key] = useState(""),
    [v, set] = useState(null),
    [asked, did] = useState(false),
    [message, tell] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    const k = new URLSearchParams(location.search).get("k") || "";
    key(k);
    ask({ op: "about", k }).then(set, (e) => tell(e.message));
  }, []);
  useEffect(() => {
    if (v) document.title = v.store;
  }, [v]);
  const act = async (op) => {
    wait(true);
    tell("");
    try {
      set(await ask({ op, k }));
      did(true);
    } catch (e) {
      tell(e.message);
    }
    wait(false);
  };
  const { store, email, out } = v || {},
    done = out || asked,
    Icon = done ? I.Check : I.Mail;
  return (
    <Beside look={v?.look} title={store || "Emails"} small>
      <article className="besideCard">
        {!v && !message && <p role="status">One moment…</p>}
        {v && (
          <>
            <span className={"besideIcon" + (done ? " done" : "")}>
              <Icon aria-hidden="true" />
            </span>
            <h1>
              {out
                ? "You are unsubscribed"
                : asked
                  ? "Welcome back"
                  : "Stop offers from " + store + "?"}
            </h1>
            <p role={done ? "status" : undefined}>
              {out
                ? `${store} will send no more offers to ${email}. Emails about your own bookings still arrive.`
                : asked
                  ? `${store} can send offers to ${email} again.`
                  : `${email} will get no more offers or news. Emails about your own bookings still arrive.`}
            </p>
            {!done && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => act("leave")}
              >
                Unsubscribe
              </button>
            )}
            {out && (
              <button disabled={busy} onClick={() => act("back")}>
                That was a mistake, sign me up again
              </button>
            )}
          </>
        )}
        {message && <p role="alert">{message}</p>}
      </article>
    </Beside>
  );
}
