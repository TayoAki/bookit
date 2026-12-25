"use client";
// Where the link of an email leads: a quote to accept, or a booking with what is due, a
// button for each amount the customer can pay, and the rental agreement if it is not signed
// yet. The key stays in the address after "#", which browsers do not send to servers or
// other sites.
import { useEffect, useRef, useState } from "react";
import { currencyAmount, spanText } from "../lib";
import SignAgreement, { Secure } from "../Sign";
import "../checkout.css";
import { words } from "../words";
import { Words, useWords } from "../useWords";
// Into view, wherever on a phone's screen the customer is.
const reveal = (el) => el?.scrollIntoView({ block: "nearest" });
const ask = async (b) => {
  const r = await fetch("/pay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b),
  }).catch(() => {
    // The browser's own words for this are not for customers.
    throw Error("No connection. Check your internet and try again.");
  });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(v.error || "Could not reach the store. Try again.");
  return v;
};
const longDay = (v) =>
  new Date(v + "T12:00:00").toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
const Rows = ({ list, money }) =>
  list.map((l, i) => (
    <div key={i}>
      <dt>{l.text}</dt>
      <dd>{money(l.amount)}</dd>
    </div>
  ));
// A quote as the customer reads it, with its price, its terms and the form to accept it.
function Quote({ d, money, busy, message, accept }) {
  const { quote: q } = d,
    our = useWords();
  if (q.state !== "open")
    return (
      <p>
        {q.state === "accepted"
          ? "Thank you. We will contact you to confirm your booking."
          : q.state === "ended"
            ? "This quote ended on " +
              longDay(q.until) +
              ". Ask the store for a new one."
            : q.state === "changed"
              ? "The store changed this quote. They will send you the new one."
              : "This quote is not open any more. Look for a newer one in your email, or ask the store."}
      </p>
    );
  return (
    <>
      {q.message && <p className="quoteNote">{q.message}</p>}
      <div className="sum">
        {q.answers?.length > 0 && (
          <dl className="answers">
            {q.answers.map((a, i) => (
              <div key={i}>
                <dt>{a.text}</dt>
                <dd>
                  <b>{a.answer}</b>
                </dd>
              </div>
            ))}
          </dl>
        )}
        <dl>
          <Rows list={d.rows} money={money} />
        </dl>
        <div className="sumTotal">
          <b>Total</b>
          <h2>{money(q.total)}</h2>
        </div>
        <dl>
          {d.paid > 0 && (
            <div>
              <dt>Already paid</dt>
              <dd>{money(d.paid)}</dd>
            </div>
          )}
          <div>
            <dt>To pay after you accept</dt>
            <dd>{q.now > 0 ? money(q.now) : "Nothing yet"}</dd>
          </div>
          {q.deposit > 0 && (
            <div>
              <dt>Refundable security deposit</dt>
              <dd>{money(q.deposit)}</dd>
            </div>
          )}
        </dl>
      </div>
      <p>Good until {longDay(q.until)}.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          accept({ name: f.get("name"), accepted: !!f.get("accepted") });
        }}
      >
        {q.terms && (
          <>
            <h2>{our.Booking} terms</h2>
            <p className="quoteTerms">{q.terms}</p>
          </>
        )}
        <label>
          Type your full name
          <input
            name="name"
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
          />
        </label>
        <label className="check">
          <input type="checkbox" name="accepted" required />
          {q.terms
            ? `I accept this quote and the ${our.booking} terms`
            : "I accept this quote"}
        </label>
        {message}
        <button className="primary" disabled={busy}>
          {busy ? "Sending…" : "Accept quote"}
        </button>
      </form>
      <p>
        Want a change?{" "}
        {d.email ? (
          <>
            Email <a href={"mailto:" + d.email}>{d.email}</a>
          </>
        ) : (
          "Contact " + d.store + "."
        )}
      </p>
    </>
  );
}
export default function Balance() {
  const [d, set] = useState(null),
    [message, tell] = useState(""),
    [busy, wait] = useState(false),
    [link, keep] = useState(null),
    [back, returned] = useState(""),
    // They accepted the quote on this visit.
    [accepted, took] = useState(false),
    top = useRef();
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
  // Back from Stripe with the phone's own Back: Safari shows this page as it was left, with
  // its buttons off and what was still to pay then.
  useEffect(() => {
    const again = (e) => e.persisted && location.reload();
    addEventListener("pageshow", again);
    return () => removeEventListener("pageshow", again);
  }, []);
  useEffect(() => {
    if (d) document.title = d.store;
  }, [d]);
  const money = (v) => currencyAmount(v, d?.currency || "USD");
  const due = d ? d.total - d.paid : 0,
    closed = d && ["Canceled", "Draft"].includes(d.status);
  async function pay(amount, hold) {
    wait(true);
    tell("");
    try {
      const v = await ask({ op: "online", link: true, ...link, amount, hold });
      if (v.url) return location.assign(v.url);
      tell(v.message);
      set(await ask({ op: "balance", ...link }));
    } catch (e) {
      tell(e.message);
    }
    wait(false);
  }
  async function accept(form) {
    wait(true);
    tell("");
    const { round, total } = d.quote,
      // The page begins with what happened, and that is where to read on.
      done = (v) => {
        set(v);
        took(true);
        setTimeout(() => top.current?.focus());
      };
    try {
      done(await ask({ op: "accept", ...link, ...form, round, total }));
    } catch (e) {
      // It may have got through although the answer was lost.
      const now = await ask({ op: "balance", ...link }).catch(() => null),
        state = now?.quote?.state;
      if (now && (now.status !== "Draft" || state === "accepted")) done(now);
      // Over, or taken back: the page itself says so.
      else if (now && state !== "open") set(now);
      else tell(e.message);
    }
    wait(false);
  }
  const said = message && (
    <p role="alert" ref={reveal}>
      {message}{" "}
      {d?.quote && (
        <button type="button" onClick={() => location.reload()}>
          Refresh
        </button>
      )}
    </p>
  );
  const our = words(d),
    inWords = (page) => <Words value={our}>{page}</Words>;
  return inWords(
    <main className="entry">
      <article className="balance">
        {back === "received" && (
          <p role="status" className="payNote">
            Thank you. Your payment went through
            {d && !d.unmailed ? ", and our email about it is on its way." : "."}
          </p>
        )}
        {/* The address stays the same after the store kept it or let it go. */}
        {back === "held" && (d?.held || !link) && (
          <p role="status" className="payNote">
            Thank you. Your security deposit is held on your card. You were not
            charged.
          </p>
        )}
        {back === "held" && d?.hold > 0 && (
          <p role="status" className="payNote">
            Thank you. It can take a minute until your deposit shows here.
          </p>
        )}
        {back === "canceled" && (
          <p role="status">
            {d?.hold
              ? "You were not charged. You can try again."
              : "Your payment was not finished. You can try again."}
          </p>
        )}
        {d && (
          <>
            <small>{d.store}</small>
            <h1 ref={top} tabIndex={-1}>
              {d.quote ? "Quote" : "Booking"} #{d.id}
            </h1>
            {accepted && !d.quote && d.status !== "Canceled" && (
              <p role="status" className="payNote">
                Your booking is reserved.
              </p>
            )}
            {d.start && <p>{spanText(d)}</p>}
            {d.quote ? (
              <Quote {...{ d, money, busy, accept }} message={said} />
            ) : (
              <div className="sum">
                <dl>
                  <Rows list={d.rows} money={money} />
                  {d.rows.length > 0 && (
                    <div>
                      <dt>Total</dt>
                      <dd>{money(d.total)}</dd>
                    </div>
                  )}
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
            )}
            {d.sign && back === "received" && (
              <p>One thing is left: your {our.booking} agreement.</p>
            )}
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
            {d.hold > 0 && (
              <>
                <p>
                  {d.store} asks for a refundable security deposit of{" "}
                  {money(d.hold)}. It is held on your card, not charged.
                </p>
                <button
                  className={d.options.length ? "" : "primary"}
                  disabled={busy}
                  onClick={() => pay(d.hold, true)}
                >
                  Hold {money(d.hold)} on my card
                </button>
              </>
            )}
            {(d.options.length > 0 || d.hold > 0) && <Secure store={d.store} />}
            {!closed && due > 0 && !d.options.length && (
              <p>
                Contact {d.email || d.store} to pay.{" "}
                {due < 50
                  ? "An amount this small cannot be paid by card."
                  : "This store is not taking card payments online right now."}
              </p>
            )}
            {d.quote?.state !== "open" && d.email && (
              <small>
                Questions? <a href={"mailto:" + d.email}>{d.email}</a>
              </small>
            )}
          </>
        )}
        {!d && !message && !back && <p role="status">Loading…</p>}
        {d?.quote?.state !== "open" && said}
      </article>
    </main>,
  );
}
