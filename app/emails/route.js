import { emailsGet, emailsPost } from "../../server/email-pages.mjs";
export const dynamic = "force-dynamic";
export const GET = (req) => emailsGet(req);
export const POST = (req) => emailsPost(req);
