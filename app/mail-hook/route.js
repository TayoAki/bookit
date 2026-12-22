import { mailHook } from "../../server/mail-hook.mjs";
export const POST = (req) => mailHook(req);
