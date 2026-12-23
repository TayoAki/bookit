import { hook } from "../../server/agreements.mjs";
import { watched } from "../../server/hooks.mjs";
export const POST = watched("Agreements", hook);
