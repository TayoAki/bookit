// How a store looks, as its owner chooses it under "Storefront". The names are classes of the
// store page (style.css), and the first of each is what a store has that never chose.
export const themes = ["Studio", "Ink", "Meadow", "Party"];
export const fonts = ["Modern", "Editorial", "Playful"];

// The color at the top of the store page, which is --ground in style.css for "Party" and white
// for the others. The bar of a phone above the page takes it, and so does the icon on its home
// screen behind the logo.
export const groundOf = (theme) => (theme === "Party" ? "#fff6e9" : "#ffffff");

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
