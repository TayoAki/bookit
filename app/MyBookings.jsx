// What a customer booked or asked for, in their account. What each card says comes from mine.js.
import * as I from "lucide-react";
import Art from "./Art";
import { nowIn } from "./lib";
import { BookingFiles } from "./Photos.jsx";
import { phoneIn } from "./shop";
import { cardOf, sorted } from "./mine";
import { useWords } from "./useWords";

const Rows = ({ list }) =>
  list.map((v, i) => (
    <div key={i}>
      <dt>{v.label}</dt>
      <dd>{v.text}</dd>
    </div>
  ));
function Booking({ d, o, today, busy, open, again }) {
  const our = useWords(),
    v = cardOf(d, o, today),
    Icon = { call: I.Phone, email: I.Mail }[v.main?.does];
  return (
    <article className="myBooking" aria-label={v.name}>
      <div className="myHead">
        <h3>{v.title}</h3>
        <span className={"pill " + v.pill.kind}>{v.pill.text}</span>
      </div>
      <p>{v.line}</p>
      <ul className="myItems">
        {v.items.map((l) => (
          <li key={l.id}>
            <Art p={d.products.find((p) => p.id === l.id) || l} />
            <span>
              <b>{l.name}</b>
              <small>{l.note}</small>
            </span>
            {l.text && <b className="amount">{l.text}</b>}
          </li>
        ))}
      </ul>
      {v.total && (
        <dl className="mySums">
          <Rows list={v.rows} />
          <div className="myTotal">
            <dt>{v.total.label}</dt>
            <dd>{v.total.text}</dd>
          </div>
          <Rows list={v.money} />
        </dl>
      )}
      {v.notes.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {v.hold && (
        <div className="myHold">
          <I.Clock aria-hidden="true" />
          <p>
            <b>{v.hold.title}</b> {v.hold.text}
          </p>
        </div>
      )}
      <BookingFiles order={o.id} files={o.files} />
      <div className="myActions">
        {v.main?.href ? (
          <a className="button primary" href={v.main.href}>
            <Icon aria-hidden="true" /> {v.main.text}
          </a>
        ) : (
          v.main && (
            <button className="primary" disabled={busy} onClick={open}>
              {v.main.text}
            </button>
          )
        )}
        {(!o.asking || o.asking === "Declined") && (
          <button
            // Not while one of its items is no longer offered.
            disabled={
              !o.lines.every((l) => d.products.some((p) => p.id === l.id))
            }
            onClick={again}
          >
            {our.Verb} again
          </button>
        )}
      </div>
    </article>
  );
}
// `open` leads to the page where they accept, sign and pay, `again` puts the items of a booking
// in the cart, and `browse` goes back to the store.
export default function MyBookings({ d, busy, open, again, browse }) {
  const s = d.settings,
    our = useWords(),
    today = nowIn(d.zone).slice(0, 10),
    { next, past } = sorted(d.profile.orders, today),
    call = phoneIn(s.siteDesign?.contact),
    list = (orders) =>
      orders.map((o) => (
        <Booking
          key={o.id}
          {...{ d, o, today, busy }}
          open={() => open(o)}
          again={() => again(o)}
        />
      ));
  return (
    <>
      {!next.length && !past.length && (
        <div className="empty">
          <I.CalendarDays aria-hidden="true" />
          <div>
            <b>No bookings yet.</b>
            <p>What you book or ask for stands here.</p>
          </div>
          <button onClick={browse}>Browse {our.things}</button>
        </div>
      )}
      {next.length > 0 && past.length > 0 && <h2>Current</h2>}
      {list(next)}
      {next.length > 0 && past.length > 0 && <h2>Past</h2>}
      {list(past)}
      {(call || s.email) && (next.length > 0 || past.length > 0) && (
        <section className="myStore">
          <h2>Questions about a booking?</h2>
          {call && (
            <a href={call.href}>
              <I.Phone aria-hidden="true" /> Call {call.text}
            </a>
          )}
          {s.email && (
            <a href={"mailto:" + s.email}>
              <I.Mail aria-hidden="true" /> {s.email}
            </a>
          )}
        </section>
      )}
    </>
  );
}
