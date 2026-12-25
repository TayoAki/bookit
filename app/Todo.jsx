// What waits for the owner or staff, above "To do today" on Overview. A row is {text, open}.
// The most urgent comes first (waits.js).
import { useState } from "react";
import { ArrowRight } from "lucide-react";
const few = 5;
export default function Todo({ rows }) {
  const [all, show] = useState(false);
  if (!rows.length) return null;
  return (
    <article className="pad todo">
      <h2>Needs attention</h2>
      {(all ? rows : rows.slice(0, few)).map((r, i) => (
        <button key={i} type="button" className="result" onClick={r.open}>
          <span className="grow">{r.text}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      ))}
      {!all && rows.length > few && (
        <button type="button" className="link" onClick={() => show(true)}>
          Show all {rows.length}
        </button>
      )}
    </article>
  );
}
