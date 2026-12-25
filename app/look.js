import { ACCENT, readable } from "./lib.js";
// How a store looks, as its owner chooses it under "Storefront". The names are classes of the
// store page (style.css), and the first of each is what a store has that never chose.
export const themes = ["Studio", "Ink", "Meadow", "Party"];
export const fonts = ["Modern", "Editorial", "Playful"];
// How long the small line above the headline may be.
export const EYEBROW = 40;

// The color of the store page, which is --page of each theme in style.css. The bar of a phone
// above the page takes it, and so does the icon on its home screen behind the logo.
export const groundOf = (theme) =>
  ({ Party: "#f9f7f2", Ink: "#f4f4f6", Meadow: "#f3f7f3" })[theme] || "#f5f4f8";

// The accent color of a store as its page uses it: on buttons, as words, and as tints behind
// them, all worked out from what the owner chose and dark enough to be read. They go on the
// element with the class "tenant" as its style. The color Relay itself has is in style.css
// with all that belongs to it, so nothing is worked out for that one.
export function colorsOf(chosen) {
  const accent = readable(chosen);
  if (accent === ACCENT) return {};
  const parts = (hex) =>
      [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
    mixed = (share, other) =>
      parts(accent).map((v) => Math.round(v * share + other * (1 - share))),
    written = (rgb) =>
      "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join(""),
    // The darkest of the tints, on which words in the color still have to be read.
    deep = mixed(0.12, 255),
    link = readable(accent, deep);
  return {
    "--accent": accent,
    "--accent-dark": written(mixed(0.8, 0)),
    "--second": link,
    "--link": link,
    "--tint": written(mixed(0.07, 255)),
    "--tint-deep": written(deep),
    "--tint-button": written(mixed(0.1, 255)),
    "--tint-icon": written(mixed(0.08, 255)),
    "--violet": link,
    "--violet-tint": written(mixed(0.1, 255)),
  };
}

// The name under that icon, where a phone has room for about twelve letters: as many whole
// words as fit, and not an "and" or a "&" at the end of them.
export function shortName(name) {
  const said = String(name ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (said.length <= 14) return said;
  let short = "";
  for (const word of said.split(" ")) {
    const more = short ? short + " " + word : word;
    if (short && more.length > 12) break;
    short = more;
  }
  return short.replace(/( (and|und|y|i|the|of|&|\+|-|–|\|))+$/i, "") || said;
}

// What a phone puts on its home screen for this store (app/store/manifest and icon). On an
// address of the store's own the name of the store is not needed.
const at = (kind, slug, own, more = "") =>
  `/store/${kind}` +
  (own ? more && "?" + more : `?shop=${encodeURIComponent(slug)}`) +
  (own || !more ? "" : "&" + more);
export const manifestUrl = (slug, own) => at("manifest", slug, own);
export const iconUrl = (slug, own, size, look) =>
  at("icon", slug, own, "size=" + size + (look ? "&v=" + look : ""));
// A page whose address does not say in time which store it shows (/?store=) gets all that from
// the browser. app/store/page.jsx writes it into the page itself, and a preview needs none.
export function dress(slug, { name, siteDesign }) {
  if (
    document.querySelector("link[rel=manifest]") ||
    new URLSearchParams(location.search).has("preview")
  )
    return;
  const add = (tag, more) =>
    document.head.append(Object.assign(document.createElement(tag), more));
  add("link", { rel: "manifest", href: manifestUrl(slug) });
  add("link", { rel: "apple-touch-icon", href: iconUrl(slug, false, 180) });
  add("meta", { name: "apple-mobile-web-app-title", content: shortName(name) });
  document
    .querySelector("meta[name=theme-color]")
    ?.setAttribute("content", groundOf(siteDesign?.theme));
}
