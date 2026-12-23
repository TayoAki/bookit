// Everything one copy of Relay says, for wording-test.mjs and copy.sh: what stands in its
// files (read.mjs) and what it writes when it runs (render.mjs).
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sentences, usual } from "./read.mjs";
import { known, partOf, split } from "./split.mjs";
import { words } from "../app/words.js";

// Words nobody uses, so that a usual one that is left over stands out.
export const invented = {
  booking: "zorble",
  bookings: "zorbles",
  things: "zibbets",
  thing: "zibbet",
  verb: "zorb",
  doing: "zorbing",
  person: "wuzzle",
  people: "wuzzles",
};
export const filesOf = (root) =>
  readdirSync(root + "/app", { recursive: true })
    .map((f) => "app/" + f)
    .concat(readdirSync(root + "/server").map((f) => "server/" + f))
    .filter((f) => /^(app\/.*\.jsx?|server\/.*\.mjs)$/.test(f))
    .sort();
// Every sentence: {file, at, line, part, text}.
export function said(root, own) {
  const our = words(own && { words: own });
  return filesOf(root).flatMap((file) => {
    const all = sentences(
      readFileSync(path.join(root, file), "utf8"),
      file,
      our,
    );
    return all
      .filter((v) => v.seen)
      .map((v) => ({
        file,
        at: v.at,
        line: v.line,
        text: v.text,
        part: partOf(file, v, all.shopEnds),
      }));
  });
}
// The ones with a usual word in them.
export const written = (root, own) =>
  said(root, own).filter((v) => usual.test(v.text));
export function rendered(root, own) {
  const r = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      fileURLToPath(new URL("render.mjs", import.meta.url)),
      root,
      ...(own ? [JSON.stringify(own)] : []),
    ],
    { encoding: "utf8", maxBuffer: 1 << 26 },
  );
  if (r.status !== 0) throw Error("render.mjs: " + r.stderr);
  return JSON.parse(r.stdout);
}
// What still has a usual word in it for a store with words of its own. A sentence counts
// once, however many ways it can read (`ways`), and what is on the lists of `parts` does not.
export function leftovers(root, parts, used = new Set()) {
  const lost = filesOf(root).filter((f) => !known(f));
  if (lost.length)
    throw Error("In no part, add to wording/split.mjs: " + lost.join(", "));
  const found = new Map();
  const add = (v) => {
    const list = parts[v.part].allowed,
      own = list.find(
        (a) =>
          (!a.file || a.file === v.file) &&
          (!a.text ||
            (a.text instanceof RegExp
              ? a.text.test(v.text)
              : a.text === v.text)),
      );
    if (own) return used.add(own);
    // What several emails say is one leftover.
    const key = v.at === undefined ? v.text : v.file + "\n" + v.at;
    if (!found.has(key)) found.set(key, { ...v, ways: [] });
    // The other ways it reads, where those have a usual word in another place.
    const { ways } = found.get(key),
      odd = v.text.split("[…]").filter((s) => usual.test(s));
    if (odd.some((s) => !ways.some((w) => w.includes(s)))) ways.push(v.text);
  };
  written(root, invented).forEach(add);
  for (const [name, text] of Object.entries(rendered(root, invented)))
    for (const line of text.split(/\n|(?<=[.;:]) (?=\S)/))
      if (usual.test(line))
        add({ file: name, text: line.trim(), part: "mail" });
  return [...found.values()];
}
export { split, usual };
