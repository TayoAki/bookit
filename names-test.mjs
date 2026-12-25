// Names that are used and never defined. A build does not find them, and the page breaks only
// for whoever presses the button. And imports that find another file on a Mac.
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { posix } from "node:path";
const require = createRequire(import.meta.url),
  { parse } = require("next/dist/compiled/babel/parser"),
  traverse = require("next/dist/compiled/babel/traverse").default;
// What browsers, Node and React's compiler bring along.
const browser =
    "window document location history navigator sessionStorage localStorage screen alert confirm prompt open close scrollTo requestAnimationFrame cancelAnimationFrame matchMedia getSelection getComputedStyle Image Option FileReader Node Element HTMLElement History Event KeyboardEvent MouseEvent CustomEvent MutationObserver ResizeObserver IntersectionObserver DOMParser innerWidth innerHeight devicePixelRatio addEventListener removeEventListener CSS",
  both =
    "undefined arguments fetch URL URLSearchParams Request Response Headers FormData Blob File AbortController AbortSignal TextEncoder TextDecoder ReadableStream TransformStream WritableStream DecompressionStream CompressionStream crypto performance queueMicrotask setTimeout clearTimeout setInterval clearInterval setImmediate structuredClone btoa atob console process Buffer",
  known = new Set([
    ...Object.getOwnPropertyNames(globalThis),
    ...(browser + " " + both).split(" "),
  ]);
const missing = [],
  mixed = [];
let files = 0;
// On the disk of a Mac "./Photos" also fits photos.js, and .js is tried first. The build then
// takes that one without a word, and the pages break. The ending in the import settles it.
const endings = [".js", ".mjs", ".jsx"];
function settled(file, code) {
  for (const [, from] of code.matchAll(
    /(?:\bfrom|\bimport)\s*\(?\s*["'](\.[^"']*)["']/g,
  )) {
    const at = posix.join(posix.dirname(file), from),
      there = readdirSync(posix.dirname(at)),
      name = posix.basename(at),
      first = (same) =>
        ["", ...endings]
          .map((end) => there.find((v) => same(v) === same(name + end)))
          .find((v) => v && /\.\w+$/.test(v));
    if (first((v) => v) !== first((v) => v.toLowerCase()))
      mixed.push(`${file} ${from}`);
  }
}
for (const folder of ["app", "server"])
  for (const name of readdirSync(folder, { recursive: true })) {
    if (!/\.(js|jsx|mjs)$/.test(name)) continue;
    const file = folder + "/" + name;
    files++;
    const code = readFileSync(file, "utf8");
    settled(file, code);
    traverse(
      parse(code, {
        sourceType: "module",
        plugins: ["jsx"],
      }),
      {
        Program(path) {
          path.stop();
          for (const [name, node] of Object.entries(path.scope.globals))
            if (!known.has(name))
              missing.push(`${file}:${node.loc.start.line} ${name}`);
        },
      },
    );
  }
if (missing.length) {
  console.log("Not defined:\n" + missing.join("\n"));
  process.exit(1);
}
if (mixed.length) {
  console.log(
    "Another file on a disk that takes capitals and small letters for the same:\n" +
      mixed.join("\n"),
  );
  process.exit(1);
}
console.log(
  `Names: every one in ${files} files is defined, and every import finds its file on a Mac too`,
);
