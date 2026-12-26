"use client";
// The page with Square's card field: a payment, or a hold for a security deposit. Which page it is
// stands behind "#" in the address, which browsers do not send to servers or other sites. The card
// itself is typed into a frame of Square: what comes out of it is a stand-in for the card, and that
// goes to the store. What the page says is worked out in says.js.
//
// Until the stand-in is sent nothing can have been charged. From then on only the server knows how
// it ended, so whatever else comes back, the page asks it, and never says "not charged" by itself.
import * as I from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Headline, land, Top } from "../../Answer";
import { colorsOf } from "../../look";
import { BottomBar, Field, Note } from "../../parts";
import { Secure } from "../../Sign";
import { words } from "../../words";
import { Words } from "../../useWords";
import {
  asked,
  backTo,
  cardPage,
  fieldStyle,
  LOST,
  NO_FIELD,
  OFFLINE,
  pageOf,
  refused,
  unheard,
  WAITS,
} from "./says";
import "../../checkout.css";
import "../../quote.css";
import "../../pay.css";

// Into view, and not behind the bar with the button.
const reveal = (el) => el?.scrollIntoView({ block: "center" });
const reload = () => location.reload();
// What the server says, or null where nobody can know whether it heard of it.
async function ask(b) {
  try {
    const r = await fetch("/pay/card/take", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
      signal: AbortSignal.timeout(WAITS.answer),
    });
    return { ok: r.ok, status: r.status, ...(await r.json()) };
  } catch {
    return null;
  }
}
const loaded = (src) =>
  window.Square
    ? Promise.resolve()
    : new Promise((done, failed) => {
        const script = document.createElement("script");
        Object.assign(script, { src, onload: done, onerror: failed });
        document.head.append(script);
      });
// Square's field, in the place for it. A look it does not take is no reason not to be paid.
async function fieldIn(place, d) {
  await loaded(d.script);
  const payments = window.Square.payments(d.app, d.location),
    look = getComputedStyle(place),
    style = fieldStyle((name) => look.getPropertyValue(name).trim());
  for (const options of [{ style }, undefined]) {
    let card;
    try {
      card = await payments.card(options);
      await card.attach("#" + place.id);
      return card;
    } catch (e) {
      await card?.destroy?.().catch(() => {});
      if (!options) throw e;
    }
  }
}

export default function CardPage() {
  const [d, set] = useState(null),
    // Why there is no page to show: {text, again}.
    [lost, lose] = useState(null),
    [error, tell] = useState(""),
    [long, takes] = useState(false),
    id = useRef(""),
    // The name they typed, and whether they pressed Pay and have no answer yet. Square's field is a
    // new one after that and the card has to be typed again, so the page says why.
    name = useRef(""),
    sent = useRef(false),
    look = async () => {
      const v = await ask({ op: "look", page: id.current });
      if (v?.ok) {
        set(v);
        // With words of its own where Square took another amount than was asked for.
        tell(
          v.error ||
            (sent.current && v.state === "open" ? unheard(v, true) : ""),
        );
      }
      return v;
    };
  useEffect(() => {
    id.current = pageOf(location.hash);
    if (id.current)
      look().then((v) => {
        if (v?.ok) return;
        const none = v?.status === 404;
        lose({ text: v?.error || OFFLINE, again: !none });
      });
    else lose({ text: LOST });
    // Back with the phone's own button Safari shows this page as it was left. And another link
    // opened in the same tab changes nothing but what stands behind "#".
    const back = (e) => e.persisted && reload();
    addEventListener("pageshow", back);
    addEventListener("hashchange", reload);
    return () => {
      removeEventListener("pageshow", back);
      removeEventListener("hashchange", reload);
    };
  }, []);
  useEffect(() => {
    if (d) document.title = d.store;
  }, [d?.store]);
  // Nobody knows yet how it ended: this page asks until somebody does.
  const state = d?.state;
  useEffect(() => {
    if (state !== "asking") return;
    let over, again;
    const later = () => {
        if (!over) again = setTimeout(() => look().then(later), WAITS.look);
      },
      usual = setTimeout(() => takes(true), WAITS.usual);
    takes(false);
    later();
    return () => {
      over = true;
      clearTimeout(again);
      clearTimeout(usual);
    };
  }, [state]);
  // It is paid. The phone's own Back does not lead here again.
  useEffect(() => {
    if (state === "done" && d.to) location.replace(d.to);
  }, [state]);
  // Sends the stand-in for the card.
  async function take(token) {
    sent.current = true;
    let v = await ask({ op: "pay", page: id.current, token });
    if (!v?.state) {
      const { error } = v || {};
      v = await look();
      if (v?.state === "open") v.error = error || unheard(v);
      else if (!v?.ok) v = { state: "asking" };
    }
    // Until then look() goes on asking.
    if (v.state !== "asking") sent.current = false;
    tell(v.error || "");
    set((was) => ({ ...was, ...v }));
  }
  const { theme, font, accent } = d?.look || {},
    v = d && cardPage(d, { long, error });
  return (
    <Words value={words(d)}>
      <main
        className={["linkPage tenant", theme, font].filter(Boolean).join(" ")}
        style={d ? colorsOf(accent) : undefined}
      >
        {d ? (
          <>
            <Top d={{ store: d.store, look: d.look }} title={d.store} />
            <section className={"answer cardPage " + v.kind} key={v.kind}>
              {d.test && (
                <Note
                  kind="warn"
                  icon={I.FlaskConical}
                  title="Test mode: no real money moves."
                />
              )}
              {v.kind === "open" ? (
                <Pay {...{ d, v, take, error, tell, name }} />
              ) : (
                <Became v={v} />
              )}
            </section>
          </>
        ) : (
          <section className="answer">
            {lost ? (
              <p role="alert">
                {lost.text}{" "}
                {lost.again && (
                  <button type="button" onClick={reload}>
                    Try again
                  </button>
                )}
              </p>
            ) : (
              <p role="status">Loading…</p>
            )}
          </section>
        )}
      </main>
    </Words>
  );
}
// The amount, the card and the button.
function Pay({ d, v, take, error, tell, name }) {
  const form = useRef(),
    place = useRef(),
    card = useRef(),
    // One press at a time, also for two that come before the button is drawn anew.
    at = useRef(false),
    // "" while Square's field loads, "ready" or "failed".
    [field, setField] = useState(""),
    // "bank" while Square looks at the card, and asks the bank if it has to; then "sent".
    [busy, work] = useState(""),
    [slow, drags] = useState(false);
  useEffect(() => {
    let gone;
    const late = setTimeout(() => {
      gone = true;
      setField("failed");
    }, WAITS.field);
    fieldIn(place.current, d).then(
      (v) => {
        if (gone) return v.destroy();
        clearTimeout(late);
        card.current = v;
        // "Enter" in the field.
        v.addEventListener?.("submit", () => form.current?.requestSubmit());
        setField("ready");
      },
      (e) => {
        console.error("Square's card field", e?.name || e);
        if (!gone) setField("failed");
      },
    );
    return () => {
      gone = true;
      clearTimeout(late);
      card.current?.destroy?.().catch(() => {});
    };
  }, []);
  async function pay(e) {
    e.preventDefault();
    if (at.current || field !== "ready") return;
    at.current = true;
    tell("");
    work("bank");
    name.current = new FormData(e.currentTarget).get("name");
    const drag = setTimeout(() => drags(true), WAITS.bank),
      r = await card.current.tokenize(asked(d, name.current)).catch(() => null);
    clearTimeout(drag);
    drags(false);
    if (r?.status === "OK" && r.token) {
      work("sent");
      await take(r.token);
    } else tell(refused(r));
    at.current = false;
    work("");
  }
  return (
    <>
      <Headline v={v} focus={land} />
      <p className="payAmount num">{v.amount}</p>
      <form className="card" id="pay" ref={form} onSubmit={pay}>
        <h2>Your card</h2>
        <Field label="Name on the card">
          <input
            name="name"
            defaultValue={name.current}
            required
            minLength={2}
            maxLength={100}
            autoComplete="cc-name"
            autoCapitalize="words"
            readOnly={!!busy}
          />
        </Field>
        {field === "failed" ? (
          <p role="alert">
            {NO_FIELD}{" "}
            <button type="button" onClick={reload}>
              Try again
            </button>
          </p>
        ) : (
          <div
            className={"cardField " + field}
            role="group"
            aria-label="Number, date and code of the card, and postal code"
          >
            {!field && <p role="status">Loading the card field…</p>}
            <div id="card" ref={place} />
          </div>
        )}
        {/* Not in the bar at the bottom: on a small phone that would cover the card. */}
        {error && !busy && (
          <p role="alert" ref={reveal}>
            {error}
          </p>
        )}
        {busy && !slow && (
          <p role="status">Your bank may ask whether it is you.</p>
        )}
        {slow && (
          <p role="status">
            Is nothing happening? You were not charged.{" "}
            <button type="button" className="link" onClick={reload}>
              Start again
            </button>
          </p>
        )}
      </form>
      <Secure store={d.store} by="square" />
      <BottomBar>
        <button
          className="primary"
          form="pay"
          disabled={!!busy || field !== "ready"}
        >
          {busy ? v.busy : v.pays}
        </button>
        {!busy && (
          <div className="answerMore">
            <a className="link" href={backTo(d, "canceled")}>
              Not now
            </a>
          </div>
        )}
      </BottomBar>
    </>
  );
}
// What became of it, or that nobody knows yet.
function Became({ v }) {
  return (
    <>
      <div role="status">
        <Headline v={v} good={v.good} focus={land} />
      </div>
      <BottomBar>
        {v.busy && (
          <button className="primary" disabled>
            {v.busy}
          </button>
        )}
        {v.leads &&
          (v.busy ? (
            <div className="answerMore">
              <a className="link" href={v.leads.href}>
                {v.leads.text}
              </a>
            </div>
          ) : (
            <a className="button primary" href={v.leads.href}>
              {v.leads.text}
            </a>
          ))}
      </BottomBar>
    </>
  );
}
