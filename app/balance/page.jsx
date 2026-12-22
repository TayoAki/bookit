"use client";
// Where a payment link from an email leads: what the booking is, what is due, a button for
// each amount the customer can pay, and the rental agreement if it is not signed yet. The key stays in the address after "#",
// which browsers do not send to servers or other sites.
import { useEffect, useState } from "react";
import { lineText, spanText } from "../lib";
import SignAgreement, { Secure } from "../Sign";
const ask = async (b) => {
  const r = await fetch("/pay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b),
  });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(v.error || "Could not reach the store. Try again.");
  return v;
};
export default function Balance() {
  const [d, set] = useState(null),
    [message, tell] = useState(""),
    [busy, wait] = useState(false),
    [link, keep] = useState(null),
    [back, returned] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(location.search),
      slug = q.get("store") || "",
      // Stripe returns without the key, so this browser tab remembers it.
      code =
        location.hash.slice(1) || sessionStorage.getItem("pay-" + slug) || "",
      [id, key = ""] = code.split("."),
      b = { slug, id: Number(id), key };
    returned(q.get("card") || "");
    if (!key) {
      if (!q.get("card"))
        tell("This payment link is incomplete. Open it again from your email.");
      return;
    }
    sessionStorage.setItem("pay-" + slug, code);
    keep(b);
    ask({ op: "balance", ...b }).then(set, (e) => tell(e.message));
  }, []);
  const money = (v) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: d?.currency || "USD",
    }).format(v / 100);
  const due = d ? d.total - d.paid : 0,
    closed = d && ["Canceled", "Draft"].includes(d.status);
  async function pay(amount) {
    wait(true);
    tell("");
    try {
      const v = await ask({ op: "online", link: true, ...link, amount });
      if (v.url) return location.assign(v.url);
      tell(v.message);
      set(await ask({ op: "balance", ...link }));
    } catch (e) {
      tell(e.message);
    }
    wait(false);
  }
  return (
    <main className="entry">
      <article className="balance">
        {back === "received" && (
          <p role="status" className="payNote">
            Thank you. Your payment went through, and a confirmation email is on
            its way.
          </p>
        )}
        {back === "canceled" && (
          <p role="status">Your payment was not finished. You can try again.</p>
        )}
        {d && (
          <>
            <small>{d.store}</small>
            <h1>Booking #{d.id}</h1>
            <p>{spanText(d)}</p>
            <div className="sum">
              <dl>
                {d.lines.map((l, i) => (
                  <div key={i}>
                    <dt>{lineText(l)}</dt>
                  </div>
                ))}
                {d.missing.map((l, i) => (
                  <div key={"m" + i}>
                    <dt>Missing or broken: {lineText(l)}</dt>
                    <dd>{money(l.qty * l.amount)}</dd>
                  </div>
                ))}
                <div>
                  <dt>Total</dt>
                  <dd>{money(d.total)}</dd>
                </div>
                {d.paid > 0 && (
                  <div>
                    <dt>Paid</dt>
                    <dd>{money(d.paid)}</dd>
                  </div>
                )}
              </dl>
              {closed ? (
                <p>This booking is not open for payment.</p>
              ) : due <= 0 ? (
                <h2>Paid in full. Thank you.</h2>
              ) : (
                <div className="sumTotal">
                  <b>Left to pay</b>
                  <h2>{money(due)}</h2>
                </div>
              )}
            </div>
            {d.sign && (
              <SignAgreement
                sign={{ slug: link.slug, id: link.id, key: link.key }}
              />
            )}
            {d.options.map((amount, i) => (
              <button
                key={amount}
                className={i ? "" : "primary"}
                disabled={busy}
                onClick={() => pay(amount)}
              >
                {amount < due
                  ? "Pay the " + money(amount) + " booking deposit"
                  : "Pay " + money(amount) + " by card"}
              </button>
            ))}
            {d.options.length > 0 && <Secure store={d.store} />}
            {!closed && due > 0 && !d.options.length && (
              <p>
                Contact {d.email} to pay. This store is not taking card payments
                online right now.
              </p>
            )}
            <small>
              Questions? <a href={"mailto:" + d.email}>{d.email}</a>
            </small>
          </>
        )}
        {!d && !message && !back && <p role="status">Loading your booking…</p>}
        {message && <p role="alert">{message}</p>}
      </article>
    </main>
  );
}
