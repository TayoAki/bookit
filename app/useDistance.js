import { useEffect, useState } from "react";
import { postal } from "./areas";
const known = new Map();
// How far a postal code is, asked from the server once per code, a moment after typing
// stops. `where` is { url, workspace, base }, or null when there is no price by distance;
// `base` changes when the store starts from somewhere else, and `from` is a start the owner
// is still typing. `far` is a whole number, null for a code we do not know, false when the
// store cannot measure at all, and undefined while it is not there yet. `learn` takes the distance from an answer that had it anyway.
export function useDistance(where, zip, from = "") {
  const code = postal(zip),
    key = [where?.url, where?.base, postal(from), code].join(" "),
    [, draw] = useState(0),
    [tries, again] = useState(0),
    [failed, fail] = useState("");
  useEffect(() => {
    if (!where || code.length < 3 || known.has(key)) return;
    let gone;
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(where.url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              op: "distance",
              zip: code,
              ...(from ? { from } : {}),
              workspace: where.workspace,
            }),
            // Nobody waits longer than this for a price.
            signal: AbortSignal.timeout?.(10000),
          }),
          v = await r.json();
        if (!r.ok) throw Error(v.error);
        known.set(key, v.distance);
        if (!gone) draw((n) => n + 1);
      } catch {
        if (!gone) fail(key);
      }
    }, 600);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [key, tries]);
  return {
    far: where ? known.get(key) : undefined,
    failed: failed === key && !known.has(key),
    retry: () => {
      fail("");
      again((n) => n + 1);
    },
    learn: (distance) => {
      if (!where) return;
      known.set(key, distance);
      draw((n) => n + 1);
    },
  };
}
