import { isIP } from "node:net";
import { spaceAt } from "../../server/db.mjs";
import { inside } from "../../server/domains.mjs";
export const dynamic = "force-dynamic";
// Caddy asks this before it makes a certificate for an address (Caddyfile): yes only for
// one that a store has proven. Nobody else gets an answer, as it would tell which domains
// are here: what comes in through Caddy names the visitor, and what this computer asks by
// itself has its own address there.
export async function GET(req) {
  const from = (req.headers.get("x-forwarded-for") || "")
      .split(",")
      .pop()
      .trim()
      .replace(/^::ffff:/i, ""),
    here = !from || (isIP(from) && inside(from)),
    space =
      here && (await spaceAt(new URL(req.url).searchParams.get("domain")));
  return new Response(null, { status: space ? 200 : 404 });
}
