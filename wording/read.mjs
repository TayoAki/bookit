// Reads every sentence a person may see out of a source file, as it reads with a store's
// words in it. Nothing is run: `Your ${our.booking} is ready` in the code gives "Your zorble
// is ready", whatever is not a word of the store gives […], and a choice between two texts
// gives both. So each error, label and hint counts, also the ones no test ever triggers.
//
// It knows the words by name: write our.booking, our.a("thing") and our.count(n, "booking")
// where the word stands. A word that was put into another variable first is not seen here.
import * as babel from "prettier/plugins/babel";
import { heading, words } from "../app/words.js";

const GAP = "[…]";
const MANY = 48; // different readings of one sentence, at most

// What takes a name or a key and shows it to nobody.
const quiet = new Set(
  (
    "includes startsWith endsWith indexOf lastIndexOf findIndex has get getAll delete test split " +
    "querySelector querySelectorAll getElementById closest matches getAttribute setAttribute " +
    "removeAttribute addEventListener removeEventListener getItem setItem removeItem hasOwn " +
    "query audit fetch import require hash show go titled fold createElement getContext"
  ).split(" "),
);
const hidden = new Set(
  (
    "className class id name type value defaultValue key href src htmlFor role method target rel " +
    "inputMode autoComplete autoCapitalize form accept encType style theme mode kind op tab ref " +
    "aria-controls aria-labelledby aria-describedby aria-live aria-current lang color saveOp first"
  ).split(" "),
);
// Code, not language: a query, an address, a name without a space.
const code = (s) =>
  !/\p{L}/u.test(s.replaceAll(GAP, "")) ||
  /^[?&]\w+=/.test(s) ||
  (!/\s/.test(s.trim()) &&
    /^([a-z#/.]|\[…\])[\w$.:/#@?&=…[\]-]*$/.test(s.trim())) ||
  /\$\d|->>?|::\w|\bselect\b.+\bfrom\b|^\s*(insert into|delete from|update \w+ set|(left )?join \w+ (on|using))\b/i.test(
    s.replaceAll(GAP, "x"),
  );
const entities = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: "\u00a0",
  rarr: "→",
};
// Text between tags the way React reads it: a line break and the spaces around it are gone.
const jsxText = (v) => {
  const lines = v.split("\n");
  return lines
    .map((line, i) => {
      if (i) line = line.replace(/^[ \t]+/, "");
      return i < lines.length - 1 ? line.replace(/[ \t]+$/, "") : line;
    })
    .filter(Boolean)
    .join(" ")
    .replace(/&(\w+);/g, (all, k) => entities[k] ?? all);
};
const known = (node, name) => node?.type === "Identifier" && node.name === name;

// [{ text, at, line, region, seen }], one for each way a sentence can read, with the same
// `at` (its place in the file). `region` is the path of the functions around it, and "shop"
// for what is inside `if (shop)`. `our` are the words to read it with.
export function sentences(source, file, our = words()) {
  const ast = babel.parsers.babel.parse(source, { filepath: file }),
    found = [];
  let shopEnds = 0;
  const fail = (node, message) => {
    throw Error(`${file}:${node.loc.start.line} ${message}`);
  };
  const isOurs = (node) =>
    known(node, "our") ||
    (node?.type === "CallExpression" && known(node.callee, "words"));
  const word = (node, name) => {
    if (typeof our[name] === "string") return our[name];
    fail(node, `our.${name} is not one of the words (app/words.js)`);
  };
  // Every way this expression can read, and the parts that have texts of their own.
  function read(node) {
    const none = { said: [GAP], inside: [node], text: false };
    if (!node) return { said: [""], inside: [], text: false };
    const both = (a, b, join) => {
      const said = [];
      for (const x of a.said)
        for (const y of b.said) if (said.length < MANY) said.push(join(x, y));
      return {
        said: [...new Set(said)],
        inside: [...a.inside, ...b.inside],
        text: a.text || b.text,
      };
    };
    const plus = (a, b) => both(a, b, (x, y) => x + y);
    const either = (a, b) => ({
      said: [...new Set([...a.said, ...b.said])].slice(0, MANY),
      inside: [...a.inside, ...b.inside],
      text: a.text || b.text,
    });
    const plain = (v) => ({ said: [v], inside: [], text: true });
    switch (node.type) {
      case "StringLiteral":
        return plain(node.value);
      case "JSXText":
        return plain(jsxText(node.value));
      case "TemplateLiteral":
        return node.quasis.reduce((all, q, i) => {
          const next = plus(all, plain(q.value.cooked));
          return i < node.expressions.length
            ? plus(next, read(node.expressions[i]))
            : next;
        }, plain(""));
      case "BinaryExpression":
        if (node.operator !== "+") return none;
        return plus(read(node.left), read(node.right));
      case "ConditionalExpression": {
        const all = either(read(node.consequent), read(node.alternate));
        return all.text ? { ...all, inside: [node.test, ...all.inside] } : none;
      }
      case "LogicalExpression": {
        const right = read(node.right),
          left = read(node.left);
        if (!right.text && !left.text) return none;
        if (node.operator === "&&")
          return either(
            { said: [""], inside: [node.left], text: false },
            right,
          );
        return either(left, right);
      }
      case "MemberExpression":
        return !node.computed && isOurs(node.object)
          ? plain(word(node, node.property.name))
          : none;
      case "CallExpression": {
        const { callee, arguments: args } = node;
        if (known(callee, "heading") && isOurs(args[0]))
          return plain(heading(our));
        if (callee.type !== "MemberExpression" || !isOurs(callee.object))
          return none;
        const name = callee.property.name,
          at = name === "count" ? 1 : 0,
          k = args[at]?.value;
        if (typeof our[name] !== "function")
          fail(node, `our.${name}() is not there (app/words.js)`);
        if (typeof k !== "string" || typeof our[k] !== "string")
          fail(
            node,
            `our.${name}() needs the name of a word, such as "booking"`,
          );
        if (name !== "count") return plain(our[name](k));
        const said = [1, 2].map((n) => our.count(n, k).replace(/^\d/, GAP));
        return { said, inside: [args[0]], text: true };
      }
      case "JSXExpressionContainer":
        return node.expression.type === "JSXEmptyExpression"
          ? plain("")
          : read(node.expression);
      case "ParenthesizedExpression":
      case "TemplateElement":
        return none;
      default:
        return none;
    }
  }
  const keep = (node, said, region, seen) => {
    for (const v of said) {
      const text = v.replace(/\s+/g, " ").trim();
      if (text && !code(text))
        found.push({
          text,
          at: node.start,
          line: node.loc.start.line,
          region,
          seen,
        });
    }
  };
  // `seen` is false inside what nobody reads, such as a name that is compared.
  function visit(node, region, seen = true) {
    if (!node || typeof node.type !== "string") return;
    const go = (v, on = seen, where = region) =>
      Array.isArray(v)
        ? v.forEach((x) => visit(x, where, on))
        : visit(v, where, on);
    switch (node.type) {
      case "ImportDeclaration":
      case "ExportAllDeclaration":
        return;
      case "ExportNamedDeclaration":
        return go(node.declaration);
      case "FunctionDeclaration":
        return go([...node.params, node.body], seen, [
          ...region,
          node.id?.name || "default",
        ]);
      case "VariableDeclarator": {
        const f = /Function/.test(node.init?.type || "");
        return go(node.init, seen, f ? [...region, node.id.name] : region);
      }
      case "IfStatement":
        if (known(node.test, "shop") && region.join() === "App")
          shopEnds = node.loc.end.line;
        go(node.test, false);
        go(
          node.consequent,
          seen,
          known(node.test, "shop") ? [...region, "shop"] : region,
        );
        return go(node.alternate);
      case "SwitchCase":
        go(node.test, false);
        return go(node.consequent);
      case "ObjectProperty":
        if (node.computed) go(node.key);
        return go(node.value);
      case "JSXElement":
      case "JSXFragment": {
        go(node.openingElement?.attributes);
        const said = node.children.reduce(
          (all, child) => {
            const v = /^JSX(Element|Fragment)$/.test(child.type)
              ? { said: [GAP], inside: [child] }
              : read(child);
            const next = [];
            for (const x of all.said)
              for (const y of v.said) if (next.length < MANY) next.push(x + y);
            return {
              said: [...new Set(next)],
              inside: [...all.inside, ...v.inside],
            };
          },
          { said: [""], inside: [] },
        );
        keep(node, said.said, region, seen);
        return go(
          said.inside.map((v) =>
            v.type === "JSXExpressionContainer" ? v.expression : v,
          ),
        );
      }
      case "JSXAttribute": {
        const name = node.name.name?.name || node.name.name;
        return go(
          node.value,
          seen && !hidden.has(name) && !/^data-/.test(name),
        );
      }
      case "JSXExpressionContainer":
        return go(node.expression);
    }
    const { said, inside, text } = read(node);
    if (text) {
      keep(node, said, region, seen);
      return go(inside);
    }
    if (node.type === "BinaryExpression" && node.operator !== "+")
      return go([node.left, node.right], false);
    if (/CallExpression$|^NewExpression$/.test(node.type)) {
      const { callee, arguments: args } = node,
        name = callee.property?.name || callee.name,
        console = known(callee.object, "console");
      // ["Customer", "Order"].includes(v) compares its list too.
      go(
        callee,
        seen && !(quiet.has(name) && callee.object?.type === "ArrayExpression"),
      );
      return args.forEach((v) =>
        go(
          v,
          // The words of a text or an email that a link starts: "sms:…&body=".
          name === "encodeURIComponent" ||
            (seen &&
              !console &&
              !(quiet.has(name) && !/Function/.test(v.type))),
        ),
      );
    }
    for (const [k, v] of Object.entries(node))
      if (
        v &&
        typeof v === "object" &&
        !["loc", "extra", "tokens", "comments"].includes(k)
      )
        go(v);
  }
  visit(ast.program, []);
  found.shopEnds = shopEnds;
  return found;
}
// The words a store with its own words should not come across.
export const usual =
  /\b(rent|rents|rented|renter|renters|renting|rental|rentals|equipment|customer|customers)\b/i;
