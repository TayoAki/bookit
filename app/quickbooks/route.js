import {
  quickbooksGet,
  quickbooksPost,
} from "../../server/quickbooks-page.mjs";
export const dynamic = "force-dynamic";
export const GET = (req) => quickbooksGet(req);
export const POST = (req) => quickbooksPost(req);
