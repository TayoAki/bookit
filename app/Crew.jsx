import { useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import Run from "./Run";
import CountBack from "./Returns";
import { OrderFiles } from "./Photos";
import { Workspace } from "./Workspace";
import { PrintedFields } from "./Fields";
import { AnswerList } from "./Questions";
import { lineText, spanText } from "./lib";
import { place } from "./areas";
import { crewsOf } from "./stops";
// The whole app for a crew member: the day's stops, what to bring, and marking it done. The
// server sends nothing else (app/api/crew.js).
export default function Crew({ d, send, busy, money, warning, notice, form }) {
  const [m, open] = useState(""),
    [x, choose] = useState({}),
    who = (o) => d.people.find((p) => p.id === o.c),
    close = () => !busy && open(""),
    show = (name, o) => {
      choose(o);
      open(name);
    },
    // Closes the dialog once it is saved; a refused change stays open with its reason. `seen`
    // tells the server which version of the order this crew went by.
    act = async (b, message) =>
      (await send(
        b.op === "status"
          ? { ...b, seen: d.orders.find((o) => o.id === b.id)?.mark }
          : b,
        message,
      )) && open(""),
    // A sign-in that belongs to one crew. Without a name, that crew was removed.
    tie = d.workspace.crew,
    mine = crewsOf(d.settings).find((c) => c.id === tie),
    submit = (label) => (
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : label}
      </button>
    );
  return (
    <div className="crew">
      <header>
        <b className="grow">{d.settings.name}</b>
        <button onClick={() => show("Workspace", {})}>
          <I.CircleUserRound size={18} /> Account
        </button>
      </header>
      <main>
        <div>
          <h1>Your jobs</h1>
          {mine && <p>{mine.name}</p>}
        </div>
        {!m && warning}
        {tie && !mine ? (
          <article className="pad">
            <p>
              Your crew was removed. Ask the owner to choose a crew for you.
            </p>
          </article>
        ) : (
          <Run
            {...{ d, money, send: act, busy, show, who }}
            detail={(o) => show("Order #" + o.id, o)}
          />
        )}
      </main>
      {m && (
        <Modal key={m} title={m} close={close}>
          {m === "Workspace" ? (
            <>
              <Workspace d={d} />
              <a href="/console#Security">Password and sign-in security</a>
            </>
          ) : m === "Payment" ? (
            form(
              (f) =>
                act(
                  {
                    op: "payment",
                    id: x.id,
                    amount: Math.round(f.amount * 100),
                    method: f.method,
                  },
                  "Payment recorded",
                ),
              <>
                <p>
                  {who(x)?.name} owes {money(x.due)}. Record what they give you.
                </p>
                <label>
                  Amount ($)
                  <input
                    data-focus
                    type="number"
                    required
                    min=".01"
                    max={x.due / 100}
                    step=".01"
                    name="amount"
                    defaultValue={(x.due / 100).toFixed(2)}
                  />
                </label>
                <label>
                  Method
                  <select name="method">
                    <option>Cash</option>
                    <option>Bank transfer</option>
                    <option>External card terminal</option>
                  </select>
                </label>
                {submit("Record payment")}
              </>,
            )
          ) : m.startsWith("Photos") ? (
            <OrderFiles
              order={x.id}
              d={d}
              first={x.leg === "back" ? "damage" : "setup"}
            />
          ) : m.startsWith("Count") ? (
            <CountBack {...{ d, submit, form, money }} o={x} send={act} />
          ) : (
            <>
              <h3>{who(x)?.name}</h3>
              <p>{spanText(x)}</p>
              {x.delivery && <p>{place(x)}</p>}
              <AnswerList list={x.answers} />
              <PrintedFields order={x} kind="Packing slip" />
              {x.lines.map((l) => (
                <label className="check" key={l.id}>
                  <input type="checkbox" />
                  {lineText(l)}
                </label>
              ))}
              {x.missing?.length > 0 && (
                <p>Missing or broken: {x.missing.map(lineText).join(", ")}</p>
              )}
            </>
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
