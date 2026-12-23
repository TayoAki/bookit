import { one, pool, need, tx } from "./db.mjs";
import { sweep, lapses } from "./jobs.mjs";
// Reading a store with 5,000 orders out of its tables takes PostgreSQL most of a second, and
// every page of the store needs it, although it only changes when somebody books or edits.
// So whoever only looks gets it from here: the text of the last reading, for as long as the
// store's row is the same. They neither wait for others nor lock the store. Whoever changes
// a store locks its row and reads it afresh, never from here. What changes one of its lists
// without saving the store makes the row a new one as well: core_touch() in core.sql.
const all = (globalThis.relayShelf ??= {
    shelf: new Map(),
    coming: new Map(),
    running: new Map(),
    lines: new Map(),
    used: 0,
  }),
  { shelf, coming, running, lines } = all,
  // Characters.
  ROOM = 32e6,
  version = "s.xmin::text||s.ctid::text";
function forget(id) {
  all.used -= shelf.get(id)?.text.length || 0;
  shelf.delete(id);
}
function read(id) {
  const began = performance.now(),
    copy = pool
      // One statement, so that all of it is from the same moment.
      .query(
        `select s.*,${version} as version,core_load(s.id,s.data)::text as text from spaces s where s.id=$1`,
        [id],
      )
      .then(({ rows: [row] }) => {
        if (!row) return;
        const { text, version, data, ...rest } = row,
          copy = { began, version, text, row: rest };
        forget(id);
        shelf.set(id, copy);
        all.used += text.length;
        // Those nobody looked at for the longest time make room.
        for (const old of shelf.keys()) if (all.used > ROOM) forget(old);
        return copy;
      })
      .finally(() => coming.delete(id));
  coming.set(id, copy);
  return copy;
}
// The store's last reading, at least as new as this question, or nothing without a store.
// Everybody who asks at the same time waits for the same one, without a connection. `links`
// says whether its connections, such as the one for texts, are still the same.
async function latest(id) {
  const asked = performance.now(),
    now = await one(
      pool,
      `select ${version} as version,(select string_agg(x.xmin::text||x.ctid::text,' ') from connections x where x.space=s.id) as links from spaces s where s.id=$1`,
      id,
    );
  if (!now) return {};
  let copy = shelf.get(id);
  while (copy?.version !== now.version && !(copy?.began >= asked)) {
    copy = await (coming.get(id) ?? read(id));
    if (!copy) return {};
  }
  if (shelf.get(id) === copy) {
    shelf.delete(id);
    shelf.set(id, copy);
  }
  return { copy, links: now.links };
}
const store = (copy) =>
  copy && { ...structuredClone(copy.row), data: JSON.parse(copy.text) };
// A store for looking at, as a copy of one's own. What ran out of time is let go first, as
// that is a change.
export async function look(id) {
  const w = store((await latest(id)).copy);
  if (!w || lapses(w.data) > Date.now()) return w;
  await once("sweep/" + id, () =>
    tx(async (c) => {
      const w = await one(c, "select * from spaces where id=$1 for update", id);
      if (w) await sweep(c, w);
    }),
  );
  return store((await latest(id)).copy);
}
// An answer about a store that is the same for everybody, such as its page for strangers.
// It is made once for each reading, and again after 20 seconds, as the clock changes it too.
// `make` returns it with the time until which it is true.
export async function forAll(id, make) {
  const { copy, links } = await latest(id);
  if (!copy) return (await make()).body;
  const { page } = copy,
    now = Date.now();
  if (page?.links === links && now < page.until) return page.body;
  const fresh = { links, until: now + 20000 };
  copy.page = fresh;
  fresh.body = make().then(
    ({ body, until }) => {
      fresh.until = Math.min(fresh.until, until);
      return body;
    },
    (e) => {
      if (copy.page === fresh) delete copy.page;
      throw e;
    },
  );
  return fresh.body;
}
export const idOf = async (slug) =>
  (await one(pool, "select id from spaces where slug=$1", slug))?.id;
// Runs something that is the same for everybody once for all who ask for it meanwhile.
function once(key, fn) {
  if (!running.has(key))
    running.set(
      key,
      fn().finally(() => running.delete(key)),
    );
  return running.get(key);
}

// Changes to one store go one after the other anyway, as each locks it. Those that wait do
// so here, first come first served: one that waited in the database would hold one of the few
// connections, and a crowd at one store would leave none for all others. `signal` is the
// request's: whoever hung up while waiting is passed over.
const PATIENCE = 20000;
export async function inTurn(id, fn, signal) {
  const before = lines.get(id);
  let done;
  const mine = new Promise((r) => (done = r)),
    last = (before || Promise.resolve()).then(() => mine);
  lines.set(id, last);
  last.then(() => lines.get(id) === last && lines.delete(id));
  try {
    if (before) {
      let timer;
      const late = await Promise.race([
        before.then(() => false),
        new Promise((r) => (timer = setTimeout(r, PATIENCE, true))),
      ]);
      clearTimeout(timer);
      need(
        !late,
        "Many people are using this store right now. Try again in a minute.",
        503,
      );
      need(!signal?.aborted, "Nobody waits for this any more.", 499);
    }
    return await fn();
  } finally {
    done();
  }
}
