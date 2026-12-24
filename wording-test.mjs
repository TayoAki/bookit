// What Relay says, in Relay's own words and in a store's (app/words.js).
//
// 1. A store that chose no words reads what it always read: every sentence with one of the
//    words in it, errors included, and every standard email, text and document, compared
//    with the saved copy in wording/copy.json.
// 2. A store with invented words (zorble, wuzzle, …) finds none of the usual ones. What is
//    left over is counted for each part (wording/split.mjs), and may not become more.
//
//   node wording-test.mjs            the test
//   node wording-test.mjs store      every leftover of one part: store, staff or mail
//
// A sentence that has to change for good goes on the `changed` list of its part, in
// wording/store.mjs, staff.mjs or mail.mjs, and a usual word that has to stay on `allowed`,
// both with the reason. node wording/changes.mjs lists every sentence that differs from
// the saved copy's commit. wording/copy.sh makes the saved copy again. That is for when other
// work brings sentences of its own, never to make this test pass.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sentences } from "./wording/read.mjs";
import { names } from "./wording/split.mjs";
import { invented, leftovers, rendered, written } from "./wording/texts.mjs";

const root = fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, ""),
  parts = Object.fromEntries(
    await Promise.all(
      names.map(async (k) => [k, await import(`./wording/${k}.mjs`)]),
    ),
  ),
  problems = [],
  wrong = (...v) => problems.push(v.join("\n    "));

// ---- The reader itself: what it takes for a sentence, and what for code
{
  const read = (code, words) =>
    sentences(code, "x.jsx", words && { ...ours, ...words })
      .filter((v) => v.seen)
      .map((v) => v.text);
  const { words } = await import("./app/words.js"),
    ours = words({ words: invented });
  assert.deepEqual(
    read(
      'const x = <p title="Your rental">\n  {n} rental{n === 1 ? "" : "s"}{" "}\n  <b>of customers</b>\n</p>;',
    ),
    ["Your rental", "[…] rental […]", "[…] rentals […]", "of customers"],
  );
  assert.deepEqual(
    read(
      "check(ok, `This ${our.booking} is for ${our.a('person')}.`); f(`${our.count(n, 'thing')} left`); f(heading(our));",
      {},
    ),
    [
      "This zorble is for a wuzzle.",
      "[…] zibbet left",
      "[…] zibbets left",
      "Zorb zibbets",
    ],
  );
  assert.deepEqual(
    read(
      'if (v === "Rental date") show("Customer view"); const c = <a className="rental x" href="/rental">.</a>; q("select a from rental where b=$1");',
    ),
    [],
  );
  assert.throws(
    () => read("f(`${our.bokking} x`)", {}),
    /not one of the words/,
  );
  assert.throws(() => read("f(`${our.count(n)} x`)", {}), /name of a word/);
}

if (process.argv[2]) {
  const part = process.argv[2];
  assert.ok(parts[part], "Choose one of " + names.join(", "));
  const list = leftovers(root, parts).filter((v) => v.part === part);
  let file;
  for (const v of list) {
    if (file !== v.file) console.log("\n" + (file = v.file));
    console.log(
      "  " + (v.line ? v.line + ": " : "") + v.ways.join("\n     or "),
    );
  }
  console.log("\n" + list.length + " left over in " + part);
  process.exit();
}

// ---- 1. No words chosen
const copy = JSON.parse(readFileSync(root + "/wording/copy.json", "utf8")),
  changed = names.flatMap((k) =>
    parts[k].changed.map((v) => ({ ...v, part: k })),
  ),
  now = new Map();
for (const v of written(root)) {
  if (!now.has(v.file)) now.set(v.file, new Set());
  now.get(v.file).add(v.text);
}
const has = (file, text) => !!now.get(file)?.has(text),
  // Sentences may move to another file.
  moved = (text) =>
    [...now].some(
      ([f, list]) => list.has(text) && !copy.files[f]?.includes(text),
    );
for (const [file, list] of Object.entries(copy.files))
  for (const text of list) {
    if (has(file, text) || moved(text)) continue;
    if (changed.some((v) => v.was === text && (!v.file || v.file === file)))
      continue;
    wrong(file + " no longer says this to a store that chose no words:", text);
  }
const pieces = (v) =>
  v.split("[…]").map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
// The saved copy with the changes that were meant.
const change = (text, { was, now }) => {
  const to = now.split("[…]");
  return text.replace(new RegExp(pieces(was).join("(.*?)"), "g"), (_, ...v) =>
    to.map((s, i) => s + (i < to.length - 1 ? v[i] : "")).join(""),
  );
};
const asMeant = (text) => changed.reduce(change, text);
// Lines of emails that are new or say more now, which are not compared: {line, why} in
// wording/mail.mjs.
const added = parts.mail.added.map((v) =>
    RegExp("^" + pieces(v.line).join(".*?") + "$"),
  ),
  before = (text) =>
    text
      ?.split("\n")
      .filter((line) => !added.some((v) => v.test(line)))
      .join("\n");
const today = Object.fromEntries(
  Object.entries(rendered(root)).map(([k, text]) => [k, before(text)]),
);
for (const [name, saved] of Object.entries(copy.written)) {
  const text = before(saved);
  if (today[name] === asMeant(text) || today[name] === text) continue;
  const a = asMeant(text).split("\n"),
    b = (today[name] ?? "").split("\n"),
    i = a.findIndex((v, k) => v !== b[k]);
  wrong(
    `“${name}” does not read as before for a store that chose no words:`,
    "was " + (i < 0 ? "(shorter)" : a[i]),
    "now " + (b[i < 0 ? a.length : i] ?? "(nothing)"),
  );
}
for (const v of changed) {
  const { was, now: to, why, part } = v;
  if (!was || !to || !why) {
    wrong(`A change in wording/${part}.mjs needs was, now and why:`, was || to);
    continue;
  }
  const said =
    Object.values(copy.files).some((list) => list.includes(was)) ||
    Object.values(copy.written).some((text) => change(text, v) !== text);
  if (!said)
    wrong(
      `wording/${part}.mjs has a change of a sentence that is not in the saved copy:`,
      was,
    );
}

// ---- 2. Invented words
const used = new Set(),
  left = leftovers(root, parts, used);
for (const part of names) {
  const list = left.filter((v) => v.part === part),
    { most, allowed } = parts[part];
  console.log(
    `${part}: ${list.length} sentences still say rental, equipment, rent or customer to a store with its own words` +
      (list.length ? ` (at most ${most} today)` : ""),
  );
  if (list.length > most)
    wrong(
      `${part} has ${list.length} leftovers, and ${most} is the most. See node wording-test.mjs ${part}. Among them:`,
      ...list.slice(0, 5).map((v) => v.file + ": " + v.text),
    );
  for (const v of allowed) {
    if (!v.why) wrong("No reason given in wording/" + part + ".mjs:", v.text);
    if (!used.has(v))
      wrong(
        `wording/${part}.mjs allows what nobody says any more:`,
        (v.file || "") + " " + (v.text || ""),
      );
  }
}
assert.ok(
  !problems.length,
  "\n\n" + problems.join("\n\n") + "\n\n" + problems.length + " to look at",
);
console.log(
  `Wording: ${Object.values(copy.files).flat().length} sentences and ${Object.keys(copy.written).length} emails, texts and documents read as before, and no more usual words are left over than before`,
);
