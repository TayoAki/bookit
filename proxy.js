// A store can have an address of its own (server/domains.mjs). There, the store is the
// front page and only what a store page needs exists. Everything else, the staff app and
// its sign-in above all, stays on Relay's address: people must never learn to type a
// staff password on a store's domain.
import { NextResponse } from "next/server";
import { hostName, ours } from "./server/host.mjs";

export function proxy(req) {
  const { pathname, search, searchParams } = req.nextUrl;
  if (ours(hostName(req.headers.get("host"))))
    // The staff app may not be shown inside another site; a store may.
    return pathname === "/" && !searchParams.has("store")
      ? NextResponse.next({ headers: { "X-Frame-Options": "DENY" } })
      : NextResponse.next();
  if (pathname === "/")
    return NextResponse.rewrite(new URL("/store" + search, req.url));
  return ["GET", "HEAD"].includes(req.method)
    ? NextResponse.redirect(process.env.RELAY_ORIGIN + pathname + search)
    : new NextResponse(null, { status: 404 });
}
// Never asked about what works on every address: a store's pages and what they call
// ("visit" is where visits will be counted), the addresses other services call, and files.
// Next keeps only 10 MB of what is sent to an address that is asked about.
export const config = {
  matcher:
    "/((?!(?:store|policies|balance|unsubscribe|api|pay|list|agreement|files|visit|domain-check|domain-ask|health|hooks|square-hook|mail-hook|sign-hook|plans-hook|text-hook|_next)(?:/|$)|.*\\.[a-z0-9]+$).*)",
};
