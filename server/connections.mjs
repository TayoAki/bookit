// The Connections page: other services a store connects itself, such as its own number for
// texts. Each has a card, listed in `cards` below, and one row in the table connections.
import {
  audit,
  brief,
  failure,
  guard,
  hits,
  need,
  needStaff,
  one,
  session,
  tx,
} from "./db.mjs";
import { notifyOwners } from "./jobs.mjs";
import { domain } from "./domains.mjs";
import { card as email } from "./sending.mjs";
import { visitors } from "./stats.mjs";
import { texts } from "./text-card.mjs";
import { quickbooks } from "./quickbooks-page.mjs";
import { cardPayments } from "./square-card.mjs";

// The cards by kind, in the order of the page. There are two sorts.
// One lives here, for owners only:
//   { name, shown: (w, row) => bool, view: async (c, w, row) => ({ state, line, … }),
//     ops: { name: async (b, s, lock) => ({ message, … }) } }
// An op makes its calls to the other service first, then changes the store in
// lock(async (c, w, row) => …): one transaction with the store's row locked. `w` has the
// store's settings, but not its items, customers and orders (`brief` in db.mjs). A card with a
// table of its own reads it in `row: async (c, space)`, which gives a `state` as below.
// The other sort has a route and tables of its own, and only says how it is doing:
//   { name, state: async (c, w, kind) => ({ state, line }) | null }, kind being the role.
// States: off, waiting, on, problem, paused, locked. List a card with a getter, as in
// `get texts() { return texts; }`: its file imports this one, whichever is loaded first.
export const cards = {
  get cards() {
    return cardPayments;
  },
  get texts() {
    return texts;
  },
  get domain() {
    return domain;
  },
  get email() {
    return email;
  },
  get quickbooks() {
    return quickbooks;
  },
  get visitors() {
    return visitors;
  },
};
const rowOf = (c, space, kind) =>
  cards[kind].row ? cards[kind].row(c, space) : row(c, space, kind);

const shown = "space,kind,state,problem,data";
export const row = (c, space, kind) =>
  one(
    c,
    `select ${shown} from connections where space=$1 and kind=$2`,
    space,
    kind,
  );
// The sealed key, as the card stored it (secrets.mjs). Never for a store page: the role
// behind those may not read it.
export const secretOf = async (c, space, kind) =>
  (
    await one(
      c,
      "select secret from connections where space=$1 and kind=$2",
      space,
      kind,
    )
  )?.secret;
// Writes any of these; `data` is added to what is there. Returns the row.
const fields = [
  "state",
  "problem",
  "data",
  "secret",
  "checked",
  "due",
  "tries",
];
export function put(c, space, kind, change) {
  const keys = fields.filter((k) => change[k] !== undefined);
  return one(
    c,
    `insert into connections(${["space", "kind", ...keys]}) values(${["space", "kind", ...keys].map((_, i) => "$" + (i + 1))})
     on conflict(space,kind) do update set ${["kind", ...keys].map((k) => k + "=" + (k === "data" ? "connections.data||" : "") + "excluded." + k)}
     returning ${shown}`,
    space,
    kind,
    ...keys.map((k) => change[k]),
  );
}
// A connection stopped working. The owners get one email, not one for every check.
export async function trouble(c, w, kind, problem) {
  const before = await one(
      c,
      "select state from connections where space=$1 and kind=$2 for update",
      w.id,
      kind,
    ),
    now = await put(c, w.id, kind, { state: "problem", problem });
  if (before?.state !== "problem")
    await notifyOwners(
      c,
      w,
      cards[kind].name + ": needs attention",
      problem +
        "\n\nOpen Connections in Relay: " +
        process.env.RELAY_ORIGIN +
        "/#Connections",
    );
  return now;
}
// For an op that calls the other service, before it does.
export const few = async (space, kind) =>
  need(
    (await hits(["connections", space, kind].join(":"))) <= 12,
    "Try again in five minutes.",
    429,
  );

const desk = ["Owner", "Manager"];
// What this person sees of one card, or null.
async function look(c, w, kind, role) {
  const card = cards[kind];
  let v;
  if (card.state) v = await card.state(c, w, role);
  else if (role === "Owner") {
    const r = await rowOf(c, w.id, kind);
    v = card.shown(w, r) && (await card.view(c, w, r));
  }
  return v ? { name: card.name, ...v } : null;
}
// For the menu and the overview: the names of what needs attention, or undefined for
// someone without this page. Reads what a store page's role may not, so before scope().
export async function attention(c, space, role) {
  if (!Object.keys(cards).length || !desk.includes(role)) return;
  const w = await load(c, space),
    names = [];
  let any = false;
  for (const [kind, card] of Object.entries(cards)) {
    let state;
    if (card.state) {
      state = (await card.state(c, w, role))?.state;
      any ||= !!state;
    } else if (role === "Owner") {
      const r = await rowOf(c, space, kind);
      if (!card.shown(w, r)) continue;
      any = true;
      state = r?.state;
    }
    if (state === "problem") names.push(card.name);
  }
  return any ? { trouble: names } : undefined;
}

const staff = async (c, req) => {
  const s = await session(c, req);
  needStaff(s);
  need(desk.includes(s.kind), "Your role cannot open this.");
  return s;
};
const reply = (body) =>
  Response.json(body, { headers: { "Cache-Control": "no-store" } });
const load = (c, id, lock = "") =>
  one(c, `select ${brief} from spaces s where id=$1` + lock, id);

export async function connectionsGet(req) {
  try {
    return await tx(async (c) => {
      const s = await staff(c, req),
        w = await load(c, s.space),
        list = {};
      for (const kind of Object.keys(cards)) {
        const v = await look(c, w, kind, s.kind);
        if (v) list[kind] = v;
      }
      return reply({ space: w.id, cards: list });
    });
  } catch (e) {
    return failure(e);
  }
}
const UNREADY =
  "Relay cannot keep a key safely on this server yet: its setting RELAY_MFA_KEY is missing. Whoever runs this Relay has to add it.";
export async function connectionsPost(req) {
  try {
    const b = await req.json();
    await guard(req, b);
    const s = await tx((c) => staff(c, req)),
      kind = Object.hasOwn(cards, b.card) && b.card,
      card = cards[kind];
    // Sent back by the page, which may still show another business of the same person.
    need(
      !b.space || b.space === s.space,
      "Workspace changed. Refresh first.",
      409,
    );
    need(
      card?.ops && Object.hasOwn(card.ops, b.op),
      "This is not available here.",
      400,
    );
    need(s.kind === "Owner", "Your role cannot open this.");
    const lock = (fn) =>
      tx(async (c) => {
        const w = await load(c, s.space, " for update of s");
        return fn(c, w, await rowOf(c, s.space, kind));
      });
    await tx(async (c) =>
      need(
        card.shown(await load(c, s.space), await rowOf(c, s.space, kind)),
        "This is not available here.",
        404,
      ),
    );
    const done = await card.ops[b.op](b, s, lock);
    return await tx(async (c) => {
      await audit(
        c,
        s.space,
        s.email,
        "Connections: " + card.name + " " + b.op,
      );
      return reply({
        ...done,
        card: await look(c, await load(c, s.space), kind, s.kind),
      });
    });
  } catch (e) {
    // Only whoever runs this Relay can put that right, and the owner can tell them.
    const answer = failure(e);
    return e.code === "NO_RELAY_MFA_KEY"
      ? Response.json({ error: UNREADY }, { status: 503 })
      : answer;
  }
}
