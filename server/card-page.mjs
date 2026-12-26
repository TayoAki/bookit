// What the page with Square's card field (app/pay/card) asks and sends. Whoever has its address
// sees what is told here, so nothing of the customer is in it.
import { asksTooMuch, change } from "./cards.mjs";
import { brand, refused } from "./commercial.mjs";
import {
  brief,
  failure,
  guard,
  hash,
  hits,
  need,
  one,
  pool,
  visitorIp,
} from "./db.mjs";
import { rowOf } from "./square-account.mjs";
import {
  attempt,
  begin,
  endPage,
  pageOf,
  settleUnknown,
  stands,
  storesFault,
} from "./square-pay.mjs";
import { browser } from "./square.mjs";
import { orderOf } from "./texts.mjs";
import { isTest } from "../app/cards.js";

const NOT_VALID = "This card page is not valid. Open your booking to pay.",
  NO_CARDS =
    "This store cannot take card payments right now. Contact the store.",
  // All of a press, so that whoever waits hears something. begin() in square-pay.mjs keeps the
  // page for longer than this.
  PATIENCE = 22000,
  // Somebody who tries out stolen cards is stopped where they sit, and never the whole store.
  DECLINES = 20;
// What the customer reads after a clear no, by Square's code. Why a bank said no is not told:
// somebody may stand at a counter.
const wrong =
    "Something in the card details is not right. You were not charged. Look at the number, the date, the code and the postal code.",
  once = "Enter your card once more. You were not charged.",
  sentences = {
    ...Object.fromEntries(
      [
        "CVV_FAILURE",
        "ADDRESS_VERIFICATION_FAILURE",
        "INVALID_POSTAL_CODE",
        "INVALID_EXPIRATION",
        "BAD_EXPIRATION",
        "EXPIRATION_FAILURE",
        "PAN_FAILURE",
        "INVALID_CARD",
        "INVALID_CARD_DATA",
        "INVALID_ACCOUNT",
      ].map((code) => [code, wrong]),
    ),
    CARD_TOKEN_EXPIRED: once,
    CARD_TOKEN_USED: once,
    CARD_DECLINED_VERIFICATION_REQUIRED:
      "Your bank could not confirm that it was you. You were not charged. Contact your bank or try another card.",
  };
export const said = (e) =>
  storesFault(e)
    ? NO_CARDS
    : !refused(e)
      ? "The card was not charged. Try again in a minute."
      : sentences[e.code] ||
        "Your bank declined this card. You were not charged. Try another card.";

const OTHER =
    "Your card was charged another amount than this page asked for. Contact the store.",
  // Where a page leads that is paid.
  leads = (row) => row.back + "&card=" + (row.hold ? "held" : "received");
// How the page stands and what it shows.
async function shown(row) {
  // Nobody has found out yet how a try to pay ended, and it is time to look again.
  if (row.state === "asking" && row.due <= new Date()) {
    await settleUnknown(row.id, AbortSignal.timeout(15000)).catch((e) =>
      console.error("A card page is not known yet", e.code || e.message),
    );
    row = (await pageOf(row.id)) || row;
  }
  const [w, o, r] = await Promise.all([
      one(pool, `select ${brief} from spaces s where id=$1`, row.space),
      orderOf(pool, row.space, row.booking),
      rowOf(pool, row.space),
    ]),
    s = w.data.settings,
    { theme, font, accent, logo } = brand(w),
    { app, location, country, merchant } = r?.data || {},
    // Only the page that is on the order can be paid, for as long as the order asks for that much,
    // and only with the business it was made for.
    open =
      o?.checkout?.id === "sq:" + row.id &&
      !asksTooMuch(o) &&
      merchant === row.merchant &&
      row.until > new Date(),
    state = row.state === "open" && !open ? "ended" : stands(row),
    test = isTest(`sq:${row.merchant}/`);
  return {
    state,
    sure: row.sure || !!row.payment,
    ...(state === "done" && { to: leads(row) }),
    // Square took another amount than this page asks for.
    ...(state === "ended" && row.payment && { error: OTHER }),
    name: row.name,
    amount: row.amount,
    currency: row.currency,
    hold: row.hold,
    until: row.until.getTime(),
    back: row.back,
    test,
    store: s.name,
    words: s.words,
    look: { theme, font, accent: accent || s.brand, logo },
    // What Square's field needs, and nothing that opens anything.
    ...(state === "open" && { app, location, country, script: browser(test) }),
  };
}
// Pays. Only one press at a time gets the page, under the store's lock: the same lock that the
// office needs to take the page off the order.
async function paid(req, b, signal) {
  const { token } = b;
  need(typeof token === "string" && token && token.length <= 1000, once, 400);
  const found = await pageOf(b.page);
  need(found, NOT_VALID, 404);
  const ip = visitorIp(req),
    declined = ip && hash("card-declined/" + ip);
  need(
    !declined ||
      !(
        (
          await one(
            pool,
            "select hits from limits where bucket=$1 and expires>now()",
            declined,
          )
        )?.hits > DECLINES
      ),
    "Try again in five minutes.",
    429,
  );
  const row = await change(found.space, found.booking, async (c, w, o) => {
    need(!w.suspended, NO_CARDS, 409);
    if (o?.checkout?.id !== "sq:" + found.id) return;
    // Other money came meanwhile, and nobody pays twice for that.
    if (asksTooMuch(o)) return void (await endPage(c, found.id));
    const r = await rowOf(c, w.id);
    if (r?.secret && r.data.merchant === found.merchant)
      return await begin(c, found.id);
  });
  // Paid already, ended, or somebody's try to pay is under way: they see how it stands.
  if (!row) return Response.json(await shown(await pageOf(found.id)));
  const { state, error } = await attempt(row, token, signal),
    now = (await pageOf(found.id)) || row;
  if (error) {
    // A form that was open for too long is no card that somebody tries out.
    if (
      declined &&
      ["card", "refused"].includes(error.kind) &&
      sentences[error.code] !== once
    )
      await hits(declined);
    if (state !== "done")
      return Response.json(
        { error: said(error), state, sure: true },
        { status: refused(error) ? 402 : 503 },
      );
  }
  return Response.json({
    state,
    ...(state === "done" && { to: leads(row) }),
    ...(state === "ended" && {
      sure: now.sure || !!now.payment,
      ...(now.payment && { error: OTHER }),
    }),
  });
}
export async function cardPage(req) {
  const signal = AbortSignal.timeout(PATIENCE);
  try {
    const b = await req.json();
    await guard(req, b, { shop: true });
    if (b.op === "pay") return await paid(req, b, signal);
    need(b.op === "look");
    const row = await pageOf(b.page);
    need(row, NOT_VALID, 404);
    return Response.json(await shown(row));
  } catch (e) {
    return failure(e);
  }
}
