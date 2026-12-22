import { agreement, download } from "../../server/agreements.mjs";
export const dynamic = "force-dynamic";
export const POST = (req) => agreement(req);
export const GET = (req) => download(req);
