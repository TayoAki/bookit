import { headers } from "next/headers";
import { spaceAt } from "../../server/db.mjs";
import { hostName, ours } from "../../server/host.mjs";
export default async function NotFound() {
  const host = hostName((await headers()).get("host")),
    known = ours(host) || (await spaceAt(host));
  return (
    <main className="entry">
      <article>
        <h1>
          {known
            ? "This page could not be found."
            : "This address is not connected to a store yet."}
        </h1>
      </article>
    </main>
  );
}
