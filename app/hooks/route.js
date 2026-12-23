import { webhook } from "../../server/cards.mjs";
import { watched } from "../../server/hooks.mjs";
export const POST = watched("Rental payments", webhook);
