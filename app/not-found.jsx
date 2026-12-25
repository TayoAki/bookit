import { headers } from "next/headers";
import * as I from "lucide-react";
import { spaceAt } from "../server/db.mjs";
import { hostName, ours } from "../server/host.mjs";
import "./account.css";
// For every address that leads nowhere: a store that is not there or not online, and an address
// of somebody's own that no store has. It does not say which of these it is, except that last.
export default async function NotFound() {
  const host = hostName((await headers()).get("host")),
    known = ours(host) || (await spaceAt(host));
  return (
    <main className="beside">
      <div className="besideBody small">
        <article className="besideCard">
          <span className="besideIcon">
            <I.SearchX aria-hidden="true" />
          </span>
          <h1>
            {known
              ? "This page could not be found."
              : "This address is not connected to a store yet."}
          </h1>
          {known && (
            <p>Check the address, or open the link you were sent once more.</p>
          )}
        </article>
      </div>
    </main>
  );
}
