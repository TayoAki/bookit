// Card payments at Square, with the methods that stripe.mjs explains. A customer pays on a page of
// Relay's own (card-page.mjs and app/pay/card), so the table square_pages and not Square says
// whether a page can still be paid:
//   open    nothing was sent, or every try to pay was clearly declined
//   asking  a try to pay has no answer. Somebody has to find out what became of it
//   taken   Square has the payment or the hold
//   noted   and the order has it too
//   ended   nobody can pay here any more. Without `sure` a try to pay left no trace: it is looked
//           for again for a day, as Square never says that its list is complete. With `payment`
//           Square took another amount than the page asked for
// Each change says from which state, so two requests never both do it.
//   tries   how many tries to pay there were, and part of the key each of them carried
//   asked   when the last one began
//   closes  when it counts as not done, if it has left no trace by then
//   due     when the page needs somebody next. Whoever sees to it moves that on first, so nobody
//           else does the same meanwhile
//
// Square never sees who books what: only the amount, the number of the booking and the id of the
// page, by which the payment is found again. Nothing of a card is ever kept.
import { setTimeout as sleep } from "node:timers/promises";
import { asksTooMuch, change, lateMoney, pageLost, refresh } from "./cards.mjs";
import { refused } from "./commercial.mjs";
import { need, one, pool } from "./db.mjs";
import { clock, longDay } from "./letters.mjs";
import { saveStore } from "./lists.mjs";
import { rowOf, standing, use } from "./square-account.mjs";
import { all, call, fault } from "./square.mjs";
import { isTest } from "../app/cards.js";
import { days } from "../app/lib.js";
import { looked, toLook } from "../app/refunds.js";

const TRIES = 10,
  MINUTE = 60000,
  // What Square answers about a key that it knows from another payment: this one was not done.
  REUSED = "IDEMPOTENCY_KEY_REUSED",
  marked = (merchant, id) => `sq:${merchant}/${id}`,
  cents = (v) => v?.amount || 0,
  // Square does not let Relay look, as Stripe says it with the same numbers.
  shut = (e) => [403, 404].includes(e.statusCode),
  quietly = (promise, what) =>
    promise.catch((e) => console.error(what, e.kind || e.code || e.message));
// Whose payment or refund it is, and what Square calls it.
export function parts(pi) {
  const [, merchant, id] = /^sq:([^/]+)\/(.+)$/.exec(pi) || [];
  if (!id) throw fault("gone");
  return { merchant, id };
}
// Asks about something of the business `merchant`, with the key of the store.
const ask = ({ space, merchant }, method, path, body, options = {}) =>
  use(space, (at) => call(at, method, path, body, options), {
    merchant,
    signal: options.signal,
  });
export const payment = async (of, id, options) =>
  (
    await ask(
      of,
      "GET",
      "/v2/payments/" + encodeURIComponent(id),
      null,
      options,
    )
  ).payment;

// ---- Card pages
// The row of a page, by its id with or without the mark, or nothing.
export async function pageOf(id) {
  const plain = String(id || "").replace(/^sq:/, "");
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(plain)
    ? await one(pool, "select * from square_pages where id=$1", plain)
    : undefined;
}
// One press of Pay takes the page for itself, for longer than it can last. `c` holds the store's
// lock. Gives the row, or nothing if this page cannot be paid now.
export const begin = (c, id) =>
  one(
    c,
    `update square_pages set state='asking',asked=now(),due=now()+interval '30 seconds',closes=null,tries=tries+1
       where id=$1 and state='open' and until>now() and tries<$2 returning *`,
    id,
    TRIES,
  );
// Nobody can pay on an open page any more, and the worker takes it off its order. `c` holds the
// store's lock.
export const endPage = (c, id) =>
  c.query(
    "update square_pages set state='ended',due=now() where id=$1 and state='open'",
    [id],
  );
// The payments with this page's id at Square, the oldest first, declined ones too. It is all of
// them or an error.
export async function byReference(row, signal) {
  const list = async (query) =>
      (
        await use(
          row.space,
          (at) =>
            all(
              at,
              "/v2/payments",
              {
                location_id: row.location,
                sort_order: "ASC",
                limit: 100,
                ...query,
              },
              "payments",
              { signal },
            ),
          { merchant: row.merchant, signal },
        )
      ).filter((p) => p.reference_id === row.id),
    // Until now, by Square's clock.
    since = { begin_time: new Date(row.created - MINUTE).toISOString() },
    // Only those of the very same amount: a busy shop has many.
    found = await list({ total: row.amount, ...since }),
    asked = row.asked?.getTime();
  if (row.state === "open" || !asked || found.some((p) => !over(p)))
    return found;
  // Somebody may have given a part of it back in Square already, and by its guide that makes the
  // amount smaller. So all that were made until the last try are looked through too.
  const end = asked + 5 * MINUTE,
    then = await list({
      ...since,
      ...(end < Date.now() && { end_time: new Date(end).toISOString() }),
    });
  return [...found, ...then.filter((p) => !found.some((v) => v.id === p.id))];
}
// Nothing came of it, and nothing will.
const over = (p) => ["FAILED", "CANCELED"].includes(p.status);
// What a payment is worth to a page: "taken" it is the page's, "wrong" it is of another amount,
// "later" Square has not decided yet, "" nothing came of it. This is the one door for a payment,
// whoever hears of it: the press, Square's list or its news.
export async function landed(row, p, signal) {
  // Square's first news of every payment says APPROVED, and it takes some of those back.
  if (p.status === "PENDING" || (p.status === "APPROVED" && !row.hold))
    return "later";
  if (!["APPROVED", "COMPLETED"].includes(p.status)) return "";
  const { amount, currency } = p.amount_money || {},
    fits =
      currency === row.currency &&
      // What went back since can have made it smaller, and so can keeping a part of a hold.
      (amount === row.amount ||
        amount + cents(p.refunded_money) === row.amount ||
        (row.hold && cents(p.approved_money) === row.amount)),
    now = await one(
      pool,
      `update square_pages set state=$3,payment=$2,answer=$4,due=now()+interval '30 seconds'
         where id=$1 and payment is null and state in ('open','asking','ended') returning state`,
      row.id,
      p.id,
      fits ? "taken" : "ended",
      {
        status: p.status,
        amount: fits ? row.amount : amount,
        currency,
        at: Date.parse(p.created_at),
        ...(row.hold && { hold: intentOf(row.merchant, p) }),
      },
    );
  if (now) return now.state === "taken" ? "taken" : "wrong";
  const was = await pageOf(row.id);
  if (was && was.payment !== p.id)
    // Somebody was charged a second time for the same page.
    if (!row.hold)
      await lateMoney({
        space: row.space,
        order: row.booking,
        page: "sq:" + row.id,
        pi: marked(row.merchant, p.id),
        // As above: whether Square counts off what went back since is not certain.
        amount: fits ? row.amount : amount,
        second: true,
      });
    else if (p.status === "APPROVED") await release(row, p.id, signal);
  return was?.state === "ended" ? "wrong" : "taken";
}
// Gives a hold back that no order asks for.
const release = (row, id, signal) =>
  ask(
    row,
    "POST",
    `/v2/payments/${encodeURIComponent(id)}/cancel`,
    {},
    { signal },
  ).catch((e) => {
    // It is gone already, or ends by itself within a week.
    if (!refused(e)) throw e;
    console.error("A hold was not released", row.space, e.kind, e.code);
  });
// Looks for the payment of a page in Square's list. Returns the most that landed() says.
async function search(row, signal) {
  const found = [];
  for (const p of await byReference(row, signal))
    found.push(await landed(row, p, signal));
  return ["taken", "wrong", "later"].find((v) => found.includes(v)) || "";
}
// Looks how an open page stands: after a restored backup Relay does not know that somebody has
// paid on it. With `close` nobody can pay there any more after that. Returns the row as it is then.
async function openNow(row, close, signal) {
  let found = "",
    sure = true;
  try {
    found = await search(row, signal);
  } catch (e) {
    if (!e.square || !refused(e)) throw e;
    // Square lets nobody look now, and the order cannot wait for that: as far as Relay knows,
    // every try was clearly declined. It is looked for again when a key works.
    sure = false;
  }
  if (found === "later")
    // There is a payment that Square has not decided about, so nobody pays once more.
    await pool.query(
      "update square_pages set state='asking',asked=now(),due=now()+interval '30 seconds' where id=$1 and state='open'",
      [row.id],
    );
  else if (!found && close)
    await pool.query(
      `update square_pages set state='ended',sure=$2,closes=case when not $2 then now() end,
         due=case when not $2 then now()+interval '30 seconds' end where id=$1 and state='open'`,
      [row.id, sure],
    );
  return await pageOf(row.id);
}
// Square finishes a payment "when possible", and one that it leaves would only end after a week,
// while its order waits. So Relay finishes it: that is what somebody pressed Pay for. On a page
// that has ended nobody waits for it, and it is let go. So it is where the order has not got that
// page any more, or was paid in another way meanwhile: nobody is charged twice.
async function finish(row, signal) {
  if (row.hold) return;
  const { data } = await one(
      pool,
      "select * from spaces where id=$1",
      row.space,
    ),
    o = data.orders.find((v) => v.id === row.booking);
  let wanted =
    row.state === "asking" &&
    o?.checkout?.id === "sq:" + row.id &&
    !asksTooMuch(o);
  for (const { id, status } of await byReference(row, signal)) {
    if (status !== "APPROVED") continue;
    if (wanted)
      try {
        await ask(
          row,
          "POST",
          `/v2/payments/${encodeURIComponent(id)}/complete`,
          {},
          { signal },
        );
        wanted = false;
        continue;
      } catch (e) {
        if (!refused(e) || shut(e)) throw e;
      }
    await release(row, id, signal);
  }
}

// Puts what became of a page on its order. If that does not work now, the worker comes back.
export async function bring({ id }, signal) {
  const row = await pageOf(id);
  if (!["taken", "ended"].includes(row?.state)) return;
  const { space, booking, merchant, amount, hold, answer } = row,
    page = "sq:" + id,
    w = await one(pool, "select * from spaces where id=$1", space),
    o = w.data.orders.find((v) => v.id === booking),
    lost = () =>
      pageLost({
        ...{ space, order: booking, page, amount, hold, why: "sum" },
        took: answer.amount,
        test: merchant.startsWith("test-"),
      });
  // Nobody at the store has to look for it any more.
  const known = async () => {
    if (o && toLook(o).some((v) => v.pi === page))
      await change(space, booking, async (c, w, o) => {
        if (!o || !looked(o, clock(w).today, page)) return;
        w.data.rev++;
        await saveStore(c, w);
      });
  };
  if (row.state === "ended" && row.payment) await lost();
  else if (o?.checkout?.id === page)
    await refresh(...[w, o, "Checked Square payment", "Relay", signal]).catch(
      async (e) => {
        // The store takes another currency since.
        if (e.status !== 409) throw e;
        await lost();
      },
    );
  else if (row.state === "ended") await known();
  else {
    const pi = marked(merchant, row.payment),
      there = w.data.orders.some(
        (o) => o.authorization === pi || o.payments?.some((p) => p.pi === pi),
      );
    if (!there && !hold)
      await lateMoney({ space, order: booking, page, pi, amount });
    else if (!there) {
      await release(row, row.payment, signal);
      await known();
    }
  }
  await pool.query(
    "update square_pages set state=$3,due=$4 where id=$1 and state=$2",
    [
      id,
      row.state,
      row.state === "taken" ? "noted" : "ended",
      // 15 minutes, an hour and a day after it counted as not done.
      row.closes && !row.sure && !row.payment
        ? [15, 60, 1440]
            .map((n) => new Date(row.closes.getTime() + n * MINUTE))
            .find((at) => at > new Date()) || null
        : null,
    ],
  );
}

// ---- A try to pay
// The kinds of a no that the store and not the card is the reason of. A new page may go
// through once that is mended, so this one ends.
export const storesFault = (e) =>
  ["account", "key", "out", "gone", "off"].includes(e.kind);
// Pays with the card that `token` stands for, on a page that begin() gave. All of it ends with
// `signal`, and nothing is sent later. Returns how the page stands then, {state, error}: "done",
// "open" or "ended" after a clear no, or "asking" when nobody knows.
export async function attempt(row, token, signal) {
  const { id, space, tries, hold } = row,
    began = Date.now(),
    // Nothing was charged.
    no = async (error) => {
      const over =
        storesFault(error) || tries >= TRIES || row.until <= new Date();
      const now =
        (await one(
          pool,
          `update square_pages set state=$3,closes=null,due=case when $3='ended' then now()+interval '30 seconds' end
             where id=$1 and state='asking' and tries=$2 returning *`,
          id,
          tries,
          over ? "ended" : "open",
        )) || (await pageOf(id));
      if (over) await quietly(bring(row), "A card page is still on its order");
      if (storesFault(error)) {
        console.error(
          "Square takes no payment",
          space,
          error.kind,
          error.code || "",
        );
        // Not waited for: the customer reads the same either way.
        quietly(standing(space), "How a store stands at Square is not known");
      }
      return { state: now ? stands(now) : "ended", error };
    },
    know = async (found) => {
      if (["taken", "wrong"].includes(found))
        await quietly(bring(row), "A payment waits for its order");
      return {
        state: { taken: "done", wrong: "ended" }[found] || "asking",
      };
    };
  // After a restored backup Relay may not know that somebody has paid here, or what the keys of
  // later tries were. On a page that is minutes old Square is asked first.
  if (began - row.created > 5 * MINUTE)
    try {
      const found = await search(row, signal);
      if (found) return await know(found);
    } catch (e) {
      if (!e.square) throw e;
      // Any clear no here is about the store: the card was not even sent.
      return await no(
        refused(e) && !storesFault(e) ? fault("account", { code: e.code }) : e,
      );
    }
  // Too little time is left to hear the answer.
  if (signal.aborted || Date.now() - began > 14000)
    return await no(fault("quiet"));
  // The same letters each time, with the same key: then Square does it once.
  const body = {
      idempotency_key: id + "-" + tries,
      source_id: token,
      location_id: row.location,
      amount_money: { amount: row.amount, currency: row.currency },
      autocomplete: !hold,
      ...(hold && { delay_action: "CANCEL" }),
      reference_id: id,
      note: row.name + " · Relay",
      customer_details: { customer_initiated: true, seller_keyed_in: false },
    },
    send = async () =>
      (
        await ask(row, "POST", "/v2/payments", body, {
          signal,
          limit: 14000,
        })
      ).payment;
  let p, error;
  try {
    p = await send();
  } catch (e) {
    if (!e.square) throw e;
    error = e;
  }
  if (error && !refused(error) && error.code !== REUSED) {
    await sleep(500);
    if (!signal.aborted)
      try {
        p = await send();
        error = null;
      } catch (e) {
        if (!e.square) throw e;
        // That the key or the card's token is of no use any more says nothing about what became
        // of the first sending.
        if (refused(e) && !shut(e) && e.code !== "CARD_TOKEN_USED") error = e;
      }
  }
  if (error && refused(error)) return await no(error);
  if (error?.code === REUSED)
    await pool.query(
      "update square_pages set closes=now()+interval '1 minute',due=now()+interval '1 minute' where id=$1 and state='asking' and tries=$2",
      [id, tries],
    );
  if (error) return { state: "asking" };
  try {
    return await know(await landed(row, p));
  } catch (e) {
    // Square has it. The worker finds that out by itself.
    console.error("A payment is not written down yet", space, e.code || e.name);
    return { state: "asking" };
  }
}
// How a page stands, for whoever pays on it.
export const stands = ({ state }) =>
  ["taken", "noted"].includes(state) ? "done" : state;
// Finds out what became of a try to pay that had no answer, one step at a time: Square's list, a
// cancel for whatever may still be on its way, and a minute later the list once more. Returns
// Square's error, if there was one. Whoever comes while somebody else is at it gets nothing.
export async function settleUnknown(id, signal) {
  const row = await one(
    pool,
    "update square_pages set due=now()+interval '30 seconds' where id=$1 and state='asking' and due<=now() returning *",
    id,
  );
  if (!row) return;
  const later = (seconds, closes) =>
    pool.query(
      `update square_pages set due=now()+$3*interval '1 second',closes=case when $4 then now()+$3*interval '1 second' else closes end
         where id=$1 and state='asking' and tries=$2`,
      [id, row.tries, seconds, !!closes],
    );
  try {
    let found = await search(row, signal);
    if (found === "later" && Date.now() - row.asked > 5 * MINUTE) {
      await finish(row, signal);
      found = await search(row, signal);
    }
    if (found === "later") return void (await later(60));
    if (!found && !row.closes) {
      // The list comes before this, as Square does not say what it does to a payment that went
      // through. It does not say either why it refuses, so then the list gets more time.
      let wait = 60;
      await ask(
        row,
        "POST",
        "/v2/payments/cancel",
        { idempotency_key: id + "-" + row.tries },
        { signal },
      ).catch((e) => {
        if (!refused(e) || e.statusCode === 403) throw e;
        wait = 900;
      });
      return void (await later(wait, true));
    }
    const left = row.closes - Date.now();
    if (!found && left > 0) return void (await later(Math.ceil(left / 1000)));
    if (!found)
      await pool.query(
        "update square_pages set state='ended',sure=false,due=now()+interval '30 seconds' where id=$1 and state='asking' and tries=$2",
        [id, row.tries],
      );
  } catch (e) {
    if (!e.square) throw e;
    // Without access nobody will know soon, and the order cannot wait for it.
    const lost = refused(e) && Date.now() - row.asked > 60 * MINUTE;
    if (lost)
      await pageLost({
        ...{ space: row.space, order: row.booking, page: "sq:" + id },
        ...{ amount: row.amount, hold: row.hold, why: "access" },
        test: row.merchant.startsWith("test-"),
      });
    await later(lost ? 86400 : 60);
    return e;
  }
  await bring(row, signal);
}
// Sees to a page that has ended: it comes off its order, and a try to pay that left no trace is
// looked for once more.
export async function lookBack(row, signal) {
  let error;
  if (!row.sure && !row.payment)
    try {
      if ((await search(row, signal)) === "later") await finish(row, signal);
    } catch (e) {
      if (!e.square) throw e;
      error = e;
    }
  await bring(row, signal);
  if (error)
    await pool.query(
      "update square_pages set due=now()+$2*interval '1 minute' where id=$1 and state='ended'",
      [row.id, refused(error) ? 60 : 1],
    );
}
// The pages of a store of which nobody knows yet whether the order has the money. One that was
// taken off its order without an answer waits for nobody.
export const unended = async (c, space) =>
  (
    await c.query(
      `select p.* from square_pages p where space=$1 and (state='taken' or state='asking' and (asked>now()-interval '1 minute' or exists(
         select from orders o where o.space=p.space and o.id=p.booking and o.record->'checkout'->>'id'='sq:'||p.id)))`,
      [space],
    )
  ).rows;
// Nobody can pay on any page of this store any more; the worker takes them off their orders. What
// became of a try with test money matters to nobody. For the others nobody has asked Square, so they
// are looked for when a key of that business is there again.
export const endAll = (c, space) =>
  c.query(
    `update square_pages set state='ended',due=now(),sure=merchant like 'test-%',closes=now()
       where space=$1 and (state='open' or state='asking' and merchant like 'test-%')`,
    [space],
  );
// A last look before a key goes: for payments on the pages of the last day that ended without
// certainty, and on the open ones, as a restored backup may not know of them (openNow).
export async function lookAgain(space, signal) {
  const { rows } = await pool.query(
    `select * from square_pages where space=$1 and payment is null
       and (state='open' or state='ended' and not sure and closes>now()-interval '1 day')`,
    [space],
  );
  for (const row of rows)
    await quietly(
      search(row, signal).then((found) => found && bring(row, signal)),
      "A card page was not looked for again",
    );
}

// ---- Refunds and holds
// A hold as Square has it, in Stripe's words.
function intentOf(merchant, p) {
  const { status } = p,
    amount = cents(p.amount_money),
    back = cents(p.refunded_money),
    taken = status === "COMPLETED";
  return {
    id: marked(merchant, p.id),
    status:
      {
        APPROVED: "requires_capture",
        COMPLETED: "succeeded",
        CANCELED: "canceled",
        FAILED: "canceled",
      }[status] || String(status).toLowerCase(),
    created: Math.floor(Date.parse(p.created_at) / 1000),
    // What went back since can have made it smaller.
    amount_received: !taken
      ? 0
      : amount + back === cents(p.approved_money)
        ? amount + back
        : amount,
    ...(status === "APPROVED" && {
      held: amount,
      partial: !!p.capabilities?.includes("EDIT_AMOUNT_DOWN"),
    }),
  };
}
const settled = ({ status }) => ["succeeded", "canceled"].includes(status);
// Square keeps the 32 letters of a refund's reason for good, and lists have them too.
const REASON = /^Relay booking #(\d{1,9}) \(ref ([0-9a-f]{32})\)$/,
  refundOf = (merchant, r) => ({
    id: marked(merchant, r.id),
    // A word that is new to Relay is no end either.
    status:
      { COMPLETED: "succeeded", REJECTED: "failed", FAILED: "failed" }[
        r.status
      ] || "pending",
    amount: cents(r.amount_money),
    payment_intent: marked(merchant, r.payment_id),
  });
// A refund with that id: {refund, order, ask}, the last two only if Relay asked for it.
export async function refundAt(of, id, options) {
  const { refund: r } = await ask(
      of,
      "GET",
      "/v2/refunds/" + encodeURIComponent(id),
      null,
      options,
    ),
    [, order, ref] = REASON.exec(r.reason || "") || [];
  return { refund: refundOf(of.merchant, r), order, ask: ref };
}
// Calls `fn({space, merchant}, id)` about a payment or hold. When the connection is in the way, the
// error says what the owner can do.
async function about(w, pi, fn, refund) {
  const { merchant, id } = parts(pi);
  try {
    return await fn({ space: w.id, merchant }, id);
  } catch (e) {
    if (e.kind === "key")
      e.say = `Square no longer accepts the key. Paste a new one under Connections, then ${refund ? "refund" : "try"} again.`;
    if (e.kind === "off" && isTest(pi))
      e.say = refund
        ? "This was a test payment and no real money moved. Record it with “Refund”."
        : "This was a test hold and no real money is held. Release it.";
    else if (e.kind === "off") {
      const { data } = (await rowOf(pool, w.id)) || {},
        { business } =
          [data, ...(data?.former || [])].find(
            (v) => v?.merchant === merchant,
          ) || {},
        there = business
          ? business + " at Square"
          : "another business at Square";
      e.say = refund
        ? `This was paid with ${there}, which is not connected. Paste a key of it under Connections to refund it here, or give the money back another way and record that with “Refund”.`
        : `This is held with ${there}, which is not connected. Paste a key of it under Connections, or look in its Square dashboard.`;
    }
    throw e;
  }
}
async function giveBack(w, o, { id: ref, pi, amount }) {
  const paid = o.payments?.find((p) => p.pi === pi && p.amount > 0),
    today = clock(w).today;
  if (paid?.date && days(paid.date, today) > 365)
    throw fault("refused", {
      // This says nothing about an earlier try that had no answer.
      unsent: true,
      say: `Square gives money back to a card for one year. This payment is from ${longDay(paid.date)}. Give it back another way and record that with “Refund”.`,
    });
  return await about(
    w,
    pi,
    async (of, id) => {
      try {
        const { refund } = await ask(of, "POST", "/v2/refunds", {
          // Square takes no longer keys than 45 letters.
          idempotency_key: ref.slice(0, 32),
          payment_id: id,
          amount_money: {
            amount,
            currency: w.data.settings.currency || "USD",
          },
          reason: `Relay booking #${o.id} (ref ${ref.slice(0, 32)})`,
        });
        return { refund: refundOf(of.merchant, refund) };
      } catch (e) {
        // The earlier one can be this very refund, when it had no answer.
        if (e.later)
          Object.assign(e, {
            unsent: true,
            say: "Square is still working on an earlier refund of this payment. Try again when that has gone through.",
          });
        throw e;
      }
    },
    true,
  );
}
// Keeps `amount` of a hold, or lets it go without. How the hold stands is read first and after
// every answer that settles nothing, so asked once more this goes on where it stopped, and it
// never takes anything twice.
const holdDone = (w, pi, ref, amount) =>
  about(w, pi, async (of, id) => {
    const path = "/v2/payments/" + encodeURIComponent(id),
      act = (method, path, body) =>
        ask(of, method, path, body).then((v) => v.payment);
    let p;
    if (amount) {
      p = await payment(of, id);
      if (settled(intentOf(of.merchant, p)))
        return { intent: intentOf(of.merchant, p) };
      const { currency } = p.amount_money;
      if (cents(p.amount_money) > amount)
        p = await act("PUT", path, {
          idempotency_key: ref.slice(0, 32) + "-a",
          payment: {
            amount_money: { amount, currency },
            version_token: p.version_token,
          },
        }).catch(async (e) => {
          if (!refused(e) || shut(e)) throw e;
          // Its card does not allow this, or somebody kept it or let it go in Square a moment ago.
          const now = await payment(of, id).catch(() => {
            throw e;
          });
          if (settled(intentOf(of.merchant, now))) return now;
          if (!intentOf(of.merchant, now).partial)
            e.say =
              "Square cannot keep part of this hold. Keep all of it, and refund the rest from the order.";
          throw e;
        });
      if (settled(intentOf(of.merchant, p)))
        return { intent: intentOf(of.merchant, p) };
    }
    try {
      p = await (amount
        ? act("POST", path + "/complete", { version_token: p.version_token })
        : act("POST", path + "/cancel", {}));
    } catch (e) {
      // The key was refused, so nothing was done.
      if (e.unsent) throw e;
      p = await payment(of, id).catch(() => {
        throw fault("quiet");
      });
      if (!settled(intentOf(of.merchant, p))) throw e;
    }
    const intent = intentOf(of.merchant, p);
    if (!settled(intent)) throw fault("quiet");
    return { intent };
  });

// The row of a page as it is now: while nobody knows how a try to pay there ended, whoever asks for
// it looks at Square, once it is time to look again.
export async function pageNow(row) {
  if (row.state !== "asking" || row.due > new Date()) return row;
  await settleUnknown(row.id, AbortSignal.timeout(15000)).catch((e) =>
    console.error("A card page is not known yet", e.code || e.message),
  );
  return (await pageOf(row.id)) || row;
}
export const square = {
  name: "Square",
  // Its lists can be some minutes behind.
  patience: 15 * MINUTE,
  ready() {},
  async page(w, o, { name, amount, hold, ends, key, page, base }) {
    const r = await rowOf(pool, w.id),
      currency = w.data.settings.currency || "USD",
      fits = r?.data.currency === currency;
    if (!r?.secret || r.state !== "on" || !fits) {
      if (r?.secret)
        quietly(standing(w.id), "How a store stands at Square is not known");
      throw fault("off", {
        say: "Your store takes no cards right now. Look at Connections.",
      });
    }
    const { id } = await one(
      pool,
      `insert into square_pages(space,booking,key,merchant,location,amount,currency,hold,name,back,until)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,to_timestamp($11))
         on conflict(key) do update set key=excluded.key returning id`,
      w.id,
      o.id,
      key,
      r.data.merchant,
      r.data.location,
      amount,
      currency,
      !!hold,
      name,
      // The tab it was opened in can have another booking of theirs open.
      `${base}${page}?store=${w.slug}&booking=${o.id}`,
      ends,
    );
    return {
      id: "sq:" + id,
      url: base + "/pay/card#" + id,
      expires_at: ends,
    };
  },
  async look(w, id, hold, signal) {
    let row = await pageOf(id);
    // Somebody asks how it stands, and it is time to find out how the last try to pay ended.
    if (row?.state === "asking" && row.due <= new Date()) {
      await settleUnknown(row.id, signal || AbortSignal.timeout(15000));
      row = await pageOf(id);
    }
    // Nobody can pay any more once its time is over.
    if (row?.state === "open")
      row = await openNow(row, row.until <= new Date(), signal);
    if (["open", "asking"].includes(row?.state))
      return { state: "open", session: { id } };
    // A page that Relay does not have any more cannot be paid either.
    if (!row || row.state === "ended")
      return { state: "expired", session: { id } };
    const { answer, merchant, payment: paid } = row;
    let intent = answer.hold;
    // It may have lapsed since, or been kept in Square.
    if (row.hold && Date.now() - answer.at > MINUTE)
      try {
        intent = intentOf(merchant, await payment(row, paid, { signal }));
      } catch (e) {
        if (!e.square || !shut(e)) throw e;
      }
    return {
      state: "complete",
      session: {
        id,
        currency: answer.currency.toLowerCase(),
        amount_total: answer.amount,
        payment_status: "paid",
        payment_intent: marked(merchant, paid),
      },
      intent: row.hold && intent,
    };
  },
  async end(w, id) {
    let row = await pageOf(id);
    if (row?.state === "open") row = await openNow(row, true);
    // Somebody can have pressed Pay meanwhile.
    const error = row && (await settleUnknown(row.id));
    row = await pageOf(id);
    if (["taken", "noted"].includes(row?.state)) throw fault("refused");
    if (row?.state !== "asking") return;
    // Without access nobody can find out, and then the store may take it off the order. Whoever
    // asked a moment ago may have heard so already, and that does not count here.
    const why = error || (await byReference(row).catch((e) => e));
    if (why.square && shut(why)) {
      if (!row.merchant.startsWith("test-")) throw why;
      // No real money moved, so nobody has to look for it later.
      await pool.query(
        "update square_pages set state='ended' where id=$1 and state='asking'",
        [row.id],
      );
      return;
    }
    need(
      false,
      "It is not known yet whether this card page was paid. Try again in a few minutes.",
      503,
    );
  },
  // Not one of another location or business than the store uses now.
  async usable(w, id) {
    const row = await pageOf(id),
      { data } = (await rowOf(pool, w.id)) || {};
    return (
      row?.state !== "open" ||
      (row.merchant === data?.merchant && row.location === data.location)
    );
  },
  async trying(id) {
    const row = await pageOf(id),
      // Taken, and the order does not say so yet.
      open = ({ state }) => ["asking", "taken"].includes(state);
    return (
      !!row && open(row) && (open(await pageNow(row)) ? "unknown" : "known")
    );
  },
  // Whether nothing came of a page of this order, as far as Relay could find out.
  async nothing(w, o, id) {
    const row = await pageOf(id);
    return (
      row?.space === w.id &&
      row.booking === o.id &&
      row.state === "ended" &&
      !row.payment
    );
  },
  hold: (w, pi, signal) =>
    about(w, pi, async (of, id) =>
      intentOf(of.merchant, await payment(of, id, { signal })),
    ),
  ask: async (w, o, asked) =>
    asked.op === "refund"
      ? await giveBack(w, o, asked)
      : await holdDone(
          w,
          asked.pi,
          asked.id,
          asked.op === "capture" && asked.amount,
        ),
  found: (w, { op, id: ref, pi, at }, signal) =>
    about(
      w,
      pi,
      async (of, id) => {
        const p = await payment(of, id, { signal });
        if (op !== "refund") {
          const intent = intentOf(of.merchant, p);
          return settled(intent) && { intent };
        }
        const mine = (v) => v.ask === ref.slice(0, 32);
        // The payment knows its refunds at once, the list only after a while.
        for (const id of (p.refund_ids || []).toReversed()) {
          const v = await refundAt(of, id, { signal });
          if (mine(v)) return { refund: v.refund };
        }
        const list = await use(
            w.id,
            (key) =>
              all(
                key,
                "/v2/refunds",
                {
                  location_id: p.location_id,
                  // It can have been asked for more than once, and `at` is the last time.
                  begin_time: new Date(at - 1440 * MINUTE).toISOString(),
                  limit: 100,
                },
                "refunds",
                { signal },
              ),
            { merchant: of.merchant, signal },
          ),
          r = list.find((r) => mine({ ask: REASON.exec(r.reason || "")?.[2] }));
        return r && { refund: refundOf(of.merchant, r) };
      },
      op === "refund",
    ),
};
