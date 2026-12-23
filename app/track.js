// Tells Relay what a visitor does in a store, for the owner's Visitors page: that they came,
// looked at an item, added something, began to check out and sent it. Never what they type.
// Nobody waits for it and no error of it is ever shown.
import { storeSlug } from "./here";
const key = () => "consent-" + storeSlug();
// What this device chose under Store policies: "yes", "no" or null.
export function choice() {
  try {
    return localStorage.getItem(key());
  } catch {
    // Pages inside another website may not remember anything.
    return null;
  }
}
export function choose(answer) {
  try {
    localStorage.setItem(key(), answer);
  } catch {}
}
// The browser itself asks not to be followed.
export const refuses = () =>
  navigator.doNotTrack === "1" || !!navigator.globalPrivacyControl;
const done = new Set();
// `how` is what the store's page says (server/stats.mjs): "count" everybody who did not
// object, "ask" for those who agreed, or nothing. Each thing counts once a page load.
export function track(how, name, item) {
  if (!how) return;
  const said = choice(),
    query = new URLSearchParams(location.search),
    once = name + "/" + (item ?? "");
  if (
    (how === "ask" ? said !== "yes" : said === "no") ||
    refuses() ||
    query.has("preview") ||
    done.has(once)
  )
    return;
  done.add(once);
  fetch("/visit", {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      store: storeSlug(),
      name,
      item,
      agreed: said === "yes",
      ...(name === "visit" && {
        from: document.referrer.slice(0, 500),
        utm: Object.fromEntries(
          ["source", "medium", "campaign"].map((k) => [
            k,
            query.get("utm_" + k)?.slice(0, 60),
          ]),
        ),
      }),
    }),
  }).catch(() => {});
}
