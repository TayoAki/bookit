import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { brief, one, pool } from "../../server/db.mjs";
import { storeByHost } from "../../server/domains.mjs";
import { hostName, ours } from "../../server/host.mjs";
// The store a public page is for: the one whose own address the page was opened on, or the
// one named in the address on Relay's. `own` says which. `path` is the page as it is on
// each of the two, for leading people on. Next asks once for the page and once for its
// title; cache() makes that one question.
const find = cache(async (slug) => {
  const host = hostName((await headers()).get("host"));
  if (!ours(host)) {
    const w = await storeByHost(host);
    if (w) return { ...w, own: true, here: host };
    // Relay under another name, such as the one its host gave it.
    if (!slug) return;
    redirect(process.env.RELAY_ORIGIN + "/?store=" + encodeURIComponent(slug));
  }
  return one(pool, `select ${brief} from spaces s where slug=$1`, slug);
});
export async function lookup(slug, path, query = {}) {
  const w = await find(slug);
  // One whose plan ended still says who to ask (closed in app/api/route.js).
  if (!w || w.suspended || w.config.published === false) notFound();
  if (w.own && w.plan === "Starter")
    redirect(process.env.RELAY_ORIGIN + "/?store=" + w.slug);
  if (w.own && w.here !== w.at) {
    const more = String(new URLSearchParams(query));
    redirect("https://" + w.at + path + (more && "?" + more));
  }
  return w;
}
