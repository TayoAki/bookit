// "store": What a visitor or customer sees in the browser.
// See wording-test.mjs. `most` is how many leftovers there may be, and it only goes down.
export const most = 0;

// What reads differently now for a store that chose no words, and has to: {was, now, why}.
// Write […] for a part that varies, as `node wording-test.mjs store` does.
export const changed = [
  {
    was: "Choose a valid rental period.",
    now: "Choose valid dates.",
    why: "“event period” and “party period” mean something else.",
  },
  {
    was: "Closed for the selected rental period.",
    now: "Closed from […], open again on […].",
    why: "“event period” and “party period” mean something else.",
  },
  ...["day", "days"].flatMap((days) =>
    ["item", "items"].map((items) => ({
      was: `[…] rental ${days} · […] ${items}`,
      now: `[…] ${days} · […] ${items}`,
      why: "The days they have the items. “3 party days” would be a party of three days.",
    })),
  ),
  {
    was: "Recommended with your rental",
    now: "Recommended for your rental",
    why: "Nobody recommends a chair with your party, but for it.",
  },
  {
    was: "Turn on JavaScript to see what […] rents.",
    now: "Turn on JavaScript to see what […] has to offer.",
    why: "“rent” is what the customer does, and there is no word for “rents”.",
  },
  {
    was: "Loading rentals…",
    now: "Loading…",
    why: "Nobody knows the store's words before its page is there.",
  },
  {
    was: "[…]I accept this quote and the rental terms",
    now: "I accept this quote and the […]rental terms[…].",
    why: "The words “rental terms” are a button now that opens them.",
  },
  {
    was: "Pay the booking deposit of […] to hold your date. The other […] is due before your rental.",
    now: "Pay […] deposit by card. The other […] is due before your rental.",
    why: "It stands in the second of three steps now.",
  },
  {
    was: "Could not load the rental desk. Check your connection and retry.",
    now: "Could not load this page. Check your connection and retry.",
    why: "Nobody knows the store's words before its page is there.",
  },
  {
    was: "Rental notes[…]",
    now: "Rental notes (optional)",
    why: "It is one of the store's questions now, and each of those says whether it is optional.",
  },
  {
    was: "[…] holds your date. The other […] is due before your rental.",
    now: "Counts toward total; […] due before rental.",
    why: "The amount stands in the line above it.",
  },
  {
    was: "[…]I accept the rental terms",
    now: "I accept the rental terms",
    why: "The words of the tick lead to the terms.",
  },
];

// Usual words that stay for every store: {file, text, why}, without `text` for a whole file.
export const allowed = [
  { file: "app/layout.jsx", why: "What Relay calls itself, on its own pages." },
  {
    file: "app/words.js",
    text: "Rentals",
    why: "The name of one of the ready sets.",
  },
  {
    file: "app/lib.js",
    text: "Equipment",
    why: "The category an item gets when none was typed. It is kept with the item. The staff sees it, and a visitor reads “Other” with the store's word for its things.",
  },
];
