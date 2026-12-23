// Inside the card "The address your emails come from" on the Connections page: a domain of
// the store's own, the DNS records it needs and whether they were found. It has its own route
// (server/sending.mjs); `change` gives the page what the card says after an operation.
import { useEffect, useRef, useState } from "react";
import DnsRecord from "./DnsRecord";
import { ask } from "./editor";
import { useWords } from "./useWords";
const when = (v) =>
  new Date(v).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export default function EmailDomain({ v: card, d, tell, change }) {
  const [v, set] = useState(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(""),
    [moving, move] = useState(false), // changing the part before the @
    [asText, spell] = useState(""), // the records, where they could not be copied
    turn = useRef(0),
    trouble = useRef(),
    box = useRef();
  const load = () => {
    const mine = turn.current;
    return ask("/emails?domain=1").then(
      (r) => mine === turn.current && (set(r), fail("")),
      (e) => mine === turn.current && fail(e.message),
    );
  };
  // The page looks again by itself while something is waiting, and passes on a new card.
  useEffect(() => {
    load();
  }, [card]);
  useEffect(() => {
    if (error) trouble.current?.scrollIntoView({ block: "center" });
  }, [error]);
  const act = (op, body, done) => async () => {
    if (busy) return;
    turn.current++;
    wait(op);
    fail("");
    try {
      const r = await ask("/emails", { op, space: d.workspace.space, ...body });
      set(r.view);
      move(false);
      spell("");
      change(r.card);
      tell(done || r.message || "");
    } catch (e) {
      // It may have worked all the same: show how it is.
      await load();
      fail(e.message);
    }
    wait("");
    // Whoever works with the keyboard stays here when the button they pressed goes away.
    setTimeout(() => {
      if (document.activeElement === document.body)
        box.current?.closest("details")?.querySelector("summary")?.focus();
    }, 0);
  };
  const problem = error && (
    <p role="alert" ref={trouble}>
      {error}{" "}
      {!v && (
        <button type="button" onClick={load}>
          Try again
        </button>
      )}
    </p>
  );
  if (!v) return problem || <p role="status">Loading…</p>;
  const { state, records, owner, name } = v,
    address = v.local + "@" + name;
  if (["none", "expired"].includes(state))
    return (
      <div className="fields" ref={box}>
        {problem}
        {!owner ? (
          <p>Only the owner of the business can set this up.</p>
        ) : (
          <Setup key={state} v={v} busy={busy} act={act} />
        )}
      </div>
    );
  const drop = (label, question, done) => (
    <button
      type="button"
      disabled={!!busy}
      onClick={() => confirm(question) && act("domainDrop", { name }, done)()}
    >
      {label}
    </button>
  );
  const share = async () => {
    const text = [
      "Please add these DNS records for " +
        v.zone +
        ". They let " +
        d.settings.name +
        " send email from " +
        address +
        ". They do not change the website or the email there now.",
      ...records.map((r) =>
        [
          r.type + " record",
          "Name: " + r.name,
          "Full name: " + r.full,
          "Value: " + r.value,
          ...(r.priority != null ? ["Priority: " + r.priority] : []),
        ].join("\n"),
      ),
      "On Cloudflare, set each record to DNS only.",
    ].join("\n\n");
    if (navigator.share)
      try {
        return await navigator.share({
          title: "DNS records for " + name,
          text,
        });
      } catch (e) {
        if (e.name === "AbortError") return;
      }
    try {
      await navigator.clipboard.writeText(text);
      tell("Records copied. Paste them in a message.");
    } catch {
      spell(text);
    }
  };
  return (
    <div className="fields" ref={box}>
      {problem}
      {["waiting", "broken"].includes(state) && (
        <>
          <p>
            <b>Add these records where you manage {v.zone}.</b> That is the
            company you bought the domain from, for example GoDaddy, Namecheap
            or Wix. They do not change your website or the email you have now.
          </p>
          {records.map((r) => (
            <DnsRecord key={r.type + r.name + r.value} {...r} />
          ))}
          <small>
            On Cloudflare, set each record to DNS only. Keep any records that
            are there already.
          </small>
          <p>
            {state === "waiting"
              ? "Relay keeps looking and emails you when " +
                address +
                " works, in minutes or up to three days."
              : "Relay keeps looking and emails you when " +
                address +
                " works again."}
            {v.checked && " Last looked " + when(v.checked) + "."}
          </p>
        </>
      )}
      {state === "live" && (
        <p>
          Replies go to {v.reply || "your store email"}.{" "}
          {!v.reply && "Add one in Settings."}
        </p>
      )}
      {v.dmarc && (
        <>
          <p>
            <b>Recommended:</b> one more record. Gmail and others ask for it
            from anyone who sends many emails.
          </p>
          <DnsRecord
            type="TXT"
            name={
              "_dmarc" +
              (v.zone !== name ? "." + name.slice(0, -v.zone.length - 1) : "")
            }
            full={"_dmarc." + name}
            value="v=DMARC1; p=none;"
          />
        </>
      )}
      {asText && (
        <label>
          The records as text
          <textarea
            readOnly
            rows={10}
            value={asText}
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
      {!owner ? (
        <p>
          <small>Only the owner of the business can change this.</small>
        </p>
      ) : moving ? (
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault();
            act(
              "domainLocal",
              { local: new FormData(e.currentTarget).get("local") },
              "Address changed",
            )();
          }}
        >
          <Before v={v} name={name} />
          <div className="row actions">
            <button className="primary" disabled={!!busy}>
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" onClick={() => move(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="row actions">
          {["waiting", "broken"].includes(state) && (
            <>
              <button
                type="button"
                className="primary"
                disabled={!!busy}
                onClick={act("domainCheck")}
              >
                {busy === "domainCheck" ? "Looking…" : "Check now"}
              </button>
              <button type="button" onClick={share}>
                Send to my web person
              </button>
            </>
          )}
          {["live", "waiting"].includes(state) && (
            <button type="button" disabled={!!busy} onClick={() => move(true)}>
              Change the address
            </button>
          )}
          {state === "waiting"
            ? drop(
                "Cancel",
                "Stop setting up " + name + "?",
                "Canceled. You can delete the DNS records too.",
              )
            : drop(
                "Stop using this domain",
                "Stop using " +
                  name +
                  "? Your emails go out from Relay's address again.",
                "Your emails go out from Relay's address. You can delete the DNS records too.",
              )}
        </div>
      )}
    </div>
  );
}
function Before({ v, name }) {
  const our = useWords();
  return (
    <label>
      Email address {our.people} see
      <span className="atDomain">
        <input
          name="local"
          required
          maxLength={40}
          defaultValue={v.local}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck="false"
          aria-describedby="atWhat"
        />
        <span id="atWhat">@{name || "yourcompany.com"}</span>
      </span>
      <small>
        Replies go to {v.reply || "your store email"}. This does not need to be
        a real mailbox.
      </small>
    </label>
  );
}
function Setup({ v, busy, act }) {
  const [name, type] = useState(v.name);
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        act("domainSet", Object.fromEntries(new FormData(e.currentTarget)))();
      }}
    >
      <label>
        Your domain
        <input
          name="name"
          required
          maxLength={300}
          placeholder="partyco.com"
          value={name}
          onChange={(e) => type(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck="false"
          inputMode="url"
        />
        <small>The part after www. in your website address.</small>
      </label>
      <Before
        v={v}
        name={name
          .trim()
          .toLowerCase()
          .replace(/^[a-z]+:\/\//, "")
          .replace(/^[^/]*@/, "")
          .replace(/^www\./, "")
          .replace(/[/?#].*$/, "")}
      />
      <div className="row">
        <button className="primary" disabled={!!busy}>
          {busy ? "One moment…" : "Set up"}
        </button>
      </div>
    </form>
  );
}
