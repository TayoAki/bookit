// "Tell them we are on our way", on a stop of the run sheet. Relay sends the text when the
// store has a number for texts and this customer agreed (d.onway, from server/text-pages.mjs).
// Everybody else gets one from the crew's own phone, written and ready to send.
import { useEffect, useState } from "react";
import * as I from "lucide-react";
import { date } from "./lib";
import { useWords } from "./useWords";
// What was sent from this page, until the server's next answer has it too.
const told = new Map();
// How far a text has come. Of two answers the further one is the newer.
const far = {
  queued: 0,
  sending: 1,
  sent: 2,
  skipped: 3,
  failed: 3,
  delivered: 4,
};
export const moving = (v) => far[v?.state] < 3;
// Twilio says some seconds after a text went whether it arrived. So a page asks again
// after these many seconds.
export const looks = [3, 6, 15, 40, 90];
export async function askTexts(path, body) {
  const r = await fetch(
      "/texts" + path,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : { cache: "no-store" },
    ).catch(() => {
      throw Error("Relay could not be reached. Try again.");
    }),
    result = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(result.error || "Something went wrong. Try again.");
  return result;
}
export const went = (v) => ["sending", "sent", "delivered"].includes(v?.state);
const keyOf = (d, o, leg) => [d.workspace.space, o.id, leg, date()].join("/"),
  // What this page sent, or what the server knows, whichever got further.
  newest = (d, o, leg, sent) => {
    const known = d.onway?.sent[o.id]?.[leg];
    return sent && !(far[known?.state] >= far[sent.state]) ? sent : known;
  },
  trouble = (v) =>
    v.state === "queued"
      ? "The text has not gone out yet."
      : "The text did not arrive.";
// What became of the text about a stop, where the button itself is not: {text, bad} or null.
export function said(d, o, leg) {
  const now = newest(d, o, leg, told.get(keyOf(d, o, leg)));
  return went(now)
    ? { text: "Texted " + now.at }
    : now
      ? { text: trouble(now), bad: true }
      : null;
}
export default function OnWay({ d, o, leg, person, phone }) {
  const our = useWords(),
    key = keyOf(d, o, leg),
    [sent, set] = useState(() => told.get(key)),
    [asked, count] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    now = newest(d, o, leg, sent),
    can =
      d.workspace.kind !== "Viewer" && d.onway?.can.includes(o.id + "/" + leg);
  const ask = async (more) => {
    const { sent } = await askTexts("", {
      op: "onway",
      space: d.workspace.space,
      id: o.id,
      leg,
      ...more,
    });
    told.set(key, sent);
    set(sent);
  };
  // A text that does not arrive after all: the crew has to hear that.
  const open = !!sent && moving(now) && asked < looks.length;
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(
      () =>
        ask({ look: true })
          .catch(() => {})
          .then(() => count(asked + 1)),
      looks[asked] * 1000,
    );
    return () => clearTimeout(timer);
  }, [open, asked]);
  async function tell() {
    wait(true);
    fail("");
    try {
      await ask();
    } catch (e) {
      fail(e.message);
    }
    wait(false);
  }
  const byHand = (text) => (
    <a
      className="button"
      href={
        "sms:" +
        phone +
        "?&body=" +
        encodeURIComponent(
          "Hi " +
            (person.name || "").split(" ")[0] +
            ", this is " +
            d.settings.name +
            ". We are on our way to " +
            (leg === "out"
              ? `set up your ${our.booking}.`
              : `collect the ${our.things}.`),
        )
      }
    >
      <I.MessageSquare size={16} /> {text}
    </a>
  );
  return (
    <>
      {went(now) ? (
        <span className="texted" role="status">
          <I.Check size={16} aria-hidden="true" /> Texted {now.at}
        </span>
      ) : now ? (
        <>
          <span className="texted danger" role="status">
            {trouble(now)}
          </span>
          {byHand("Text them yourself")}
        </>
      ) : can ? (
        <>
          <button type="button" disabled={busy} onClick={tell}>
            <I.MessageSquare size={16} />{" "}
            {busy ? "Sending…" : "Tell them we are on our way"}
          </button>
          {error && (
            <>
              <span className="texted danger" role="alert">
                {error}
              </span>
              {byHand("Text them yourself")}
            </>
          )}
        </>
      ) : (
        byHand("Text “on our way”")
      )}
    </>
  );
}
