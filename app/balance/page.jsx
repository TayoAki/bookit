"use client";
// Where the link of an email leads: a quote to accept, or a booking with what is due, a
// button for each amount the customer can pay, and the rental agreement if it is not signed
// yet. The key stays in the address after "#", which browsers do not send to servers or
// other sites. What it all says is worked out in due.js.
import * as I from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Art from "../Art";
import { Act, Agreement, Headline, Notice, rowsOf } from "../Answer";
import { comesAndGoes, datesOf, linesOf, linkPage } from "../due";
import { colorsOf } from "../look";
import Modal from "../Modal";
import {
  BottomBar,
  CardHead,
  Field,
  Mark,
  MoneyRows,
  Note,
  Pill,
  ScreenHead,
  Written,
} from "../parts";
import { Secure } from "../Sign";
import { listAmount } from "../sums";
import { words } from "../words";
import { Words, useWords } from "../useWords";
import "../checkout.css";
import "../quote.css";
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
// The top of the page, with the way back to the store. A store that takes no bookings now has no
// page to go to. A computer has the store's name there, and what the page is below it.
function Top({ d, title }) {
  const { shop, look, store } = d,
    logo = look?.logo ? "/files?id=" + look.logo : "",
    cart = shop && (
      <a
        className="iconButton"
        href={shop + (shop.includes("?") ? "&" : "?") + "view=cart"}
        aria-label="Cart"
      >
        <I.ShoppingCart aria-hidden="true" />
      </a>
    );
  return (
    <>
      <div className="linkHead">
        <ScreenHead
          back={shop && (() => location.assign(shop))}
          mark={logo || undefined}
          title={title}
        >
          {cart}
        </ScreenHead>
      </div>
      <header className="linkTop">
        {logo && <Mark src={logo} />}
        <b className="grow">{shop ? <a href={shop}>{store}</a> : store}</b>
        {cart}
      </header>
    </>
  );
}
// The days, the items with their photos, and all else that is in the price.
function Booked({ d, v, children }) {
  const { items, rest } = linesOf(d),
    times = comesAndGoes(d);
  return (
    <section className="card booked">
      <CardHead
        title={datesOf(d) || "Price"}
        action={<Pill kind={v.pill.tone}>{v.pill.text}</Pill>}
      />
      {times && <p className="times">{times}</p>}
      {items.length > 0 && (
        <ul className="bookedItems">
          {items.map((l, i) => (
            <li key={i}>
              <Art p={l} />
              <div>
                <b>{l.name}</b>
                <small>{l.note}</small>
              </div>
              <b className="num">{listAmount(l.amount, d.currency)}</b>
            </li>
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <div className="others">
          <MoneyRows rows={rowsOf(rest, d.currency)} />
        </div>
      )}
      {children}
    </section>
  );
}
// The sums of the price, with the large one where it stands in the row.
const Totals = ({ list }) => (
  <dl className="moneyRows totals">
    {list.map((v) => (
      <div key={v.label} className={v.whole ? "total" : undefined}>
        <dt>{v.label}</dt>
        <dd>{v.text}</dd>
      </div>
    ))}
  </dl>
);
// What they answered the store, which is part of what they accept.
const Answers = ({ list }) => (
  <section className="card">
    <h2>Event details</h2>
    <dl className="answers">
      {list.map((a, i) => (
        <div key={i}>
          <dt>{a.text}</dt>
          <dd>{a.answer}</dd>
        </div>
      ))}
    </dl>
  </section>
);
const ACCEPT = "accept-quote";
// The form to accept a quote. Its button is in the bar at the bottom.
function Accept({ q, accept }) {
  const our = useWords(),
    [terms, read] = useState(false);
  return (
    <section className="card acceptCard">
      <h2>Accept your quote</h2>
      <form
        id={ACCEPT}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          accept({ name: f.get("name"), accepted: !!f.get("accepted") });
        }}
      >
        <Field label="Full name">
          <input
            name="name"
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
          />
        </Field>
        <div className="accepting">
          <input
            type="checkbox"
            name="accepted"
            id="accepted"
            required
            aria-labelledby="accepting"
          />
          <span id="accepting">
            <label htmlFor="accepted">
              {q.terms
                ? "I accept this quote and the "
                : "I accept this quote."}
            </label>
            {q.terms && (
              <button
                type="button"
                className="link"
                aria-haspopup="dialog"
                onClick={() => read(true)}
              >
                {our.booking} terms
              </button>
            )}
            {q.terms && "."}
          </span>
        </div>
      </form>
      {terms && (
        <Modal title={`${our.Booking} terms`} close={() => read(false)}>
          <Written text={q.terms} />
        </Modal>
      )}
    </section>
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
  // Stripe tells the store about a payment a moment after it sent the customer back.
  useEffect(() => {
    if (back !== "received" || !link) return;
    let tries = 0,
      was;
    const timer = setInterval(async () => {
      const v = await ask({ op: "balance", ...link }).catch(() => null);
      was ??= v?.paid;
      if (v) set(v);
      if (++tries === 20 || (v && v.paid !== was)) clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, [back, link]);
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
        {(d?.quote || (!d && link)) && (
          <button type="button" onClick={() => location.reload()}>
            Refresh
          </button>
        )}
      </p>
    ),
    our = words(d),
    look = d?.look || {};
  return (
    <Words value={our}>
      <main
        className={["linkPage tenant", look.theme, look.font]
          .filter(Boolean)
          .join(" ")}
        style={d ? colorsOf(look.accent) : undefined}
      >
        {d ? (
          <Page
            {...{ d, link, busy, pay, accept, said, top, back }}
            v={linkPage(d, { back, accepted })}
          />
        ) : (
          <section className="answer">
            {["received", "held"].includes(back) && !message ? (
              <div className="headline good" role="status">
                <span className="wentWell" aria-hidden="true">
                  <I.Check />
                </span>
                <h1>Thank you</h1>
                <p>
                  {back === "received"
                    ? "Your payment went through."
                    : "Your security deposit is held on your card. You were not charged."}
                </p>
              </div>
            ) : back === "canceled" && !message ? (
              <p role="status">
                Your payment was not finished. You can try again.
              </p>
            ) : (
              said || <p role="status">Loading…</p>
            )}
          </section>
        )}
      </main>
    </Words>
  );
}
function Page({ d, v, link, busy, pay, accept, said, top, back }) {
  const { quote: q } = d,
    our = useWords(),
    open = v.kind === "quote",
    contact = d.reach && {
      ...{ does: d.reach.does, href: d.reach.href, to: d.reach.to },
      text: "Contact " + d.store,
    },
    browse = d.shop && {
      ...{ does: "continue", href: d.shop },
      text: "Continue browsing",
    },
    // What there is to press, the first as the main button.
    acts = [
      ...v.pays.map((p) => ({ does: "pay", ...p })),
      v.guard &&
        !v.pays.length && {
          ...{ does: "pay", hold: true },
          ...{ amount: v.guard.amount, text: v.guard.button },
        },
    ].filter(Boolean),
    // Whoever has nothing to pay here reaches the store, or goes on looking.
    others = acts.length
      ? []
      : (v.kind === "paid" || v.good
          ? [browse, contact]
          : [contact, browse]
        ).filter(Boolean),
    [main, ...more] = [...acts, ...others],
    act = (b) => pay(b.amount, b.hold);
  return (
    <>
      <Top d={d} title={v.head} />
      <section className={"answer " + v.kind}>
        <Headline v={v} good={v.good} focus={top} />
        <Notice text={v.notice} back={back} />
        {q?.message && (
          <Note icon={I.MessageSquareText} title={`From ${d.store}`}>
            <span className="asTyped">{q.message}</span>
          </Note>
        )}
        <div className="answerCards">
          <div className="answerMain">
            {d.rows.length + v.totals.length > 0 && (
              <Booked {...{ d, v }}>
                {v.totals.length > 0 && <Totals list={v.totals} />}
                {v.note && <p className="under">{v.note}</p>}
              </Booked>
            )}
            {q?.answers?.length > 0 && <Answers list={q.answers} />}
          </div>
          <div className="answerSide">
            {open && <Accept {...{ q, accept }} />}
            {open && (
              <Note icon={I.TriangleAlert}>
                Availability is checked again when you accept. If an item is no
                longer free, the store will contact you.
              </Note>
            )}
            {v.hold && (
              <Note kind="warn" icon={I.Clock} title={v.hold.title}>
                {v.hold.text}
              </Note>
            )}
            {v.owes && (
              <Note icon={I.Info} title={`Contact ${d.store} to pay`}>
                {v.owes}
              </Note>
            )}
            {v.guard && (
              <section className="card">
                <h2>{v.guard.title}</h2>
                <p>{v.guard.text}</p>
                {v.pays.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => pay(v.guard.amount, true)}
                  >
                    {v.guard.button}
                  </button>
                )}
              </section>
            )}
            {d.sign && (
              <Agreement
                v={{
                  title: `${our.Booking} agreement`,
                  text:
                    acts.length > 0
                      ? `Read and sign the ${our.booking} agreement here.`
                      : `One thing is left: your ${our.booking} agreement.`,
                }}
                sign={{ slug: link.slug, id: link.id, key: link.key }}
                primary={!open && !main}
              />
            )}
            {acts.length > 0 && <Secure store={d.store} />}
            {(open || acts.length > 0) && (
              <p className="ask">
                {open ? "Want a change?" : "Questions?"}{" "}
                {contact ? (
                  <a href={contact.href}>
                    {contact.text} <span className="onWide">{contact.to}</span>
                  </a>
                ) : (
                  `Contact ${d.store}.`
                )}
              </p>
            )}
            {(open || main) && (
              <BottomBar>
                {said}
                {open ? (
                  <>
                    <button className="primary" form={ACCEPT} disabled={busy}>
                      {busy ? "Sending…" : "Accept quote"}
                    </button>
                    <small>No charge is made here.</small>
                  </>
                ) : (
                  <>
                    <Act main v={main} {...{ busy, act }} />
                    {more.length > 0 && (
                      <div className="answerMore">
                        {more.map((b) => (
                          <Act key={b.text} v={b} {...{ busy, act }} />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </BottomBar>
            )}
          </div>
        </div>
        {!open && !main && said}
      </section>
    </>
  );
}
