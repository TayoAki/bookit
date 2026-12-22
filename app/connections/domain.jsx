// The card for a store's own address. What it shows comes from the card in
// server/domains.mjs.
import DnsRecord, { Value } from "../DnsRecord";
const when = (v) =>
  new Date(v).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export default function Domain({ v, act, busy }) {
  if (v.state === "off")
    return (
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          act("add", { domain: new FormData(e.currentTarget).get("domain") });
        }}
      >
        <label>
          Store address
          <input
            name="domain"
            placeholder="rent.yourcompany.com"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            required
          />
          <small>
            Already have a website? Put a name in front, like
            rent.yourcompany.com, and your website stays as it is. No website?
            Use {!v.bare && "www."}yourcompany.com.
          </small>
        </label>
        <div className="row">
          <button className="primary" disabled={busy}>
            {busy ? "Looking…" : "Continue"}
          </button>
        </div>
      </form>
    );
  const on = v.state === "on",
    records = v.records || [],
    // Nothing to look for once everything works, www. included.
    more = !on || records.length > 0 || !!v.bare;
  return (
    <div className="fields">
      {on && (
        <article className="record">
          <dl>
            <Value label="Share this address" value={"https://" + v.host} />
          </dl>
        </article>
      )}
      {v.state === "waiting" && v.problem && <p role="alert">{v.problem}</p>}
      {records.length > 0 && (
        <>
          <p>
            {on && v.other + " does not lead to your store yet. "}
            Add {on ? "this" : "these"} where the DNS of {v.host} is kept
            {v.company && ": " + v.company}. Changes can take an hour.
          </p>
          {records.map((r) => (
            <DnsRecord key={r.type + r.name + r.value} {...r} />
          ))}
          <small>
            {!on &&
              "Some companies show @ as an empty field, and some want the full name. "}
            {!on &&
              v.alias &&
              "If yours offers ALIAS or ANAME, use it with " +
                v.alias +
                " instead of the A record. "}
            Leave your email records (MX) as they are.
          </small>
        </>
      )}
      {v.bare && (
        <p>
          To make {v.other} work too, add{" "}
          {v.bare
            .map(
              (ip) =>
                (ip.includes(":") ? "an AAAA" : "an A") +
                " record named @ with " +
                ip,
            )
            .join(" and ")}
          .
        </p>
      )}
      {v.checked && more && v.state !== "paused" && (
        <small>Last looked {when(v.checked)}.</small>
      )}
      <div className="row actions">
        {on && (
          <a
            className="button"
            href={"https://" + v.host}
            target="_blank"
            rel="noreferrer"
          >
            Open
          </a>
        )}
        {more && v.state !== "paused" && (
          <button
            type="button"
            className={on ? "" : "primary"}
            disabled={busy}
            onClick={() => act("look")}
          >
            {busy ? "Looking…" : "Check now"}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            confirm(
              "Remove " +
                v.host +
                "? Links you shared with this address stop working. Remember to delete the DNS records too.",
            ) && act("remove", { host: v.host })
          }
        >
          Remove domain
        </button>
      </div>
    </div>
  );
}
