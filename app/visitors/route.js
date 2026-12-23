import { visitorsGet } from "../../server/stats.mjs";
export const dynamic = "force-dynamic";
export const GET = (req) => visitorsGet(req);
