// The card for texts: connecting the store's own Twilio account, a test, and the words of
// each text. What it shows comes from the card in server/text-card.mjs.
import { useEffect, useId, useRef, useState } from "react";
import { Value } from "../DnsRecord";
import {
  countText,
  fillText,
  ownKinds,
  straight,
  STOP,
  textKindsFor,
} from "../texts";
import { useWords } from "../useWords";

// What to tell Twilio, which wants to know before it lets a number send.
function ForTwilio({ form }) {
  return (
    <details>
      <summary>Words for Twilio’s form</summary>
      <article className="record words">
        <dl>
          {Object.entries(form).map(([label, value]) => (
            <Value key={label} {...{ label, value }} />
          ))}
        </dl>
      </article>
    </details>
  );
}
// The numbers of the account, to choose one.
function Numbers({ list, busy, now, use }) {
  const [id, choose] = useState(list.length === 1 ? list[0].id : ""),
    chosen = list.find((n) => n.id === id);
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        use(id);
      }}
    >
      <fieldset className="choices">
        <legend>Your numbers</legend>
        {list.map((n) => (
          <label className="check" key={n.id}>
            <input
              type="radio"
              name="number"
              required
              checked={id === n.id}
              onChange={() => choose(n.id)}
            />
            {n.text} · {n.kind}
            {n.text === now && " · in use now"}
          </label>
        ))}
      </fieldset>
      {chosen?.busy && (
        <p>
          Texts to this number go to another service now. Relay will take them
          over.
        </p>
      )}
      {chosen?.kind === "Local" && (
        <small>
          If this number is in a Messaging Service at Twilio, keep “Defer to
          sender’s webhook” chosen there under Integration. Otherwise replies do
          not reach you.
        </small>
      )}
      <div className="row">
        <button className="primary" disabled={busy || !id}>
          {busy ? "Connecting…" : "Use this number"}
        </button>
      </div>
    </form>
  );
}
const Token = (props) => (
  <label>
    Auth Token
    <input
      type="password"
      autoComplete="off"
      spellCheck="false"
      required
      {...props}
    />
    <small>Relay stores it encrypted and never shows it again.</small>
  </label>
);
function Connect({ v, act, busy }) {
  const [sid, setSid] = useState(""),
    [token, setToken] = useState(""),
    [list, set] = useState(null);
  return (
    <div className="fields">
      <ol className="steps">
        <li>
          Make an account at{" "}
          <a href="https://www.twilio.com" target="_blank" rel="noreferrer">
            twilio.com
          </a>{" "}
          and upgrade it from the free trial. Twilio bills you, not Relay: about
          1 to 2 cents a text and 2 dollars a month for the number.
        </li>
        <li>
          Buy a number. In the US and Canada a toll-free number is the easiest
          to get approved.
        </li>
        <li>
          Ask Twilio to approve the number for texts. It asks what you send and
          how people agree: use the words below. Approval can take a week.
          <small>
            The tick box shows in your store as soon as you connect, so you can
            take the picture Twilio asks for.
          </small>
        </li>
        <li>
          Copy your Account SID and Auth Token from the first page of the Twilio
          Console.
        </li>
      </ol>
      <ForTwilio form={v.form} />
      <form
        className="fields"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await act("look", { sid, token });
          set(r?.numbers || null);
        }}
      >
        <label>
          Account SID
          <input
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            required
            value={sid}
            onChange={(e) => {
              setSid(e.target.value);
              set(null);
            }}
          />
          <small>Starts with AC.</small>
        </label>
        <Token
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            set(null);
          }}
        />
        {!list && (
          <div className="row">
            <button className="primary" disabled={busy}>
              {busy ? "Looking…" : "Find my numbers"}
            </button>
          </div>
        )}
      </form>
      {list && (
        <Numbers
          {...{ list, busy }}
          use={(number) => act("connect", { sid, token, number })}
        />
      )}
      {v.again && (
        <small>
          The words you wrote before are still here once you connect.
        </small>
      )}
    </div>
  );
}
const results = {
  queued: "Waiting to go out.",
  sending: "Sending. Twilio has not answered yet.",
  sent: "Sent. It can take a minute to arrive.",
  delivered: "Delivered.",
};
function Test({ v, act, busy, refresh }) {
  const [phone, set] = useState(""),
    [until, wait] = useState(0),
    t = v.test,
    open = !!t && ["queued", "sending", "sent"].includes(t.state);
  // Whether it arrived is heard from Twilio, seconds later.
  useEffect(() => {
    if (!open || until < Date.now()) return;
    const timer = setInterval(() => {
      if (Date.now() > until) return clearInterval(timer);
      refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [open, until]);
  return (
    <form
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("test", { phone })) wait(Date.now() + 60000);
      }}
    >
      <label>
        Your own mobile number
        <input
          type="tel"
          autoComplete="tel"
          required
          value={phone}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div className="row actions">
        <button className={v.state === "on" ? "" : "primary"} disabled={busy}>
          {busy ? "Sending…" : "Send test"}
        </button>
        {t && ["sending", "sent"].includes(t.state) && v.why === "test" && (
          <button type="button" disabled={busy} onClick={() => act("arrived")}>
            It arrived
          </button>
        )}
      </div>
      <p role="status">
        {t && (
          <>
            {t.phone}, {t.at}:{" "}
            <b>
              {results[t.state] ||
                (t.state === "failed" ? "Did not arrive. " : "Not sent. ") +
                  (t.why || "")}
            </b>
          </>
        )}
      </p>
    </form>
  );
}
// One text: a switch, how it reads, and its words. What somebody types stays theirs until
// they save it, whatever else on the page is saved meanwhile.
function Moment({ kind, v, act, busy, note }) {
  const our = useWords(),
    setup = v.kinds[kind],
    { name, when, fields, text: standard } = textKindsFor(our)[kind],
    [draft, write] = useState(null),
    area = useRef(),
    caret = useRef(null),
    id = useId(),
    text = draft ?? setup.text,
    reads = fillText(kind, text, v.sample, our);
  useEffect(() => {
    if (caret.current === null) return;
    area.current?.setSelectionRange(caret.current, caret.current);
    area.current?.focus();
    caret.current = null;
  });
  const put = (key) => {
    const { selectionStart: from, selectionEnd: to } = area.current,
      word = "{" + key + "}";
    caret.current = from + word.length;
    write(text.slice(0, from) + word + text.slice(to));
  };
  return (
    <li className="moment">
      <label className="check">
        <input
          type="checkbox"
          checked={setup.on}
          disabled={busy}
          onChange={(e) => act("save", { kind, on: e.target.checked })}
        />
        {name}
      </label>
      <small>
        {when}. {note}
      </small>
      <p className="reads">{reads}</p>
      {draft === null ? (
        <button
          type="button"
          className="link"
          aria-label={"Change the words of " + name}
          onClick={() => {
            caret.current = setup.text.length;
            write(setup.text);
          }}
        >
          Change the words
        </button>
      ) : (
        <form
          className="fields"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act("save", { kind, text })) write(null);
          }}
        >
          <label>
            Words
            <textarea
              ref={area}
              rows={4}
              maxLength={600}
              required
              value={text}
              aria-describedby={id}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <small>Relay adds: {STOP}</small>
          <small id={id}>{countText(reads)}</small>
          <div className="chips putIn" role="group" aria-label="Put in">
            {Object.entries(fields).map(([key, label]) => (
              <button
                type="button"
                className="chip"
                key={key}
                onClick={() => put(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="row actions">
            <button className="primary" disabled={busy || !text.trim()}>
              {busy ? "Saving…" : "Save words"}
            </button>
            {straight(text) !== standard && (
              <button type="button" onClick={() => write(standard)}>
                Undo my changes
              </button>
            )}
            <button type="button" onClick={() => write(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
function CallMe({ v, act, busy }) {
  const [draft, write] = useState(null),
    call = draft ?? v.call;
  return (
    <form
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("settings", { call })) write(null);
      }}
    >
      <label>
        Phone number to call you
        <input
          type="tel"
          maxLength={40}
          value={call}
          onChange={(e) => write(e.target.value)}
        />
        <small>
          Used by the texts that say where to call. People may also ring the
          number the texts come from. In Twilio you can forward its calls to
          your phone.
        </small>
      </label>
      {draft !== null && draft !== v.call && (
        <div className="row">
          <button disabled={busy}>{busy ? "Saving…" : "Save number"}</button>
        </div>
      )}
    </form>
  );
}
export default function Texts({ v, act, busy, d, refresh }) {
  const [token, setToken] = useState(""),
    [list, set] = useState(null);
  if (v.state === "off") return <Connect {...{ v, act, busy }} />;
  const other = async () => {
    const r = await act("look");
    set(r?.numbers || null);
  };
  return (
    <div className="fields">
      {v.needs === "token" && (
        <form
          className="fields"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act("connect", { token })) setToken("");
          }}
        >
          <Token value={token} onChange={(e) => setToken(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={busy}>
              {busy ? "Connecting…" : "Connect again"}
            </button>
          </div>
        </form>
      )}
      {v.country && <p>{v.country}</p>}
      {v.local && (
        <p>
          Relay runs on this computer, where Twilio cannot reach it. So Relay
          does not hear whether a text arrived or what people answer. STOP still
          works: Twilio itself sends them nothing more.
        </p>
      )}
      {!v.needs && (
        <section className="fields">
          <h3>Send a test text</h3>
          <Test {...{ v, act, busy, refresh }} />
        </section>
      )}
      {v.state !== "on" && v.why !== "test" && <ForTwilio form={v.form} />}
      <section className="fields">
        <h3>Your texts</h3>
        <ul className="moments">
          {ownKinds.map((kind) => (
            <Moment
              key={kind}
              {...{ kind, v, act, busy }}
              note={
                kind === "balance" &&
                d.settings.balanceDays == null &&
                "You have not chosen a number of days, so it only goes out when you press the button."
              }
            />
          ))}
        </ul>
        <small>
          Between {v.hours}, within the hours on your{" "}
          <a href="#Emails">Emails page</a> and never before 8 AM or after 9 PM.
          On our way goes at once.
        </small>
        <small>
          For bookings only. Offers and coupons by text need a different kind of
          permission, so leave them out.
        </small>
      </section>
      <CallMe {...{ v, act, busy }} />
      {list && (
        <Numbers
          {...{ list, busy }}
          now={v.number}
          use={async (number) =>
            (await act("connect", { number })) && set(null)
          }
        />
      )}
      <div className="row actions">
        {v.needs !== "token" && (
          <button type="button" disabled={busy} onClick={() => act("check")}>
            Check again
          </button>
        )}
        {v.needs !== "token" && !list && (
          <button
            type="button"
            className={v.needs === "number" ? "primary" : ""}
            disabled={busy}
            onClick={other}
          >
            Use another number
          </button>
        )}
        {v.state === "paused" ? (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => act("pause", { on: false })}
          >
            Turn texts back on
          </button>
        ) : (
          v.state !== "problem" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act("pause", { on: true })}
            >
              Pause texts
            </button>
          )
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            confirm("Disconnect Twilio? Texts stop. The history stays.") &&
            act("disconnect")
          }
        >
          Disconnect Twilio
        </button>
      </div>
    </div>
  );
}
