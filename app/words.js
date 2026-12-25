// The store's own words: a decorator has events and clients where Relay says rentals and
// customers. The browser and the server use the same ones. A sentence is written out in full
// with the words where they stand:
//
//   const our = words(settings);
//   `Your ${our.booking} is saved.`   `Add ${our.a("thing")}`   our.count(6, "booking")
//
// Nothing looks for words in a finished sentence, so what an owner or a customer typed is
// never touched.

// What Relay says until a store chooses otherwise. `things` is all they offer and may be
// one mass ("equipment") or many ("items"), so no sentence may need is or are after it.
const standard = Object.freeze({
  booking: "rental",
  bookings: "rentals",
  things: "equipment",
  thing: "item",
  verb: "rent",
  doing: "renting",
  person: "customer",
  people: "customers",
});
export const keys = Object.keys(standard);
export const sets = [
  { name: "Rentals", words: standard },
  {
    name: "Hire",
    words: {
      ...standard,
      booking: "hire",
      bookings: "hires",
      verb: "hire",
      doing: "hiring",
    },
  },
  {
    name: "Events",
    words: {
      booking: "event",
      bookings: "events",
      things: "items",
      thing: "item",
      verb: "book",
      doing: "booking",
      person: "client",
      people: "clients",
    },
  },
  {
    name: "Decor",
    words: {
      booking: "event",
      bookings: "events",
      things: "decor",
      thing: "item",
      verb: "book",
      doing: "booking",
      person: "client",
      people: "clients",
    },
  },
  {
    name: "Party",
    words: {
      ...standard,
      booking: "party",
      bookings: "parties",
      things: "party gear",
    },
  },
];

const bare = (word) => word.normalize("NFD").replace(/\p{M}/gu, "");
// "rental" becomes "a rental", "event" becomes "an event": by how the word sounds.
export function a(word) {
  const v = bare(word),
    // Read out letter by letter, as in "an RV" and "an LED wall".
    letters = /^[A-Z]{2,5}\b/.test(v) && !/^(VIP|DIY)\b/.test(v),
    an = letters
      ? /^[AEFHILMNORSX]/.test(v)
      : /^([aeiou]|hour|hono|honest|heir|x-)/i.test(v) &&
        !/^(uni(?![nm])|us[aeiu]|ut[ei]|eu|ewe|one\b|once\b)/i.test(v);
  return (an ? "an " : "a ") + word;
}
// Something a store reads that holds its words, such as a list of labels. `make` runs once
// for each store's words.
export const worded = (make) => {
  const made = new WeakMap();
  return (our) => {
    if (!made.has(our)) made.set(our, make(our));
    return made.get(our);
  };
};
// The usual English plural. An owner whose word goes another way writes it out.
export function plural(word) {
  const [, first, rest] = word.match(/^(.+?)( of .+)?$/) || [, word];
  return (
    first.replace(/[^ -]+$/, (v) => {
      const low = bare(v).toLowerCase();
      if (low.endsWith("person")) return v.slice(0, -4) + "ople";
      if (low.endsWith("child")) return v + "ren";
      if (/^(equipment|gear|decor|furniture|catering)$|ware$/.test(low))
        return v;
      if (/(^|wo)man$/.test(low)) return v.slice(0, -2) + "en";
      if (/[^aeiou]y$/.test(low)) return v.slice(0, -1) + "ies";
      if (/^(shel|cal|hal|lea|loa|thie|kni|li|wi)fe?$/.test(low))
        return v.replace(/fe?$/i, "ves");
      if (/[aeiou]z$/.test(low)) return v + "zes";
      if (/(ss|us|^gas|^lens|x|z|ch|sh)$/.test(low)) return v + "es";
      // It is one already.
      return low.endsWith("s") ? v : v + "s";
    }) + (rest || "")
  );
}
// "rent" becomes "renting", "hire" becomes "hiring" and "set up" becomes "setting up".
export const doing = (verb) =>
  verb.replace(/^\S+/, (v) =>
    /[^aeiou]e$|ue$/i.test(v)
      ? v.slice(0, -1) + "ing"
      : /^[^aeiou]*[aeiou][^aeiouwxy]$/i.test(v)
        ? v + v.at(-1) + "ing"
        : v + "ing",
  );
// The words that follow from another one until the owner writes their own.
export const follows = {
  bookings: ["booking", plural],
  doing: ["verb", doing],
  people: ["person", plural],
};

const capital = (word) => {
  const [first, ...rest] = word;
  return first.toUpperCase() + rest.join("");
};
function build(own) {
  const all = { ...standard, ...own };
  // More than one of the things, as in "6 items". Unlike `things` it is always a plural.
  all.items = plural(all.thing);
  // What there is to look through, as the name of a screen: "Explore rentals".
  all.goods =
    all.things === standard.things && all.booking === standard.booking
      ? "rentals"
      : all.things;
  const many = { booking: "bookings", person: "people", thing: "items" };
  for (const k of Object.keys(all))
    all[k[0].toUpperCase() + k.slice(1)] = capital(all[k]);
  return Object.freeze({
    ...all,
    // "a rental", and "A rental" where a sentence starts with it.
    a: (k) => a(all[k]),
    A: (k) => capital(a(all[k])),
    // "1 rental" and "6 rentals", for booking, person and thing.
    count: (n, k) => n + " " + all[+n === 1 ? k : many[k]],
    // Whose it is, for more than one of them: "customers'" and "people's".
    whose: (k) => all[k] + (/s$/i.test(all[k]) ? "'" : "'s"),
  });
}
const usual = build({}),
  known = new WeakMap();
// The words of a store with these settings. Made once for each settings.words.
export function words(settings) {
  const own = settings?.words;
  if (!own || typeof own !== "object") return usual;
  if (!known.has(own)) known.set(own, build(own));
  return known.get(own);
}

// The heading of a store until its owner writes one, and the one they wrote. Saving Settings
// used to keep Relay's own heading as if it were theirs.
export const heading = (our) => `${our.Verb} ${our.things}`;
export const ownHeading = (s) =>
  s.headline === "Rent equipment" ? "" : s.headline || "";

// One word an owner typed, as it is kept, or "" for an empty field. Throws what is wrong.
export function cleanWord(raw) {
  const refuse = (v, message) => {
    if (v) throw Object.assign(Error(message), { status: 400 });
  };
  const letters = "Use letters only, up to 24 characters.";
  refuse(typeof (raw ?? "") !== "string", letters);
  const word = (raw ?? "")
    .normalize("NFC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!word) return "";
  refuse(
    [...word].length > 24 ||
      !/^\p{Script=Latin}([\p{Script=Latin} '-]*\p{Script=Latin})?$/u.test(
        word,
      ),
    letters,
  );
  refuse([...word].length < 2, "Use at least 2 letters.");
  // "Photo Booth" becomes "photo booth", while "VIP guest" stays.
  return word.replace(/[^ -]+/g, (v) =>
    // A small İ has a dot of its own, which is no letter.
    /\p{Lu}/u.test(v.slice(1)) ? v : v.toLowerCase().replace("i\u0307", "i"),
  );
}
// All of them, as the settings keep them: only those that differ from Relay's own, or
// undefined when none does.
export function cleanWords(raw) {
  if (raw == null) return;
  if (typeof raw !== "object" || Array.isArray(raw))
    throw Object.assign(Error("Check your words."), { status: 400 });
  const own = {},
    take = (k, v) => {
      try {
        own[k] = cleanWord(v);
      } catch (e) {
        e.message = `“${String(v).slice(0, 30)}” does not work here. ${e.message}`;
        throw e;
      }
    };
  for (const k of keys) take(k, raw[k]);
  // Left empty, the second word of a pair goes with the first one.
  for (const [k, [from, make]] of Object.entries(follows))
    if (!own[k] && own[from] && own[from] !== standard[from])
      take(k, make(own[from]));
  for (const k of keys) if (!own[k] || own[k] === standard[k]) delete own[k];
  return Object.keys(own).length ? own : undefined;
}
