import { visitPost } from "../../server/stats.mjs";
export const dynamic = "force-dynamic";
export const POST = (req) => visitPost(req);
