import { useEffect, useMemo, useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import CountBack from "./Returns";
import Jobs, { Days } from "./CrewJobs";
import CrewStop from "./CrewStop";
import { HandOver, Money } from "./OrderLife";
import { OrderFiles } from "./Photos.jsx";
import Standing from "./Standing";
import { Workspace } from "./Workspace";
import { storeDay } from "./jobs";
import { useTitle } from "./pages";
import { Onward } from "./parts";
import { photoUrl } from "./photos";
import { crewsOf, dayStops, planRun } from "./stops";
// The crew somebody chose to look at stays chosen on their phone.
const kept = {
  get: () => {
    try {
      return localStorage.relayCrew || "";
    } catch {
      return "";
    }
  },
  set: (id) => {
    try {
      localStorage.relayCrew = id;
    } catch {}
  },
};
// The head of every screen of a crew: the store's mark or the way back, and whose jobs these
// are. That name also opens their account.
function Head({ d, tag, account, title, back }) {
  const [gone, lose] = useState(false),
    { logo, name } = d.settings;
  return (
    <header className="crewHead">
      {back ? (
        <>
          <button type="button" aria-label="Back" onClick={back}>
            <I.ChevronLeft />
          </button>
          <h2>{title}</h2>
        </>
      ) : (
        <>
          <span className="crewMark">
            {logo && !gone ? (
              <img
                src={photoUrl(logo, true)}
                alt={name}
                onError={() => lose(true)}
              />
            ) : (
              <I.ArrowUpRight aria-hidden="true" />
            )}
          </span>
          <b>relay / crew</b>
        </>
      )}
      {account ? (
        <button
          type="button"
          className="crewTag"
          aria-label={tag + ", your account"}
          onClick={account}
        >
          <span>{tag}</span>
        </button>
      ) : (
        <span className="crewTag">
          <span>{tag}</span>
        </span>
      )}
    </header>
  );
}
// The whole app for a crew member: the day's stops, what to bring, and marking it done. The
// server sends nothing else (app/api/crew.js).
export default function Crew({ d, send, busy, money, warning, notice, form }) {
  const [m, open] = useState(""),
    [chosen, choose] = useState({}),
    // The stop whose own screen is open. What is done from there opens on top of it.
    [at, look] = useState(null),
    // Without a day it is today's, also when today becomes tomorrow.
    [other, go] = useState(""),
    [picked, pick] = useState(kept.get),
    today = storeDay(d),
    day = other || today,
    // As it is now, when somebody else changed it while it is open.
    now = (o) => ({ ...o, ...d.orders.find((v) => v.id === o.id) }),
    x = now(chosen),
    who = (o) => d.people.find((p) => p.id === o.c),
    close = () => !busy && open(""),
    show = (name, o = {}) => {
      choose(o);
      open(name);
    },
    // Closes the dialog once it is saved; a refused change stays open with its reason. `seen`
    // tells the server which version of the order this crew went by.
    act = async (b, message) => {
      const status = b.op === "status",
        saved = await send(
          status
            ? { ...b, seen: d.orders.find((o) => o.id === b.id)?.mark }
            : b,
          message,
        );
      if (!saved) return;
      open("");
      // This stop is over, and the next one is on the list.
      if (status) look(null);
    };
  const crews = crewsOf(d.settings),
    // A sign-in that belongs to one crew. Without a name, that crew was removed.
    tie = d.workspace.crew,
    mine = crews.find((c) => c.id === tie),
    list = useMemo(
      () =>
        dayStops({ ...d, today }, day).filter((v) => !tie || v.crew === tie),
      [d, day, today, tie],
    ),
    groups = crews.length
      ? [...crews, { id: null, name: "No crew yet" }]
      : [{ id: null, name: "" }],
    choice =
      !tie &&
      crews.length > 1 &&
      groups.find((g) => (g.id || "none") === picked),
    // One run for each crew that has stops: the best order Relay finds, or the office's.
    runs = useMemo(
      () =>
        groups
          .filter((g) => !choice || g.id === choice.id)
          .map((g) => ({ ...g, stops: list.filter((v) => v.crew === g.id) }))
          .filter((g) => g.stops.length)
          .map((g) => ({ ...g, run: planRun(d, g.stops) })),
      [d, list, choice?.id],
    ),
    tag =
      mine?.name ||
      (choice || crews[0] ? choice?.name || "All crews" : "Account"),
    // The stop as it is now. One that went to somebody else meanwhile stays as it was read.
    open_ = at && {
      ...at,
      ...runs
        .flatMap(({ run }) =>
          run.stops.map((v) => ({ v, order: run.stops.map((v) => v.key) })),
        )
        .find(({ v }) => v.key === at.v.key),
    },
    submit = (label) => (
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : label}
      </button>
    ),
    screen = {
      d,
      day,
      today,
      money,
      busy,
      show,
      who,
      // Once the plan is over the server takes no change, so nothing is offered that is one.
      viewer: d.workspace.kind === "Viewer" || !!d.workspace.standing?.over,
    };
  // A day is read from its beginning. In braces: a browser may give back a promise here, which
  // React would take for something to call.
  useEffect(() => {
    scrollTo(0, 0);
  }, [day, picked]);
  useTitle("Your jobs", d.settings.name);
  return (
    <div className="crew">
      <Head {...{ d, tag }} account={() => show("Workspace")} />
      <main>
        <Standing d={d} />
        {!m && !at && warning}
        {tie && !mine ? (
          <>
            <h1>Your jobs</h1>
            <article className="card pad">
              <p>
                Your crew was removed. Ask the owner to choose a crew for you.
              </p>
            </article>
          </>
        ) : (
          <Jobs
            {...screen}
            {...{ runs, groups, choice }}
            name={mine?.name || choice?.name || ""}
            days={() => show("Days")}
            pick={(id) => {
              pick(id);
              kept.set(id);
            }}
            look={(v, order) => look({ v: { ...v, o: v.o }, order })}
          />
        )}
        <p className="crewFoot">
          {d.settings.name}
          <button className="link" onClick={() => show("Workspace")}>
            Account
          </button>
        </p>
      </main>
      {open_ && (
        <Modal
          title={"Order #" + open_.v.o.id}
          className="crewScreen"
          close={() => !busy && look(null)}
          head={(back) => (
            <Head {...{ d, tag, back }} title={"Order #" + open_.v.o.id} />
          )}
        >
          <CrewStop {...screen} {...open_} />
        </Modal>
      )}
      {m && (
        <Modal
          key={m}
          title={
            m === "Workspace" ? "Account" : m === "Days" ? "Other days" : m
          }
          close={close}
          typed={/^(Payment|Count)/.test(m) ? "" : undefined}
          {...(m.startsWith("Count") && {
            className: "crewScreen",
            head: (back) => <Head {...{ d, tag, back }} title="Return count" />,
          })}
        >
          {m === "Workspace" ? (
            <>
              <Workspace d={d} />
              <Onward href="/console#Security">
                Password and sign-in security
              </Onward>
            </>
          ) : m === "Days" ? (
            <Days
              {...{ d, day, today, tie, choice }}
              go={(v) => {
                go(v === today ? "" : v);
                open("");
              }}
              print={() => {
                open("");
                // Once the dialog is gone: it would be on the paper.
                setTimeout(() => window.print(), 50);
              }}
            />
          ) : m === "Payment" ? (
            <Money
              {...{ d, form, submit, money }}
              o={x}
              send={act}
              person={who(x) || {}}
            />
          ) : m.startsWith("Mark delivered") ? (
            <HandOver
              {...{ d, form, submit, money }}
              o={x}
              title={m}
              send={act}
              person={who(x) || {}}
            />
          ) : m.startsWith("Photos") ? (
            <OrderFiles
              order={x.id}
              d={d}
              first={x.leg === "back" ? "damage" : "setup"}
            />
          ) : (
            <CountBack
              {...{ d, submit, form, money }}
              o={x}
              send={act}
              person={who(x) || {}}
            />
          )}
        </Modal>
      )}
      {notice && (
        <div role="status" className="toast">
          <I.Check />
          {notice}
        </div>
      )}
    </div>
  );
}
