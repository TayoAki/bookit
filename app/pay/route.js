import { pay } from "../../server/cards.mjs";
import { total } from "../lib";
export const POST = (req) => pay(req, total);
