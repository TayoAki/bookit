// The list of the store page (app/lib.js): which items stand under which heading and in what
// order, how two spellings of one heading are kept as one, and what the settings keep of it.
// And its looks (app/look.js): text that can be read on each theme, the letters that come with
// Relay, and the name under the icon on a phone.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import {
  ACCENT,
  categoryFor,
  cleanSections,
  headingsOf,
  readable,
  respelled,
  sectionsOf,
} from "./app/lib.js";
import {
  colorsOf,
  fonts,
  groundOf,
  iconUrl,
  manifestUrl,
  shortName,
  themes,
} from "./app/look.js";
import { lowest, softly } from "./app/shop.js";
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

// ---- The values of the look, which stand in the first part of style.css and nowhere else
const css = readFileSync("app/style.css", "utf8"),
  END = "/* ---- End of the values */",
  values = css.slice(0, css.indexOf(END)),
  colors = (rule) =>
    Object.fromEntries(
      values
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
  };
assert.ok(values.length > 3000, "the values end at " + END);
// What an element gets in the code, as style={{ "--steps": 3 }}.
const inline = readdirSync("app", { recursive: true })
  .filter((f) => /\.jsx?$/.test(f))
  .flatMap((f) => readFileSync("app/" + f, "utf8").match(/"--[\w-]+"/g) || [])
  .map((v) => v.slice(1, -1));
// Comments may name a color, and a mask is no color: how dark it is says how much is seen.
const sheets = readdirSync("app", { recursive: true }).filter(
  (f) => f.endsWith(".css") && f !== "contracts.css",
);
assert.ok(sheets.length >= 6, sheets);
for (const file of sheets) {
  const text = readFileSync("app/" + file, "utf8"),
    rest = text
      .slice(file === "style.css" ? text.indexOf(END) + END.length : 0)
      .replace(/\/\*.*?\*\//gs, "")
      .replace(/(-webkit-)?mask(-image)?:[^;]*;/g, "");
  assert.deepEqual(
    rest.match(/#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(/gi) || [],
    [],
    file + " has a color of its own",
  );
  // A name that no rule gives a value would leave its place without a color. What several
  // sheets use stands in style.css.
  const known = new Set([
    ...inline,
    ...[css, text].flatMap((v) =>
      [...v.matchAll(/(--[\w-]+):/g)].map((v) => v[1]),
    ),
  ]);
  assert.deepEqual(
    [...rest.matchAll(/var\((--[\w-]+)/g)]
      .map((v) => v[1])
      .filter((v) => !known.has(v)),
    [],
    file + " uses a value that is not there",
  );
}
// Every theme can be read, and a phone above the page has the color of the page.
const plain = colors("html"),
  looks = {
    Studio: plain,
    Party: { ...plain, ...colors("html:has(.Party, .crew)") },
    Ink: { ...plain, ...colors("html:has(.Ink)") },
    Meadow: { ...plain, ...colors("html:has(.Meadow)") },
  };
assert.deepEqual(Object.keys(looks).sort(), [...themes].sort());
for (const [name, c] of Object.entries(looks)) {
  for (const ground of ["page", "card", "sunken"]) {
    for (const text of ["ink", "muted", "good", "warn", "bad", "second"])
      assert.ok(contrast(c[text], c[ground]) >= 4.5, [name, text, ground]);
    assert.ok(contrast(c.edge, c[ground]) >= 3, [name, "edge", ground]);
  }
  assert.equal(groundOf(name), c.page);
}
assert.equal(groundOf(), plain.page);
for (const [text, ground] of [
  ["muted", "tint"],
  ["link", "tint-deep"],
  ["accent", "tint-button"],
  ["second", "tint-icon"],
  ["violet", "violet-tint"],
  ["good", "good-tint"],
  ["warn", "warn-tint"],
  ["note", "note-tint"],
  ["bad", "bad-tint"],
  ["quiet", "quiet-tint"],
  ["face-ink", "face"],
  ["dark-text", "dark"],
  ["dark-text", "dark-on"],
  ["dark-text", "dark-card"],
  ["dark-count", "dark-on"],
])
  assert.ok(contrast(plain[text], plain[ground]) >= 4.5, [text, ground]);
// The owner's own color, as buttons with white on them, as words on the page and as words on
// the tints that come from it. Relay's own is the one in style.css, with all that belongs to it.
assert.equal(ACCENT, plain.accent);
assert.deepEqual([colorsOf(ACCENT), colorsOf(""), colorsOf()], [{}, {}, {}]);
for (const accent of ["#ffee00", "#ff66cc", "#5b2ad1", "#00ffcc", "#ffffff"]) {
  for (const { page } of [...Object.values(looks), { page: "#ffffff" }])
    assert.ok(contrast(readable(accent), page) >= 4.5, [accent, page]);
  const own = colorsOf(accent);
  assert.deepEqual(
    Object.keys(own).filter((k) => !css.includes("  " + k + ":")),
    [],
  );
  assert.ok(contrast(own["--accent"], "#ffffff") >= 4.5, accent);
  for (const [text, ground] of [
    ["link", "tint"],
    ["link", "tint-deep"],
    ["second", "tint-icon"],
    ["violet", "violet-tint"],
  ])
    assert.ok(contrast(own["--" + text], own["--" + ground]) >= 4.5, [
      accent,
      text,
      ground,
    ]);
}
// Where a rule sets words on a ground of their own, they can be read in every theme and with
// every accent color.
{
  const every = Object.entries(looks).flatMap(([name, look]) =>
      ["", "#ffee00", "#ffe100", "#ff66cc", "#00ffcc", "#e4572e"].map(
        (accent) => [
          name + " " + accent,
          {
            ...look,
            ...Object.fromEntries(
              Object.entries(colorsOf(accent)).map(([k, v]) => [k.slice(2), v]),
            ),
          },
        ],
      ),
    ),
    pale = [];
  let pairs = 0;
  for (const file of sheets)
    for (const [, rule] of readFileSync("app/" + file, "utf8")
      .replace(/\/\*.*?\*\//gs, "")
      .matchAll(/\{([^{}]*)\}/g)) {
      const words = rule.match(/(?:^|[;\s])color: var\(--([\w-]+)\)/)?.[1],
        ground = rule.match(/background(?:-color)?: var\(--([\w-]+)\);/)?.[1];
      if (!plain[words] || !plain[ground]) continue;
      pairs++;
      for (const [name, c] of every)
        // On the mark stands an arrow and no word.
        if (contrast(c[words], c[ground]) < (ground === "mark" ? 3 : 4.5))
          pale.push(file + ": " + words + " on " + ground + " in " + name);
    }
  assert.ok(pairs > 30, "found only " + pairs);
  // The banner of a store without a photo.
  for (const name of ["Ink", "Meadow"]) {
    const { hero, "hero-ink": ink = plain["on-accent"] } = colors(
      ".tenant." + name,
    );
    assert.ok(contrast(ink, hero) >= 4.5, name);
  }
  assert.deepEqual([...new Set(pale)], []);
}
// Every theme and choice of letters is another look than the first, which is the list above.
for (const name of themes.slice(1))
  assert.notDeepEqual(looks[name], looks[themes[0]], name);
for (const name of fonts.slice(1))
  assert.match(
    values,
    new RegExp("\\.tenant\\." + name + " \\{\\s*--head: (?!var\\(--text)"),
  );

// ---- The letters of the whole app, which come with Relay as well: also those of names in
// Polish, Czech or Turkish, and what stands between amounts and times
{
  const files = ["inter", "inter-ext"].map((name) =>
      readFileSync("public/" + name + ".woff2"),
    ),
    drawn = files.map((v) => fontkit.create(v)),
    [first] = drawn;
  assert.deepEqual(
    [
      ..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 &.,!?'’“”-–()/$€£·×…",
    ].filter((c) => !first.hasGlyphForCodePoint(c.codePointAt(0))),
    [],
    "the first file has all of English",
  );
  assert.deepEqual(
    [
      ..."ÄÖÜäöüßÁÉÍÓÚÑáéíóúñ¡¿ĄĆĘŁŃŚŹŻąćęłńśźżČĎĚŇŘŠŤŮŽčďěňřšťůžĞİŞğış₹₺₪",
    ].filter(
      (c) => !drawn.some((f) => f.hasGlyphForCodePoint(c.codePointAt(0))),
    ),
    [],
  );
  assert.ok(files[0].length < 60_000 && files[1].length < 100_000);
  assert.match(readFileSync("public/inter-license.txt", "utf8"), /SIL OPEN/);
  for (const name of ["inter", "inter-ext", "titan-one", "titan-one-ext"])
    assert.ok(values.includes("url(/" + name + ".woff2)"), name);
}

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

// ---- What a tile of the first screen says: "From $5"
{
  const at = (rate, unit = "", more = {}) =>
    item("Thing", "Things", { rate, unit, stock: 3, ...more });
  // A chair is a thing somebody can have for its price, and a foot of garland is not.
  assert.equal(lowest([at(500, "chair"), at(900)]), 500);
  assert.equal(lowest([at(100, "foot"), at(6500)]), 6500);
  assert.equal(lowest([at(100, "sq ft"), at(6500, "garland")]), 6500);
  assert.equal(lowest([at(100, "foot"), at(300, "yard")]), 100);
  // Nor is what is gone, free or not there.
  assert.equal(lowest([at(500, "", { stock: 0 }), at(0), at(900)]), 900);
  assert.equal(lowest([at(700, "", { stock: 0, service: true })]), 700);
  assert.equal(lowest([]), 0);
}

// ---- A very long word may break between two syllables, and no other word is touched
{
  const shown = (name) => softly(name).replaceAll("\u00ad", "|");
  assert.equal(shown("Hüpfburgenverleih"), "Hüpf|bur|gen|ver|leih");
  assert.equal(
    shown("Donaudampfschifffahrt XL"),
    "Donau|dampf|schiff|fahrt XL",
  );
  assert.equal(shown("Wasserrutschenverleih"), "Was|ser|rut|schen|ver|leih");
  for (const name of ["Classic bounce house", "Congratulations", "", undefined])
    assert.equal(softly(name), name || "");
  // What somebody reads is the same name.
  assert.equal(
    softly("Kindergeburtstagsparty").replaceAll("\u00ad", ""),
    "Kindergeburtstagsparty",
  );
}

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
