import { spaceAt } from "../../server/db.mjs";
import { answer } from "../../server/domains.mjs";
export const dynamic = "force-dynamic";
// Relay asks this on a store's own address, to see that the address leads here and that its
// certificate works. The answer says which store it is only to someone who knows its id.
export async function GET(req) {
  const space = await spaceAt(req.headers.get("host"));
  return new Response(space ? answer(space) : null, {
    status: space ? 200 : 404,
  });
}
