// What Square tells by itself, and what the worker finds out without that. News is only a nudge:
// everything in it is asked for again, and without it the worker learns the same later.
import { askAgain, heard, holdGone, refundLost } from "./cards.mjs";
import { refused } from "./commercial.mjs";
import { brief, one, pool } from "./db.mjs";
import { letter, wrongSignature } from "./hooks.mjs";
import { clock } from "./letters.mjs";
import { hookUrl, opened, rowOf } from "./square-account.mjs";
import {
  bring,
  landed,
  lookBack,
  pageOf,
  parts,
  payment,
  refundAt,
  settleUnknown,
  square,
} from "./square-pay.mjs";
import { genuine } from "./square.mjs";
import { isTest } from "../app/cards.js";
import { givenUp, toLook } from "../app/refunds.js";

const HOUR = 3600000,
  // How many payments Square is asked about for one store in an hour.
  LOOKS = 20;

// ---- What became of a hold or a refund, on the order
// `space` has the hold `pi` on order number `order`. Nothing happens while it is there.
async function holdNow(space, order, pi, signal) {
  const hold = await square.hold({ id: space }, pi, signal);
  if (!["succeeded", "canceled"].includes(hold.status)) return;
  return await heard({
    by: "Square",
    ...{ space, order, hold },
    action:
      hold.status === "succeeded"
        ? "Deposit kept at Square"
        : "Deposit hold ended",
  });
}
const refundNow = (space, order, refund, ask) =>
  heard({
    by: "Square",
    ...{ space, order, refund, ask },
    action:
      "Refund " +
      ({ succeeded: "went through", failed: "failed" }[refund.status] ||
        "started"),
  });

// ---- News
async function about(space, merchant, type, id) {
  const pi = `sq:${merchant}/${id}`,
    // Square waits for ten seconds.
    options = { limit: 4000 };
  if (/^refund\./.test(type)) {
    const { refund, ask, order } = await refundAt(
        { space, merchant },
        id,
        options,
      ),
      known = await one(
        pool,
        "select booking as id from payments where space=$1 and record->>'refund'=$2 order by booking limit 1",
        space,
        refund.id,
      ),
      // Its reason says which order it was asked for on. One that was made at Square itself is
      // not taken over, as with Stripe.
      asked =
        !known &&
        ask &&
        (await one(
          pool,
          "select booking as id from payments where space=$1 and booking=$2 and record->>'pi'=$3 limit 1",
          space,
          order,
          refund.payment_intent,
        )),
      on = known || asked;
    return on && (await refundNow(space, on.id, refund, ask));
  }
  // A hold keeps the mark of the page it was made on for good, so the order comes first.
  const held = await one(
    pool,
    "select id from orders where space=$1 and record->>'authorization'=$2",
    space,
    pi,
  );
  if (held) return await holdNow(space, held.id, pi);
  const p = await payment({ space, merchant }, id, options),
    row = await pageOf(p.reference_id);
  if (row?.space !== space || row.merchant !== merchant) return;
  const found = await landed(row, p);
  if (["taken", "wrong"].includes(found)) await bring(row);
}
// The answer to what Square sends to /square-hook/<store>. With 500 it sends that again, for a day.
// Where nothing can be learned the answer is 200: Square stops to send news to an address
// that says no for too long.
export async function squareHook(req) {
  const space = new URL(req.url).pathname.split("/").at(-1),
    raw = await letter(req);
  try {
    const r =
        /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(space) &&
        (await rowOf(pool, space)),
      hooks = r?.secret && opened(r)?.hooks;
    if (!hooks?.length) return Response.json({});
    if (
      !genuine(
        raw,
        req.headers.get("x-square-hmacsha256-signature"),
        hookUrl(space),
        hooks,
      )
    )
      return wrongSignature();
    const { type, data } = JSON.parse(raw),
      done =
        /^(payment|refund)\.(created|updated)$/.test(type) &&
        data?.id &&
        (await about(space, r.data.merchant, type, String(data.id)));
    // The store is busy, or the database does not answer.
    if (done && !done.ok && ![403, 409].includes(done.status))
      return Response.json({}, { status: 500 });
  } catch (e) {
    if (e.square ? !refused(e) : ![400, 403, 404, 409].includes(e.status)) {
      console.error(
        "News from Square is not written down yet",
        space,
        e.kind || e.code || e.message,
      );
      return Response.json({}, { status: 500 });
    }
    console.error("News from Square was not used", space, e.kind || e.message);
  }
  return Response.json({});
}

// ---- The worker
// A part of each round of the worker. `list` has the orders that cards.mjs has an open question
// about. Returns a sentence for whoever runs Relay, or "".
export async function squareRound(list, signal) {
  let fault;
  const all = async (rows, what, fn) => {
      for (const row of rows) {
        if (signal?.aborted) return;
        try {
          await fn(row);
        } catch (e) {
          // What is wrong with the key of one store is for its owners, and they hear of it.
          if (!e.square || !refused(e)) fault = e;
          console.error(what, row.space, e.kind || e.code || e.message);
        }
      }
    },
    // Another worker does not take the same.
    claimed = async (state) =>
      (
        await pool.query(
          `update square_pages set due=now()+interval '30 seconds' where id in
             (select id from square_pages where state=$1 and due<=now() order by due limit 20 for update skip locked) returning *`,
          [state],
        )
      ).rows;
  // The money of somebody who has paid comes first.
  await all(
    await claimed("taken"),
    "A payment at Square is not on its order yet",
    (row) => bring(row, signal),
  );
  await askAgain(list, signal).catch((e) => (fault = e));
  await all(
    (
      await pool.query(
        "select id,space from square_pages where state='asking' and due<=now() order by due limit 20",
      )
    ).rows,
    "How a try to pay ended is not known yet",
    async ({ id }) => {
      const e = await settleUnknown(id, signal);
      if (e) throw e;
    },
  );
  await all(await claimed("ended"), "A card page is not finished yet", (row) =>
    lookBack(row, signal),
  );
  await pool.query(
    "delete from square_pages where created<now()-interval '40 days' and state<>'taken'",
  );
  const { rowCount } = await pool.query(
    "select 1 from square_pages where asked>now()-interval '5 minutes' group by space having sum(tries)>100",
  );
  if (rowCount)
    return "Somebody may be trying out stolen cards at a store with Square.";
  if (fault) throw fault;
  return "";
}
// Whether nobody will soon know what became of a refund: its business is not connected any more,
// or the key has been refused for a day.
async function cutOff(space, e) {
  if (e.kind === "off") return true;
  const data = e.kind === "key" && (await rowOf(pool, space))?.data;
  return !!data?.fault && Date.now() - Date.parse(data.began) > 24 * HOUR;
}
// Lets go of a hold that the store released while Square let nobody in.
async function releaseNow(space, order, pi, signal) {
  let hold = await square.hold({ id: space }, pi, signal);
  if (hold.status === "requires_capture")
    ({ intent: hold } = await square.ask({ id: space }, null, {
      op: "release",
      pi,
    }));
  if (["succeeded", "canceled"].includes(hold.status))
    await holdGone({ space, order, hold });
}
// For keepSquare(), once an hour for each store and soon after a new key: refunds on their way,
// holds, refunds that were given up without a trace, and holds that are still to be let go. So
// nothing depends on Square's news.
export async function lookAtMoney(space, signal) {
  const w = await one(pool, `select ${brief} from spaces s where id=$1`, space);
  if (!w) return;
  const { today } = clock(w),
    { rows } = await pool.query(
      `select id,record->>'heldAt' as date,record->>'authorization' as hold,null as refund,null::int as amount,null::jsonb as undone
         from orders where space=$1 and record->>'authorization' like 'sq:%'
       union all select booking,f_date,null,record->>'refund',(-cents)::int,null
         from payments where space=$1 and record->>'pending'='true' and record->>'refund' like 'sq:%'
       union all select id,null,null,null,null,record->'undone'
         from orders where space=$1 and (record->'undone' @> '[{"op":"refund"}]' or record->'undone' @> '[{"about":"hold"}]')`,
      [space],
    ),
    looks = rows
      .flatMap((v) =>
        v.undone
          ? [
              ...givenUp(v, today).map((ask) => ({
                id: v.id,
                ask,
                date: new Date(ask.at).toISOString().slice(0, 10),
              })),
              ...toLook(v)
                .filter(({ about }) => about === "hold")
                .map(({ pi, date }) => ({ id: v.id, release: pi, date })),
            ]
          : v,
      )
      // Square's test side leaves some refunds on their way for good.
      .filter(
        ({ refund, date }) =>
          !isTest(refund) ||
          Date.parse(today) - Date.parse(date) <= 3 * 24 * HOUR,
      )
      .sort((a, b) => ((a.date || "") < (b.date || "") ? -1 : 1)),
    // With more than that, the next hour goes on where this one stops.
    from =
      looks.length > LOOKS
        ? (Math.floor(Date.now() / HOUR) * LOOKS) % looks.length
        : 0;
  let fault;
  for (const { id, hold, ask, release, refund, amount } of [
    ...looks.slice(from),
    ...looks.slice(0, from),
  ].slice(0, LOOKS)) {
    if (signal?.aborted) break;
    try {
      if (hold) await holdNow(space, id, hold, signal);
      else if (release) await releaseNow(space, id, release, signal);
      else if (ask) {
        const there = await square.found({ id: space }, ask, signal);
        if (there) await refundNow(space, id, there.refund, ask.id);
      } else {
        const { merchant, id: at } = parts(refund),
          now = await refundAt({ space, merchant }, at, { signal });
        if (now.refund.status !== "pending")
          await refundNow(space, id, now.refund);
      }
    } catch (e) {
      if (!e.square) throw e;
      if (!refused(e)) fault = e;
      else if (refund && !isTest(refund) && (await cutOff(space, e)))
        await refundLost({ space, order: id, refund, amount });
    }
  }
  if (fault) throw fault;
}
