// Names that are used and never defined. A build does not find them, and the page breaks only
// for whoever presses the button. And imports that find another file on a Mac.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix } from "node:path";
const require = createRequire(import.meta.url),
  { parse } = require("next/dist/compiled/babel/parser"),
  traverse = require("next/dist/compiled/babel/traverse").default;
// What browsers, Node and React's compiler bring along.
const browser =
    "window document location history navigator sessionStorage localStorage screen alert confirm prompt open close scrollTo scrollY requestAnimationFrame cancelAnimationFrame matchMedia getSelection getComputedStyle Image Option FileReader Node Element HTMLElement History Event KeyboardEvent MouseEvent CustomEvent MutationObserver ResizeObserver IntersectionObserver DOMParser innerWidth innerHeight devicePixelRatio addEventListener removeEventListener CSS",
  both =
    "undefined arguments fetch URL URLSearchParams Request Response Headers FormData Blob File AbortController AbortSignal TextEncoder TextDecoder ReadableStream TransformStream WritableStream DecompressionStream CompressionStream crypto performance queueMicrotask setTimeout clearTimeout setInterval clearInterval setImmediate structuredClone btoa atob console process Buffer",
  known = new Set([
    ...Object.getOwnPropertyNames(globalThis),
    ...(browser + " " + both).split(" "),
  ]);
const missing = [],
  mixed = [],
  full = [];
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
          for (const [name, node] of Object.entries(path.scope.globals))
            if (!known.has(name))
              missing.push(`${file}:${node.loc.start.line} ${name}`);
        },
        // An iPhone shows its whole keyboard for a number that does not ask for the digits.
        // They have no minus, so a field that takes one below zero does without.
        JSXOpeningElement({ node }) {
          if (node.name.name !== "input") return;
          const has = (k) => {
            const v = node.attributes.find((v) => v.name?.name === k)?.value;
            return v ? code.slice(v.start, v.end) : "";
          };
          if (
            has("type").includes('"number"') &&
            !has("inputMode") &&
            !has("min").includes("-")
          )
            full.push(`${file}:${node.loc.start.line}`);
        },
      },
    );
  }
// A visitor of a store does not get the staff's screens (app/staff.js), so the store's part of
// app/page.jsx breaks with one of them, and so does a helper it uses. Not followed is what asks
// for them before it shows one, or is for the staff alone.
const strays = [];
traverse(
  parse(readFileSync("app/page.jsx", "utf8"), {
    sourceType: "module",
    plugins: ["jsx"],
  }),
  {
    FunctionDeclaration(app) {
      if (app.node.id.name !== "App") return;
      const seen = new Set(
          ["send", "load", "renew"].map((k) => app.scope.bindings[k]),
        ),
        staff = app.scope.getBinding("staff"),
        store = app
          .get("body.body")
          .find((p) => p.isIfStatement() && p.node.test.name === "shop"),
        follow = (path, from) =>
          path.traverse({
            ReferencedIdentifier({ node, parent, scope }) {
              const used = scope.getBinding(node.name);
              if (
                used === staff &&
                ![undefined, "SignIn", "Elsewhere"].includes(
                  parent.property?.name,
                )
              )
                strays.push(
                  `${node.loc.start.line} ${parent.property.name} (${from})`,
                );
              else if (
                [app.scope, app.scope.parent].includes(used?.scope) &&
                !seen.has(used)
              ) {
                seen.add(used);
                follow(used.path, node.name);
              }
            },
          });
      assert(staff && store, "app/page.jsx has no `staff` or no `if (shop)`");
      follow(store, "store");
    },
  },
);
// The same for whole files: what a store's page imports comes along with it, and so do the rules
// of a style sheet. The screens in app/staff.js are asked for later, and so are their rules.
{
  const from = (file) =>
      parse(readFileSync(file, "utf8"), {
        sourceType: "module",
        plugins: ["jsx"],
      })
        .program.body.filter((v) => v.source)
        .map((v) => v.source.value)
        .filter((v) => v.startsWith("."))
        .map((v) =>
          ["", ".js", ".jsx"]
            .map((end) => join(dirname(file), v) + end)
            .find((v) => existsSync(v) && !statSync(v).isDirectory()),
        ),
    late = new Set([
      ...from("app/staff.js"),
      "app/office.css",
      "app/field.css",
    ]),
    way = new Map([["app/page.jsx", "app/page.jsx"]]);
  for (const [file, path] of way)
    if (/\.jsx?$/.test(file))
      for (const next of from(file))
        if (late.has(next)) strays.push(path + " > " + next);
        else if (!way.has(next)) way.set(next, path + " > " + next);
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
if (full.length) {
  console.log(
    'Without inputMode="numeric" (or "decimal") an iPhone does not show the digits for these numbers:\n' +
      full.join("\n"),
  );
  process.exit(1);
}
if (strays.length) {
  console.log(
    "Only staff have these (app/staff.js), but the store uses them. Import what both need where the store does:\n" +
      strays.join("\n"),
  );
  process.exit(1);
}
console.log(
  `Names: every one in ${files} files is defined, and every import finds its file on a Mac too`,
);
