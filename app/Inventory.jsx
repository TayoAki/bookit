// The list of what a store has, and the way to its bundles, collections and downtime.
import { date, inStock, left, period } from "./lib";
import Art from "./Art";
import { has } from "./find";
import { Modules } from "./Modules";
import { download } from "./Advanced";
import { Lookup } from "./Table";

export default function Inventory(props) {
  const {
    d,
    s,
    our,
    money,
    show,
    send,
    may,
    q,
    search,
    inventory,
    products,
    today,
    who,
    detail,
    item,
    table,
  } = props;
  if (inventory !== "Products")
    return (
      <Modules
        key={inventory}
        tab={inventory}
        {...{ d, money, send, show, detail, table, who }}
      />
    );
  const gear = products.filter((p) =>
    has(q, p.name, p.category, p.barcode, p.sku),
  );
  return (
    <article>
      <div className="row head between">
        <Lookup what="Find inventory…" {...{ q, search }} />
        {may("import") && (
          <button onClick={() => show("Import CSV")}>Import CSV</button>
        )}
        <button
          onClick={() =>
            download(
              "inventory",
              [
                ...["Name", "Category", "Stock", "Rate", "Barcode"],
                "Short facts",
                ...(s.delivery ? ["Delivery only"] : []),
              ],
              gear.map((p) => [
                ...[p.name, p.category, p.stock, p.rate / 100, p.barcode],
                p.brief,
                ...(s.delivery ? [p.deliveryOnly ? "yes" : "no"] : []),
              ]),
            )
          }
        >
          Export inventory
        </button>
      </div>
      {table(
        [our.Things, "Category", "Rate", "Stock", "Free today", "Store"],
        gear.map((p) => (
          <tr key={p.id} onClick={() => item(p)}>
            <td>
              <button className="asset">
                <Art p={p} />
                {p.name}
              </button>
            </td>
            <td>{p.category}</td>
            <td>
              {money(p.rate)}
              {period(p)}
            </td>
            <td>
              {p.service ? (p.keep ? "Made to order" : "Service") : inStock(p)}
            </td>
            <td>{p.service ? "Not tracked" : left(d, p, today, date(1))}</td>
            <td>
              {p.visible ? "Listed" : "Hidden"}
              {p.deliveryOnly && <small>Delivery only</small>}
            </td>
          </tr>
        )),
      )}
    </article>
  );
}
