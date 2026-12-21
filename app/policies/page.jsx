import { pool, one } from "../../server/db.mjs";
import { brand, valid } from "../../server/commercial.mjs";
import { notFound } from "next/navigation";
import Choice from "./Choice";
export default async function Policies({ searchParams }) {
  const slug = (await searchParams).store;
  const w = await one(pool, "select * from spaces where slug=$1", slug);
  if (!w || w.config.published === false || !valid(w)) notFound();
  const b = brand(w);
  return (
    <main
      style={{
        maxWidth: 720,
        margin: "36px auto",
        padding: 24,
        lineHeight: 1.65,
        whiteSpace: "pre-wrap",
      }}
    >
      <a href={"/?store=" + w.slug}>← {w.data.settings.name}</a>
      <h1>Store policies</h1>
      {[
        ["Rental terms", b.conditions || w.data.settings.terms],
        ["Privacy", b.privacy],
        ["Cancellation and refunds", b.refund],
        ["Cookies", b.cookies],
      ].map(([label, content]) => (
        <section key={label}>
          <h2>{label}</h2>
          <p>{content || "Contact the store for details."}</p>
        </section>
      ))}
      <Choice slug={slug} />
    </main>
  );
}
