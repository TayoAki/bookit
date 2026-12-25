// The list of the store page (app/lib.js): which items stand under which heading and in what
// order, how two spellings of one heading are kept as one, and what the settings keep of it.
import assert from "node:assert/strict";
import {
  categoryFor,
  cleanSections,
  headingsOf,
  respelled,
  sectionsOf,
} from "./app/lib.js";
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

console.log("The store lists its items under the headings its owner chose");
