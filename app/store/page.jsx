import App from "../page";
import { brand } from "../../server/commercial.mjs";
import { own } from "../../server/letters.mjs";
import { lookup } from "./lookup";
// A store as its own page: the front page of a store's own address, and /store?shop= on
// Relay's, which carries the store's name when it is shared.
const find = async ({ searchParams }) => {
  const query = await searchParams;
  return lookup(query.shop || query.store, "/", query);
};
export async function generateMetadata(props) {
  const w = await find(props),
    b = brand(w);
  return {
    title: b.title || w.data.settings.name,
    description: b.description,
    icons: b.icon ? { icon: "/files?id=" + b.icon } : undefined,
    alternates: {
      canonical: own(w)
        ? "https://" + w.domain + "/"
        : process.env.RELAY_ORIGIN + "/store?shop=" + w.slug,
    },
  };
}
export default async function Site(props) {
  const w = await find(props);
  return (
    <>
      <App shop={w.slug} />
      <noscript>
        Turn on JavaScript to see what {w.data.settings.name} has to offer.
      </noscript>
    </>
  );
}
