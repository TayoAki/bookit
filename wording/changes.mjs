// Lists what reads differently now, for a store that chose no words, than it did at an
// earlier commit: every label, hint and error, and every email, text and document. It counts
// sentences without one of the words too, which wording-test.mjs leaves alone.
//
//   node wording/changes.mjs [commit]     without one, the commit of the saved copy
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { rendered, said } from "./texts.mjs";

const commit =
    process.argv[2] ||
    JSON.parse(readFileSync("wording/copy.json", "utf8")).commit,
  old = mkdtempSync(path.join(tmpdir(), "wording-"));
let was, before;
try {
  execFileSync("bash", [
    "-c",
    'set -o pipefail; git archive "$1" app server package.json | tar -x -C "$2"',
    "",
    commit,
    old,
  ]);
  symlinkSync(path.resolve("node_modules"), old + "/node_modules");
  was = said(old);
  before = rendered(old);
} finally {
  rmSync(old, { recursive: true, force: true });
}
const now = said("."),
  after = rendered("."),
  texts = (list) => new Set(list.map((v) => v.text)),
  [had, has] = [texts(was), texts(now)];
let n = 0;
const show = (name, gone, came) => {
  if (!gone.size && !came.size) return;
  console.log("\n" + name);
  for (const v of gone) console.log("  - " + v);
  for (const v of came) console.log("  + " + v);
  n += Math.max(gone.size, came.size);
};
// A sentence that moved to another file still reads as before.
const only = (list, file, other) =>
  texts(list.filter((v) => v.file === file && !other.has(v.text)));
for (const file of [...new Set([...was, ...now].map((v) => v.file))].sort())
  show(file, only(was, file, has), only(now, file, had));
for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
  const [a, b] = [before, after].map((v) => (v[name] || "").split("\n"));
  show(
    name,
    new Set(a.filter((v) => !b.includes(v))),
    new Set(b.filter((v) => !a.includes(v))),
  );
}
console.log("\n" + n + " changed since " + commit.slice(0, 7));
