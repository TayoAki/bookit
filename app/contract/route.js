import { contracts, contractFile } from "../../server/contracts.mjs";
export const dynamic = "force-dynamic";
export const POST = (req) => contracts(req);
export const GET = (req) => contractFile(req);
