// What a visitor chose and typed in a store. It lives as long as the browser tab: a reload,
// Back from the card page or a new account costs them nothing. There are names and addresses
// in it, so it is written nowhere that outlives the tab.
const at = (slug) => "store-" + slug;
export function fromTab(slug) {
  try {
    return JSON.parse(sessionStorage.getItem(at(slug))) || {};
  } catch {
    return {};
  }
}
// A name for something that is sent, which nobody can guess. Without HTTPS a browser has no
// crypto.randomUUID.
export const newName = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
export function toTab(slug, v) {
  try {
    sessionStorage.setItem(at(slug), JSON.stringify(v));
  } catch {
    // Switched off in this browser. The page works without it.
  }
}
