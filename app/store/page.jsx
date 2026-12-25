import App from "../page";
import { brand } from "../../server/commercial.mjs";
import { isOpen, lookOf } from "../../server/icon.mjs";
import { own } from "../../server/letters.mjs";
import { groundOf, iconUrl, manifestUrl, shortName } from "../look";
import { lookup } from "./lookup";
// A store as its own page: the front page of a store's own address, and /store?shop= on
// Relay's, which carries the store's name when it is shared.
const find = async ({ searchParams }) => {
  const query = await searchParams;
  return lookup(query.shop || query.store, "/", query);
};
export async function generateMetadata(props) {
  const w = await find(props),
    b = brand(w),
    { name } = w.data.settings;
  return {
    title: b.title || name,
    description: b.description,
    icons: {
      ...(b.icon && { icon: "/files?id=" + b.icon }),
      ...(isOpen(w) && { apple: iconUrl(w.slug, !!w.own, 180, lookOf(w)) }),
    },
    // For a phone's home screen (app/store/manifest). `dress` in app/look.js adds the same
    // where the store is not on a page of its own.
    ...(isOpen(w) && {
      manifest: manifestUrl(w.slug, !!w.own),
      appleWebApp: { title: shortName(name), statusBarStyle: "default" },
    }),
    alternates: {
      canonical: own(w)
        ? "https://" + w.domain + "/"
        : process.env.RELAY_ORIGIN + "/store?shop=" + w.slug,
    },
  };
}
// Around the page a phone shows the color of the store.
export async function generateViewport(props) {
  return { themeColor: groundOf(brand(await find(props)).theme) };
}
export default async function Site(props) {
  const w = await find(props),
    { theme, font } = brand(w);
  return (
    <>
      {/* The headline waits for its letters, so they come along with the page. */}
      {font === "Playful" && (
        <link
          rel="preload"
          href="/titan-one.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      )}
      {/* The page has its colors (style.css) while the store is still on its way. */}
      {theme === "Party" && <div hidden className="Party" />}
      <App shop={w.slug} />
      <noscript>
        Turn on JavaScript to see what {w.data.settings.name} has to offer.
      </noscript>
    </>
  );
}
