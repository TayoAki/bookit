import { connectionsGet, connectionsPost } from "../../server/connections.mjs";
export const dynamic = "force-dynamic";
export const GET = (req) => connectionsGet(req);
export const POST = (req) => connectionsPost(req);
