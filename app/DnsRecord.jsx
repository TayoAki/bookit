// One DNS record an owner copies to the company their domain is with. `name` is the short
// name most of them ask for, `full` the whole one. `found` is true, false, what the record
// says instead, or left out when nobody has looked yet.
import { Fragment, useEffect, useRef, useState } from "react";
export function Value({ label, value, children }) {
  const [done, tell] = useState(""),
    text = useRef();
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => tell(""), 2000);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <code ref={text}>
          {/* A long name breaks after a dot, not inside a word. */}
          {String(value)
            .split(/(\.|\/\/)/)
            .map((part, i) => (
              <Fragment key={i}>
                {part}
                {i % 2 > 0 && <wbr />}
              </Fragment>
            ))}
        </code>
        <button
          type="button"
          aria-label={"Copy " + label.toLowerCase()}
          onClick={() =>
            // Without HTTPS a browser gives no clipboard. Then the text is selected.
            (navigator.clipboard?.writeText(value) ?? Promise.reject()).then(
              () => tell("Copied"),
              () => {
                getSelection().selectAllChildren(text.current);
                tell("Selected");
              },
            )
          }
        >
          {done || "Copy"}
        </button>
        <span className="offscreen" role="status">
          {done && label + ": " + done}
        </span>
        {children}
      </dd>
    </div>
  );
}
export default function DnsRecord({
  type,
  name,
  full,
  value,
  priority,
  found,
  purpose,
}) {
  return (
    <article className="record">
      <div className="row between">
        <b>{type} record</b>
        {found != null && (
          <span
            className={
              "mailState" +
              (found === true ? " good" : found === false ? "" : " bad")
            }
          >
            {found === true
              ? "Found"
              : found === false
                ? "Not found yet"
                : "Points somewhere else"}
          </span>
        )}
      </div>
      {typeof found === "string" && <p>It says {found} now.</p>}
      {purpose && <p>{purpose}</p>}
      <dl>
        <Value label="Name" value={name}>
          {full && full !== name && (
            <small>If they ask for the full name: {full}</small>
          )}
        </Value>
        <Value label="Value" value={value} />
        {priority != null && priority !== "" && (
          <div>
            <dt>Priority</dt>
            <dd>{priority}</dd>
          </div>
        )}
      </dl>
    </article>
  );
}
