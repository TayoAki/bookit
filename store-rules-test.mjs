// The list of the store page (app/lib.js): which items stand under which heading and in what
// order, how two spellings of one heading are kept as one, and what the settings keep of it.
// And its looks (app/look.js): text that can be read on each theme, the letters that come with
// Relay, and the name under the icon on a phone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import {
  categoryFor,
  cleanSections,
  headingsOf,
  readable,
  respelled,
  sectionsOf,
} from "./app/lib.js";
import {
  fonts,
  groundOf,
  iconUrl,
  manifestUrl,
  shortName,
  themes,
} from "./app/look.js";
let last = 0;
const item = (name, category, more) => ({
    id: ++last,
    name,
    category,
    rate: 100 * last,
    ...more,
  }),
  // "Tents: Marquee, Sail" for each heading.
  read = (products, settings = {}) =>
    sectionsOf(products, settings).map(
      (v) => v.name + ": " + v.items.map((p) => p.name).join(", "),
    ),
  chair = item("Chair", "Tables and chairs"),
  castle = item("Castle", "Inflatables"),
  bench = item("Bench", "Tables and chairs"),
  rope = item("Rope", "Equipment"),
  slide = item("Slide", "Inflatables"),
  sail = item("Sail", "Tents"),
  all = [chair, castle, bench, rope, slide, sail];

// ---- A store that never set anything: in the order they turn up, and last what nobody sorted
assert.deepEqual(read(all), [
  "Tables and chairs: Chair, Bench",
  "Inflatables: Castle, Slide",
  "Tents: Sail",
  "Other equipment: Rope",
]);
assert.deepEqual(read(all, { sections: {} }), read(all));
// In the store's own words.
assert.equal(
  sectionsOf(all, { words: { things: "decor" } }).at(-1).name,
  "Other decor",
);
// An item from before there was a category, or with nothing in it.
assert.deepEqual(read([item("Old"), item("Bare", " "), castle]), [
  "Inflatables: Castle",
  "Other equipment: Old, Bare",
]);
// One heading or none is one section, and the page shows no name for that.
assert.equal(sectionsOf([castle, slide], {}).length, 1);
assert.equal(sectionsOf([rope], {}).length, 1);
assert.deepEqual(sectionsOf([], {}), []);

// ---- The owner's order. What is not in it follows, and what nobody sorted stays last
const order = (...names) => ({ sections: { hide: false, order: names } });
assert.deepEqual(
  read(all, order("Tents", "Gone", "inflatables ")).map((v) => v.split(":")[0]),
  ["Tents", "Inflatables", "Tables and chairs", "Other equipment"],
);
assert.deepEqual(
  read(all, order("Equipment", "Other equipment", "Tents")).map(
    (v) => v.split(":")[0],
  ),
  ["Tents", "Tables and chairs", "Inflatables", "Other equipment"],
);
// Without headings it is the list it was, with nothing at the end.
assert.deepEqual(read(all, { sections: { hide: true, order: ["Tents"] } }), [
  ": Chair, Castle, Bench, Rope, Slide, Sail",
]);

// ---- Sorted as the owner chose, inside each heading
for (const [sort, first] of [
  ["Default", "Chair, Bench"],
  ["Name", "Bench, Chair"],
  ["Newest", "Bench, Chair"],
  ["Price ascending", "Chair, Bench"],
  ["Price descending", "Bench, Chair"],
])
  assert.equal(
    read(all, { sort, ...order("Tables and chairs") })[0],
    "Tables and chairs: " + first,
    sort,
  );
// Looking at a store changes nothing in it.
assert.deepEqual(
  all.map((p) => p.name),
  ["Chair", "Castle", "Bench", "Rope", "Slide", "Sail"],
);

// ---- The variations of one item stay together, under the heading of the first of them
{
  const cloth = (option, category, more) =>
      item("Cloth · " + option, category, {
        family: "f1",
        familyName: "Cloth",
        option,
        ...more,
      }),
    red = cloth("Red", "Linens", { rate: 900 }),
    blue = cloth("Blue", "Linens", { rate: 1 }),
    gold = cloth("Gold", "Weddings", { rate: 950 }),
    list = [red, chair, blue, gold];
  assert.deepEqual(read(list), [
    "Linens: Cloth · Red, Cloth · Blue, Cloth · Gold",
    "Tables and chairs: Chair",
  ]);
  assert.deepEqual(read(list, { sort: "Price ascending" }), [
    "Linens: Cloth · Blue, Cloth · Red, Cloth · Gold",
    "Tables and chairs: Chair",
  ]);
}

// ---- Two spellings that differ in capitals or spaces are one heading
const mixed = [
  item("A", "Party  tents"),
  item("B", "party tents"),
  item("C", "Party tents "),
  castle,
];
assert.deepEqual(read(mixed), ["Party tents: A, B, C", "Inflatables: Castle"]);
assert.deepEqual(headingsOf([rope, ...mixed]), ["Party tents", "Inflatables"]);
for (const [typed, was, saved, why] of [
  [
    "inflatables",
    null,
    "Inflatables",
    "a new item takes the spelling there is",
  ],
  [" TABLES  and chairs ", castle, "Tables and chairs", "so does a moved one"],
  ["party tents", null, "party tents", "one of two that are there stays"],
  ["PARTY TENTS", null, "Party  tents", "a third one is the first of them"],
  ["Trade shows", castle, "Trade shows", "a new heading is as typed"],
  ["INFLATABLES", castle, "INFLATABLES", "their own, written another way"],
  ["party tents", mixed[1], "party tents", "saved again without a change"],
  ["Party  tents", mixed[0], "Party  tents", "nor are its spaces touched then"],
  ["", castle, "Equipment", "emptied"],
  ["", null, "Equipment", "never filled in"],
  ["equipment", null, "Equipment", "what Relay calls that itself"],
])
  assert.equal(
    categoryFor([...all, ...mixed], typed, was || undefined),
    saved,
    why,
  );
assert.ok(respelled("Tents", "tents") && respelled("A  b", "A b"));
assert.ok(!respelled("Tents", "Tents") && !respelled("Tents", "Tent"));

// ---- What the settings keep: headings that there are, each once, as the items have them
assert.deepEqual(
  cleanSections(
    { hide: "yes", order: ["tents", "Gone", "Tents", 7, null, "Equipment"] },
    all,
  ),
  { hide: true, order: ["Tents"] },
);
for (const nothing of [null, undefined, {}, [], "x", { order: "Tents" }])
  assert.deepEqual(cleanSections(nothing, all), { hide: false, order: [] });

// ---- The colors of a theme, as style.css has them
const css = readFileSync("app/style.css", "utf8"),
  colors = (rule) =>
    Object.fromEntries(
      css
        .match(
          new RegExp(
            "\\n" + rule.replace(/[.()]/g, "\\$&") + " \\{(.*?)\\n\\}",
            "s",
          ),
        )[1]
        .matchAll(/--([\w-]+): (#\w{3,6});/g)
        .map(([, k, v]) => [k, v.length === 4 ? v.replace(/\w/g, "$&$&") : v]),
    ),
  light = (hex) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0),
  contrast = (a, b) => {
    const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  },
  plain = colors("html"),
  party = { ...plain, ...colors("html:has(.Party)") };
for (const [name, c] of Object.entries({ plain, party }))
  for (const ground of ["page", "card", "sunken"]) {
    for (const text of ["ink", "muted", "good", "warn", "bad"])
      assert.ok(contrast(c[text], c[ground]) >= 4.5, [name, text, ground]);
    assert.ok(contrast(c.edge, c[ground]) >= 2.9, [name, "edge", ground]);
  }
assert.equal(groundOf("Party"), party.page);
assert.equal(groundOf("Studio"), plain.card);
assert.equal(groundOf(), plain.card);
// The owner's own color, as buttons with white on them and as words on the page.
for (const accent of ["#ffee00", "#ff66cc", "#5b2ad1", "#00ffcc", "#ffffff"])
  for (const ground of [plain.page, party.page, "#ffffff"])
    assert.ok(contrast(readable(accent), ground) >= 4.5, [accent, ground]);
// Every theme and choice of letters but the first of each does something.
for (const name of [...themes, ...fonts].filter(
  (v) => v !== themes[0] && v !== fonts[0],
))
  assert.match(
    css + readFileSync("app/shop.css", "utf8"),
    new RegExp("\\.tenant\\." + name + "\\b"),
  );

// ---- The letters of "Playful": what is no letter of theirs comes from the next font
const files = ["titan-one", "titan-one-ext"].map((name) =>
    readFileSync("public/" + name + ".woff2"),
  ),
  drawn = files.map((v) => fontkit.create(v)),
  written =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 &.,!?'’-–()/$€£" +
    "ÄÖÜäöüß" +
    "ÁÉÍÓÚÑÜáéíóúñü¡¿" +
    "ĄĆĘŁŃÓŚŹŻąćęłńóśźż" +
    "ÀÂÇÈÉÊËÎÏÔŒÙÛàâçèéêëîïôœùû";
assert.deepEqual(
  [...written].filter(
    (c) => !drawn.some((f) => f.hasGlyphForCodePoint(c.codePointAt(0))),
  ),
  [],
);
assert.ok(files.every((v) => v.length < 40_000));
assert.match(readFileSync("public/titan-one-license.txt", "utf8"), /SIL OPEN/);

// ---- On a phone's home screen
for (const [name, short] of [
  ["Sunny Day Party Rentals", "Sunny Day"],
  ["Balloons & Bounce Houses", "Balloons"],
  ["Bounce & Co", "Bounce & Co"],
  ["  Party   Place ", "Party Place"],
  ["Hüpfburgenverleih Müller", "Hüpfburgenverleih"],
  ["", ""],
])
  assert.equal(shortName(name), short);
assert.equal(shortName(undefined), "");
assert.equal(manifestUrl("a&b"), "/store/manifest?shop=a%26b");
assert.equal(manifestUrl("a", true), "/store/manifest");
assert.equal(iconUrl("a", false, 180), "/store/icon?shop=a&size=180");
assert.equal(iconUrl("a", true, 192, "x"), "/store/icon?size=192&v=x");

console.log(
  "The store lists its items under the headings its owner chose, and can be read in every look",
);
