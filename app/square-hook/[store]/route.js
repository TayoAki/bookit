import { squareHook } from "../../../server/square-news.mjs";
import { watched } from "../../../server/hooks.mjs";
export const POST = watched("Square payments", squareHook);
