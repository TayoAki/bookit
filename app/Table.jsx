// A list of the staff's pages as a table. On a phone each row becomes a card, with the column's
// name beside the value.
import * as I from "lucide-react";
import { Children, cloneElement } from "react";
import { Empty } from "./parts";

export default function Table({
  head,
  rows,
  none = "No matching records.",
  kind = "",
  clear,
}) {
  // Amounts stand at the right, and so does the name of their column.
  const amounts = (i) =>
    Children.toArray(rows[0].props.children)[i]?.props.className === "num";
  return rows.length ? (
    <div className="scroll">
      <table className={"cards " + kind}>
        <thead>
          <tr>
            {/* By place: a store's own word can be the name of another column. */}
            {head.map((h, i) => (
              <th key={i} className={amounts(i) ? "num" : ""}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) =>
            cloneElement(row, {
              children: Children.map(row.props.children, (cell, i) =>
                cloneElement(cell, { "data-label": head[i] }),
              ),
            }),
          )}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty action={clear}>{none}</Empty>
  );
}
// The field above a list that finds something in it. `what` stands in it while it is empty,
// and `name` is what a screen reader calls it.
export const Lookup = ({ what, name = "Filter", q, search }) => (
  <label className="lookup">
    <I.Search />
    <input
      type="search"
      aria-label={name}
      placeholder={what}
      value={q}
      onChange={(e) => search(e.target.value)}
    />
  </label>
);
