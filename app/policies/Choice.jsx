"use client";
import { useState, useEffect } from "react";
import { here } from "../here";
import { choice, choose, refuses, track } from "../track";
// `how`: "count" for a store that counts whoever does not object, "ask" for one that asks
// first, or nothing when no visits are counted (server/stats.mjs).
// `by` is "square" for a store whose cards Square takes, in a field on Relay's own page.
export default function Choice({ slug, how, by }) {
  const [said, set] = useState(null),
    [refused, refuse] = useState(false),
    [lost, lose] = useState(false),
    ask = how === "ask";
  useEffect(() => {
    here.slug = slug;
    set(choice() || "");
    refuse(refuses());
    track(how, "policies");
  }, []);
  const card = by === "square" && (
    <p>
      On the page where you pay by card, Square's card field can set cookies of
      its own.
    </p>
  );
  if (!how)
    return (
      <>
        <p>Session cookies keep you signed in.</p>
        {card}
      </>
    );
  return (
    <>
      <p>
        Session cookies keep you signed in.{" "}
        {ask
          ? "Optional analytics are off by default."
          : "We count visits without cookies."}
      </p>
      {card}
      {refused ? (
        <p>Your browser asks not to be counted, so we do not count you.</p>
      ) : (
        <label className="check">
          <input
            type="checkbox"
            disabled={said === null}
            checked={said === (ask ? "yes" : "no")}
            onChange={(e) => {
              const answer = e.target.checked === ask ? "yes" : "no";
              choose(answer);
              set(choice() || "");
              // A browser that blocks site data forgets it at once.
              lose(choice() !== answer);
            }}
          />
          {ask
            ? "Allow optional analytics on this device"
            : "Do not count my visits on this device"}
        </label>
      )}
      {lost && (
        <p role="alert">
          Your browser blocks site data, so this page cannot remember your
          choice. Allow it for this site and tick the box again.
        </p>
      )}
    </>
  );
}
