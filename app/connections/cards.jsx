// The card "Card payments" on the Connections page: who takes the store's cards. For Square the
// owner copies one key there, pastes it here and presses one button. What it shows comes from
// server/square-card.mjs. Stripe opens the store's account on its own pages, and sends the owner
// back here (connect in server/cards.mjs).
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { ListRow, Note, Onward } from "../parts";
import { useWords } from "../useWords";
import { about } from "../Workspace";

const KEYS = "https://developer.squareup.com/apps",
  WANTED = "Production Access token",
  day = (v) =>
    new Date(v).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  // A day of the store, such as 2027-01-02.
  dayOf = (v) => day(v + "T12:00"),
  clock = (v) =>
    new Date(v).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }),
  Away = ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
// What a deposit or payment still needs, in a few words.
const said = {
  hold: (v, money) =>
    `${money(v.amount)} deposit on hold` +
    (v.until ? ` until ${dayOf(v.until)}` : ""),
  wait: (v, money) => `${money(v.amount)}, waiting for an answer`,
  refund: (v, money) => `${money(v.amount)} refund on its way`,
  page: (v, money) => `${money(v.amount)}, not known yet whether it was paid`,
};
const Open = ({ list, money }) => (
  <ul className="setList">
    {list.map((v, i) => (
      <li key={i}>
        <span>
          <b>#{v.id}</b>
          <small>{said[v.what](v, money)}</small>
        </span>
        <a className="link" href={"#Orders/" + v.id}>
          Open order
        </a>
      </li>
    ))}
  </ul>
);
// What has to happen with these before the store can leave Square. Only a deposit waits for the
// owner. `by` is who takes the cards now.
function Settle({ list, by, money }) {
  const holds = list.filter((v) => v.what === "hold").length;
  return (
    <>
      <Open {...{ list, money }} />
      <p>
        {[
          holds === 1 && "Release or keep the deposit on its order first.",
          holds > 1 && "Release or keep the deposits on their orders first.",
          list.length > holds &&
            (holds
              ? "The rest settles by itself."
              : "You have nothing to do for this. It settles by itself."),
          list.some((v) => v.what === "refund") &&
            "A refund can take up to 14 business days.",
          by === "square" && "You can stop taking cards meanwhile.",
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
    </>
  );
}
// What stays with a company that no longer takes the cards. Nothing if nothing is open.
function Stays({ by, list }) {
  const pages = list.filter((v) => v.what === "page"),
    holds = list.filter((v) => v.what === "hold").length,
    last = Math.max(...pages.map((v) => v.until || 0));
  if (!pages.length && !holds) return null;
  return (
    <>
      {pages.length > 0 && (
        <p>
          {pages.length === 1
            ? `1 card page of ${by} is open. It can still be paid`
            : `${pages.length} card pages of ${by} are open. They can still be paid`}
          {last > 0 && ` until ${clock(last)}`}.
        </p>
      )}
      {holds > 0 && (
        <p>
          {holds === 1
            ? `1 deposit is on hold at ${by}. Release or keep it on the order.`
            : `${holds} deposits are on hold at ${by}. Release or keep them on the order.`}
        </p>
      )}
    </>
  );
}
// Three steps at Square, one field and one button. `fresh` is a new key for a connection that is
// there already, `real` the one that takes the place of a test key.
function Key({ v, act, busy, fresh, real, back, money }) {
  const our = useWords(),
    [key, type] = useState(""),
    // The sentence of a refusal, and whether open money is why.
    [wrong, tell] = useState(""),
    [held, holds] = useState(false),
    trouble = useRef(),
    top = useRef();
  // On a phone the button that opened this may have stood far below.
  useEffect(() => {
    if (!back) return;
    top.current.focus({ preventScroll: true });
    top.current.scrollIntoView({ block: "center" });
  }, []);
  useEffect(() => {
    if (wrong) trouble.current?.scrollIntoView({ block: "center" });
  }, [wrong]);
  const instead = v.by === "stripe" && !fresh,
    title = real
      ? "Paste your real key"
      : fresh
        ? "Paste a new key from Square"
        : "Connect your Square account",
    away = back && (
      <button type="button" className="link" disabled={busy} onClick={back}>
        Not now
      </button>
    );
  // Said before anybody goes and gets a key.
  if (v.unready)
    return (
      <div className="fields">
        <h3 ref={top} tabIndex={-1}>
          {title}
        </h3>
        <Note
          kind="warn"
          icon={I.CircleAlert}
          title="Relay cannot take a key yet"
        >
          <p>{v.unready}</p>
        </Note>
        {away && <div className="row actions">{away}</div>}
      </div>
    );
  return (
    <form
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault();
        tell("");
        const r = await act(
          "connect",
          { key, use: !fresh || real === true },
          (text, e) => {
            tell(text);
            holds(!!e?.open);
          },
        );
        // What was typed is gone as soon as it works.
        if (r) type("");
      }}
    >
      <h3 ref={top} tabIndex={-1}>
        {title}
      </h3>
      <ol className="steps">
        <li>
          Open <Away href={KEYS}>your applications at Square</Away> and sign in
          with the Square account that should get the money. If there is no
          application yet, make one with any name.
        </li>
        <li>
          Open it. Choose “Credentials” on the left and “Production” at the top.
        </li>
        <li>In the box “{WANTED}” press “Show” and copy what stands there.</li>
      </ol>
      {instead && (
        <Note icon={I.Info} title="Square takes over from Stripe">
          <p>
            From now on {our.people} pay with Square. What was paid with Stripe
            stays there, and you refund it from the order as before.
          </p>
          <Stays by="Stripe" list={v.stripe.open} />
        </Note>
      )}
      <div className="fieldWith">
        <label className="box">
          {WANTED}
          <input
            type="password"
            value={key}
            onChange={(e) => type(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            aria-invalid={wrong ? true : undefined}
            aria-describedby={wrong ? "keyWrong" : "keyHint"}
          />
        </label>
        <small id="keyHint">
          Paste it here. Relay keeps it encrypted and never shows it again.
        </small>
      </div>
      {wrong && (
        <p role="alert" id="keyWrong" ref={trouble}>
          {wrong}
        </p>
      )}
      {wrong && held && v.square.open.length > 0 && (
        <Settle list={v.square.open} by={v.by} money={money} />
      )}
      <div className="row actions">
        <button className="primary" disabled={busy}>
          {busy
            ? "Asking Square…"
            : fresh && !real
              ? "Use this key"
              : "Turn on card payments"}
        </button>
        {away}
      </div>
      <small>
        This key opens your whole Square account. Relay only uses it for
        payments, holds and refunds of your {our.bookings}. “Replace” beside it
        at Square ends it at once.
      </small>
    </form>
  );
}
// Another location for the money. Those that cannot take the store's cards say so.
function Places({ list, now, act, busy, back }) {
  const [id, choose] = useState(
      list.some((p) => p.id === now && p.usable) ? now : "",
    ),
    [wrong, tell] = useState("");
  return (
    <form
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("choose", { location: id }, tell)) back();
      }}
    >
      <fieldset className="choices">
        <legend>Which location gets the money?</legend>
        {list.map((p) => (
          <label className="check" key={p.id}>
            <input
              type="radio"
              name="location"
              required
              disabled={!p.usable}
              checked={id === p.id}
              onChange={() => choose(p.id)}
            />
            <span>
              {[p.name, p.place].filter(Boolean).join(" · ")}
              {!p.usable && (
                <small>
                  {!p.active
                    ? "Closed at Square"
                    : p.cards
                      ? `Takes ${p.currency}`
                      : "Square does not let it take cards"}
                </small>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      {wrong && <p role="alert">{wrong}</p>}
      <div className="row actions">
        <button className="primary" disabled={busy || !id || id === now}>
          {busy ? "Asking Square…" : "Use this location"}
        </button>
        <button type="button" className="link" disabled={busy} onClick={back}>
          Cancel
        </button>
      </div>
    </form>
  );
}
export default function CardPayments({ v, act, busy, d, money, came, load }) {
  const our = useWords(),
    { square, stripe, by, chosen, state } = v,
    linked = square.state !== "off",
    several = square.places?.length > 1,
    // What is open below: the key, the locations or what keeps Square connected.
    [open, show] = useState(""),
    [going, go] = useState(false),
    [more, tell] = useState(""),
    // Stripe said that it still needs something, so the way there is offered.
    [unfinished, needs] = useState(false),
    // What "Check again" found, beside the button: on a phone the top of the card is far away.
    [looked, see] = useState(""),
    // Just turned on: the next thing to do is to look at it.
    [works, celebrate] = useState(false),
    // How often a key was taken. How the card stands now is at its top, and the button that was
    // pressed stood far below, where a phone would only show the end of it.
    [taken, take] = useState(0),
    whole = useRef(),
    needed = useRef(),
    trouble = useRef();
  useEffect(() => {
    if (taken)
      whole.current?.closest("article").scrollIntoView({ block: "start" });
  }, [taken]);
  useEffect(() => {
    if (open === "needed") needed.current?.focus();
  }, [open]);
  useEffect(() => {
    if (more) trouble.current?.scrollIntoView({ block: "center" });
  }, [more]);
  // Whatever changes here also changes the first steps, the menu and what the orders offer.
  const press = async (op, extra, fail) => {
    see("");
    const r = await act(op, extra, fail);
    if (r) {
      load?.(false);
      if (op === "check" && !r.message)
        see(
          r.card.state === state && r.card.line === v.line
            ? "Asked just now. Nothing has changed."
            : r.card.line,
        );
      if (op === "connect") {
        show("");
        // Not for a key that only took the place of another one.
        celebrate(!linked && r.card.by === "square" && !r.card.test);
        take((n) => n + 1);
      }
    }
    return r;
  };
  // Back from Stripe: whether everything is there is asked once, without a press.
  const asked = useRef(false);
  useEffect(() => {
    if (!came || asked.current || !stripe.account) return;
    asked.current = true;
    press("check", { by: "stripe" }).then(() => see(""));
  }, []);
  async function toStripe() {
    go(true);
    tell("");
    try {
      const r = await about("/pay", { op: "connect" }, d);
      if (r.url) return location.assign(r.url);
      needs(false);
      await press(
        ...(chosen === "stripe"
          ? ["check", { by: "stripe" }]
          : takes("stripe")),
      );
    } catch (e) {
      tell(e.message);
    }
    go(false);
  }
  // Back from Stripe's page with the browser's own button: the page is as it was left.
  useEffect(() => {
    const again = (e) => e.persisted && go(false);
    addEventListener("pageshow", again);
    return () => removeEventListener("pageshow", again);
  }, []);
  const takes = (company) => ["use", { by: company }],
    off = busy || going,
    useStripe = async () => {
      if (!stripe.account) return toStripe();
      let left;
      const r = await press(...takes("stripe"), (e) => (left = e));
      if (r) return;
      tell(left);
      needs(/still needs something/.test(left));
    },
    change = async () => {
      const count = square.open.filter((o) => o.what === "hold").length;
      if (
        confirm(
          `Use Stripe instead? From now on ${our.people} pay with Stripe. What was paid with Square stays there, and you refund it from the order as before.` +
            (count
              ? ` Release or keep the deposits on hold as before, too.`
              : ""),
        )
      )
        await useStripe();
    },
    stop = () =>
      confirm(
        `Stop taking cards? ${our.People} then ask you how to pay. Refunds and deposits on hold still work.`,
      ) && press("stop"),
    leave = () => {
      if (square.open.length && !square.test) {
        needed.current?.focus();
        return show("needed");
      }
      if (
        confirm(
          (by === "square"
            ? `Disconnect Square? ${our.People} can then not pay by card. `
            : "Disconnect Square? ") +
            (square.test
              ? "This was a test key, so no money is there."
              : !square.paid
                ? "Nothing was paid with it."
                : `What was paid with Square cannot be refunded from Relay any more, unless you paste a key of ${square.business} again.`) +
            ` Your ${our.bookings} stay as they are.`,
        )
      )
        press("disconnect");
    },
    // The key is what is missing, so its form is open.
    missing = state === "problem" && ["key", "sealed"].includes(square.fault),
    stripeWaits = state === "waiting" && chosen !== "square",
    offersStripe = v.offers.includes("stripe") || stripe.account;

  // Every plan can take cards. Without any, there is nothing to take them for.
  if (!v.allowed && !linked && !stripe.account)
    return (
      <Note
        kind="warn"
        icon={I.CircleAlert}
        title="Your plan needs attention first"
        action={
          <a className="button" href="/console#Subscription">
            Open Subscription
          </a>
        }
      >
        <p>Then you can turn on card payments here.</p>
      </Note>
    );
  const pasting = (fresh, real, back = () => show("")) => (
      <Key {...{ v, busy, fresh, real, back, money }} act={press} />
    ),
    fault = more && (
      <p role="alert" ref={trouble}>
        {more}
      </p>
    ),
    finish = (
      <button
        type="button"
        className="primary"
        disabled={off}
        onClick={toStripe}
      >
        {going ? "Opening Stripe…" : "Finish at Stripe"}
      </button>
    ),
    // Who wants neither company. The way back is to use one.
    alone = !by && !v.offline && (
      <button
        type="button"
        className="link"
        disabled={off}
        onClick={() => press("offline", { on: true })}
      >
        I collect payments myself
      </button>
    );
  if (open === "key") return pasting(linked);
  if (open === "real") return pasting(true, true);

  // Nothing yet: the two companies, each with the one button that starts it.
  if (state === "off")
    return (
      <div className="fields payWith" ref={whole}>
        <div>
          <ListRow
            icon={I.CreditCard}
            title="Square"
            note="The money goes to your Square account. You copy one key there and paste it here."
          >
            <button
              type="button"
              className="primary"
              disabled={off}
              onClick={() => show("key")}
            >
              Use Square
            </button>
          </ListRow>
          {offersStripe && (
            <ListRow
              icon={I.CreditCard}
              title="Stripe"
              note="Stripe opens an account for you on the way."
            >
              <button type="button" disabled={off} onClick={useStripe}>
                {going ? "Opening Stripe…" : "Use Stripe"}
              </button>
            </ListRow>
          )}
        </div>
        {fault}
        {alone}
        {square.former.length > 0 && <Former list={square.former} />}
      </div>
    );

  const place = square.place || square.business,
    // The rows about the connection to Square, whoever takes the cards.
    connection = linked && (
      <div>
        <ListRow
          icon={I.Store}
          title={place}
          note={
            by === "square" && !square.test
              ? "This location at Square gets the money."
              : `Your location at Square, ${square.business}.`
          }
        >
          {several && (
            <button
              type="button"
              className="small"
              disabled={off}
              onClick={() => show("places")}
            >
              Change
            </button>
          )}
        </ListRow>
        {open === "places" && (
          <Places
            list={square.places}
            now={square.location}
            act={press}
            busy={off}
            back={() => show("")}
          />
        )}
        <ListRow
          icon={I.KeyRound}
          title={`Key that ends in ${square.last4}`}
          note={
            (square.who === d.workspace.email
              ? ""
              : `Pasted by ${square.who}. `) +
            `Connected since ${day(square.since)}.`
          }
        >
          {!square.test && !missing && (
            <button
              type="button"
              className="small"
              disabled={off}
              onClick={() => show("key")}
            >
              New key
            </button>
          )}
        </ListRow>
      </div>
    );
  return (
    <div className="fields payWith" ref={whole}>
      {works && by === "square" && (
        <Note
          kind="good"
          icon={I.CircleCheck}
          title="That was all"
          action={
            <Onward
              href={"/?store=" + d.workspace.slug + "&preview"}
              target="_blank"
              rel="noreferrer"
            >
              See your store
            </Onward>
          }
        >
          <p>
            {d.workspace.privateStore
              ? "Nobody can book until you publish your store."
              : `Look at it as your ${our.people} do.`}
          </p>
        </Note>
      )}
      {fault}
      {by === "square" && square.test && (
        <Note
          kind="warn"
          icon={I.TriangleAlert}
          title="No real money moves"
          action={
            <button type="button" disabled={off} onClick={() => show("real")}>
              Paste the real key
            </button>
          }
        >
          <p>
            This is Square’s test key. Only test cards work, and anybody can pay
            with one. Paste your “{WANTED}” before you take real {our.bookings}.
          </p>
        </Note>
      )}
      {square.early && (
        <Note
          icon={I.Clock}
          title={`Square does not let ${square.business} take cards yet`}
        >
          <p>
            It often asks for a bank account or a proof of who you are. Relay
            looks again by itself and emails you once it does.
            {by === "stripe" &&
              " Stripe goes on taking your cards until you change it here."}
          </p>
          <Onward href={square.dashboard} target="_blank" rel="noreferrer">
            Open Square
          </Onward>
        </Note>
      )}
      {square.fault === "key" && square.open.length > 0 && (
        <>
          <p>
            Money is still open at Square. Paste a new key to settle it on the
            order.
          </p>
          <Open list={square.open} money={money} />
        </>
      )}
      {/* The form is open where the key is what is missing. */}
      {missing
        ? pasting(true, false, null)
        : square.fault &&
          !square.early && (
            <>
              {/* On top of the card it stands only while that is what matters. */}
              {state !== "problem" && <p>{square.problem}</p>}
              <div className="row actions">
                {square.places?.some(
                  (p) => p.usable && p.id !== square.location,
                ) &&
                  open !== "places" && (
                    <button
                      type="button"
                      className="primary"
                      disabled={off}
                      onClick={() => show("places")}
                    >
                      Choose another location
                    </button>
                  )}
                <Onward
                  href={square.dashboard}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Square
                </Onward>
              </div>
            </>
          )}
      {stripeWaits && (
        <Note
          kind="warn"
          icon={I.Clock}
          title="Stripe cannot take your cards yet"
          action={finish}
        >
          <p>
            It often asks for a bank account or a proof of who you are. You
            answer that on Stripe’s own pages.
          </p>
        </Note>
      )}
      {unfinished && !stripeWaits && (
        <div className="row actions">{finish}</div>
      )}
      {state === "paused" && (
        <div className="row actions">
          {linked ? (
            !square.fault && (
              <button
                type="button"
                className="primary"
                disabled={off}
                onClick={() => press(...takes("square"))}
              >
                Take cards with Square
              </button>
            )
          ) : (
            <button
              type="button"
              className="primary"
              disabled={off}
              onClick={() => show("key")}
            >
              Use Square
            </button>
          )}
          {offersStripe && !unfinished && (
            <button type="button" disabled={off} onClick={useStripe}>
              {going ? "Opening Stripe…" : "Take cards with Stripe"}
            </button>
          )}
          {alone}
        </div>
      )}
      {connection}
      {by === "square" && (
        <p>
          Give money back and keep deposits on the order here, not in Square.
          Otherwise the order shows the wrong amounts.
        </p>
      )}
      {by && !v.reserves && (
        <p>
          A card payment does not confirm a {our.booking} by itself. You can
          change that under <a href="#Settings">Settings</a>.
        </p>
      )}
      {by === "square" && !square.test && v.books && (
        <p>
          If another app sends your Square sales to QuickBooks as well, turn
          that off, or they count twice.
        </p>
      )}
      {square.quiet && (
        <p>Square has not answered lately. Relay asks again by itself.</p>
      )}
      {square.former.length > 0 && <Former list={square.former} />}
      {open === "needed" && (
        // Below the button that was pressed, and so out of sight for some.
        <div ref={needed} tabIndex={-1}>
          <Note kind="warn" icon={I.CircleAlert} title="Square is still needed">
            {/* Without a key nothing can be settled, and the list stands on top already. */}
            {square.fault === "key" ? (
              <p>Paste a new key, then settle the money that is still open.</p>
            ) : (
              <Settle list={square.open} by={by} money={money} />
            )}
          </Note>
        </div>
      )}
      <div className="row actions">
        {(by || square.early || (linked && square.fault)) && (
          <button
            type="button"
            disabled={off}
            onClick={() =>
              press("check", {
                by: linked && (by === "square" || square.fault) ? "square" : by,
              })
            }
          >
            {busy ? "Asking…" : "Check again"}
          </button>
        )}
        {(by === "stripe" || stripeWaits) &&
          (linked && !square.fault ? (
            <button
              type="button"
              disabled={off}
              onClick={() =>
                confirm(
                  `Use Square instead? From now on ${our.people} pay with Square. What was paid with Stripe stays there, and you refund it from the order as before.`,
                ) && press(...takes("square"))
              }
            >
              Use Square instead
            </button>
          ) : (
            !linked && (
              <button type="button" disabled={off} onClick={() => show("key")}>
                Use Square instead
              </button>
            )
          ))}
        {chosen === "square" && offersStripe && (
          <button type="button" disabled={off} onClick={change}>
            {going ? "Opening Stripe…" : "Use Stripe instead"}
          </button>
        )}
        {(by || state === "problem") && chosen !== "none" && (
          <button type="button" disabled={off} onClick={stop}>
            Stop taking cards
          </button>
        )}
        {linked && (
          <button
            type="button"
            className="danger"
            disabled={off}
            onClick={leave}
          >
            Disconnect Square
          </button>
        )}
      </div>
      {looked && <small role="status">{looked}</small>}
    </div>
  );
}
// Businesses at Square this store was connected to before.
const Former = ({ list }) => (
  <small>
    Payments that came through {list.map((v) => v.business).join(" and ")}{" "}
    before can only be refunded from Relay with a key of that business.
  </small>
);
