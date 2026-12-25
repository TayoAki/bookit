// Finding an order, an item or somebody from anywhere, and the requests that wait.
import { spanText } from "./lib";
import { everybody, findPeople, has, searchOrders } from "./find";
import { askedBy } from "./waits";
import { statusText } from "./Status";
import { Empty } from "./parts";

export default function Search(props) {
  const { d, our, x, patch, go, products, orders, who, detail, person, item } =
    props;
  const some = 6,
    found = searchOrders(d, orders, x.q),
    clients = everybody(d).filter(findPeople(x.q));
  const results = [
    ...found
      .slice(0, some)
      .map((o) => [
        `#${o.id} · ${who(o).name}`,
        `${spanText(o)} · ${statusText(o)}`,
        () => detail(o),
      ]),
    found.length > some && [
      `All ${found.length} orders`,
      "",
      () => go("Orders", x.q),
    ],
    ...products
      .filter((p) => has(x.q, p.name, p.barcode, p.sku))
      .slice(0, some)
      .map((p) => [p.name, p.category, () => item(p)]),
    ...clients
      .slice(0, some)
      .map((p) => [
        p.name,
        [p.email, p.phone].filter(Boolean).join(" · "),
        () => person(p),
      ]),
    clients.length > some && [
      `All ${our.count(clients.length, "person")}`,
      "",
      () => go("Customers", x.q),
    ],
  ].filter(Boolean);
  return (
    <>
      <input
        data-focus
        aria-label="Search records"
        placeholder={`Search orders, ${our.things}, ${our.people}`}
        value={x.q}
        onChange={(e) => patch({ q: e.target.value })}
      />
      {results.length ? (
        results.map(([label, note, on], i) => (
          <button key={i} className="result" onClick={on}>
            {label}
            {note && <small>{note}</small>}
          </button>
        ))
      ) : (
        <Empty action={() => patch({ q: "" })}>No results</Empty>
      )}
    </>
  );
}
export function Requests(props) {
  const { d, s, our, waits, pending, detail } = props;
  const rows = (list) =>
    list.map((o) => (
      <button className="result" key={o.id} onClick={() => detail(o)}>
        #{o.id} · {askedBy(d, o)}
      </button>
    ));
  return (
    <>
      {pending > 0 ? (
        rows(waits.store)
      ) : (
        <Empty>No requests are waiting for you.</Empty>
      )}
      {waits.quotes.length > 0 && (
        <>
          <h3>Quote requests</h3>
          {rows(waits.quotes)}
        </>
      )}
      {waits.customer.length > 0 && (
        <>
          <h3>Waiting for the {our.person}</h3>
          <small>
            {s.autoReserve
              ? "Relay reserves these once they are paid, and cancels them if their time runs out first."
              : "The card page is open, and nobody can change these until it closes."}{" "}
            There is nothing to do for you, so they are not counted.
          </small>
          {rows(waits.customer)}
        </>
      )}
    </>
  );
}
