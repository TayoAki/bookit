// The list of what a store has, and the way to its bundles, collections and downtime. The
// chips above a list are the same on all four.
import * as I from "lucide-react";
import { date, inStock, left, period } from "./lib";
import Art from "./Art";
import { has } from "./find";
import { Modules } from "./Modules";
import { download } from "./Advanced";
import { Lookup } from "./Table";
import { Chip, PageHead, Pill } from "./parts";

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
    inv,
    products,
    today,
    titled,
    who,
    detail,
    item,
    table,
  } = props;
  const lists = (
      <div className="chips" role="group" aria-label="Lists">
        {["Products", "Bundles", "Collections", "Downtime"].map((k) => (
          <Chip key={k} on={inventory === k} onClick={() => inv(k)}>
            {k}
          </Chip>
        ))}
      </div>
    ),
    head = (action) => (
      <PageHead
        eyebrow={our.Things}
        title={titled("Inventory")}
        action={action}
      >
        What you have, what it costs and what is free today.
      </PageHead>
    );
  if (inventory !== "Products")
    return (
      <Modules
        key={inventory}
        tab={inventory}
        lead={lists}
        head={head}
        {...{ d, money, send, show, detail, table, who }}
      />
    );
  const gear = products.filter((p) =>
    has(q, p.name, p.category, p.barcode, p.sku),
  );
  return (
    <>
      {head(
        may("product") && (
          <button className="primary" onClick={() => item()}>
            <I.Plus />
            New item
          </button>
        ),
      )}
      <article className="listing">
        <div className="listTop">
          {lists}
          <div className="listDo">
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
              Export <span className="offscreen">inventory</span>
              <I.ArrowDown />
            </button>
          </div>
        </div>
        <div className="listFind">
          <Lookup what="Find inventory…" {...{ q, search }} />
        </div>
        {table(
          [our.Things, "Rate", "Stock", "Free today", "Store", ""],
          gear.map((p) => {
            const free = !p.service && left(d, p, today, date(1));
            return (
              <tr key={p.id} onClick={() => item(p)}>
                <td>
                  <div className="faced">
                    <Art p={p} />
                    <span className="twoLines">
                      <button className="link">{p.name}</button>
                      <small>{p.category}</small>
                    </span>
                  </div>
                </td>
                <td>
                  {money(p.rate)}
                  {period(p)}
                </td>
                <td className={p.service ? "" : "said"}>
                  {p.service
                    ? p.keep
                      ? "Made to order"
                      : "Service"
                    : inStock(p)}
                </td>
                <td>
                  {p.service ? (
                    <span className="none">Not tracked</span>
                  ) : (
                    <Pill kind={free > 0 ? "good" : "bad"}>
                      {free > 0 ? free + " free" : "None free"}
                    </Pill>
                  )}
                </td>
                <td>
                  <span className="pills">
                    <Pill kind={p.visible ? "violet" : "quiet"}>
                      {p.visible ? "Listed" : "Hidden"}
                    </Pill>
                    {p.deliveryOnly && <Pill>Delivery only</Pill>}
                  </span>
                </td>
                <td>
                  <button>{may("product") ? "Edit" : "Open"}</button>
                </td>
              </tr>
            );
          }),
          q
            ? undefined
            : `No ${our.things} yet. Add the first one with its photos and its price, or bring a list from a spreadsheet.`,
          "goods",
        )}
      </article>
    </>
  );
}
