import { headers } from "next/headers";
import { one, pool } from "../../server/db.mjs";
import { brand, valid } from "../../server/commercial.mjs";
import { notFound } from "next/navigation";
async function lookup({ searchParams }) {
  const h = (await headers()).get("host")?.split(":")[0],
    slug = (await searchParams).shop;
  const w = await one(
    pool,
    slug
      ? "select * from spaces where slug=$1"
      : "select * from spaces where domain=$1 and plan <> 'Starter'",
    slug || h,
  );
  if (!w || w.config.published === false || !valid(w)) notFound();
  return w;
}
export async function generateMetadata(props) {
  const w = await lookup(props),
    b = brand(w);
  return {
    title: b.title || w.data.settings.name,
    description: b.description,
    icons: b.icon
      ? { icon: process.env.RELAY_ORIGIN + "/files?id=" + b.icon }
      : undefined,
  };
}
export default async function Site(props) {
  const w = await lookup(props),
    src = process.env.RELAY_ORIGIN + "/?store=" + w.slug;
  return (
    <>
      <iframe
        src={src}
        title={w.data.settings.name}
        style={{ width: "100%", height: "100dvh", display: "block", border: 0 }}
      />
      <noscript>
        <a href={src}>{w.data.settings.name}</a>
      </noscript>
    </>
  );
}
