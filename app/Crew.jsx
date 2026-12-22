import { useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import Run from "./Run";
import CountBack from "./Returns";
import { Workspace } from "./Workspace";
import { PrintedFields } from "./Fields";
import { lineText, spanText } from "./lib";
import { place } from "./areas";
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
    // Closes the dialog once it is saved; a refused change stays open with its reason.
    act = async (b, message) => (await send(b, message)) && open(""),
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
        <h1>Your jobs</h1>
        {!m && warning}
        <Run
          {...{ d, money, send: act, busy, show, who }}
          detail={(o) => show("Order #" + o.id, o)}
        />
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
          ) : m.startsWith("Count") ? (
            <CountBack {...{ d, submit, form, money }} o={x} send={act} />
          ) : (
            <>
              <h3>{who(x)?.name}</h3>
              <p>{spanText(x)}</p>
              {x.delivery && <p>{place(x)}</p>}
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
