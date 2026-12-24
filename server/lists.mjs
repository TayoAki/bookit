// A store's lists as its tables have them: its items, customers, orders and so on. With 5,000
// orders PostgreSQL needs most of a second to read them, and as long to go through all of them
// when they are saved. So this server keeps what it has read, and saves only what changed.
//
// A reading is { lists, rows: { orders: Map(id => { at, text }), … }, size }, and is never
// changed. `lists` is what the store's row had in the column of that name. That is a random
// value, and another one after every change to one of the lists, whoever makes it (core.sql). So
// a reading is right for whoever finds that value in the row, and of no use to anybody else:
// after a rollback, a change by another server or by hand, or a restored backup.
const { shelf, saved, from } = (globalThis.relayShelf ??= {
    // The last reading of each store, and how many characters all of them have.
    shelf: new Map(),
    used: 0,
    // What each open transaction has saved, by store.
    saved: new WeakMap(),
    // The reading that a store in somebody's hands was made from.
    from: new WeakMap(),
  }),
  ROOM = 32e6,
  // The ids of the first three are whole numbers.
  numbered = ["orders", "people", "products"],
  names = [
    ...numbered,
    "kits",
    "rules",
    "tasks",
    "blocks",
    "groups",
    "coupons",
    "rulesets",
    "documents",
    "templates",
    "holds",
  ],
  // New ones go to the front of these, so their positions are counted from the end.
  fromEnd = ["orders", "tasks", "documents"];

export const reading = (id) => shelf.get(id);
// Whoever is used counts as new. Those nobody used for the longest time make room.
export function keep(id, reading) {
  const all = globalThis.relayShelf;
  all.used -= shelf.get(id)?.size || 0;
  shelf.delete(id);
  // For one that does not fit by itself all others would have to go, and it as well.
  if (reading.size > ROOM) return;
  all.used += reading.size;
  shelf.set(id, reading);
  for (const [old, { size }] of shelf) {
    if (all.used <= ROOM) break;
    shelf.delete(old);
    all.used -= size;
  }
}
// The lists as core_read() or core_change() describes them. `was` is the reading it was told of.
export function renew(was, { lists, ids, rows }) {
  if (was?.lists === lists) return was;
  const now = { lists, rows: ids ? { ...was.rows } : {}, size: 0 };
  for (const [name, some] of Object.entries(rows || {})) {
    const all = new Map(ids && was.rows[name]);
    for (const id of ids?.[name] || []) all.delete(id);
    for (const [id, at, row] of some)
      all.set(String(id), { at, text: JSON.stringify(row) });
    now.rows[name] = ids
      ? new Map([...all].sort(([, a], [, b]) => a.at - b.at))
      : all;
  }
  for (const all of Object.values(now.rows))
    for (const { text } of all.values()) now.size += text.length;
  return now;
}
const parse = (all) => Array.from(all.values(), (v) => JSON.parse(v.text));
// Puts the lists of a reading into `w`, the row of a store with only the rest in its data.
export function assemble(w, now) {
  delete w.data.__keys;
  for (const [name, all] of Object.entries(now.rows)) w.data[name] = parse(all);
  from.set(w, now);
  return w;
}
// The document of a store, for somebody to change who also has to know how it was: w.data goes
// on to say that. Its lists are made once more, when somebody asks for them.
export function lend(w) {
  const now = from.get(w),
    { data } = w;
  if (!now) return structuredClone(data);
  const lists = {},
    rest = { ...data };
  for (const [name, all] of Object.entries(now.rows)) {
    lists[name] = data[name];
    delete rest[name];
    let again;
    Object.defineProperty(data, name, { get: () => (again ??= parse(all)) });
  }
  return { ...structuredClone(rest), ...lists };
}

// A transaction begins on `c`, and ends, well or not. What it saved goes on the shelf only then.
export const begin = (c) => saved.set(c, new Map());
export function end(c, well) {
  if (well) for (const [id, now] of saved.get(c)) keep(id, now);
  saved.delete(c);
}
// Puts the lists into a store that was read with `c`: `w` is its row.
export async function fill(c, w) {
  const mine = saved.get(c)?.get(w.id),
    known = [mine, reading(w.id)].filter(Boolean);
  let now = known.find((v) => v.lists === w.lists);
  if (!now) {
    // One statement, so that all of it is from the same moment.
    const row = (
      await c.query(
        "select lists,data,core_read(id,$2) as now from spaces where id=$1",
        [w.id, known[0]?.lists],
      )
    ).rows[0];
    if (!row) return;
    now = renew(known[0], row.now);
    Object.assign(w, { lists: row.lists, data: row.data });
  }
  if (!mine) keep(w.id, now);
  return assemble(w, now);
}

// What a row goes by in its table, as core_save() makes it out, or nothing where only that can
// tell.
function keyOf(name, row) {
  if (numbered.includes(name))
    return Number.isInteger(row?.id) && Math.abs(row.id) < 2 ** 31
      ? String(row.id)
      : undefined;
  const id = row?.id ?? row?.c;
  return typeof id === "string" || Number.isSafeInteger(id)
    ? String(id)
    : undefined;
}
// What core_change() needs to make `data` of a store that was read as `was`: the document with
// only the changed rows in its lists. Nothing when it takes all of them.
function changed(was, data) {
  const part = { ...data, __change: { was: was.lists, ids: {}, places: {} } },
    { ids, places } = part.__change;
  if (!numbered.some((name) => was.rows[name])) return;
  for (const name of names) {
    const list = data[name],
      before = was.rows[name];
    if (!list && !before) continue;
    if (!Array.isArray(list) || !before) return;
    const seen = new Set(),
      rows = [],
      at = [],
      gone = [],
      first = fromEnd.includes(name) ? -list.length : 1;
    for (let n = 0; n < list.length; n++) {
      const id = keyOf(name, list[n]),
        old = before.get(id);
      if (id === undefined || seen.has(id)) return;
      seen.add(id);
      if (old?.at === first + n && old.text === JSON.stringify(list[n]))
        continue;
      rows.push(list[n]);
      at.push(first + n);
    }
    for (const id of before.keys()) if (!seen.has(id)) gone.push(id);
    delete part[name];
    if (rows.length + gone.length) {
      part[name] = rows;
      places[name] = at;
      ids[name] = [...rows.map((row) => keyOf(name, row)), ...gone];
    }
  }
  return part;
}
// Saves the document of a store that this transaction has read and locked.
export async function saveStore(c, w, data = w.data) {
  const mine = saved.get(c),
    was = from.get(w),
    part = mine && was && changed(was, data),
    now =
      part &&
      (
        await c.query("select core_change($1,$2,$3) as now", [
          w.id,
          was.lists,
          part,
        ])
      ).rows[0].now;
  if (now) {
    const next = renew(was, now);
    w.lists = next.lists;
    from.set(w, next);
    mine.set(w.id, next);
    return;
  }
  // All of it. PostgreSQL finds out by itself what is new, and the next one reads it afresh.
  from.delete(w);
  await c.query("update spaces set data=$1 where id=$2", [data, w.id]);
}
