// A store's connection to Square: the row of `connections` with the kind "cards". The owner
// pasted one key (square-card.mjs), and this is the only file that knows where a key comes from.
//   state   off, on, problem, or waiting: Square does not let the business take cards yet, or
//           something is wrong with a connection that nobody needs at the moment
//   secret  {key, hooks}, sealed. `hooks` are the keys that Square signs its news with, the newest
//           first. A key that stops working stays here: a new one goes on where it was.
//   data    merchant (its id there, with "test-" before it for a test key), test, app, business,
//           location, place (the name of the location), currency, country, last4 (of the key), who,
//           since, places, former: [{merchant, business, until}], hookId, hookTried, fault, began
//           (when that fault began). Nothing secret: the role of the store pages may read it.
//   due, tries   when the worker looks next, and how often in a row Square did not answer it
import { setTimeout as sleep } from "node:timers/promises";
import { put, trouble } from "./connections.mjs";
import { audit, brief, one, pool, tx } from "./db.mjs";
import { notifyOwners } from "./jobs.mjs";
import { canSeal, reveal, seal } from "./secrets.mjs";
import {
  fault as refusal,
  locations,
  mainLocation,
  subscribe,
  unsubscribe,
} from "./square.mjs";
import { unended } from "./square-pay.mjs";
import {
  cardsChosen,
  cardsNow,
  cardsOf,
  isTest,
  setCards,
} from "../app/cards.js";
import { date, HOLD_DAYS } from "../app/lib.js";
import { words } from "../app/words.js";

const KIND = "cards",
  DAY = 86400000;
export const rowOf = (c, space) =>
  one(c, "select * from connections where space=$1 and kind='cards'", space);
export const sealed = (space, key, hooks) =>
  seal("square:" + space, JSON.stringify({ key, hooks: hooks.slice(0, 3) }));
// {key, test, hooks} of a row, or nothing if this Relay cannot open the seal.
export function opened(r) {
  try {
    return {
      ...JSON.parse(reveal("square:" + r.space, r.secret)),
      test: !!r.data.test,
    };
  } catch {}
}
export const storeOf = (space) =>
  one(pool, `select ${brief} from spaces s where id=$1`, space);
// The store and its connection, locked. Without a connection nothing happens.
const locked = (space, fn) =>
  tx(async (c) => {
    const w = await one(
        c,
        `select ${brief} from spaces s where id=$1 for update of s`,
        space,
      ),
      r = w && (await rowOf(c, space));
    return r?.secret ? fn(c, w, r) : undefined;
  });
export const savePrefs = (c, w) =>
  c.query("update spaces set prefs=$1 where id=$2 and prefs<>$1", [
    w.prefs,
    w.id,
  ]);

// ---- The key at work
// Calls `fn({key, test}, data)` with the store's key. Refuses, without a call, when the store is
// not connected, or to another business there than `merchant` ("off"), or when the key is known
// not to work ("key"). One refusal at Square turns nothing off: the worker looks into it.
export async function use(space, fn, { merchant } = {}) {
  const r = await rowOf(pool, space);
  if (!r?.secret || (merchant && merchant !== r.data.merchant))
    throw refusal("off");
  const soon = () =>
      pool
        .query(
          "update connections set due=now() where space=$1 and kind='cards' and secret=$2",
          [space, r.secret],
        )
        .catch(() => {}),
    at = !["key", "sealed"].includes(r.data.fault) && opened(r);
  if (!at) {
    if (!r.data.fault) await soon();
    throw refusal("key");
  }
  try {
    return await fn({ key: at.key, test: at.test }, r.data);
  } catch (e) {
    if (["key", "out"].includes(e.kind)) await soon();
    throw e;
  }
}

// ---- Its locations
export const currencyOf = (w) => w.data.settings.currency || "USD";
export const usable = (v, currency) =>
  !!v?.active && v.cards && v.currency === currency;
// Which location gets the money: the one of now, else Square's main one, else the first. One that
// cannot take cards yet is better than none, as Square may allow it later.
export async function pick(at, list, currency, now, signal) {
  const open = list.filter((v) => v.active && v.currency === currency),
    good = open.filter((v) => v.cards),
    from = good.length ? good : open,
    has = (id) => from.find((v) => v.id === id);
  if (from.length < 2 || has(now)) return has(now) || from[0];
  const main = await mainLocation(at, signal).catch(() => {});
  return has(main?.id) || from[0];
}
// What the row keeps of them.
export const placed = (v, list) => ({
  ...(v && {
    location: v.id,
    place: v.name || v.business || "",
    business: v.business || v.name || "",
    currency: v.currency,
    country: v.country,
  }),
  places: list
    .slice(0, 100)
    .map(({ id, name, place, currency, active, cards }) => ({
      ...{ id, name, place, currency, active, cards },
    })),
});

// ---- How the store stands there
// A sentence for each fault: on the card and in the one email about it. `v` is the row's data.
const sentences = {
  key: () => "Square no longer accepts the key. Paste a new one.",
  sealed: () => "Relay can no longer read your Square key. Paste it again.",
  closed: (v, w, other) =>
    `The location ${v.place} is closed at Square, so ${words(w.data.settings).people} cannot pay by card. ` +
    (other
      ? "Choose another one."
      : "Open it again at Square, or paste a key of another Square account."),
  cards: (v) =>
    `Square does not let ${v.business} take cards right now. Look at Square what it needs from you.`,
  currency: (v, w, other) =>
    `Your store takes ${currencyOf(w)} now, and this location takes ${v.currency}. ` +
    (other
      ? "Choose another location."
      : `Paste a key of a Square account that takes ${currencyOf(w)}.`),
};
export const problemOf = (fault, v, w) =>
  sentences[fault](
    v,
    w,
    v.places?.some((p) => p.id !== v.location && usable(p, currencyOf(w))),
  );
// Writes down what is the matter with the connection, or that nothing is, and turns the store's
// cards at Square off or on. Nothing is ever deleted. The owners get one email, if customers cannot
// pay because of it or money is still open there, and one when Square lets them take cards at last,
// if nobody is looking (`alone`). `change` is new data of the row.
export async function learn(c, w, r, change, fault, alone) {
  const { data } = r,
    before = cardsNow(w.prefs),
    needed =
      !!fault &&
      (cardsChosen(w.prefs) === "square" ||
        (await settling(c, w.id)).length > 0),
    // Square has not let them take cards since they connected: they know, and wait for it.
    first = fault === "cards" && r.state === "waiting";
  setCards(w.prefs, { square: !fault });
  await savePrefs(c, w);
  if (cardsNow(w.prefs) !== before)
    await audit(
      c,
      w.id,
      "Square",
      "Card payments with Square " + (fault ? "stopped" : "are on"),
    );
  await put(c, w.id, KIND, {
    ...(!fault
      ? { state: "on", problem: null }
      : first || !needed
        ? { state: "waiting", problem: null }
        : {}),
    checked: new Date(),
    tries: 0,
    data: {
      ...change,
      fault: fault || null,
      began: !fault
        ? null
        : fault === data.fault && data.began
          ? data.began
          : new Date().toISOString(),
    },
  });
  if (needed && !first)
    await trouble(c, w, KIND, problemOf(fault, { ...data, ...change }, w));
  if (alone && !fault && early(r))
    await allowed(c, w, change.business || data.business);
  return await rowOf(c, w.id);
}
// Whether Square does not let them take cards yet, and nobody misses it so far.
export const early = (r) => r.data.fault === "cards" && r.state === "waiting";
// The card says that Relay writes to them then, and nobody looks at the card all day.
async function allowed(c, w, business) {
  const on = cardsNow(w.prefs) === "square",
    { people } = words(w.data.settings);
  await notifyOwners(
    c,
    w,
    on ? "Card payments are on" : "Square is ready",
    `Square lets ${business} take cards now` +
      (on
        ? `, so ${people} can pay by card.`
        : `. Press “${cardsChosen(w.prefs) === "stripe" ? "Use Square instead" : "Take cards with Square"}” on the card “Card payments” when you want to change over.`) +
      `\n\nOpen Connections in Relay: ${process.env.RELAY_ORIGIN}/#Connections`,
  );
}
// A fault is only one for "Needs attention" while somebody needs the connection. For an owner who
// just chose another way.
export async function rest(c, w, r) {
  if (
    r?.state === "problem" &&
    cardsChosen(w.prefs) !== "square" &&
    !(await settling(c, w.id)).length
  )
    await put(c, w.id, KIND, { state: "waiting", problem: null });
}
// Looks how the store stands at Square, and turns its cards off or on again. Returns the row as it
// is then. If Square does not answer, nothing changes and its error goes on. `alone`: the worker
// looks, and not somebody who sees what came of it.
export async function standing(space, signal, alone) {
  const r = await rowOf(pool, space);
  if (!r?.secret) return;
  const at = opened(r);
  let list,
    fault = at ? "" : "sealed";
  if (at)
    try {
      list = await locations(at, signal).catch(async (e) => {
        // Not on the word of a single answer.
        if (!["key", "out"].includes(e.kind)) throw e;
        await sleep(3000, null, { signal });
        return locations(at, signal);
      });
    } catch (e) {
      if (!["key", "out"].includes(e.kind)) throw e;
      fault = "key";
    }
  let v = list?.find((v) => v.id === r.data.location);
  // While it waits to be allowed to take cards, any location that may is right.
  if (list && r.state === "waiting") {
    const currency = currencyOf(await storeOf(space));
    if (!usable(v, currency))
      v = (await pick(at, list, currency, r.data.location, signal)) || v;
  }
  return locked(space, async (c, w, now) => {
    // The owner pasted another key, or chose another location, meanwhile.
    if (now.secret !== r.secret || now.data.location !== r.data.location)
      return now;
    if (list)
      fault = !v?.active
        ? "closed"
        : !v.cards
          ? "cards"
          : v.currency !== currencyOf(w)
            ? "currency"
            : "";
    return learn(c, w, now, list ? placed(v, list) : {}, fault, alone);
  });
}

// ---- What is still open
// The money of a store that is under way, at either company and without test money:
//   {id, what, by, amount, until}
// `id` is the number of the order, `by` "stripe" or "square", and `what` is
//   hold     a deposit on hold, until a day at the latest
//   wait     Relay asked for something and has no answer
//   refund   on its way to the card
//   page     somebody may still pay on a card page, until that time in milliseconds
export async function openThings(c, space) {
  const { rows } = await c.query(
      `select o.id,o.record,p.merchant from orders o
         left join square_pages p on 'sq:'||p.id=o.record->'checkout'->>'id'
         where o.space=$1 and o.record ?| array['authorization','awaiting','checkout'] order by o.id`,
      [space],
    ),
    list = [];
  for (const { id, record: o, merchant } of rows) {
    const add = (what, pi, amount, until) =>
      isTest(pi) || list.push({ id, what, by: cardsOf(pi), amount, until });
    if (o.authorization)
      add(
        "hold",
        o.authorization,
        o.heldNow ?? o.deposit,
        o.heldAt && date(HOLD_DAYS, o.heldAt),
      );
    // To keep or release a deposit is a question about a hold that is in the list already.
    if (o.awaiting && o.awaiting.pi !== o.authorization)
      add("wait", o.awaiting.pi, o.awaiting.amount);
    if (o.checkout && !merchant?.startsWith("test-"))
      add("page", o.checkout.id, o.checkout.amount, o.checkout.until);
  }
  for (const { booking, record: p, undone } of (
    await c.query(
      `select p.booking,p.record,o.record->'undone' as undone from payments p join orders o on o.space=p.space and o.id=p.booking
         where p.space=$1 and p.record->>'pending'='true' and p.record->>'refund' is not null order by p.booking,p.seq`,
      [space],
    )
  ).rows)
    // One that somebody at the store has looked at waits for nothing any more (refunds.js).
    if (!isTest(p.refund) && !undone?.some((v) => v.seen && v.pi === p.refund))
      list.push({
        id: booking,
        what: "refund",
        by: cardsOf(p.refund),
        amount: Math.abs(p.amount),
      });
  return list;
}
// Of that what needs the connection to Square until it is settled. A card page only does while
// nobody knows whether somebody paid on it.
export async function settling(c, space) {
  const pages = (await unended(c, space)).filter(
    (v) => !String(v.merchant).startsWith("test-"),
  );
  return [
    ...(await openThings(c, space)).filter(
      (v) => v.by === "square" && v.what !== "page",
    ),
    ...pages.map((v) => ({
      id: v.booking,
      what: "page",
      by: "square",
      amount: v.amount,
    })),
  ];
}

// ---- Its news
// Where Square sends its news about this store.
export const hookUrl = (space) =>
  process.env.RELAY_ORIGIN + "/square-hook/" + space;
// Asks Square to send them. Without them everything works too, only later (square-news.mjs). So a
// no, because it cannot reach this Relay or has enough addresses, is nothing for the owner.
export async function hookUp(space, signal) {
  const r = await rowOf(pool, space),
    at = r?.secret && opened(r);
  if (!at) return;
  const { slug } = await one(
    pool,
    "select slug from spaces where id=$1",
    space,
  );
  let v;
  try {
    v = await subscribe(
      { key: at.key, test: at.test },
      hookUrl(space),
      "Relay " + slug,
      signal,
    );
  } catch (e) {
    console.error("No news from Square", space, e.kind || e.name, e.code || "");
  }
  await locked(space, (c, w, now) =>
    now.secret === r.secret
      ? put(c, space, KIND, {
          ...(v && {
            secret: sealed(space, at.key, [
              v.hook,
              ...at.hooks.filter((h) => h !== v.hook),
            ]),
          }),
          data: {
            hookTried: new Date().toISOString(),
            ...(v && { hookId: v.id }),
          },
        })
      : now,
  );
}
// Takes Relay's address off again, as well as it goes: it may be gone, or the key.
export async function hookDown(r, signal) {
  const at = r?.secret && r.data.hookId && opened(r);
  if (at)
    await unsubscribe(
      { key: at.key, test: at.test },
      r.data.hookId,
      signal,
    ).catch((e) =>
      console.error("Square still sends news", r.space, e.kind || e.name),
    );
}
// For a business that is deleted: the call that is left to make afterwards, or nothing.
export async function leaveSquare(c, space) {
  const r = await rowOf(c, space);
  if (r?.secret && r.data.hookId) return (signal) => hookDown(r, signal);
}

// ---- The worker
// When to look again, in minutes.
const next = ({ state, data }) => {
  const old = Date.now() - Date.parse(data.began || 0) > DAY;
  if (data.fault === "key" || data.fault === "sealed") return old ? 1440 : 60;
  return state === "waiting" && data.fault === "cards" && !old ? 5 : 60;
};
// A part of each round of the worker: how each store stands, once a day that Square sends its news
// here, and `also(space, signal)`, which looks after its money. Returns a sentence for whoever runs
// Relay, or "".
export async function keepSquare({ signal, also }) {
  // The web service may have the key that this worker was not given, so nothing changes for a store.
  if (!canSeal())
    return (await one(
      pool,
      "select space from connections where kind='cards' and secret is not null limit 1",
    ))
      ? "The worker cannot look after cards at Square: its setting RELAY_MFA_KEY is missing or not right. Give it the same one as the web service."
      : "";
  // Claimed in one statement, so that two workers never take the same store.
  const { rows } = await pool.query(
    `update connections set due=now()+interval '15 minutes' where kind='cards' and space in
       (select space from connections where kind='cards' and secret is not null and due<now() order by due limit 20 for update skip locked)
       returning space`,
  );
  let lost = 0;
  for (const { space } of rows) {
    if (signal?.aborted) break;
    try {
      let r;
      try {
        r = await standing(space, signal, true);
      } finally {
        // Money is looked after by whatever still works.
        if (also && !signal?.aborted) await also(space, signal);
      }
      if (!r?.secret) continue;
      if (r.data.fault === "sealed") lost++;
      else if (
        // Somebody may have taken it off at Square, or Relay has another address now.
        r.data.fault !== "key" &&
        !(Date.now() - Date.parse(r.data.hookTried || 0) < DAY)
      )
        await hookUp(space, signal);
      await pool.query(
        "update connections set due=now()+$2*interval '1 minute' where space=$1 and kind='cards'",
        [space, next(r)],
      );
    } catch (e) {
      console.error("Square not checked", space, e.kind || e.code || e.name);
      await pool.query(
        "update connections set tries=tries+1,due=now()+least(interval '6 hours',interval '10 minutes'*(2^least(tries,10))) where space=$1 and kind='cards'",
        [space],
      );
    }
  }
  return lost
    ? "Relay can no longer read what a store pasted from Square. Is RELAY_MFA_KEY still the same?"
    : "";
}
