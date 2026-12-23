// The store's own words (app/words.js): the sets, plurals, a and an, what an owner may type,
// and that a store that chose nothing reads as it always did.
import assert from "node:assert/strict";
import {
  a,
  cleanWord,
  cleanWords,
  doing,
  heading,
  keys,
  ownHeading,
  plural,
  sets,
  words,
  worded,
} from "./app/words.js";
import { emailKinds, emailSetup, emailText, kindsFor } from "./app/emails.js";
import {
  contractFields,
  contractStarters,
  startersFor,
} from "./app/contract.js";
import {
  cleanText,
  fillText,
  ownKinds,
  textKinds,
  textKindsFor,
  textSample,
  textSetup,
} from "./app/texts.js";
import { latin, products, productsFor } from "./server/books.mjs";
import { fileName } from "./server/agreement-pdf.mjs";
import { accountText, defaults, ownText } from "./app/templates.js";

// ---- Nothing chosen
{
  const our = words();
  assert.deepEqual(
    keys.map((k) => our[k]),
    [
      "rental",
      "rentals",
      "equipment",
      "item",
      "rent",
      "renting",
      "customer",
      "customers",
    ],
  );
  for (const settings of [null, {}, { words: undefined }, { words: "event" }])
    assert.equal(words(settings), our, "one and the same object");
  assert.ok(Object.isFrozen(our));
  assert.throws(() => (our.booking = "event"), TypeError);
  assert.throws(() => (sets[0].words.booking = "event"), TypeError);
  assert.equal(our.Booking + " " + our.People, "Rental Customers");
  assert.equal(heading(our), "Rent equipment");
}

// ---- The ready sets
{
  assert.deepEqual(
    sets.map((v) => v.name),
    ["Rentals", "Hire", "Events", "Decor", "Party"],
  );
  for (const { name, words: set } of sets) {
    assert.deepEqual(Object.keys(set).sort(), [...keys].sort(), name);
    // Each can be saved as it is, and comes back whole.
    const kept = cleanWords(set);
    assert.deepEqual(
      Object.fromEntries(keys.map((k) => [k, words({ words: kept })[k]])),
      set,
      name,
    );
    // Typing the first word of each pair gives the set's own second word.
    assert.equal(plural(set.booking), set.bookings, name);
    assert.equal(plural(set.person), set.people, name);
    assert.equal(doing(set.verb), set.doing, name);
  }
  assert.equal(cleanWords(sets[0].words), undefined, "nothing to keep");
  assert.deepEqual(cleanWords(sets[4].words), {
    booking: "party",
    bookings: "parties",
    things: "party gear",
  });
}

// ---- Sentences
{
  const our = words({ words: { booking: "event", thing: "piece of decor" } });
  assert.equal(our.a("booking"), "an event");
  assert.equal(our.A("booking"), "An event");
  assert.equal(our.a("person"), "a customer");
  assert.equal(our.count(1, "thing"), "1 piece of decor");
  assert.equal(our.count(6, "thing"), "6 pieces of decor");
  assert.equal(our.count(0, "person"), "0 customers");
  assert.equal(our.count("1", "person"), "1 customer");
  assert.equal(our.items, "pieces of decor");
  assert.equal(our.whose("people"), "customers'");
  assert.equal(
    words({ words: { people: "people" } }).whose("people"),
    "people's",
  );
  assert.equal(words({ words: { person: "élève" } }).Person, "Élève");
}

// ---- A and an, by sound
for (const [word, said] of Object.entries({
  hour: "an",
  "honest day": "an",
  "one-off": "a",
  unit: "a",
  union: "a",
  "uninvited guest": "an",
  "euro box": "a",
  "used car": "a",
  umbrella: "an",
  utensil: "a",
  école: "an",
  RV: "an",
  "LED wall": "an",
  "VIP guest": "a",
  "MC booking": "an",
  office: "an",
}))
  assert.equal(a(word), said + " " + word);

// ---- Plurals and the form with -ing
for (const [one, many] of Object.entries({
  box: "boxes",
  day: "days",
  bus: "buses",
  dress: "dresses",
  bash: "bashes",
  quiz: "quizzes",
  shelf: "shelves",
  knife: "knives",
  person: "people",
  salesperson: "salespeople",
  child: "children",
  woman: "women",
  human: "humans",
  "piece of gear": "pieces of gear",
  "photo booth": "photo booths",
  "VIP guest": "VIP guests",
  "party gear": "party gear",
  glassware: "glassware",
  balloons: "balloons",
  fête: "fêtes",
}))
  assert.equal(plural(one), many);
for (const [verb, now] of Object.entries({
  plan: "planning",
  get: "getting",
  lease: "leasing",
  reserve: "reserving",
  borrow: "borrowing",
  play: "playing",
  see: "seeing",
  "set up": "setting up",
}))
  assert.equal(doing(verb), now);

// ---- What an owner may type
{
  assert.equal(cleanWord("  Photo   Booth "), "photo booth");
  assert.equal(cleanWord("VIP Guest"), "VIP guest");
  assert.equal(cleanWord("McEvent"), "McEvent");
  assert.equal(cleanWord("Bride’s-maid"), "bride's-maid");
  assert.equal(cleanWord("Fe\u0302te"), "fête", "accents in one piece");
  assert.equal(cleanWord(cleanWord("İkram")), "ikram", "saved twice");
  assert.equal(cleanWord("x".repeat(24)).length, 24);
  assert.equal(cleanWord("é".repeat(24)).length, 24);
  assert.equal(cleanWord(""), "");
  assert.equal(cleanWord(null), "");
  for (const bad of [
    "<b>",
    "x".repeat(25),
    "x".repeat(300),
    "R2D2",
    "party!",
    "{store_name}",
    "a/b",
    "party\u0000",
    "\u202eparty", // turns the text around
    "party\u200b",
    "🎉 party",
    "вечеринка",
    "-party",
    "party-",
    "'",
    5,
    {},
    ["party"],
    true,
  ])
    assert.throws(() => cleanWord(bad), {
      message: "Use letters only, up to 24 characters.",
      status: 400,
    });
  assert.throws(() => cleanWord("x"), { message: "Use at least 2 letters." });

  assert.equal(cleanWords(), undefined);
  assert.equal(cleanWords(null), undefined);
  assert.equal(cleanWords({}), undefined);
  assert.equal(cleanWords({ booking: "", person: "  " }), undefined);
  for (const bad of ["event", 7, [], [{ booking: "event" }]])
    assert.throws(() => cleanWords(bad), { message: "Check your words." });
  // It says which one, and not all 300 letters of it.
  assert.throws(() => cleanWords({ booking: "party", things: "<b>gear</b>" }), {
    message:
      "“<b>gear</b>” does not work here. Use letters only, up to 24 characters.",
    status: 400,
  });
  assert.throws(
    () => cleanWords({ booking: "x".repeat(300) }),
    (e) => e.message.length < 100,
  );
  // An empty second word goes with the first, unless that one is Relay's own.
  assert.deepEqual(cleanWords({ booking: "Party", bookings: "" }), {
    booking: "party",
    bookings: "parties",
  });
  assert.deepEqual(cleanWords({ verb: "hire" }), {
    verb: "hire",
    doing: "hiring",
  });
  assert.deepEqual(cleanWords({ person: "Guest", people: "Company" }), {
    person: "guest",
    people: "company",
  });
  assert.throws(() => cleanWords({ booking: "x".repeat(24) }), { status: 400 });
  // Nothing else gets in beside them.
  assert.deepEqual(
    cleanWords(
      JSON.parse('{"booking":"event","__proto__":{"x":1},"Booking":"<b>"}'),
    ),
    { booking: "event", bookings: "events" },
  );
  // Saved again, the saved words stay what they are.
  const kept = cleanWords(sets[3].words);
  assert.deepEqual(cleanWords(kept), kept);
}

// ---- The store's heading: Relay's own was once saved as if the owner had written it
assert.equal(ownHeading({ headline: "Rent equipment" }), "");
assert.equal(ownHeading({}), "");
assert.equal(ownHeading({ headline: "Party time" }), "Party time");

// ---- Texts that are made for a store
{
  let made = 0;
  const label = worded((our) => ({ n: ++made, text: our.People }));
  const settings = { words: { people: "clients" } };
  assert.equal(label(words(settings)).text, "Clients");
  assert.equal(label(words(settings)).n, 1, "made once for a store's words");
  assert.equal(label(words()).text, "Customers");
  assert.equal(emailKinds, kindsFor(words()));
  const w = {
    data: { settings: { words: cleanWords(sets[2].words) } },
    emails: {},
  };
  assert.deepEqual(emailSetup(w, "ready").subject, [
    { type: "text", text: "Your event is coming up on " },
    { type: "field", attrs: { name: "event_day" } },
  ]);
  assert.match(
    emailText(emailSetup(w, "returned").body, { store_name: "Shop" }),
    /Thank you for booking with Shop\./,
  );
  assert.deepEqual(
    Object.keys(kindsFor(words(w.data.settings))),
    Object.keys(emailKinds),
  );
  const title = (starters) => starters.rental.body.content[0].content[0].text;
  assert.equal(title(startersFor(words(w.data.settings))), "Event contract");
  assert.equal(title(contractStarters), "Rental contract");
  assert.equal(contractFields.customer_name, "Customer name");
}

// ---- Texts to customers and Relay's products in QuickBooks
{
  const our = words({ words: sets[2].words }),
    sample = (our) =>
      textSample({ store: "Shop", phone: "", currency: "USD", link: "", our }),
    reads = (our) =>
      fillText("onway", textSetup({}, "onway", our).text, sample(our), our);
  assert.equal(textKinds, textKindsFor(words()));
  assert.equal(textKinds.tomorrow.when, "The day before the rental starts");
  assert.equal(
    textKindsFor(our).tomorrow.when,
    "The day before the event starts",
  );
  assert.equal(
    reads(words()),
    "Shop: we are on our way to set up your rental. Reply STOP to stop.",
  );
  assert.equal(
    reads(our),
    "Shop: we are on our way to set up your event. Reply STOP to stop.",
  );
  for (const [k, v] of Object.entries(textKinds)) {
    const other = textKindsFor(our)[k];
    assert.deepEqual(Object.keys(other), Object.keys(v), k);
    assert.deepEqual(
      Object.keys(other.fields || {}),
      Object.keys(v.fields || {}),
    );
  }
  // The standard text is not kept as the store's own, so it follows words that change.
  for (const kind of ownKinds)
    assert.equal(
      cleanText(kind, textKindsFor(our)[kind].text, sample(our), our),
      "",
    );
  assert.equal(products.rental, "Rentals");
  assert.deepEqual(productsFor(our), { ...products, rental: "Events" });
  // Letters QuickBooks refuses: server/quickbooks.mjs takes the standard name for those.
  const name = (bookings) =>
    latin(productsFor(words({ words: { bookings } })).rental);
  assert.equal(name("événements"), "Événements");
  assert.equal(name("đám cưới"), "Dám cuoi");
  assert.equal(name("события"), "");
}

// ---- The emails about a customer's account
{
  const our = words({ words: sets[2].words }),
    invitation =
      "Hi {name},\nSet your password to join your event account.\n{link}";
  // Before a store had words, saving its settings kept all five texts as its own.
  const old = { ...defaults };
  assert.equal(accountText(undefined, "Invitation", our)[1], invitation);
  assert.equal(accountText(old, "Invitation", our)[1], invitation);
  assert.equal(accountText({}, "Invitation", words()), defaults.Invitation);
  const own = ["Come in", "Welcome to your rental account. {link}"];
  assert.equal(accountText({ Invitation: own }, "Invitation", our), own);
  assert.ok(ownText("Invitation", own, our));
  // A browser may send the lines of a form with other line ends.
  assert.ok(
    !ownText(
      "Invitation",
      [defaults.Invitation[0], invitation.replaceAll("\n", "\r\n")],
      our,
    ),
  );
}

// ---- The name of a signed document's file
{
  const name = (booking, ...v) =>
    fileName({ data: { settings: { words: { booking } } } }, ...v);
  assert.equal(name("rental", "agreement", 12), "rental-agreement-12.pdf");
  assert.equal(name("rental", "quote", 12), "quote-12.pdf");
  assert.equal(
    name("fête d'été", "agreement", 7, "-certificate"),
    "fete-dete-agreement-7-certificate.pdf",
  );
  assert.equal(
    name("photo booth", "agreement", 7),
    "photo-booth-agreement-7.pdf",
  );
  assert.equal(name("møde", "agreement", 7), "agreement-7.pdf");
}
console.log("Words: sets, plurals, grammar and what an owner may type hold");
