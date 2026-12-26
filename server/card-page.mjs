// What the page with Square's card field (app/pay/card) asks and sends.
import { failure, need } from "./db.mjs";

export async function cardPage(req) {
  try {
    await req.json();
    need(false, "This card page is not valid. Open your booking to pay.", 404);
  } catch (e) {
    return failure(e);
  }
}
