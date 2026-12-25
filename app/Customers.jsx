// What customers are worth, on their page, in the list and in its export. All of it comes
// from customerValues(), which treats records with one email as one person.
import { useMemo, useState } from "react";
import { customerValues } from "./figures";
import { accountElsewhere } from "./find";
import { rainCheck } from "./lib";
import { Pill } from "./parts";
import { fulfillment } from "./states";
import { useWords } from "./useWords";
// Made once: a list of thousands of customers is drawn again on every click.
const dayText = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }),
  day = (v) => dayText.format(new Date(v + "T12:00:00"));
// "2 other records with the same email", or "" for a customer with one record. Records that
// were anonymized together have no email any more.
export const others = ({ ids, key }) =>
  ids.length < 2
    ? ""
    : ids.length -
      1 +
      " other record" +
      (ids.length > 2 ? "s" : "") +
      (key[0] === "#" ? " of the same person" : " with the same email");
export function CustomerValue({ v, money }) {
  const our = useWords();
  return (
    <section className="worth">
      <h3>
        {v.bookings > 1
          ? `Repeat ${our.person}`
          : v.bookings
            ? "First booking"
            : "No bookings yet"}
      </h3>
      {(v.bookings > 0 || v.spent > 0 || v.credit > 0) && (
        <>
          <dl>
            {[
              ["Total spent", money(v.spent)],
              ["Bookings", v.bookings],
              v.bookings > 0 && ["Average booking", money(v.average)],
              // With one booking, its day is the last or the next one.
              v.bookings > 1 && ["First booking", day(v.first)],
              v.last && ["Last booking", day(v.last)],
              v.next && ["Next booking", day(v.next)],
              v.due > 0 && ["Owes", money(v.due), "owed"],
              v.credit > 0 && ["Rain check", money(v.credit)],
            ]
              .filter(Boolean)
              .map(([name, value, look]) => (
                <div key={name} className={look}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          <small>Total spent is what they paid, with tax, after refunds.</small>
        </>
      )}
      {v.ids.length > 1 && <small>Includes {others(v)}.</small>}
    </section>
  );
}
// Beside the discount in a customer's form: which record it has to be on for their account.
export function OtherRecord({ d, p, open }) {
  const { on, proven } = accountElsewhere(d, p) || {};
  if (!on) return null;
  return (
    <div className="payNote warnNote" role="status">
      <span>
        {proven
          ? `Their account is on another record, “${on.name}”. In your store the discount, tax rate and deposit of that record count, not the ones here.`
          : `An account with this email is on another record, “${on.name}”. Nobody has confirmed that the address is theirs. What you enter here does not count for that account.`}
      </span>
      <button type="button" onClick={() => open(on)}>
        Open that record
      </button>
    </div>
  );
}
// Every booking of this person, also those kept under another record of theirs.
export function OrderHistory({ d, id, ids, money, open, start }) {
  const theirs = d.orders
    .filter((o) => ids.includes(o.c))
    .sort((a, b) => b.start.localeCompare(a.start) || b.id - a.id);
  return (
    <section className="formPart">
      <div className="partHead">
        <h3>Order history</h3>
        {start && (
          <button type="button" onClick={start}>
            Create order
          </button>
        )}
      </div>
      <div className="results">
        {theirs.map((o) => (
          <button
            type="button"
            className="result"
            key={o.id}
            onClick={() => open(o)}
          >
            <span className="twoLines">
              <b>#{o.id}</b>
              <small>
                {day(o.start)}
                {rainCheck(o) > 0 && " · Rain check " + money(rainCheck(o))}
                {o.c !== id && " · on another record"}
              </small>
            </span>
            {[fulfillment(d, o)].map(({ kind, text }) => (
              <Pill key={text} kind={kind}>
                {text}
              </Pill>
            ))}
          </button>
        ))}
      </div>
      {!theirs.length && <small>No orders yet.</small>}
    </section>
  );
}
const late = (key) => (a, b) => (key(b) || "").localeCompare(key(a) || "");
const sorts = {
  "As added": null,
  Name: (a, b) => a.p.name.localeCompare(b.p.name),
  "Most spent": (a, b) => b.v.spent - a.v.spent,
  "Most bookings": (a, b) => b.v.bookings - a.v.bookings,
  "Latest booking": late(({ v }) => v.last || v.next),
  "Longest since a booking": (a, b) =>
    (a.v.last || "9999").localeCompare(b.v.last || "9999"),
};
// Every guest checkout makes a record, so a list can hold thousands. A phone gets them a
// part at a time; sorting, searching and the export still take all of them.
const part = 200;
export function CustomerList(props) {
  const { d, clients, money, table, open, Avatar, find, asked } = props;
  const our = useWords(),
    [sort, by] = useState("As added"),
    [most, show] = useState(part),
    values = useMemo(() => customerValues(d), [d]),
    rows = clients.map((p) => ({ p, v: values.get(p.id) }));
  if (sorts[sort]) rows.sort(sorts[sort]);
  return (
    <>
      <div className="listFind">
        {find}
        {clients.length > 1 && (
          <label className="sortBy">
            <span>Sort by</span>
            <select
              className="chip"
              value={sort}
              onChange={(e) => by(e.target.value)}
            >
              {Object.keys(sorts).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {table(
        [our.Person, "Phone", "Bookings", "Total spent", "Last booking", ""],
        rows.slice(0, most).map(({ p, v }) => (
          <tr key={p.id} onClick={() => open(p)}>
            <td>
              <div className="faced">
                <Avatar person={p} />
                <span className="twoLines">
                  <button className="link">{p.name}</button>
                  <small>{p.email || "No email"}</small>
                  {v.ids.length > 1 && (
                    <small>
                      Same {p.email ? "email" : "person"} as another record
                    </small>
                  )}
                </span>
              </div>
            </td>
            <td>{p.phone || <span className="none">No phone</span>}</td>
            <td className="said">{v.bookings}</td>
            <td className="said">
              <span className="pills">
                {money(v.spent)}
                {v.due > 0 && <Pill kind="warn">{money(v.due)} due</Pill>}
              </span>
            </td>
            <td className="said">
              {v.last ? (
                day(v.last)
              ) : v.next ? (
                "Next " + day(v.next)
              ) : (
                <span className="none">None yet</span>
              )}
            </td>
            <td>
              <button>Open</button>
            </td>
          </tr>
        )),
        asked
          ? undefined
          : `No ${our.people} yet. Everybody who books in your store is added by itself.`,
        "people",
      )}
      {rows.length > most && (
        <div className="listMore">
          <small>
            Showing {most} of {our.count(rows.length, "person")}
          </small>
          <button type="button" onClick={() => show(most + part)}>
            Show more
          </button>
        </div>
      )}
    </>
  );
}
// The first four columns are the ones an import asks for, so this file can go back in.
export const customerHeaders = ["Name", "Email", "Phone", "Tags"];
// Somebody with several records has their figures once, so that a column adds up.
export function customerSheet(d, clients) {
  const values = customerValues(d),
    seen = new Map();
  return [
    [
      ...customerHeaders,
      "Bookings",
      "Total spent",
      "Average booking",
      "First booking",
      "Last booking",
      "Next booking",
      "Owes",
      "Note",
    ],
    clients.map((p) => {
      const v = values.get(p.id);
      if (seen.has(v))
        return [
          ...[p.name, p.email, p.phone, p.tags],
          ...Array(7).fill(""),
          "Same person as " + seen.get(v) + ", counted there",
        ];
      seen.set(v, p.name);
      return [
        p.name,
        p.email,
        p.phone,
        p.tags,
        v.bookings,
        v.spent / 100,
        v.average / 100,
        v.first,
        v.last,
        v.next,
        v.due / 100,
        "",
      ];
    }),
  ];
}
