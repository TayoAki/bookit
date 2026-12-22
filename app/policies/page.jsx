import { brand } from "../../server/commercial.mjs";
import { lookup } from "../store/lookup";
import Choice from "./Choice";
export default async function Policies({ searchParams }) {
  const query = await searchParams,
    w = await lookup(query.store, "/policies", query),
    b = brand(w);
  return (
    <main className="policies">
      <a href={w.own ? "/" : "/?store=" + w.slug}>← {w.data.settings.name}</a>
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
      <Choice slug={w.slug} />
    </main>
  );
}
