// The Emails page: every email Relay sends a store's customers by itself, who may get
// offers, the sign-up form that builds the list, and what was sent. Also the short history
// on an order and a customer (EmailHistory). The server side is server/email-pages.mjs.
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import * as I from "lucide-react";
import { Chip, Pill } from "./parts";
import countries from "./countries.json";
import {
  consentText,
  emailGroups,
  hourText,
  kindsFor,
  timingText,
} from "./emails";
import Announcements, { Counting, resultText } from "./Announcements";
import { SignupForm } from "./Signup";
import { ask } from "./Going";
import Fold from "./Fold";
import { outdated } from "./Outdated";
import TextHistory from "./TextHistory";
import { useWords } from "./useWords";
const EmailEditor = dynamic(() => import("./EmailEditor").catch(outdated), {
  ssr: false,
});

const day = (v) =>
    new Date(v).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  moment = (v) =>
    new Date(v).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

// Where an email stands: words, a colour and, when there is one, the reason.
function standing(m) {
  if (m.state === "queued")
    return m.tries >= 6
      ? ["Could not be sent", "bad", "Relay tried six times. Contact support."]
      : m.tries
        ? ["Trying again", "", "Next try " + moment(m.due)]
        : Date.parse(m.due) > Date.now() + 60000
          ? [
              "Waiting",
              "",
              "Goes out " +
                moment(m.due) +
                // Whoever pays on the page gets one email, about the payment.
                (["requested", "link"].includes(m.kind)
                  ? ", unless they pay by card first"
                  : ""),
            ]
          : ["On its way", "", ""];
  return {
    sent: ["Sent", "", ""],
    delivered: ["Delivered", "good", ""],
    bounced: ["Did not arrive", "bad", m.detail],
    failed: ["Did not arrive", "bad", m.detail],
    blocked: ["Not sent", "bad", m.detail],
    // What it said was not true any more, or there was newer news.
    dropped: ["Not needed", "", m.detail],
    complained: ["Marked as spam", "bad", m.detail],
  }[m.state];
}
function Letter({ m, to, open }) {
  const [text, tone, why] = standing(m);
  return (
    <details className="mail">
      <summary>
        <span className="grow">
          <b>{m.subject}</b>
          <small>
            {to ? m.recipient + " · " : ""}
            {m.name} · {moment(m.sent || m.created)}
          </small>
        </span>
        <Pill kind={tone || "quiet"}>{text}</Pill>
      </summary>
      {why && <p className="mailWhy">{why}</p>}
      <pre>{m.body}</pre>
      {open && m.booking != null && (
        <button type="button" onClick={() => open(m.booking)}>
          Open order #{m.booking}
        </button>
      )}
    </details>
  );
}

// The emails about one order, or to one customer with what they said about offers.
// `loaded` hears the list each time it comes in.
export function EmailHistory({ order, customer, loaded }) {
  const our = useWords(),
    [v, set] = useState(null),
    [error, fail] = useState(""),
    [how, note] = useState(null),
    [busy, wait] = useState(false);
  const query = order ? "?order=" + order : "?customer=" + customer;
  const load = () =>
    ask(query).then(
      (r) => {
        set(r);
        fail("");
        loaded?.(r.list);
      },
      (e) => fail(e.message),
    );
  useEffect(() => {
    load();
  }, [query]);
  const act = async (op, more) => {
    wait(true);
    try {
      await ask("", { op, space: v.space, email: v.email, ...more });
      note(null);
      await load();
    } catch (e) {
      fail(e.message);
    }
    wait(false);
  };
  if (error && !v)
    return (
      <p role="alert">
        {error}{" "}
        <button type="button" onClick={load}>
          Try again
        </button>
      </p>
    );
  if (!v) return null;
  return (
    <section className="mails">
      <h3>Emails</h3>
      {customer && v.email && (
        <div className="offersBox">
          <span>
            <b>
              {v.status === "Bounces"
                ? "Email to this address does not arrive"
                : v.gets
                  ? "Can get offers"
                  : v.status === "Unsubscribed"
                    ? "Does not want offers"
                    : "Not asked about offers yet"}
            </b>
            <small>
              {v.status === "Bounces"
                ? v.note + " Correct the address above, or try it once more."
                : v.status === "Customer"
                  ? `${our.A("person")} of yours who has not unsubscribed.`
                  : v.since
                    ? [
                        v.source,
                        day(v.since),
                        v.wording && "“" + v.wording + "”",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "Booking emails go out either way."}
            </small>
          </span>
          {v.edit && (
            <span className="row">
              {v.status === "Bounces" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("again")}
                >
                  Try this address again
                </button>
              )}
              {v.status === "Not asked" && how == null && (
                <button type="button" onClick={() => note("")}>
                  They agreed to offers
                </button>
              )}
              {!["Unsubscribed", "Bounces"].includes(v.status) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("leave")}
                >
                  They do not want offers
                </button>
              )}
            </span>
          )}
          {how != null && (
            <div className="row">
              <input
                aria-label="How they agreed"
                placeholder="How did they agree? For example: ticked the box on our paper form"
                value={how}
                maxLength={300}
                onChange={(e) => note(e.target.value)}
                onKeyDown={(e) => {
                  // The customer's own form is around this one.
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (how.trim()) act("join", { how, name: v.name });
                }}
              />
              <button
                type="button"
                disabled={busy || !how.trim()}
                onClick={() => act("join", { how, name: v.name })}
              >
                Save
              </button>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {v.list.length ? (
        v.list.map((m) => <Letter key={m.id} m={m} to={!!order} />)
      ) : (
        <p>No emails yet.</p>
      )}
    </section>
  );
}

// What was sent about an order, closed until someone wants it.
export function OrderMessages({ order }) {
  const [emails, set] = useState([]),
    [texts, setTexts] = useState([]),
    list = [...emails, ...texts],
    lost = list.filter((m) =>
      ["bounced", "failed", "blocked"].includes(m.state),
    ).length;
  return (
    <Fold
      icon="Mail"
      title="Emails and texts"
      count={list.length}
      alert={lost > 0 && lost + " did not arrive"}
    >
      <EmailHistory order={order} loaded={set} />
      <TextHistory order={order} loaded={setTexts} />
    </Fold>
  );
}

const tabs = [
  "Automatic emails",
  "Announcements",
  "Sent",
  "Email list",
  "Sign-up form",
];
export default function Emails({ d, tell, open, go, money }) {
  const [tab, turn] = useState(tabs[0]),
    [v, set] = useState(null),
    [error, fail] = useState(""),
    [edit, write] = useState(""),
    [busy, wait] = useState("");
  const space = d.workspace.space;
  const load = () =>
    ask("").then(
      (r) => {
        set(r);
        fail("");
      },
      (e) => fail(e.message),
    );
  useEffect(() => {
    load();
  }, []);
  const act = async (b, done, mark = b.op) => {
    wait(mark);
    try {
      const r = await ask("", { space, ...b });
      set(r);
      fail("");
      if (done) tell(done);
      return true;
    } catch (e) {
      fail(e.message);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      wait("");
    }
  };
  if (!v)
    return error ? (
      <div role="alert">
        {error} <button onClick={load}>Try again</button>
      </div>
    ) : (
      <p role="status">Loading…</p>
    );
  const show = (k) => {
      turn(k);
      fail("");
    },
    shared = { d, v, act, busy, tell, open, go, space, money, show, ask };
  return (
    <>
      <div className="chips">
        {tabs.map((k) => (
          <Chip key={k} on={tab === k} onClick={() => show(k)}>
            {k}
          </Chip>
        ))}
      </div>
      {!v.delivery && (
        <div className="payNote warnNote">
          <b>No email leaves this server yet.</b>
          <span>
            Email delivery is not set up on it. You can still prepare everything
            here.
          </span>
        </div>
      )}
      {v.paused && (
        <div className="payNote warnNote">
          <b>Relay paused your offers.</b>
          <span>
            Too many people marked them as spam. Booking emails go out as
            normal. Write to support from Business to turn offers back on.
          </span>
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {tab === tabs[0] && <Automatic {...shared} write={write} />}
      {tab === tabs[1] && <Announcements {...shared} />}
      {tab === tabs[2] && <Sent {...shared} />}
      {tab === tabs[3] && <People {...shared} />}
      {tab === tabs[4] && <Signups {...shared} />}
      {edit && (
        <EmailEditor
          key={edit}
          d={d}
          kind={edit}
          setup={v.kinds[edit]}
          owner={v.owner}
          close={() => write("")}
          saved={set}
        />
      )}
    </>
  );
}

function Automatic({ v, act, busy, write, go, d, money }) {
  const our = useWords();
  return (
    <>
      <div className="mailPage">
        <article className="mailHow">
          <form
            className="boxes"
            key={JSON.stringify([v.hours, v.address, v.country, v.review])}
            onSubmit={(e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              act(
                {
                  op: "settings",
                  ...f,
                  notify: !!f.notify,
                  from: Number(f.from),
                  to: Number(f.to),
                },
                "Email settings saved",
              );
            }}
          >
            <fieldset className="sheet" disabled={!v.owner}>
              <legend>How your emails go out</legend>
              <p>
                {our.People} see <b>{d.settings.name}</b>{" "}
                {v.from ? "at " + v.from : "as the sender"}, and their replies
                go to {d.settings.email || "your store email"}.
                {!d.settings.email && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => go("Settings")}
                  >
                    Add it in Settings
                  </button>
                )}
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  name="notify"
                  defaultChecked={v.notify}
                />
                Send booking emails and reminders
              </label>
              <div className="two">
                <label>
                  Reminders and offers go out from
                  <select name="from" defaultValue={v.hours.from}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hourText(h)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  until
                  <select name="to" defaultValue={v.hours.to}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h + 1}>
                        {hourText(h + 1)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                {v.zone.split("/").at(-1).replaceAll("_", " ")} time.
                Confirmations and receipts go out at once.
              </small>
              <div className="two">
                <label>
                  Postal address
                  <input
                    name="address"
                    maxLength={300}
                    autoComplete="street-address"
                    defaultValue={v.address}
                  />
                </label>
                <label>
                  Country
                  <select name="country" defaultValue={v.country}>
                    <option value="">Choose</option>
                    {v.country && !countries.includes(v.country) && (
                      <option>{v.country}</option>
                    )}
                    {countries.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                The law asks for your address at the foot of every offer. Your
                country decides who may get them
                {v.country && ": in your case, " + v.rule}. Announcements and
                Book again only go to people who signed up.
              </small>
              <label>
                Link to your review page
                <input
                  type="url"
                  name="review"
                  maxLength={500}
                  placeholder="https://"
                  defaultValue={v.review}
                />
                <small>For example your Google review link.</small>
              </label>
              {v.owner && (
                <button className="primary" disabled={!!busy}>
                  Save
                </button>
              )}
            </fieldset>
          </form>
        </article>
        <div className="mailKinds">
          {emailGroups.map((title, i) => (
            <article key={title}>
              <h2>{title}</h2>
              {Object.entries(kindsFor(our))
                .filter(([k, known]) => known.group === i && v.kinds[k])
                .map(([k, known]) => {
                  const own = v.kinds[k],
                    off = !known.offer && !v.notify;
                  return (
                    <div className="mailRow" key={k}>
                      <label className="check">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={known.name}
                          checked={own.on && !(known.offer && v.stop)}
                          disabled={!v.owner || !!busy || off}
                          onChange={(e) =>
                            act(
                              { op: "set", kind: k, on: e.target.checked },
                              known.name +
                                (e.target.checked ? " is on" : " is off"),
                            )
                          }
                        />
                      </label>
                      <span className="grow">
                        <b>
                          {known.name}
                          {known.offer && <Pill kind="violet">Offer</Pill>}
                        </b>
                        <small>
                          {known.when}
                          {known.timing && ": " + timingText(k, own.timing)}
                          {k === "balance" &&
                            (v.balanceDays == null
                              ? ". You have not chosen a number of days, so it only goes out by hand"
                              : " (" + v.balanceDays + ")")}
                          .
                        </small>
                        {v.results[k]?.sent > 0 && (
                          <small>
                            Last 12 months: {resultText(v.results[k], money)}
                          </small>
                        )}
                      </span>
                      <button onClick={() => write(k)}>
                        {v.owner ? "Edit" : "View"}
                        <span className="offscreen"> {known.name}</span>
                      </button>
                    </div>
                  );
                })}
            </article>
          ))}
          <p>
            <small>
              An offer is an email that asks for business. Offers start switched
              off, carry an unsubscribe link, and nobody gets more than one a
              week from you. The Welcome email and the unfinished booking email
              are the exceptions, because they asked for them.
              {v.stop && " " + v.stop} Payment links and invoices always go out.
              The sign-in and password emails for {our.people} are under
              Settings.
            </small>
          </p>
          <Counting />
        </div>
      </div>
    </>
  );
}

function Sent({ v, open }) {
  const our = useWords(),
    [show, pick] = useState("all"),
    [list, set] = useState(null),
    [more, left] = useState(false),
    [error, fail] = useState("");
  const load = async (before) => {
    try {
      const r = await ask(
        "?sent=" +
          show +
          (before ? "&before=" + encodeURIComponent(before) : ""),
      );
      set((old) => (before ? [...old, ...r.list] : r.list));
      left(r.list.length === 50);
      fail("");
    } catch (e) {
      fail(e.message);
    }
  };
  useEffect(() => {
    set(null);
    load();
  }, [show]);
  return (
    <article className="mailPane">
      <div className="row between">
        <h2>Sent in the last two years</h2>
        <div className="chips">
          {[
            ["all", "All"],
            [
              "problems",
              "Problems" +
                (v.month.problems ? " (" + v.month.problems + ")" : ""),
            ],
          ].map(([k, label]) => (
            <Chip key={k} on={show === k} onClick={() => pick(k)}>
              {label}
            </Chip>
          ))}
        </div>
      </div>
      <p>
        {v.month.sent} sent in the last 30 days. Announcements have their own
        tab.
        {v.delivery &&
          !v.tracked &&
          " This server does not hear back about deliveries yet, so “Sent” is the last step you see."}
      </p>
      {error && <p role="alert">{error}</p>}
      {!list && !error && <p role="status">Loading…</p>}
      {!!list?.length && (
        <div>
          {list.map((m) => (
            <Letter key={m.id} m={m} to open={open} />
          ))}
        </div>
      )}
      {list && !list.length && (
        <p>
          {show === "all"
            ? `Nothing yet. Emails to your ${our.people} appear here.`
            : "No problems."}
        </p>
      )}
      {more && (
        <button onClick={() => load(list.at(-1).created)}>Show more</button>
      )}
    </article>
  );
}

const lists = {
  offers: "Can get offers",
  joined: "Signed up",
  out: "Unsubscribed or bounced",
  all: "Everyone",
};
function People({ v, space, tell }) {
  const our = useWords(),
    [group, pick] = useState("offers"),
    [q, find] = useState(""),
    [r, set] = useState(null),
    [error, fail] = useState(""),
    [turn, again] = useState(0),
    [busy, wait] = useState(false);
  const query = "?list=" + group + (q ? "&q=" + encodeURIComponent(q) : "");
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(
      () =>
        ask(query).then(
          (v) => !stale && (set(v), fail("")),
          (e) => !stale && fail(e.message),
        ),
      q ? 300 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, turn]);
  const act = async (b, done) => {
    wait(true);
    try {
      await ask("", { space, ...b });
      tell(done);
      again((n) => n + 1);
      return true;
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  };
  return (
    <article className="mailPane">
      <p>
        {v.stop
          ? v.stop + " After that, offers can go to " + v.rule + "."
          : "Offers can go to " + v.rule + "."}
      </p>
      <div className="row">
        <div className="chips">
          {Object.entries(lists).map(([k, label]) => (
            <Chip key={k} on={group === k} onClick={() => pick(k)}>
              {label}
              {r?.counts && " " + r.counts[k]}
            </Chip>
          ))}
        </div>
        <div className="lookup">
          <I.Search />
          <input
            type="search"
            aria-label="Find a person"
            placeholder="Find a person"
            value={q}
            onChange={(e) => find(e.target.value)}
          />
        </div>
        <a className="button" href={"/emails" + query + "&export=1"}>
          <I.Download /> Export
        </a>
      </div>
      {error && <p role="alert">{error}</p>}
      {!r && !error && <p role="status">Loading…</p>}
      {!!r?.list.length && (
        <div>
          {r.list.map((p) => (
            <div className="mailRow" key={p.email}>
              <span className="grow">
                <b>{p.name || p.email}</b>
                <small>
                  {p.name && p.email + " · "}
                  {p.status === "Not asked"
                    ? "Not asked about offers yet"
                    : p.status === "Customer"
                      ? `${our.Person} of yours`
                      : p.status}
                  {p.since && " · " + day(p.since)}
                  {p.source && " · " + p.source}
                  {p.note && " · " + p.note}
                </small>
              </span>
              {p.status === "Bounces" && (
                <button
                  disabled={busy}
                  onClick={() =>
                    act(
                      { op: "again", email: p.email },
                      "Relay will email this address again",
                    )
                  }
                >
                  Try again
                </button>
              )}
              {!["Unsubscribed", "Bounces"].includes(p.status) && (
                <button
                  disabled={busy}
                  onClick={() =>
                    confirm("Stop offers to " + p.email + "?") &&
                    act(
                      { op: "leave", email: p.email },
                      "Taken off your offers",
                    )
                  }
                >
                  Stop offers
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {r && !r.list.length && <p>Nobody here{q && " by that name"} yet.</p>}
      {r && r.found > r.list.length && (
        <p>
          Showing {r.list.length} of {r.found}. Search for a name, or export the
          whole list.
        </p>
      )}
      <details>
        <summary>Add someone who agreed on paper or by phone</summary>
        <form
          className="boxes"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              await act(
                { op: "join", ...Object.fromEntries(new FormData(form)) },
                "Added to your list",
              )
            )
              form.reset();
          }}
        >
          <div className="two">
            <label>
              Email
              <input type="email" name="email" required maxLength={150} />
            </label>
            <label>
              Name
              <input name="name" maxLength={150} />
            </label>
          </div>
          <label>
            How they agreed
            <input
              name="how"
              required
              maxLength={300}
              placeholder="Ticked the box on our paper form"
            />
            <small>
              Kept with the date, in case someone ever asks why they get your
              emails.
            </small>
          </label>
          <button disabled={busy}>Add to the list</button>
        </form>
      </details>
    </article>
  );
}

function Signups({ d, v, act, busy, go }) {
  const our = useWords(),
    [f, set] = useState(v.signup),
    offer = v.coupons.find((c) => c.name === f.coupon)?.text || "",
    lost = f.coupon && !offer;
  const field = (k) => ({
    value: f[k],
    onChange: (e) => set({ ...f, [k]: e.target.value }),
  });
  const tick = (k, label) => (
    <label className="check">
      <input
        type="checkbox"
        checked={f[k]}
        disabled={!f[k] && !!v.stop}
        onChange={(e) => set({ ...f, [k]: e.target.checked })}
      />
      {label}
    </label>
  );
  return (
    <article className="mailPane">
      <div className="signupSetup">
        <form
          className="boxes"
          onSubmit={(e) => {
            e.preventDefault();
            act(
              { op: "signup", ...f, delay: Number(f.delay) },
              "Sign-up form saved",
            );
          }}
        >
          <fieldset className="sheet" disabled={!v.owner}>
            <legend>Build your email list from your store</legend>
            {v.stop && (
              <p className="payNote warnNote">
                <b>{v.stop}</b>
                <span>
                  {/address/.test(v.stop)
                    ? "It is under Automatic emails. People who sign up must be able to see who writes to them."
                    : "The sign-up form comes with offers."}
                </span>
              </p>
            )}
            {tick("popup", "Show a card after people have looked around")}
            {f.popup && (
              <label>
                Seconds before it shows
                <input
                  type="number"
                  inputMode="numeric"
                  min="3"
                  max="120"
                  required
                  {...field("delay")}
                />
                <small>
                  It never covers the cart or checkout, and someone who closes
                  it does not see it again for 30 days.
                </small>
                <small>
                  On a phone it is a slim bar at the bottom with a button that
                  opens the form. It also waits until people have scrolled past
                  the first screen.
                </small>
              </label>
            )}
            {tick("footer", "Show a form at the foot of the page")}
            <label>
              Thank them with a coupon
              <select {...field("coupon")}>
                <option value="">No coupon</option>
                {lost && (
                  <option value={f.coupon}>
                    {f.coupon} (cannot be used now)
                  </option>
                )}
                {v.coupons.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} · {c.text}
                  </option>
                ))}
              </select>
              <small>
                {v.noCodes
                  ? "Coupons are switched off in your store settings."
                  : "The Welcome email delivers the code."}{" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => go("Coupons")}
                >
                  Your coupons
                </button>
              </small>
            </label>
            <label>
              Title
              <input maxLength={80} required {...field("title")} />
            </label>
            <label>
              Text
              <textarea maxLength={300} required {...field("text")} />
            </label>
            <label>
              Button
              <input maxLength={30} required {...field("button")} />
            </label>
            {v.owner && (
              <button className="primary" disabled={!!busy}>
                {busy === "signup" ? "Saving…" : "Save"}
              </button>
            )}
          </fieldset>
        </form>
        <div className="signupPreview" aria-label="How it looks">
          <small>How it looks</small>
          <div className="signupCard still">
            <SignupForm
              demo
              v={{
                ...f,
                offer,
                consent: consentText(d.settings.name),
              }}
            />
          </div>
          <small>
            Checkout also has an “Email me offers” box while this form is on,
            unticked until the {our.person} ticks it.
          </small>
        </div>
      </div>
    </article>
  );
}
