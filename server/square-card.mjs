// The card "Card payments" on the Connections page: who takes the store's cards. For Square the
// owner pastes one key and presses one button; Stripe opens an account on its own pages (`connect`
// in cards.mjs). How the connection to Square works is in square-account.mjs.
import { answered, valid } from "./commercial.mjs";
import { few, put } from "./connections.mjs";
import { audit, need, one, pool } from "./db.mjs";
import { canSeal } from "./secrets.mjs";
import {
  currencyOf,
  early,
  hookDown,
  hookUp,
  opened,
  openThings,
  pick,
  placed,
  problemOf,
  rest,
  rowOf,
  savePrefs,
  sealed,
  settling,
  standing,
  storeOf,
  usable,
} from "./square-account.mjs";
import { dashboard, identify, locations } from "./square.mjs";
import { endAll, lookAgain } from "./square-pay.mjs";
import { accountReady, stripeReady } from "./stripe.mjs";
import { cardName, cardsChosen, cardsNow, setCards } from "../app/cards.js";
import { words } from "../app/words.js";

const linked = (r) => !!r?.secret,
  // Only whoever runs this Relay can put that right, so nobody copies a key for nothing.
  UNREADY =
    "Relay cannot keep a key from Square safely on this server yet: its setting RELAY_MFA_KEY is missing. Whoever runs this Relay has to add it. Then you can turn on card payments here.";
// ---- What the page gets
// How the card stands. `problem` is only for a connection that somebody needs.
function stateOf(w, r, open) {
  const chosen = cardsChosen(w.prefs),
    { account } = w.prefs;
  if (
    linked(r) &&
    r.state === "problem" &&
    (chosen === "square" || open.square.length)
  )
    return "problem";
  if (cardsNow(w.prefs)) return "on";
  if (chosen === "none") return linked(r) || account ? "paused" : "off";
  return linked(r) || account ? "waiting" : "off";
}
const named = ({ business, place }) =>
  place && place !== business ? business + ", " + place : business;
async function view(c, w, r) {
  const { prefs, config } = w,
    our = words(w.data.settings),
    list = await openThings(c, w.id),
    // For Square also a card page of which nobody knows whether it was paid.
    open = {
      square: linked(r) ? await settling(c, w.id) : [],
      stripe: list.filter((v) => v.by === "stripe"),
    },
    pages = list.filter((v) => v.by === "square" && v.what === "page"),
    // The businesses at Square that money of this store went to, as only a key of each can give
    // it back.
    paid = !r
      ? []
      : (
          await c.query(
            "select distinct split_part(substr(record->>'pi',4),'/',1) as at from payments where space=$1 and record->>'pi' like 'sq:%'",
            [w.id],
          )
        ).rows.map((v) => v.at),
    state = stateOf(w, r, open),
    by = cardsNow(prefs),
    chosen = cardsChosen(prefs),
    offline = !!config.offline && !by,
    v = r?.data || {},
    fault = linked(r) ? v.fault || "" : "",
    // Square was asked for, and does not let them take cards yet.
    waits = linked(r) && early(r),
    books = await one(
      c,
      "select 1 from quickbooks where space=$1 and state<>'off'",
      w.id,
    );
  return {
    state,
    // Said in place of "On", as no money moves.
    test: linked(r) && !!v.test && by === "square",
    line: {
      off: offline
        ? "You collect payments yourself and record them on each order."
        : `${our.People} can pay the booking deposit, the balance or the full amount by card.`,
      waiting:
        linked(r) && chosen === "square"
          ? `Connected to ${v.business}. Square does not let it take cards yet.`
          : "Stripe still needs something from you.",
      on:
        by === "stripe"
          ? "Stripe takes your cards."
          : v.test
            ? "Test mode: no real money moves."
            : `Square takes your cards: ${named(v)}.`,
      paused: `${our.People} cannot pay by card.`,
      problem: r?.problem,
    }[state],
    // Square needs nothing on this server but the setting that Relay locks every key with.
    offers: ["square", ...(stripeReady() ? ["stripe"] : [])],
    unready: canSeal() ? "" : UNREADY,
    by,
    chosen,
    offline,
    // Without a plan Stripe opens no account. A key can always be pasted: money may have to go back.
    allowed: valid(w),
    square: {
      state: linked(r) ? r.state : "off",
      ...(linked(r) && {
        business: v.business,
        location: v.location,
        place: v.place,
        currency: v.currency,
        test: !!v.test,
        last4: v.last4,
        who: v.who,
        since: v.since,
        paid: paid.includes(v.merchant),
        places: (v.places || []).map((p) => ({
          ...p,
          usable: usable(p, currencyOf(w)),
        })),
        fault,
        problem: fault && !waits ? problemOf(fault, v, w) : "",
        early: waits,
        // It has not answered lately, and the worker asks again.
        quiet: r.tries > 0 && !fault,
        dashboard: dashboard(!!v.test),
      }),
      former: (v.former || []).filter((f) => paid.includes(f.merchant)),
      open: open.square,
      pages: pages.length,
    },
    stripe: {
      account: !!prefs.account,
      ready: !!prefs.ready,
      open: open.stripe,
    },
    currency: currencyOf(w),
    books: !!books,
    reserves: !!w.data.settings.autoReserve,
  };
}

// ---- Pasting a key
const REAL = "“Production Access token”",
  // With a test key a store would seem to take cards, and no money would come.
  onlyTest = (name) =>
    `That is Square’s test key, and with it no real money moves. Your store takes real cards with ${name}, so nothing was changed. At Square choose “Production” at the top and copy the ${REAL}.`;
const wrong = [
  // Square shows a key as dots until somebody presses "Show".
  [
    /[•●∙·*]{4}|^[.…*•●∙·]+$/,
    `Those are only the dots. In the box ${REAL} press “Show” first, then copy the key.`,
  ],
  [
    /^sq0idp-|^sandbox-sq0idb-/i,
    `That is the Application ID. Relay needs the other key on that page: in the box ${REAL} press Show and copy it.`,
  ],
  [
    /^sq0csp-|^sandbox-sq0csb-/i,
    `That is the Application secret. Open the page Credentials instead. In the box ${REAL} press Show and copy it.`,
  ],
  [
    /^(sk|rk|pk)_|^whsec_/i,
    `That is a key of Stripe, not of Square. Relay needs the ${REAL} of Square here.`,
  ],
  [
    /^https?:|squareup\.com/i,
    `That is the address of a page. Open it, press Show in the box ${REAL} and copy what stands there.`,
  ],
  [
    /^[^\s@]+@[^\s@]+$/,
    `That is an email address. Relay needs a key from Square: the three steps above say where the ${REAL} is.`,
  ],
];
// The key in what somebody pasted, without what a page or a mail puts around it. Or the reason why
// it cannot be one, with what to do next. Whether Square knows it is for Square to say.
export function pasted(raw) {
  let key = String(raw ?? "")
    // Nobody sees these, and some pages add them.
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
    .trim()
    .replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, "")
    .replace(/^bearer\s+/i, "")
    .trim();
  // Somebody took the name of the box along.
  if (/^(production|sandbox|access)\b/i.test(key)) {
    const found = key.match(/EAAA[\w-]{30,}/g);
    if (found?.length === 1) [key] = found;
  }
  need(key, `Paste the ${REAL} first.`, 400);
  for (const [sort, sentence] of wrong) need(!sort.test(key), sentence, 400);
  need(
    key.length >= 20 && key.length <= 1024 && /^[!-~]+$/.test(key),
    `That is not a whole key. Copy all of the ${REAL}.`,
    400,
  );
  return key;
}
const NEEDED = ["MERCHANT_PROFILE_READ", "PAYMENTS_READ", "PAYMENTS_WRITE"],
  LESS = `This key ends by itself or does not allow everything. Copy the ${REAL} from the page Credentials.`;
// Square's answer about a key, or the sentence for the owner.
const asked = async (question) => {
  try {
    return await answered(question);
  } catch (e) {
    if (!e.square) throw e;
    need(e.kind !== "out", LESS, 400);
    need(
      false,
      "Square does not know this key. Copy it once more. If you pressed Replace at Square, only the newest key works.",
      400,
    );
  }
};
// Before the key of `r` goes: whether somebody has paid on a card page that Relay would let go
// of with it.
const lastLook = (r, signal) =>
  r.data.fault
    ? undefined
    : lookAgain(r.space, signal).catch((e) =>
        console.error("Card pages not looked at", r.space, e.kind || e.code),
      );
const list = (all) =>
  all.length > 1
    ? all.slice(0, -1).join(", ") + " and " + all.at(-1)
    : (all[0] ?? "");
// Not refused for a plan that is over: money may have to go back.
const running = (w) =>
  need(
    !w.suspended,
    "Relay has suspended your store. Ask us about it under Support.",
    409,
  );
// The businesses a store was connected to before, the latest first, without the one of now. Test
// money is nothing anybody goes back for.
const gone = (was, over, at, now) =>
  [
    ...(over && !was.test
      ? [
          {
            merchant: was.merchant,
            business: was.business,
            until: at.toISOString(),
          },
        ]
      : []),
    ...(was.former || []),
  ]
    .filter(
      (v, i, all) =>
        v.merchant !== now &&
        all.findIndex((x) => x.merchant === v.merchant) === i,
    )
    .slice(0, 5);
const off = "Square is not connected. Look again.";
const ops = {
  // `use`: from "Use Square", so it takes the cards from now on. Without it a new key only takes
  // the place of the old one.
  async connect(b, s, lock) {
    need(canSeal(), UNREADY, 503);
    const key = pasted(b.key),
      w = await storeOf(s.space);
    running(w);
    await few(s.space, "cards");
    const signal = AbortSignal.timeout(25000),
      who = await asked(identify(key, signal)),
      at = { key, test: who.test };
    need(
      !who.ends &&
        (!who.scopes.length || NEEDED.every((v) => who.scopes.includes(v))),
      LESS,
      400,
    );
    const merchant = (who.test ? "test-" : "") + who.merchant,
      places = await asked(locations(at, signal)),
      before = await rowOf(pool, s.space),
      currency = currencyOf(w),
      now = before?.data.merchant === merchant && before.data.location,
      v = await pick(at, places, currency, now, signal);
    if (!v) {
      const others = [
        ...new Set(places.filter((p) => p.active).map((p) => p.currency)),
      ];
      need(
        !others.length,
        `Your store takes ${currency}, and this Square account takes ${list(others)}. Nothing was connected. Paste a key of a Square account that takes ${currency}.`,
        400,
      );
      need(
        false,
        "This Square account has no open location. Nothing was connected. Open one at Square, then paste the key again.",
        400,
      );
    }
    if (linked(before) && before.data.merchant !== merchant)
      await lastLook(before, signal);
    let old;
    const done = await lock(async (c, w, r) => {
      running(w);
      need(
        currencyOf(w) === currency,
        "Your store’s currency changed meanwhile. Try again.",
        409,
      );
      old = r;
      const was = r?.data || {},
        same = was.merchant === merchant;
      need(!who.test || !w.prefs.ready, onlyTest("Stripe"), 409);
      if (linked(r) && !same) {
        need(
          !who.test || was.test,
          onlyTest(was.business) +
            " To try things out, disconnect Square first.",
          409,
        );
        // Test money holds nobody up.
        need(
          was.test || !(await settling(c, w.id)).length,
          `This key belongs to another Square business. Money is still open at ${was.business}, and that has to be settled first. Or paste a key of ${was.business}.`,
          409,
          { open: true },
        );
        await endAll(c, w.id);
      }
      const ready = usable(v, currency),
        at = new Date(),
        // Nobody was kept from paying: only the key is another one.
        went = same && cardsNow(w.prefs) === "square";
      setCards(w.prefs, {
        // While Square does not let them take cards yet, Stripe goes on.
        choice:
          b.use === true && (ready || !w.prefs.ready) ? "square" : undefined,
        square: ready,
      });
      await savePrefs(c, w);
      await audit(c, w.id, s.email, "Connected Square: " + v.business);
      // The same business goes on where it was, whatever application the key is of.
      await c.query(
        `update square_pages set due=now() where space=$1 and merchant=$2
           and (state='asking' or state='ended' and not sure and payment is null)`,
        [w.id, merchant],
      );
      await put(c, w.id, "cards", {
        state: ready ? "on" : "waiting",
        problem: null,
        secret: sealed(w.id, key, (same && r.secret && opened(r)?.hooks) || []),
        checked: at,
        due: at,
        tries: 0,
        data: {
          ...placed(v, places),
          merchant,
          test: who.test,
          app: who.app,
          last4: key.slice(-4),
          who: s.email,
          since: (same && linked(r) && was.since) || at.toISOString(),
          former: gone(was, linked(r) && !same, at, merchant),
          hookId: null,
          hookTried: null,
          fault: ready ? null : "cards",
          began: ready ? null : at.toISOString(),
        },
      });
      return {
        ready,
        went,
        by: cardsNow(w.prefs),
        our: words(w.data.settings),
      };
    });
    // Both are only a help, and nobody waits for them longer than this.
    const soon = AbortSignal.timeout(8000);
    if (linked(old) && old.data.app !== who.app) await hookDown(old, soon);
    await hookUp(s.space, soon).catch((e) =>
      console.error("No news from Square", s.space, e.code || e.name),
    );
    return {
      message: !done.ready
        ? `Connected to ${v.business}`
        : done.by !== "square" || done.went
          ? "The new key works."
          : who.test
            ? "Test mode is on. No real money moves."
            : `${done.our.People} can pay by card now.`,
    };
  },
  // Looks how the company stands that takes the cards, or the one that is asked for. What is wrong
  // is on the card, so there is a message only for good news.
  async check(b, s, lock) {
    await few(s.space, "cards");
    const w = await storeOf(s.space),
      r = await rowOf(pool, s.space);
    let message = "Everything works";
    if (b.by === "stripe" || !linked(r)) {
      need(w.prefs.account, "Nothing is connected yet.", 409);
      const ready = await answered(accountReady(w.prefs.account)),
        by = await lock(async (c, w) => {
          setCards(w.prefs, { stripe: ready });
          await savePrefs(c, w);
          return cardsNow(w.prefs);
        });
      if (!ready) message = undefined;
      else if (by !== "stripe")
        message = "Stripe is ready. You can use it now.";
    } else {
      const now = await answered(standing(s.space, AbortSignal.timeout(20000)));
      need(linked(now), off, 409);
      if (now.data.fault) message = undefined;
    }
    return { message };
  },
  // Another location gets the money from now on.
  async choose(b, s, lock) {
    await few(s.space, "cards");
    const r = await rowOf(pool, s.space),
      at = linked(r) && opened(r);
    need(linked(r), off, 409);
    need(
      at && r.data.fault !== "key",
      problemOf(at ? "key" : "sealed", r.data, await storeOf(s.space)),
      409,
    );
    const all = await asked(locations(at, AbortSignal.timeout(15000))),
      v = all.find((p) => p.id === b.location);
    await lock(async (c, w, now) => {
      need(now?.secret === r.secret, off, 409);
      need(
        usable(v, currencyOf(w)),
        "This location cannot take your cards. Choose another one.",
        409,
      );
      // It may be the first one that can.
      setCards(w.prefs, { square: true });
      await savePrefs(c, w);
      await audit(c, w.id, s.email, "Square location: " + v.name);
      await put(c, w.id, "cards", {
        state: "on",
        problem: null,
        tries: 0,
        data: { ...placed(v, all), fault: null, began: null },
      });
    });
    return { message: "The money goes to " + v.name + " now" };
  },
  // Who takes the cards from now on. What is open stays where it is: card pages can be paid until
  // they end, and holds and refunds belong to the company they went through.
  async use(b, s, lock) {
    need(
      ["stripe", "square"].includes(b.by),
      "Choose who takes your cards.",
      400,
    );
    await few(s.space, "cards");
    if (b.by === "stripe") {
      const { prefs } = await storeOf(s.space);
      need(prefs.account, "Connect Stripe first.", 409);
      need(
        await answered(accountReady(prefs.account)),
        "Stripe still needs something from you.",
        409,
      );
    } else {
      const now = await answered(standing(s.space, AbortSignal.timeout(20000)));
      need(linked(now), off, 409);
      need(
        !now.data.fault,
        now.data.fault &&
          problemOf(now.data.fault, now.data, await storeOf(s.space)),
        409,
      );
    }
    await lock(async (c, w, r) => {
      need(b.by === "stripe" || (linked(r) && !r.data.fault), off, 409);
      need(
        b.by === "stripe" || !r.data.test || !w.prefs.ready,
        onlyTest("Stripe"),
        409,
      );
      setCards(w.prefs, { choice: b.by, [b.by]: true });
      await savePrefs(c, w);
      await rest(c, w, r);
    });
    return { message: cardName(b.by) + " takes your cards now" };
  },
  async stop(b, s, lock) {
    await lock(async (c, w, r) => {
      setCards(w.prefs, { choice: "none" });
      await savePrefs(c, w);
      await rest(c, w, r);
    });
    return { message: "Your store takes no cards now" };
  },
  // The owner collects payments without cards. The same as in Business.
  async offline(b, s, lock) {
    await lock(async (c, w) => {
      need(!cardsNow(w.prefs), "Cards are on. Stop taking cards first.", 409);
      await c.query(
        "update spaces set config=config||jsonb_build_object('offline',$2::boolean) where id=$1",
        [w.id, b.on === true],
      );
    });
    return {};
  },
  // The key goes. Whatever still needs it is settled first, and the lock that every press of Pay
  // needs too makes sure that nobody pays into a connection that is going away.
  async disconnect(b, s, lock) {
    await few(s.space, "cards");
    const r = await rowOf(pool, s.space);
    need(linked(r), off, 409);
    await lastLook(r, AbortSignal.timeout(15000));
    let old;
    await lock(async (c, w, r) => {
      need(linked(r), off, 409);
      need(
        r.data.test || !(await settling(c, w.id)).length,
        "Square is still needed. Money is still open there, and that has to be settled first. You can stop taking cards meanwhile.",
        409,
      );
      old = r;
      await endAll(c, w.id);
      setCards(w.prefs, {
        choice:
          cardsChosen(w.prefs) === "stripe"
            ? "stripe"
            : w.prefs.account
              ? "none"
              : "",
        square: false,
      });
      await savePrefs(c, w);
      await c.query(
        "update connections set state='off',problem=null,secret=null,due=null,tries=0,data=$2 where space=$1 and kind='cards'",
        [w.id, { former: gone(r.data, true, new Date()) }],
      );
    });
    await hookDown(old, AbortSignal.timeout(8000));
    return { message: "Square is disconnected" };
  },
};
export const cardPayments = {
  name: "Card payments",
  shown: () => true,
  // Only looked up when it is needed: square-account.mjs and this file import each other.
  row: (c, space) => rowOf(c, space),
  view,
  ops,
};
