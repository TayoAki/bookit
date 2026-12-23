import { textsGet, textsPost } from "../../server/text-pages.mjs";
export const dynamic = "force-dynamic";
export const GET = (req) => textsGet(req);
export const POST = (req) => textsPost(req);
