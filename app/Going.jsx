// The announcements that an owner can still stop once the plan is over or Relay suspended the
// store: beside the notice about it, on every page and under Business. The server side is
// newsGet and newsPost in server/announcements.mjs.
import { useEffect, useRef, useState } from "react";

export async function ask(path, body) {
  const r = await fetch(
      "/emails" + path,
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
// One that was stopped here or on the Emails page is gone from the other too.
const CHANGED = "relay-news";
export const newsChanged = () => window.dispatchEvent(new Event(CHANGED));

export default function Going({ space }) {
  const [list, set] = useState([]),
    [busy, wait] = useState(""),
    [done, tell] = useState(""),
    [error, fail] = useState(""),
    said = useRef();
  const load = () => ask("?news=going").then((r) => (set(r.list), r.list));
  useEffect(() => {
    const look = () => !document.hidden && load().catch(() => {});
    look();
    window.addEventListener("focus", look);
    window.addEventListener(CHANGED, look);
    return () => {
      window.removeEventListener("focus", look);
      window.removeEventListener(CHANGED, look);
    };
  }, [space]);
  // The button that was pressed is gone, and the keyboard goes on from what came of it.
  useEffect(() => {
    if (done || error) said.current?.focus();
  }, [done, error]);
  const stop = async (a) => {
    const going = a.state === "sending";
    if (
      busy ||
      !confirm(
        going
          ? "Stop now? People who already got it keep it."
          : "Take it back? It becomes a draft again and nobody gets it.",
      )
    )
      return;
    wait(a.id);
    fail("");
    tell("");
    let problem;
    try {
      await ask("", { op: going ? "newsStop" : "newsBack", space, id: a.id });
    } catch (e) {
      problem = e.message;
    }
    // It may have worked although the answer got lost, or somebody else was faster.
    const now = await load().catch(() => [a]);
    if (problem && now.some((v) => v.id === a.id)) fail(problem);
    else
      tell(
        `“${a.title}” ` +
          (going
            ? "is stopped. Nobody else gets it, whatever becomes of your plan."
            : "is a draft again. It only goes out if you send it."),
      );
    newsChanged();
    wait("");
  };
  if (!list.length && !done && !error) return null;
  return (
    <section className="payNote warnNote going" aria-label="Announcements">
      {list.map((a) => (
        <div className="row between" key={a.id}>
          <p className="grow">
            <b>“{a.title}”</b>{" "}
            {a.state === "sending"
              ? `is going out: ${a.sent} of about ${a.about} sent. The rest waits for now, and goes out by itself if your store can send offers again by ${a.last}.`
              : Date.parse(a.due) > Date.now()
                ? `is planned for ${a.day}. It goes out by itself if your store can send offers by then, or up to a week later.`
                : `was planned for ${a.day}. It goes out by itself if your store can send offers again by ${a.last}.`}
          </p>
          <button type="button" disabled={!!busy} onClick={() => stop(a)}>
            {a.state === "sending" ? "Stop it" : "Take it back"}
            <span className="offscreen"> {a.title}</span>
          </button>
        </div>
      ))}
      {(done || error) && (
        <p role={error ? "alert" : "status"} ref={said} tabIndex={-1}>
          {error || done}
        </p>
      )}
    </section>
  );
}
