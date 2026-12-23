// The part of copy.sh that reads and writes.
import { readFileSync, writeFileSync } from "node:fs";
import { names } from "./split.mjs";
import { leftovers, rendered, written } from "./texts.mjs";

const [old, commit] = process.argv.slice(2),
  files = {};
for (const { file, text } of written(old)) {
  files[file] ??= [];
  if (!files[file].includes(text)) files[file].push(text);
}
writeFileSync(
  "wording/copy.json",
  JSON.stringify({ commit, files, written: rendered(old) }, null, 2),
);
console.log(
  Object.values(files).flat().length +
    " sentences saved from " +
    commit.slice(0, 7),
);
const parts = Object.fromEntries(
    await Promise.all(names.map(async (k) => [k, await import(`./${k}.mjs`)])),
  ),
  left = leftovers(".", parts);
for (const part of names) {
  const file = `wording/${part}.mjs`,
    n = left.filter((v) => v.part === part).length;
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(
      /^export const most = \d+;$/m,
      `export const most = ${n};`,
    ),
  );
  console.log(part + ": " + n + " left over");
}
