// The papers of an order and what happened to it: the card "Activity & documents" on its page,
// its history, the agreement it is signed with and the slip it is packed by.
import { useState } from "react";
import * as I from "lucide-react";
import { icons } from "./icons";
import { clockText, fullDay, lineText, spanText } from "./lib";
import { place } from "./areas";
import { answersOf } from "./questions";
import { happened } from "./happened";
import { fmt } from "./written";
import { worded } from "./words";
import { useWords } from "./useWords";
import { about } from "./Workspace";
import { crewName } from "./Orders";
import { EmailHistory, OrderMessages } from "./Emails.jsx";
import { PhotosAndFiles } from "./Photos.jsx";
import { AnswerList } from "./Questions.jsx";
import { PaperHead, Printed } from "./Paper";
import { PrintedFields } from "./Fields";
import TextHistory from "./TextHistory";
import Fold from "./Fold";
import { CardHead, Onward } from "./parts";

const agreementText = worded((our) => ({
  sent: `Sent, waiting for the ${our.person}`,
  viewed: `The ${our.person} opened it`,
  signed: "Signed",
  declined: `The ${our.person} declined`,
  voided: "Canceled",
  expired: "Expired before it was signed",
}));
const quoteText = worded((our) => ({
  ...agreementText(our),
  sent: `Quote sent, waiting for the ${our.person}`,
  viewed: `The ${our.person} opened the quote`,
  signed: "Accepted",
}));
const paymentText = worded((our) => ({
  pending: `A payment link is on its way to the ${our.person}.`,
  sent: `A payment link was emailed to the ${our.person}.`,
  failed:
    "The payment link could not be created. Create one under Payment on this order.",
  // The store takes no cards now, so nobody can.
  off: "The payment link could not be created.",
}));
// The order's rental agreement, or on a draft its quote: status, and sending, checking
// or canceling it.
export function Agreement({ d, o, reload }) {
  const our = useWords();
  const [busy, wait] = useState(false);
  // What came of the last press: {text, bad}.
  const [said, say] = useState(null);
  if (!d.workspace.signing || !["Owner", "Manager"].includes(d.workspace.kind))
    return null;
  const a = o.agreement,
    draft = o.status === "Draft",
    quote = draft || a?.kind === "quote",
    open = a && ["sent", "viewed", "expired"].includes(a.status),
    canceled = o.status === "Canceled",
    unbooked = a?.accepted === "unconfirmed" && (draft || canceled),
    inStore = open && a.status !== "expired" && a.delivery === "embedded",
    ended = a && ["declined", "voided", "expired"].includes(a.status);
  const act = (op, label, question) => (
    <button
      disabled={busy}
      onClick={async () => {
        if (question && !confirm(question)) return;
        wait(true);
        say(null);
        try {
          const r = await about("/agreement", { op, id: o.id }, d);
          await reload();
          say(r.message && { text: r.message });
        } catch (e) {
          say({ text: e.message, bad: true });
        } finally {
          wait(false);
        }
      }}
    >
      {label}
    </button>
  );
  const replace = quote
    ? "Cancel the current quote and email a new one?"
    : "Cancel the current agreement and email a new one?";
  return (
    <Fold
      icon="PenLine"
      title={
        draft
          ? "Quote for signature"
          : quote
            ? "Signed quote"
            : `${our.Booking} agreement`
      }
      alert={(unbooked || a?.outdated) && "Look at this"}
    >
      {said && <p role={said.bad ? "alert" : "status"}>{said.text}</p>}
      <p>
        {!a
          ? draft
            ? `Email this draft as a quote. When the ${our.person} signs it, the booking is reserved.`
            : "Not sent yet."
          : inStore
            ? `Waiting for the ${our.person} to sign in the store`
            : (quote ? quoteText : agreementText)(our)[a.status] +
              (a.status === "signed" ? " on " + fullDay(a.signedAt) : "") +
              (a.accepted === "reserved" ? ". The booking is reserved." : "") +
              (a.reason ? ": " + a.reason : "") +
              (open && a.validUntil
                ? " (valid until " + fullDay(a.validUntil) + ")"
                : "")}
      </p>
      {unbooked && (
        <p role="alert">
          The {our.person} accepted, but the booking is not reserved.{" "}
          {a.problem}
        </p>
      )}
      {a?.accepted === "reserved" && a.problem && (
        <p role="alert">{a.problem}</p>
      )}
      {a?.payment && paymentText(our)[a.payment] && (
        <p>
          {
            paymentText(our)[
              a.payment === "failed" && !d.workspace.connected
                ? "off"
                : a.payment
            ]
          }
        </p>
      )}
      {a?.outdated && !unbooked && (
        <p role="alert">
          The booking changed after this was sent. Send an updated one if the{" "}
          {our.person} should sign the new terms.
        </p>
      )}
      {draft &&
        (!a || ended || a.outdated || a.accepted === "unconfirmed") &&
        act(
          "quote",
          a ? "Send an updated quote" : "Send quote for signature",
          open ? replace : undefined,
        )}
      {!draft && !canceled && !a && act("send", "Send by email")}
      {!draft &&
        !canceled &&
        a &&
        ["declined", "voided"].includes(a.status) &&
        act("send", "Send a new agreement by email")}
      {!draft &&
        !canceled &&
        inStore &&
        act("send", "Send by email instead", replace)}
      {!draft &&
        !canceled &&
        a?.status === "expired" &&
        act("send", "Send a new agreement by email", replace)}
      {!draft &&
        !canceled &&
        a?.outdated &&
        (a.status === "signed" ||
          (open && !inStore && a.status !== "expired")) &&
        act("send", "Send an updated agreement", replace)}
      {open && act("sync", "Check status")}
      {open &&
        act(
          "void",
          quote ? "Cancel quote" : "Cancel agreement",
          quote ? "Cancel this quote?" : "Cancel this agreement?",
        )}
      {[...(a?.status === "signed" ? [a] : []), ...(o.signedDocs || [])].map(
        (v) => (
          <p key={v.round}>
            <a href={`/agreement?file=signed&id=${o.id}&round=${v.round}`}>
              {v.kind === "quote" ? "Signed quote" : "Signed agreement"}
            </a>
            {" · "}
            <a href={`/agreement?file=certificate&id=${o.id}&round=${v.round}`}>
              Audit certificate
            </a>
            {v !== a && " (" + fullDay(v.signedAt) + ", replaced)"}
          </p>
        ),
      )}
    </Fold>
  );
}
const moment = (at) =>
  fmt(at.slice(0, 10), { month: "short", day: "numeric", year: "numeric" }) +
  (at.length > 10 ? ", " + clockText(at.slice(11)) : "");
const Happened = ({ rows }) => (
  <ul className="happened">
    {rows.map((r) => {
      const Icon = icons[r.icon];
      return (
        <li key={r.key}>
          <Icon aria-hidden="true" />
          <span className="grow">
            <b>{r.title}</b>
            {r.line && <small>{r.line}</small>}
          </span>
          <time dateTime={r.at}>{moment(r.at)}</time>
        </li>
      );
    })}
  </ul>
);
// Everything that is known of it, with the emails and texts about it.
export function OrderHistory({ d, x }) {
  const o = d.orders.find((v) => v.id === x.id) || x;
  return (
    <>
      <Happened rows={happened(d, o)} />
      <EmailHistory order={o.id} />
      <TextHistory order={o.id} />
    </>
  );
}
export function Activity({ d, o, busy, may, load, send, show }) {
  const signs = <Agreement d={d} o={o} reload={load} />;
  return (
    <section className="card orderCard" id="order-files">
      <CardHead
        title="Activity & documents"
        action={
          <Onward onClick={() => show("History of #" + o.id, o)}>
            View history
          </Onward>
        }
      />
      <Happened rows={happened(d, o).slice(0, 1)} />
      {(o.status !== "Canceled" || o.agreement) && signs}
      <PhotosAndFiles order={o.id} d={d} reload={load} />
      <OrderMessages order={o.id} />
      <Fold icon="Files" title="Documents">
        <div className="row actions">
          {["Quote", "Contract", "Invoice"].map((kind) => {
            // With the store's own contract in use, open the document customers sign.
            const own = { Quote: "quote", Contract: "agreement" }[kind];
            return d.workspace.contracts?.includes(own) ? (
              <button
                key={kind}
                onClick={() =>
                  window.open(
                    "/contract?order=" + o.id + "&kind=" + own,
                    "_blank",
                    "noopener",
                  )
                }
              >
                {kind} PDF
              </button>
            ) : (
              may("issue") && (
                <button
                  key={kind}
                  disabled={busy}
                  onClick={() =>
                    send({ op: "issue", kind, id: o.id }, kind + " created")
                  }
                >
                  Create {kind.toLowerCase()}
                </button>
              )
            );
          })}
          <button
            onClick={() =>
              show("Packing slip #" + o.id, { ...o, packing: true })
            }
          >
            Packing slip
          </button>
          <button onClick={() => window.print()}>Print invoice</button>
        </div>
      </Fold>
    </section>
  );
}

// What is put on the truck or on the counter, to tick off or to print.
export function Packing(props) {
  const { d, s, our, x, today, who } = props;
  // The crews may have changed since the order was opened.
  const now = d.orders.find((o) => o.id === x.id) || x,
    crewLine = [
      ["Drop-off", crewName(s, now, "out")],
      ["Collection", crewName(s, now, "back")],
    ]
      .filter(([, name]) => name)
      .map((v) => v.join(": "))
      .join(" · ");
  const slip = (
    <>
      <h3>{who(x).name}</h3>
      <p className="asTyped">{who(x).address}</p>
      <PrintedFields order={x} kind="Packing slip" />
      <p>{spanText(x)}</p>
      {x.delivery && <p>Deliver to {place(x) || "no address yet"}</p>}
      {crewLine && <p>{crewLine}</p>}
      <AnswerList list={answersOf(x, s)} />
      {x.lines.map((l) => (
        <label className="check" key={l.id}>
          <input type="checkbox" />
          <span>
            {lineText(l)}
            {l.keep && <small>Stays with the {our.person}</small>}
          </span>
        </label>
      ))}
    </>
  );
  return (
    <>
      {slip}
      <Printed>
        <PaperHead d={d} title={"Packing slip · Order #" + x.id} day={today} />
        {slip}
      </Printed>
      <button onClick={() => window.print()}>Print / PDF</button>
    </>
  );
}
