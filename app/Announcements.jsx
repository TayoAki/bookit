// The Announcements tab of the Emails page: one email to a group of the people who signed up.
// The owner writes it, picks the group and the time, and watches it go out; a manager reads
// along and sends tests. The server side is server/announcements.mjs.
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import * as I from "lucide-react";
import { hourText, kindsFor } from "./emails";
import { newsChanged } from "./Going";
import { outdated } from "./Outdated";
import { pushStep } from "./here";
import { useWords } from "./useWords";
const EmailEditor = dynamic(() => import("./EmailEditor").catch(outdated), {
  ssr: false,
});
const A_MINUTE = 20; // how many leave, see WAITING in server/announcements.mjs

const people = (n) => n + (n === 1 ? " person" : " people");
// Days and times as the store has them, wherever its owner is.
const dayIn = (zone, v) =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date(v)),
  dayText = (zone, v, more) =>
    new Date(v).toLocaleDateString("en-US", {
      timeZone: zone,
      month: "short",
      day: "numeric",
      ...(dayIn(zone, v).slice(0, 4) !== dayIn(zone, Date.now()).slice(0, 4)
        ? { year: "numeric" }
        : {}),
      ...more,
    }),
  hourIn = (zone, v) =>
    Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        hour: "2-digit",
        hourCycle: "h23",
      }).format(new Date(v)),
    ),
  timeText = (zone, v) =>
    new Date(v)
      .toLocaleTimeString("en-US", {
        timeZone: zone,
        hour: "numeric",
        minute: "2-digit",
      })
      .replace(":00", "");
const soon = (zone, v) => {
  const day = dayIn(zone, v),
    now = Date.now();
  return (
    (day === dayIn(zone, now)
      ? "today"
      : day === dayIn(zone, now + 86400000)
        ? "tomorrow"
        : dayText(zone, v, { weekday: "short" })) +
    " at " +
    timeText(zone, v)
  );
};
// Where an announcement stands, in words and a colour.
function standing(a, zone) {
  const late = Date.parse(a.due) <= Date.now(),
    so = (text) =>
      a.stop
        ? "Waiting. " + a.stop
        : a.opens
          ? text + " " + soon(zone, a.opens) + "."
          : "";
  return {
    draft: () => ["Draft", ""],
    scheduled: () =>
      late
        ? [so("Starts") || "Starting now.", ""]
        : ["Goes out " + soon(zone, a.due) + ".", ""],
    sending: () => [
      a.sent +
        " of about " +
        people(a.about) +
        " so far. " +
        (so("Continues") || "Sending now."),
      "",
    ],
    sent: () =>
      a.sent
        ? [
            "Sent " + dayText(zone, a.ended) + " to " + people(a.sent) + ".",
            "good",
          ]
        : ["Ended " + dayText(zone, a.ended) + ". Nobody got it.", ""],
    stopped: () => [
      "Stopped " +
        dayText(zone, a.ended) +
        (a.sent ? " after " + people(a.sent) : "") +
        ". " +
        a.note,
      "",
    ],
  }[a.state]();
}
const names = {
  draft: "Draft",
  scheduled: "Scheduled",
  sending: "Sending",
  sent: "Sent",
  stopped: "Stopped",
};
const stateName = (a) =>
  a.state === "sent" && !a.sent ? "Ended" : names[a.state];
// How it stands after an operation that worked, also when the answer got lost.
const after = {
  newsSend: ["scheduled", "sending", "sent"],
  newsBack: ["draft"],
  newsStop: ["stopped"],
};
const moving = (a) =>
  a.state === "sending" ||
  (a.state === "scheduled" && Date.parse(a.due) <= Date.now() + 60000);
// What it brought in. Nothing is said where there is nothing to say. An announcement (`news`)
// says how many got it by itself.
export function resultText(v, money, news) {
  if (!v?.sent && !v?.bad) return "";
  return [
    !news && v.sent > 0 && v.sent + " sent",
    v.bad > 0 && v.bad + " did not arrive",
    news && v.spam > 0 && v.spam + " marked as spam",
    v.booked > 0 &&
      v.booked +
        (v.booked === 1 ? " booking" : " bookings") +
        " · " +
        money(v.money),
  ]
    .filter(Boolean)
    .join(" · ");
}

export default function Announcements(props) {
  const { v, ask, money } = props,
    zone = v.zone,
    [open, go] = useState(null), // the announcement on the page, as its own page
    [list, set] = useState(null),
    [error, fail] = useState(""),
    top = useRef();
  const load = () =>
    ask("?news=1").then(
      (r) => {
        set(r.list);
        fail("");
      },
      (e) => fail(e.message),
    );
  useEffect(() => {
    if (!open) load();
  }, [!open]);
  const going = !open && list?.some(moving);
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => !document.hidden && load(), 20000);
    return () => clearInterval(timer);
  }, [going]);
  const [waiting, wait] = useState(false);
  const enter = async (job) => {
    if (waiting) return;
    wait(true);
    try {
      go(await job());
      fail("");
    } catch (e) {
      fail(e.message);
    }
    wait(false);
  };
  // An open one is a step in the browser's history, so the phone's Back button leads to the
  // list. The editor adds a step of its own on top.
  const step = useRef(),
    why = useRef("");
  useEffect(() => {
    if (!open) return;
    const on = () => history.state === 0,
      went = () => {
        if (on()) return; // the editor was closed
        step.current = false;
        go(null);
        set(null);
        if (why.current) props.tell(why.current);
        why.current = "";
        // Whoever works with the keyboard goes on from the top of the list.
        setTimeout(() => top.current?.focus(), 0);
      };
    step.current = true;
    pushStep(0);
    window.addEventListener("popstate", went);
    return () => {
      window.removeEventListener("popstate", went);
      if (step.current && on()) history.back(); // left through another tab
    };
  }, [!open]);
  if (open)
    return (
      <Announcement
        key={open.id}
        {...props}
        first={open}
        go={go}
        leave={(done = "") => {
          why.current = done;
          history.back();
        }}
      />
    );
  return (
    <article className="pad mailPane">
      <div className="row between">
        <h2 ref={top} tabIndex={-1}>
          Announcements
        </h2>
        {v.owner && (
          <button
            className="primary"
            disabled={waiting}
            onClick={() =>
              enter(() => ask("", { op: "newsSave", space: props.space }))
            }
          >
            <I.Plus /> Write an announcement
          </button>
        )}
      </div>
      <p>
        One email to a group of the people who signed up for your offers. Nobody
        gets more than one offer a week from you.
      </p>
      <Stop v={v} />
      {error && (
        <p role="alert">
          {error}{" "}
          {!list && (
            <button type="button" onClick={load}>
              Try again
            </button>
          )}
        </p>
      )}
      {!list && !error && <p role="status">Loading…</p>}
      {!!list?.length && (
        <div>
          {list.map((a) => {
            const [text, tone] = standing(a, zone);
            return (
              <div className="mailRow newsRow" key={a.id}>
                <span className="grow">
                  <b>{a.title}</b>
                  <small>{a.state !== "draft" && text}</small>
                  <small>{resultText(a, money, true)}</small>
                </span>
                <span className={"mailState " + tone}>{stateName(a)}</span>
                <button
                  disabled={waiting}
                  onClick={() => enter(() => ask("?news=" + a.id))}
                >
                  Open<span className="offscreen"> {a.title}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
      {list && !list.length && <p>No announcements yet.</p>}
      <Counting />
    </article>
  );
}
const Stop = ({ v }) =>
  v.stop && !v.paused ? (
    <div className="payNote warnNote">
      <b>{v.stop}</b>
      <span>
        {/address/.test(v.stop)
          ? "It is under Automatic emails. You can write announcements before that, but not send them."
          : "You can write announcements before that, but not send them."}
      </span>
    </div>
  ) : null;
export const Counting = () => (
  <p>
    <small>
      A booking counts for an email when the same address books within 14 days
      after getting it. If they got several, the last one counts. Canceled
      bookings do not count. Relay does not track who opens or clicks.
    </small>
  </p>
);

function Announcement({
  d,
  v,
  ask,
  money,
  space,
  tell,
  first,
  go,
  leave,
  show,
}) {
  const our = useWords(),
    [a, set] = useState(first),
    [error, fail] = useState(""),
    [busy, wait] = useState(""),
    [writing, write] = useState(false),
    [more, fill] = useState(null), // the button and coupon, while they are written
    [who, group] = useState(first.audience),
    [count, tally] = useState(first.count),
    [counting, wonder] = useState(false),
    // One that was planned and changed back keeps its day, or it would go out at once.
    planned =
      first.state === "draft" && Date.parse(first.due) > Date.now()
        ? first.due
        : null,
    [day, date] = useState(planned ? dayIn(v.zone, planned) : ""),
    [time, clock] = useState(
      Math.max(
        v.hours.from,
        Math.min(planned ? hourIn(v.zone, planned) : 10, v.hours.to - 1),
      ),
    ),
    top = useRef(),
    alert = useRef(),
    turn = useRef(0),
    ready = useRef(false),
    unsaved = useRef(null);
  const zone = v.zone,
    editable = v.owner && a.state === "draft",
    at = day ? { day, hour: time } : {};
  useEffect(() => {
    top.current.focus();
    // Whoever leaves right after a change still has it saved.
    return () => unsaved.current?.();
  }, []);
  // The button that was pressed may be far below what went wrong, on a phone above all.
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "center" });
  }, [error]);
  const take = (r) => {
    turn.current++;
    set(r);
    if (r.audience) group(r.audience);
    if (r.count) tally(r.count);
    wonder(false);
    return r;
  };
  const reload = () => {
    const mine = turn.current;
    return ask("?news=" + a.id).then((r) => {
      if (mine === turn.current) take(r);
      return r;
    });
  };
  // Looks again by itself while something happens elsewhere.
  const live = moving(a) || a.state === "scheduled";
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(
      () => !document.hidden && reload().catch(() => {}),
      15000,
    );
    return () => clearInterval(timer);
  }, [live]);
  // Who gets it is saved as it is chosen, and counted for the day it goes out.
  const wanted = JSON.stringify([who, at]);
  useEffect(() => {
    if (!ready.current) {
      ready.current = true;
      return;
    }
    if (!editable || !valid(who)) return;
    const mine = ++turn.current;
    wonder(true);
    const save = () => {
      unsaved.current = null;
      ask("", { op: "newsSet", space, id: a.id, audience: who, ...at }).then(
        (r) => {
          if (mine !== turn.current) return;
          tally(r.count);
          wonder(false);
          fail("");
        },
        (e) => {
          if (mine !== turn.current) return;
          wonder(false);
          tally(null);
          fail(e.message);
        },
      );
    };
    unsaved.current = save;
    const timer = setTimeout(save, 400);
    return () => clearTimeout(timer);
  }, [wanted]);
  const run = async (op, body, done) => {
    if (busy) return;
    wait(op);
    fail("");
    try {
      const r = await ask("", { op, space, id: a.id, ...body });
      if (done) done(r);
      else take(r);
      if (after[op]) newsChanged();
      return r;
    } catch (e) {
      // It may have worked all the same, or changed in another window: show it as it is.
      const now = await reload().catch(() => {});
      if (now && after[op]?.includes(now.state)) return now;
      fail(e.message);
    } finally {
      wait("");
    }
  };
  const [text, tone] = standing(a, zone),
    results = resultText(a, money, true),
    n = count?.people || 0,
    stopped = !!v.stop;
  const send = () =>
    confirm(
      (day ? "Schedule “" : "Send “") +
        a.title +
        "” to about " +
        people(n) +
        "? You can stop it " +
        (day ? "before and " : "") +
        "while it is going out.",
    ) &&
    run("newsSend", { audience: who, rev: a.rev, ...at }).then(
      (r) => r && top.current.focus(),
    );
  return (
    <>
      <div className="row between newsHead">
        <button disabled={!!busy} onClick={() => leave()}>
          <I.ArrowLeft /> Announcements
        </button>
        <span className={"mailState " + tone}>{stateName(a)}</span>
      </div>
      <h2 ref={top} tabIndex={-1} className="newsTitle">
        {a.title}
      </h2>
      <Stop v={v} />
      {error && (
        <p role="alert" ref={alert}>
          {error}
        </p>
      )}
      {a.state !== "draft" && (
        <article className="pad mailPane">
          <p role="status">{text}</p>
          {results && a.state !== "sending" && <p>{results}</p>}
          {a.state === "sending" && (
            <progress
              max={a.about || 1}
              value={a.sent}
              aria-label="How far it is"
            />
          )}
          {a.missed > 0 && <Problems id={a.id} spam={a.spam} ask={ask} />}
          {v.owner && (
            <div className="row">
              {a.state === "scheduled" && (
                <button
                  disabled={!!busy}
                  onClick={() =>
                    run("newsBack").then((r) => {
                      if (r?.state !== "draft") return;
                      const soon = Date.parse(r.due) > Date.now();
                      date(soon ? dayIn(zone, r.due) : "");
                      if (soon) clock(hourIn(zone, r.due));
                    })
                  }
                >
                  Change it
                </button>
              )}
              {["scheduled", "sending"].includes(a.state) && (
                <button
                  disabled={!!busy}
                  onClick={() =>
                    confirm(
                      a.state === "scheduled"
                        ? "Cancel this announcement? Nobody gets it."
                        : "Stop now? People who already got it keep it.",
                    ) && run("newsStop")
                  }
                >
                  {a.state === "scheduled" ? "Cancel it" : "Stop sending"}
                </button>
              )}
              {["sent", "stopped"].includes(a.state) && (
                <button
                  disabled={!!busy}
                  onClick={() => run("newsCopy", {}, go)}
                >
                  Use it again
                </button>
              )}
            </div>
          )}
        </article>
      )}
      <article className="pad mailPane">
        <h3>{editable ? "1. Message" : "Message"}</h3>
        <p className="newsText">{a.text}</p>
        <p>
          <small>
            {a.online
              ? "Button: " + (a.button || `See our ${our.things}`)
              : "No button, because your store is offline."}
            {a.coupon && " · Coupon: " + a.coupon}
          </small>
        </p>
        <div className="row">
          <button
            onClick={() => {
              fill({ button: a.button, coupon: a.coupon });
              write(true);
            }}
          >
            {!editable
              ? "View the email"
              : a.written
                ? "Change it"
                : "Write it"}
          </button>
        </div>
      </article>
      <article className="pad mailPane">
        <h3>{editable ? "2. Who gets it" : "Who gets it"}</h3>
        {editable ? <Group d={d} who={who} group={group} /> : <p>{a.group}.</p>}
        {(editable || a.state === "scheduled" || a.state === "draft") && (
          <div className="newsCount" aria-busy={counting}>
            <p role="status">
              {editable && !valid(who) ? (
                "Choose a number of months from 1 to 60."
              ) : counting ? (
                "Counting…"
              ) : !count ? (
                "We could not count them. Change something to try again."
              ) : n ? (
                <>
                  <b>{people(n)}</b> will get it.
                </>
              ) : (
                <b>
                  {Object.values(count.out).some(Boolean)
                    ? "Nobody in this group can get it."
                    : "Nobody fits this group. Choose a wider one."}
                </b>
              )}
            </p>
            {count && !counting && <LeftOut {...count.out} show={show} />}
          </div>
        )}
      </article>
      {editable && (
        <article className="pad mailPane">
          <h3>3. When</h3>
          <fieldset className="newsWhen">
            <legend className="offscreen">When it goes out</legend>
            <label className="check">
              <input
                type="radio"
                name="when"
                checked={!day}
                onChange={() => date("")}
              />
              As soon as possible
            </label>
            <label className="check">
              <input
                type="radio"
                name="when"
                checked={!!day}
                onChange={() => date(dayIn(zone, Date.now() + 86400000))}
              />
              On a day
            </label>
          </fieldset>
          {day && (
            <div className="two newsDay">
              <label>
                Day
                <input
                  type="date"
                  required
                  value={day}
                  min={dayIn(zone, Date.now())}
                  max={dayIn(zone, Date.now() + 364 * 86400000)}
                  onChange={(e) => e.target.value && date(e.target.value)}
                />
              </label>
              <label>
                Time
                <select
                  value={time}
                  onChange={(e) => clock(Number(e.target.value))}
                >
                  {Array.from(
                    { length: v.hours.to - v.hours.from },
                    (_, i) => v.hours.from + i,
                  ).map((h) => (
                    <option key={h} value={h}>
                      {hourText(h)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <small>
            {day
              ? v.zone.split("/").at(-1).replaceAll("_", " ") + " time. "
              : v.opens
                ? "It starts when your sending hours begin, " +
                  soon(zone, v.opens) +
                  ". "
                : ""}
            {n > 0 && pace(n, v, day ? time : null)}
          </small>
          {!a.written && <p>Write your message first.</p>}
          <div className="row newsSend">
            <button
              disabled={!!busy}
              onClick={() =>
                run(
                  "test",
                  {
                    kind: "news",
                    subject: a.subject,
                    body: a.body,
                    button: a.button,
                    coupon: a.coupon,
                  },
                  (r) => tell(r.message),
                )
              }
            >
              <I.Send /> {busy === "test" ? "Sending…" : "Send me a test"}
            </button>
            <button
              className="primary"
              disabled={
                !!busy || counting || stopped || !a.written || !n || !valid(who)
              }
              onClick={send}
            >
              {busy === "newsSend"
                ? "One moment…"
                : (day ? "Schedule" : "Send") +
                  (n ? (day ? " for " : " to ") + people(n) : "")}
            </button>
          </div>
          <div className="row">
            <button
              className="link"
              disabled={!!busy}
              onClick={() =>
                confirm("Delete this draft?") &&
                run("newsDelete", {}, () => {
                  unsaved.current = null;
                  leave("Draft deleted");
                })
              }
            >
              Delete this draft
            </button>
          </div>
        </article>
      )}
      {!editable && a.state === "draft" && (
        <p>
          <small>Only the owner of the business can change or send this.</small>
        </p>
      )}
      {writing && (
        <EmailEditor
          d={d}
          kind="news"
          title={editable ? "Announcement" : a.title}
          when={kindsFor(our).news.when}
          back="Announcement"
          setup={{ subject: a.subject, body: a.body }}
          owner={editable}
          saveOp="newsSave"
          more={{ id: a.id, ...more }}
          extra={(change) => (
            <div className="two">
              <label>
                Button
                <input
                  maxLength={30}
                  disabled={!editable}
                  placeholder={`See our ${our.things}`}
                  value={more.button}
                  onChange={(e) => {
                    fill({ ...more, button: e.target.value });
                    change();
                  }}
                />
                <small>
                  {a.online
                    ? "It opens your store."
                    : "It opens your store, so it stays out while the store is offline."}
                </small>
              </label>
              <label>
                Coupon
                <select
                  disabled={!editable}
                  value={more.coupon}
                  onChange={(e) => {
                    fill({ ...more, coupon: e.target.value });
                    change();
                  }}
                >
                  <option value="">None</option>
                  {more.coupon &&
                    !v.coupons.some((c) => c.name === more.coupon) && (
                      <option value={more.coupon}>
                        {more.coupon} (cannot be used now)
                      </option>
                    )}
                  {v.coupons.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} · {c.text}
                    </option>
                  ))}
                </select>
                <small>
                  Shown as “Your code: SPRING (10% off)”. Sending stops if the
                  coupon runs out.
                </small>
              </label>
            </div>
          )}
          close={() => write(false)}
          saved={(r) => {
            // The group on the page may be newer than the one that came along.
            set({ ...r, audience: who });
            return "Saved. Nothing goes out until you send it.";
          }}
        />
      )}
      {["sent", "stopped", "sending"].includes(a.state) && <Counting />}
    </>
  );
}
const valid = (who) =>
  who.who !== "customers" ||
  who.months == null ||
  (Number.isInteger(who.months) && who.months >= 1 && who.months <= 60);
// How long it takes, as Relay sends a few at a time.
function pace(n, v, from) {
  const minutes = Math.ceil(n / A_MINUTE);
  if (minutes < 5) return "It takes a few minutes.";
  const now = hourIn(v.zone, Date.now()),
    left = v.hours.to - (from ?? (v.opens ? v.hours.from : now)),
    hours = Math.round(minutes / 60);
  return (
    "It takes about " +
    (minutes < 60
      ? Math.ceil(minutes / 5) * 5 + " minutes"
      : hours + (hours === 1 ? " hour" : " hours")) +
    (minutes > left * 60 ? " and goes on the next day." : ".")
  );
}
function LeftOut({ unasked, unsubscribed, bounced, recent, show }) {
  const parts = [
    unasked && unasked + (unasked === 1 ? " has" : " have") + " not signed up",
    unsubscribed && unsubscribed + " unsubscribed",
    bounced &&
      bounced +
        (bounced === 1
          ? " has an address that does not work"
          : " have an address that does not work"),
    recent && recent + " got an offer from you in the last 7 days",
  ].filter(Boolean);
  return (
    <>
      {parts.length > 0 && <p>Left out: {parts.join(", ")}.</p>}
      {unasked > 0 && (
        <>
          <p>
            <small>
              Announcements only go to people who said yes themselves. Your
              sign-up form asks the others. People who agreed on paper or by
              phone can be added to your email list.
            </small>
          </p>
          <div className="row">
            {["Sign-up form", "Email list"].map((k) => (
              <button
                key={k}
                type="button"
                className="link"
                onClick={() => show(k)}
              >
                {k}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
// Everyone who signed up, or the past customers among them, by what they booked and when.
function Group({ d, who, group }) {
  const our = useWords(),
    past = who.who === "customers",
    items = who.items || [],
    kinds = who.categories || [],
    [chosen, choose] = useState(items.length + kinds.length > 0),
    [q, find] = useState(""),
    match = (name) => name.toLowerCase().includes(q.trim().toLowerCase());
  // Chosen ones that were renamed or deleted since stay in the list, to be taken out.
  const all = [
    ...[
      ...new Set([
        ...d.products.map((p) => p.category).filter(Boolean),
        ...kinds,
      ]),
    ]
      .sort()
      .map((k) => ({
        key: "k" + k,
        name: k,
        list: "categories",
        id: k,
        note: d.products.some((p) => p.category === k)
          ? "Category"
          : "Not a category any more",
      })),
    ...items
      .filter((id) => !d.products.some((p) => p.id === id))
      .map((id) => ({
        key: "p" + id,
        name: "Deleted item",
        list: "items",
        id,
      })),
    ...d.products.map((p) => ({
      key: "p" + p.id,
      name: p.name,
      list: "items",
      id: p.id,
    })),
  ];
  const set = (v) =>
      group({ who: "customers", items, categories: kinds, ...who, ...v }),
    picked = { items, categories: kinds };
  return (
    <>
      <p>Everyone who signed up for your offers.</p>
      <label className="check">
        <input
          type="checkbox"
          checked={past}
          onChange={(e) =>
            group(
              e.target.checked
                ? { who: "customers", items: [], categories: [], months: null }
                : { who: "joined" },
            )
          }
        />
        Only past {our.people}
      </label>
      {past && (
        <div className="newsFilters">
          <fieldset className="newsWhen">
            <legend>Who booked</legend>
            <label className="check">
              <input
                type="radio"
                name="rented"
                checked={!chosen}
                onChange={() => {
                  choose(false);
                  set({ items: [], categories: [] });
                }}
              />
              Anything
            </label>
            <label className="check">
              <input
                type="radio"
                name="rented"
                checked={chosen}
                onChange={() => choose(true)}
              />
              Chosen items or categories
            </label>
          </fieldset>
          {chosen && (
            <fieldset className="newsPick">
              <legend>
                {items.length + kinds.length
                  ? items.length + kinds.length + " chosen"
                  : "Choose at least one, or it is anything"}
              </legend>
              <input
                type="search"
                aria-label="Find an item or category"
                placeholder="Find an item or category"
                value={q}
                onChange={(e) => find(e.target.value)}
              />
              <div className="picker">
                {all
                  .filter((r) => picked[r.list].includes(r.id) || match(r.name))
                  .slice(0, 200)
                  .map((r) => (
                    <label className="check" key={r.key}>
                      <input
                        type="checkbox"
                        checked={picked[r.list].includes(r.id)}
                        disabled={
                          !picked[r.list].includes(r.id) &&
                          picked[r.list].length >= 100
                        }
                        onChange={(e) =>
                          set({
                            [r.list]: e.target.checked
                              ? [...picked[r.list], r.id]
                              : picked[r.list].filter((id) => id !== r.id),
                          })
                        }
                      />
                      <span>
                        {r.name}
                        {r.note && <small> {r.note}</small>}
                      </span>
                    </label>
                  ))}
              </div>
            </fieldset>
          )}
          <fieldset className="newsWhen">
            <legend>Last booking</legend>
            <label className="check">
              <input
                type="radio"
                name="last"
                checked={who.months == null}
                onChange={() => set({ months: null })}
              />
              Any time
            </label>
            <label className="check">
              <input
                type="radio"
                name="last"
                checked={who.months != null}
                onChange={() => set({ months: 6 })}
              />
              Some time ago
            </label>
          </fieldset>
          {who.months != null && (
            <label className="newsMonths">
              Months without a booking
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="60"
                value={who.months}
                onChange={(e) =>
                  set({
                    months: e.target.value === "" ? "" : Number(e.target.value),
                  })
                }
              />
              <small>Leaves out anyone with a booking coming up.</small>
            </label>
          )}
        </div>
      )}
    </>
  );
}
function Problems({ id, spam, ask }) {
  const [list, set] = useState(null),
    [error, fail] = useState("");
  return (
    <details
      onToggle={(e) =>
        e.currentTarget.open &&
        ask("?news=" + id + "&problems=1").then(
          (r) => (set(r.list), fail("")),
          (e) => fail(e.message),
        )
      }
    >
      <summary>Who did not get it{spam > 0 && " or marked it as spam"}</summary>
      {error && <p role="alert">{error}</p>}
      {!list && !error && <p role="status">Loading…</p>}
      {list?.map((m) => (
        <div className="mailRow" key={m.id}>
          <span className="grow">
            <b>{m.recipient}</b>
            <small>{m.detail || "Relay could not send it."}</small>
          </span>
        </div>
      ))}
    </details>
  );
}
