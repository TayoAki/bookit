// Quotes: what a customer reads after asking for one, and the part of a draft's page where
// staff answer it. The rules are in quotes.js; the customer accepts on app/balance.
import { useRef, useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import { date, left, total } from "./lib";
import { limitFull } from "./limit";
import { COPIES, firstPayment, quoteState, quoteUntil } from "./quotes";
import { useWords } from "./useWords";

const day = (v) =>
  new Date(v.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
// A moment, on the day it was here.
const dayOf = (at) =>
  new Date(at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

// The form that was sent is gone: a screen reader reads what became of it.
export const land = (el) => el?.focus({ preventScroll: true });
export function QuoteReceipt({ name, receipt, done }) {
  const our = useWords();
  return (
    <article className="receipt">
      <I.CircleCheck />
      <h1 ref={land} tabIndex={-1}>
        Quote request #{receipt.id} sent.
      </h1>
      <p>
        {receipt.mailed &&
          `We email a copy to ${receipt.mailed}, at most ${COPIES} a day. `}
        {name} will write back with a price. Nothing is booked yet.
      </p>
      <button onClick={done}>Browse {our.things}</button>
    </article>
  );
}

// The link to a quote, to send in a text or another app. Relay keeps no copy of it.
function QuoteLink({ link }) {
  const [copied, copy] = useState(false),
    field = useRef();
  return (
    <div className="quoteLink">
      <label>
        Link to this quote
        <input
          ref={field}
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <button
        type="button"
        onClick={async () => {
          field.current.select();
          try {
            await navigator.clipboard.writeText(link);
          } catch {
            // An old browser, or one that does not allow it.
            if (!document.execCommand("copy")) return;
          }
          copy(true);
        }}
      >
        {copied ? <I.Check /> : <I.Copy />}
        Copy link
      </button>
      <small role="status">
        {copied && "Copied. Anyone with this link can accept the quote."}
      </small>
    </div>
  );
}

// `x` is the order as its page was opened; what was sent since is in `d`.
export function QuotePanel({ d, x, send, busy, money, warning, error }) {
  const [dialog, open] = useState(""),
    [link, keep] = useState(""),
    [said, say] = useState(""),
    our = useWords();
  const o = d.orders.find((v) => v.id === x.id) || x,
    may = ["Owner", "Manager", "Clerk"].includes(d.workspace.kind),
    person = d.people.find((p) => p.id === o.c) || {},
    q = o.quote,
    today = date();
  if (o.declined)
    return (
      <section className="quotePanel screenOnly">
        <h3>Quote request</h3>
        <p>Declined on {dayOf(o.declined.at)}.</p>
        {o.declined.message && <p>“{o.declined.message}”</p>}
      </section>
    );
  if (o.status !== "Draft") return null;
  const items = new Map(d.products.map((p) => [p.id, p])),
    short = o.lines.flatMap((l) => {
      const p = items.get(l.id),
        free = p ? Math.max(0, left(d, p, o.start, o.end, o.id, o)) : 0;
      return p?.service || free >= l.qty
        ? []
        : [l.name + " (" + free + " left of " + l.qty + " asked)"];
    }),
    full = limitFull(d, o, items, { omit: o.id }),
    signing = ["sent", "viewed"].includes(o.agreement?.status),
    state = q && q.status !== "withdrawn" && quoteState(o, today),
    now = firstPayment(d.settings, o);
  if (!may && !o.asked && !state && !signing) return null;
  const leave = () => {
    if (busy) return;
    open("");
    error("");
  };
  const give = async (email, message) => {
    const data = await send(
      { op: "sendQuote", id: o.id, email, message },
      "",
      true,
    );
    if (!data) return;
    keep(data.quoteLink || "");
    say(email ? "We emailed it to " + person.email + "." : "");
    open("");
  };
  const stands = {
    open: (
      <p>
        {q?.emailed ? "Quote sent " : "Quote link made "}
        {q && day(q.sentAt)}, good until {q && day(q.until)}.
      </p>
    ),
    ended: (
      <p>
        This quote ended on {q && day(q.until)}. Send it again if the{" "}
        {our.person} still wants it.
      </p>
    ),
    changed: (
      <p role="alert">
        This draft changed after the quote was sent, so the {our.person} cannot
        accept it. Send it again.
      </p>
    ),
    accepted: (
      <p role="alert">
        {q?.name || `The ${our.person}`} accepted on {q?.at && dayOf(q.at)}. Not
        reserved: {q?.problem}
      </p>
    ),
  };
  return (
    <section className="quotePanel screenOnly">
      <h3>{o.asked ? "Quote request" : "Quote"}</h3>
      {o.asked && (
        <p>
          {person.name} asked for this quote on {dayOf(o.asked)}.
        </p>
      )}
      {o.askDelivery && (
        <p role="alert">
          Delivery is not priced yet: {o.askDelivery} Edit the order, set the
          delivery price and save it.
        </p>
      )}
      {short.length > 0 && <p>Not free on these dates: {short.join(", ")}.</p>}
      {full && <p>{full}</p>}
      {stands[state]}
      {signing && <p>A quote is out for signature.</p>}
      {said && <p role="status">{said}</p>}
      {link && state === "open" && <QuoteLink link={link} />}
      {may && (
        <div className="row actions">
          {!signing && (
            <button
              type="button"
              className={state === "open" ? "" : "primary"}
              disabled={busy || !!o.askDelivery || o.start < today}
              onClick={() => open("send")}
            >
              {state ? "Send again" : "Email quote"}
            </button>
          )}
          {state === "open" && !link && (
            <button type="button" disabled={busy} onClick={() => give(false)}>
              Make a new link
            </button>
          )}
          {o.asked && !o.paid && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => open("decline")}
            >
              Decline
            </button>
          )}
        </div>
      )}
      {may && o.start < today && (
        <small>
          This {our.booking} starts in the past. Change its dates to send a
          quote.
        </small>
      )}
      {may &&
        d.workspace.signing &&
        d.workspace.contracts?.includes("quote") && (
          <small>
            An emailed quote covers the price and your {our.booking} terms, not
            your contracts. Send it for signature to include them.
          </small>
        )}
      {dialog === "send" && (
        <Modal title="Email quote" close={leave} typed="">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              give(
                !!person.email,
                new FormData(e.currentTarget).get("message"),
              );
            }}
          >
            <dl className="quoteSum">
              {[
                ["Total", money(total(o))],
                o.paid > 0 && ["Already paid", money(o.paid)],
                now > 0 &&
                  now < total(o) && ["To pay after they accept", money(now)],
                !!o.deposit && ["Security deposit", money(o.deposit)],
                ["Good until", day(quoteUntil(o, today))],
                person.email && ["Goes to", person.email],
              ]
                .filter(Boolean)
                .map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
            </dl>
            {!person.email && (
              <p>
                {person.name} has no email address. Make a link and send it
                yourself.
              </p>
            )}
            <label>
              Message to the {our.person} (optional)
              <textarea
                name="message"
                data-focus
                maxLength={1000}
                defaultValue={q?.message}
              />
            </label>
            <div className="row actions">
              <button className="primary" disabled={busy}>
                {busy ? "Sending…" : person.email ? "Email quote" : "Make link"}
              </button>
              {person.email && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={(e) =>
                    give(false, e.currentTarget.form.elements.message.value)
                  }
                >
                  Make a link instead
                </button>
              )}
            </div>
            {warning}
          </form>
        </Modal>
      )}
      {dialog === "decline" && (
        <Modal title="Decline request" close={leave} typed="">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              send(
                {
                  op: "declineQuote",
                  id: o.id,
                  message: f.get("message"),
                  email: !!f.get("email"),
                },
                "Request declined",
              );
            }}
          >
            <label>
              Message to the {our.person} (optional)
              <textarea name="message" data-focus maxLength={1000} />
            </label>
            {person.email && (
              <label className="check">
                <input type="checkbox" name="email" defaultChecked />
                Email the {our.person}
              </label>
            )}
            <button className="danger" disabled={busy}>
              {busy ? "Saving…" : "Decline request"}
            </button>
            {warning}
          </form>
        </Modal>
      )}
    </section>
  );
}
