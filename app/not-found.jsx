import { headers } from "next/headers";
import * as I from "lucide-react";
import { spaceAt } from "../server/db.mjs";
import { hostName, ours } from "../server/host.mjs";
import { Logo } from "./parts";
// For every address that leads nowhere: a store that is not there or not online, and an address
// of somebody's own that no store has. It does not say which of these it is, except that last.
// Relay's own name stands on Relay's own addresses only: visitors of a store do not know it.
export default async function NotFound() {
  const host = hostName((await headers()).get("host")),
    relay = ours(host),
    known = relay || (await spaceAt(host));
  return (
    <main className="entry nowhere">
      <article>
        {relay ? (
          <Logo />
        ) : (
          <span className="nowhereMark">
            <I.SearchX aria-hidden="true" />
          </span>
        )}
        <h1>
          {known
            ? "This page could not be found."
            : "This address is not connected to a store yet."}
        </h1>
        {known && (
          <>
            <p>Check the address, or open the link you were sent once more.</p>
            <a className="button primary" href="/">
              Go to the start page
            </a>
          </>
        )}
      </article>
    </main>
  );
}
