// What stands there once somebody sent the store a booking or asked it for a quote: the steps
// until the date is theirs, what it costs, how long it is held and the button for what comes
// next. The words are worked out in sums.js from the order as the server has it now, so the
// same screen says later that it is paid, reserved or over.
import * as I from "lucide-react";
import { useEffect, useState } from "react";
import { Act, Agreement, Headline, land, Notice, Steps } from "./Answer";
import {
  BottomBar,
  CardHead,
  MoneyRows,
  Note,
  Pill,
  ScreenHead,
} from "./parts";
import { Secure } from "./Sign";
import { received } from "./sums";
import "./quote.css";

// Draws the page again when the time runs out until which it is held.
function useEnd(until) {
  const [, again] = useState(0);
  useEffect(() => {
    const left = until - Date.now();
    // A timer takes no more than 24 days, and nobody has the page open for so long.
    if (!(left > 0 && left < 2 ** 31)) return;
    const timer = setTimeout(() => again((n) => n + 1), left + 500);
    return () => clearTimeout(timer);
  }, [until]);
}
export default function Received(props) {
  const { d, s, busy, receipt, payCard, returned, browse, app, show } = props,
    v = received(d, receipt, Date.now(), {
      returned,
      waiting: receipt.waiting,
    }),
    act = (b) => (b.does === "pay" ? payCard(b.amount) : browse()),
    pays = v.main.does === "pay",
    asked = v.kind === "quote",
    late = ["over", "changed"].includes(v.kind);
  useEnd(receipt.sent?.until);
  return (
    <>
      {app && (
        <ScreenHead
          mark={s.siteDesign?.logo ? "/files?id=" + s.siteDesign.logo : ""}
          title={v.head}
        >
          <button
            className="iconButton"
            aria-label="Cart"
            onClick={() => show("Your rental")}
          >
            <I.ShoppingCart aria-hidden="true" />
          </button>
        </ScreenHead>
      )}
      <section className={"answer received " + v.kind}>
        <Headline v={v} good={!late} focus={land} />
        <Notice text={v.notice} back={returned} />
        <div className="answerCards">
          {v.steps.length > 0 && (
            <section className="card">
              <CardHead
                title={asked ? "Quote status" : "Booking status"}
                action={<Pill kind={v.pill.tone}>{v.pill.text}</Pill>}
              />
              <Steps list={v.steps} />
            </section>
          )}
          <div className="answerSide">
            {v.sign && (
              <Agreement v={v.sign} sign={receipt.sign} primary={!pays} />
            )}
            {v.sums && (
              <section className="card">
                <h2>Payment summary</h2>
                <MoneyRows rows={v.sums.rows.map((r) => [r.label, r.text])} />
                {v.sums.note && <p className="under">{v.sums.note}</p>}
              </section>
            )}
            {v.hold && (
              <Note
                kind={asked ? "tint" : "warn"}
                icon={asked ? I.Info : I.Clock}
                title={v.hold.title}
              >
                {v.hold.text}
              </Note>
            )}
            {pays && <Secure store={s.name} />}
            {v.later && <p className="ask">{v.later}</p>}
            {v.contact && (
              <p className="ask">
                Questions?{" "}
                <a href={v.contact.href}>
                  {v.contact.text}{" "}
                  <span className="onWide">{v.contact.to}</span>
                </a>
              </p>
            )}
            <BottomBar>
              <Act main v={v.main} {...{ busy, act }} />
              <div className="answerMore">
                {v.more.map((b) => (
                  <Act key={b.text} v={b} {...{ busy, act }} />
                ))}
              </div>
            </BottomBar>
          </div>
        </div>
      </section>
    </>
  );
}
