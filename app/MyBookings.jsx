// What a customer booked or asked for, in their account. What each card says comes from mine.js.
import * as I from "lucide-react";
import Art from "./Art";
import { nowIn } from "./lib";
import { BookingFiles } from "./Photos.jsx";
import { phoneIn } from "./shop";
import { cardOf, sorted } from "./mine";
import { CardHead, ListRow, MoneyRows, Note, Pill } from "./parts";
import { useWords } from "./useWords";

const pairs = (list) => list.map((v) => [v.label, v.text]);
function Booking({ d, o, today, busy, open, again }) {
  const our = useWords(),
    v = cardOf(d, o, today),
    Icon = { call: I.Phone, email: I.Mail }[v.main?.does];
  return (
    <article className="card myBooking" aria-label={v.name}>
      <p className="eyebrow">{v.name}</p>
      <CardHead
        as="h3"
        title={v.title}
        note={v.line}
        action={<Pill kind={v.pill.kind}>{v.pill.text}</Pill>}
      />
      <div className="myItems">
        {v.items.map((l) => (
          <ListRow
            key={l.id}
            image={<Art p={d.products.find((p) => p.id === l.id) || l} />}
            title={l.name}
            note={l.note}
          >
            {l.text && <b className="amount">{l.text}</b>}
          </ListRow>
        ))}
      </div>
      {v.total && (
        <div className="mySums">
          {v.rows.length > 0 && <MoneyRows rows={pairs(v.rows)} />}
          <MoneyRows rows={[]} total={[v.total.label, v.total.text]} />
          {v.money.length > 0 && <MoneyRows rows={pairs(v.money)} />}
        </div>
      )}
      {v.notes.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {v.hold && (
        <Note kind="warn" icon={I.Clock} title={v.hold.title}>
          {v.hold.text}
        </Note>
      )}
      <BookingFiles order={o.id} files={o.files} />
      <div className="myActions">
        {v.main?.href ? (
          <a className="button primary" href={v.main.href}>
            <Icon aria-hidden="true" size={18} /> {v.main.text}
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
    both = next.length > 0 && past.length > 0,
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
  if (!d.profile.orders.length)
    return (
      <div className="empty">
        <I.CalendarDays aria-hidden="true" />
        <div>
          <b>No bookings yet.</b>
          <p>What you book or ask for stands here.</p>
        </div>
        <button className="primary" onClick={browse}>
          Browse {our.things}
        </button>
      </div>
    );
  return (
    <>
      {both && <h2>Current</h2>}
      {list(next)}
      {both && <h2>Past</h2>}
      {list(past)}
      {(call || s.email) && (
        <section className="card myStore">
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
