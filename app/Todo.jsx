// What waits for the owner or staff, above "To do today" on Overview. A row is
// {rank, text, open}: lower ranks come first, rows of one rank stay in the order given.
import { useState } from "react";
import { ArrowRight } from "lucide-react";
const few = 5;
export default function Todo({ rows }) {
  const [all, show] = useState(false);
  if (!rows.length) return null;
  const list = [...rows].sort((a, b) => a.rank - b.rank);
  return (
    <article className="pad todo">
      <h2>Needs attention</h2>
      {(all ? list : list.slice(0, few)).map((r, i) => (
        <button key={i} type="button" className="result" onClick={r.open}>
          <span className="grow">{r.text}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      ))}
      {!all && list.length > few && (
        <button type="button" className="link" onClick={() => show(true)}>
          Show all {list.length}
        </button>
      )}
    </article>
  );
}
