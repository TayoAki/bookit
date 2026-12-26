// The page with Square's card field (app/pay/card): what it says in every state, what it asks
// Square, and the colors the field gets. "You were not charged" may only stand there while nothing
// was sent, and whoever may have paid is never offered to pay again.
import assert from "node:assert/strict";
import {
  asked,
  backTo,
  cardPage,
  fieldStyle,
  LOST,
  pageOf,
  refused,
  unheard,
  WAITS,
} from "./app/pay/card/says.js";
import config from "./next.config.mjs";

const base = {
    ...{ state: "open", sure: true, name: "Booking deposit #12" },
    ...{ amount: 12000, currency: "USD", hold: false, store: "Sunny Rentals" },
    ...{ back: "/balance?store=s1", country: "US" },
  },
  hold = { hold: true, name: "Security deposit #12", amount: 20000 },
  page = (more, how) => cardPage({ ...base, ...more }, how),
  // Everything somebody reads on it.
  said = (v) =>
    [v.eyebrow, v.title, v.text, v.amount, v.pays, v.leads?.text].join(" ");

// ---- To pay, or to allow a hold
assert.deepEqual(page(), {
  ...{ kind: "open", good: false, eyebrow: "Booking #12", text: "" },
  ...{ title: "Pay your booking deposit", amount: "$120.00", leads: null },
  ...{ pays: "Pay $120.00", busy: "Paying…" },
});
assert.equal(page({ name: "Rental payment #12" }).title, "Pay for your rental");
assert.equal(
  page({ name: "Project payment #12", words: { booking: "project" } }).title,
  "Pay for your project",
);
{
  const v = page(hold);
  assert.equal(v.title, "Allow a hold for your security deposit");
  assert.match(v.text, /^It is held on your card, not charged\./);
  assert.deepEqual([v.pays, v.busy], ["Hold $200.00 on my card", "Holding…"]);
}
// Whole amounts have their cents here, and other money its own sign.
assert.equal(page({ amount: 128450 }).pays, "Pay $1,284.50");
assert.match(page({ currency: "CAD" }).pays, /120\.00/);

// ---- Nobody knows yet: nothing to pay with, and no word that nothing was charged
for (const more of [{}, hold])
  for (const long of [false, true]) {
    const v = page({ ...more, state: "asking" }, { long });
    assert.equal(v.title, "We do not know yet whether that worked");
    assert.match(v.text, /^Please do not pay again\./);
    assert.ok(!v.pays && !v.amount && v.busy);
    assert.doesNotMatch(said(v), /not charged|again\?|Pay again|Thank/);
    // Only whoever has waited for long is sent away, to where it says what became of it.
    assert.deepEqual(
      v.leads,
      long ? { text: "Open your booking", href: base.back } : null,
    );
  }

// ---- Done
assert.deepEqual(
  [page({ state: "done", to: "/balance?paid" }), page({ state: "done" })].map(
    (v) => [v.good, v.title, v.leads.href],
  ),
  [
    [true, "Payment received. Thank you.", "/balance?paid"],
    [true, "Payment received. Thank you.", base.back],
  ],
);
assert.equal(
  page({ ...hold, state: "done" }).title,
  "Your security deposit is held. Thank you.",
);

// ---- Ended. "Nothing was charged" only where that is sure
{
  const sure = page({ state: "ended" }),
    unsure = page({ state: "ended", sure: false }),
    held = page({ ...hold, state: "ended", sure: false });
  assert.equal(
    sure.text,
    "Nothing was charged here. Open your booking to pay.",
  );
  assert.equal(unsure.title, "We found no charge on your card");
  assert.equal(held.title, "We found no hold on your card");
  for (const v of [unsure, held])
    assert.doesNotMatch(said(v), /not charged|Nothing was charged/);
  assert.equal(unsure.leads.text, "Pay again");
  // The server has a better word: the last card was one too many, or another amount was taken.
  const other = page({ state: "ended" }, { error: "Contact the store." });
  assert.equal(other.text, "Contact the store.");
}
assert.equal(LOST, "This card page is not valid. Open your booking to pay.");

// ---- The way back
assert.equal(backTo(base, "canceled"), "/balance?store=s1&card=canceled");
assert.equal(backTo({ back: "/balance" }, "held"), "/balance?card=held");
assert.equal(backTo(base), base.back);
const id = "0c1f2a3b-0000-4000-8000-0123456789ab";
assert.equal(pageOf("#" + id), id);
for (const bad of ["", "#", id, "#" + id + "0", "#<b>", "#" + id.slice(1)])
  assert.equal(pageOf(bad), "", bad);

// ---- What Square hears: the sum with a point, and no email or phone number
assert.deepEqual(asked(base, "  Maria  del Carmen Delgado "), {
  ...{ amount: "120.00", currencyCode: "USD", intent: "CHARGE" },
  ...{ customerInitiated: true, sellerKeyedIn: false },
  billingContact: {
    givenName: "Maria del Carmen",
    familyName: "Delgado",
    countryCode: "US",
  },
});
assert.deepEqual(asked({ ...base, country: undefined }, "Cher"), {
  ...asked(base, "Cher"),
  billingContact: { givenName: "Cher" },
});
assert.equal(asked({ ...base, amount: 5 }, "A B").amount, "0.05");
// The answer to a press got lost. That one may still be on its way, so nobody reads that they were
// not charged, and everybody why the card is to be typed again.
for (const [more, what, again] of [
  [{}, "charge", "You can pay again."],
  [hold, "hold", "You can try again."],
])
  for (const fresh of [true, false])
    assert.equal(
      unheard({ ...base, ...more }, fresh),
      `The connection was lost for a moment. We found no ${what} on your card. ${fresh ? "Enter it once more." : again}`,
    );
// Nothing went to the store then, so each of them says so.
for (const [r, start] of [
  [{ status: "Abort" }, "Your bank's question"],
  [{ status: "Cancel" }, "Your bank's question"],
  [{ status: "Invalid" }, "Something in the card details"],
  [
    { status: "Error", errors: [{ type: "VALIDATION_ERROR" }] },
    "Something in the card details",
  ],
  [{ status: "Error", errors: [{ type: "?" }] }, "Your card could not be read"],
  [{ status: "Unknown" }, "Your card could not be read"],
  [null, "Your card could not be read"],
])
  assert.ok(
    refused(r).startsWith(start) &&
      refused(r).includes(" You were not charged. "),
    JSON.stringify(r),
  );
// The page waits for longer than the server takes (server/card-page.mjs), or a clear answer
// would come to nobody.
assert.ok(WAITS.answer > 22000 && WAITS.look < WAITS.usual);

// ---- The colors of the store, in the names that Square takes. It refuses a field with others.
{
  const takes = {
      "": ["backgroundColor", "color", "fontFamily", "fontSize", "fontWeight"],
      ".input-container": ["borderColor", "borderRadius", "borderWidth"],
    },
    of = {
      "--card": "white",
      "--ink": "black",
      "--muted": "gray",
      "--field": "silver",
      "--accent": "navy",
      "--bad": "red",
      "--field-r": "14px",
    },
    style = fieldStyle((name) => {
      assert.ok(of[name], name);
      return of[name];
    });
  for (const [name, looks] of Object.entries(style)) {
    assert.match(
      name,
      /^(input(\.is-(focus|error))?(::placeholder)?|\.(input-container|message-(text|icon))(\.is-(focus|error))?)$/,
    );
    const known = takes[name.startsWith(".input") ? ".input-container" : ""];
    for (const [key, value] of Object.entries(looks))
      assert.ok(
        known.includes(key) && value && !value.includes("undefined"),
        name + " " + key,
      );
  }
  // A phone zooms in on smaller letters, and Square takes no larger ones.
  assert.equal(style.input.fontSize, "16px");
  assert.equal(style[".input-container"].borderRadius, "14px");
}

// ---- What the browser allows on this page, and on no other
{
  const rules = await config.headers(),
    of = (source, key) =>
      rules.find((r) => r.source === source).headers.find((h) => h.key === key)
        ?.value,
    allows = Object.fromEntries(
      of("/pay/card", "Content-Security-Policy")
        .split("; ")
        .map((part) => part.split(/ (.*)/)),
    );
  for (const side of ["https://", "https://sandbox."])
    for (const kind of ["script-src", "style-src", "connect-src"])
      assert.ok(allows[kind].split(" ").includes(side + "web.squarecdn.com"));
  for (const host of [
    "https://pci-connect.squareup.com",
    "https://pci-connect.squareupsandbox.com",
  ])
    assert.ok(allows["connect-src"].split(" ").includes(host));
  for (const host of [
    "https://cash-f.squarecdn.com",
    "https://square-fonts-production-f.squarecdn.com",
  ])
    assert.ok(allows["font-src"].split(" ").includes(host));
  // The bank's question comes from an address nobody can list. Scripts do not.
  assert.equal(allows["frame-src"], "https:");
  assert.doesNotMatch(allows["script-src"], /https:( |$)|unsafe-eval|\*/);
  assert.equal(allows["frame-ancestors"], "'none'");
  assert.equal(of("/pay/card", "X-Frame-Options"), "DENY");
  // Nobody hears which payment it is, but a bank hears which site asks.
  assert.equal(of("/pay/card", "Referrer-Policy"), "strict-origin");
  assert.equal(of("/:path*", "Referrer-Policy"), "no-referrer");
}
console.log("The card page: all as it should be");
