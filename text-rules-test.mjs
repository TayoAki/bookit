// Which numbers a store may text, what its texts say and how long they are, what somebody
// who answers means, when a text may go and when it is not true any more. No server, no
// database and no Twilio.
import assert from "node:assert/strict";
Object.assign(process.env, { RELAY_ORIGIN: "https://app.example.net" });
delete process.env.RELAY_LOCAL;
const { atHome, e164, phoneText, startsOf } = await import("./app/phone.js");
const {
  agreed,
  agreeNote,
  agreeText,
  canOnWay,
  cleanWords,
  countText,
  fillText,
  FREE,
  meaning,
  ownKinds,
  segments,
  textKinds,
  textSample,
} = await import("./app/texts.js");
const { countryOf, textHours, textOpening } =
  await import("./server/texts.mjs");
const { stale } = await import("./server/text-send.mjs");
const { standing } = await import("./server/text-account.mjs");
const { problemOf, signature, signed, textProblem } =
  await import("./server/twilio.mjs");

// ---- Numbers
for (const [typed, country, number] of [
  ["(727) 555-0142", "United States", "+17275550142"],
  ["727.555.0142", "", "+17275550142"],
  ["1 727 555 0142", "USA", "+17275550142"],
  ["+1 (727) 555-0142", "UK", "+17275550142"],
  ["416 555 0142", "Canada", "+14165550142"],
  ["727\u2013555\u20130142", "United States", "+17275550142"],
  ["07700 900123", "United Kingdom", "+447700900123"],
  ["+44 (0)7700 900123", "UK", "+447700900123"],
  ["0044 7700 900123", "England", "+447700900123"],
  ["0113 496 0123", "UK", "+441134960123"],
  ["447700900123", "UK", "+447700900123"],
  ["0412 345 678", "Australia", "+61412345678"],
  ["0011 1 727 555 0142", "Australia", "+17275550142"],
  ["011 44 7700 900123", "United States", "+447700900123"],
  ["021 123 4567", "New Zealand", "+64211234567"],
  ["087 123 4567", "Ireland", "+353871234567"],
  ["071 123 4567", "South Africa", "+27711234567"],
  ["0170 1234567", "Germany", "+491701234567"],
  ["347 123 4567", "Italy", "+393471234567"],
  // Nothing to be sure of.
  ["727 555 0142 x12", "United States", null],
  ["727 555 0142 ext. 12", "United States", null],
  ["555 0142", "United States", null],
  ["127 555 0142", "United States", null],
  ["727 055 0142", "United States", null],
  ["1-800-FLOWERS", "United States", null],
  ["07700 90012", "UK", null],
  ["call me", "United States", null],
  ["", "United States", null],
  [undefined, "United States", null],
  ["727 555 0142", "Atlantis", null],
  ["+44 7700 900123", "Atlantis", "+447700900123"],
])
  assert.equal(e164(typed, country), number, typed + " in " + country);
assert.equal(phoneText("+18335550142"), "(833) 555-0142");
assert.equal(phoneText("+447700900123"), "+44 7700900123");
assert.equal(startsOf("Atlantis"), null);
// Anyone can type a number in a store, and some cost a dollar a text.
for (const [number, country, own] of [
  ["+17275550142", "United States", true],
  ["+14165550142", "Canada", true],
  ["+447700900123", "United States", false],
  ["+18765550142", "United States", false],
  ["+19005550142", "United States", false],
  ["+447700900123", "UK", true],
  ["+17275550142", "UK", false],
  ["+61412345678", "Australia", true],
])
  assert.equal(atHome(number, country), own, number + " in " + country);
const store = (more = {}, config = {}) => ({
  config,
  prefs: { zone: "America/New_York" },
  emails: {},
  data: { settings: { name: "Sunny's Party", currency: "USD" } },
  ...more,
});
assert.equal(countryOf(store()), "United States");
assert.equal(countryOf(store({}, { country: "Ireland" })), "Ireland");
const euro = store();
euro.data.settings.currency = "EUR";
assert.equal(startsOf(countryOf(euro)), null, "an unknown country asks nobody");

// ---- Words
const sample = textSample({
  store: "Sunny's Party",
  phone: "(727) 555-0100",
  currency: "USD",
  link: "https://app.example.net/balance?store=sunnys#1024.a1b2c3d4e5f6",
});
for (const kind of ownKinds) {
  const text = fillText(kind, textKinds[kind].text, sample);
  assert.match(text, /^Sunny's Party: .* Reply STOP to stop\.$/, kind);
  assert.equal(segments(text).parts, 1, kind + " is one text: " + text);
}
assert.equal(
  fillText("confirmed", textKinds.confirmed.text, sample),
  "Sunny's Party: booking #1024 is confirmed for Sat, Jan 10 at 10 AM. Reply STOP to stop.",
);
const fill = (words, more) =>
  fillText("tomorrow", words, { ...sample, ...more });
// A sentence about something the store does not have goes, and the question before it too.
assert.equal(
  fill(textKinds.tomorrow.text, { store_phone: "" }),
  "Sunny's Party: your delivery is tomorrow, Sat, Jan 10 at 10 AM. Reply STOP to stop.",
);
assert.equal(
  fillText("balance", textKinds.balance.text, { ...sample, pay: "" }),
  "Sunny's Party: USD 240.00 is still due for booking #1024. Reply STOP to stop.".replace(
    "USD 240.00",
    sample.balance,
  ),
);
// The store's own name may have a dot in it.
assert.equal(
  fill("{store_name}: see you {start}.", { store_name: "St. Louis Tents" }),
  "St. Louis Tents: see you Sat, Jan 10 at 10 AM. Reply STOP to stop.",
);
assert.equal(
  fill("Hi {first_name}, see you soon."),
  "Sunny's Party: Hi Dana, see you soon. Reply STOP to stop.",
);
assert.equal(
  fill("Hi {first_name}, see you soon.", { first_name: "" }),
  "Sunny's Party: Hi, see you soon. Reply STOP to stop.",
);
assert.equal(
  fill("\u201cSee you\u201d \u2013 it\u2019s  on\u2026"),
  "Sunny's Party: \"See you\" - it's on... Reply STOP to stop.",
);
assert.equal(
  fillText("hello", textKinds.hello.text, sample).match(/STOP/g).length,
  1,
);
const parts = (n, c = "a") => segments(c.repeat(n)).parts;
assert.deepEqual(
  [160, 161, 306, 307].map((n) => parts(n)),
  [1, 2, 2, 3],
);
assert.deepEqual(
  [70, 71, 134, 135].map((n) => parts(n, "ж")),
  [1, 2, 2, 3],
);
assert.equal(segments("€".repeat(80)).parts, 1);
assert.equal(segments("€".repeat(81)).parts, 2);
assert.equal(segments("🎈".repeat(35)).parts, 1);
assert.equal(segments("🎈".repeat(36)).parts, 2);
assert.equal(countText("a".repeat(118)), "1 text, 118 characters");
assert.match(countText("🎈".repeat(36)), /^2 texts, 72 .*Emoji/);
const clean = (kind, text) => cleanWords(kind, text, sample);
assert.equal(clean("confirmed", textKinds.confirmed.text), "");
assert.equal(clean("onway", " We’re  coming! "), "We're coming!");
for (const [kind, text, why] of [
  ["onway", " ", /Write something/],
  ["onway", "a".repeat(301), /300 characters/],
  ["onway", "We are {soon}", /\{soon\} is not a field Relay knows/],
  ["onway", "You owe {balance}", /\{balance\} does not work in this text/],
  ["onway", "See bit.ly/abc", /short links/],
  ["onway", "ж".repeat(280), /Keep it to 3 texts\. This one is 5\./],
])
  assert.throws(() => clean(kind, text), why, text);
assert.equal(
  agreed("Sunny's Party", true),
  agreeText + ". " + agreeNote("Sunny's Party") + " " + FREE,
);

// ---- What they text back
for (const text of [
  "STOP",
  "stop.",
  " Stop! ",
  "Unsubscribe",
  "CANCEL",
  "quit",
  "stopall",
])
  assert.equal(meaning(text), "stop", text);
for (const text of [
  "Stop texting me please!",
  "dont text me",
  "Don’t text me again",
  "no more messages",
  "please stop",
  "remove me from this list",
  "I want to opt out",
  "Wrong number",
  "you have the wrong person",
  "no m\u00e1s mensajes",
  "No quiero recibir m\u00e1s textos",
  "no me escriban",
  "Basta!",
])
  assert.equal(meaning(text), "asked", text);
for (const text of [
  "can you stop by, I didn't get your text",
  "Can you stop at the back gate?",
  "Thanks, see you then",
  "no more chairs, please text me",
  "I gave you the wrong number of chairs",
  "para el s\u00e1bado",
  "What time will you be here?",
  "",
])
  assert.equal(meaning(text), "", text);
assert.equal(meaning("Start"), "start");
assert.equal(meaning("yes"), "yes");
assert.equal(meaning("HELP"), "help");

// ---- Hours
const hours = (from, to) =>
  textHours(store({ emails: { hours: { from, to } } }));
assert.deepEqual(hours(9, 18), { from: 9, to: 18 });
assert.deepEqual(hours(5, 23), { from: 8, to: 21 });
assert.deepEqual(hours(21, 24), { from: 8, to: 21 });
assert.deepEqual(hours(0, 7), { from: 8, to: 21 });
const next = (at, more) =>
  textOpening(store(more), Date.parse(at))?.toISOString() ?? null;
// In New York it is five hours earlier in winter and four in summer.
assert.equal(next("2026-01-10T15:00:00Z"), null);
assert.equal(next("2026-01-11T03:00:00Z"), "2026-01-11T14:00:00.000Z");
assert.equal(next("2026-01-10T13:59:00Z"), "2026-01-10T14:00:00.000Z");
// The clocks change on the morning of 8 March and of 1 November 2026.
assert.equal(next("2026-03-08T03:00:00Z"), "2026-03-08T13:00:00.000Z");
assert.equal(next("2026-11-01T02:00:00Z"), "2026-11-01T14:00:00.000Z");
const early = { emails: { hours: { from: 5, to: 23 } } };
assert.equal(next("2026-01-10T11:00:00Z", early), "2026-01-10T13:00:00.000Z");

// ---- What is not true any more
const w = store(),
  at = Date.parse("2026-01-10T15:00:00Z"),
  person = { id: 1, phone: "727 555 0142" },
  text = (kind, more) => ({
    kind,
    phone: "+17275550142",
    created: new Date(at),
    ...more,
  }),
  order = (more) => ({
    status: "Reserved",
    start: "2026-01-11",
    end: "2026-01-12",
    lines: [{ qty: 1, rate: 10000, basis: "Fixed" }],
    paid: 0,
    tax: 0,
    fee: 0,
    ...more,
  }),
  why = (t, o, p = person) => stale(t, o, p, w, at);
assert.equal(why(text("tomorrow"), order()), "");
assert.match(
  why(text("tomorrow"), order({ start: "2026-01-12" })),
  /day before/,
);
assert.match(why(text("tomorrow"), order({ status: "Canceled" })), /canceled/);
assert.match(
  why(text("tomorrow"), order(), { phone: "727 555 0143" }),
  /number changed/,
);
assert.match(why(text("confirmed"), undefined), /gone/);
assert.equal(
  why(text("confirmed", { about: "2026-01-11//2026-01-12/" }), order()),
  "",
);
assert.match(
  why(text("confirmed", { about: "2026-01-09//2026-01-12/" }), order()),
  /dates changed/,
);
assert.equal(why(text("balance"), order()), "");
assert.match(why(text("balance"), order({ paid: 10000 })), /paid first/);
{
  // Paid, and then something was given back: only the store asks for that.
  const o = order({
    paid: 7500,
    payments: [{ amount: 10000 }, { amount: -2500 }],
  });
  assert.match(
    why(text("balance", { id: "s/1/balance/day" }), o),
    /paid first/,
  );
  assert.equal(why(text("balance", { id: "s/1/balance/hand/day" }), o), "");
}
const out = { status: "Out", start: "2026-01-08", end: "2026-01-09" };
assert.equal(why(text("overdue"), order(out)), "");
assert.match(
  why(text("overdue"), order({ ...out, status: "Returned" })),
  /came back/,
);
assert.equal(why(text("onway"), order()), "");
assert.match(
  why(text("onway", { created: new Date(at - 31 * 60000) }), order()),
  /in time/,
);
// On the way to deliver from the day before, and to collect from the last day on.
const job = (more) => order({ delivery: true, ...more });
assert.equal(canOnWay(job(), "out", "2026-01-10"), true);
assert.equal(canOnWay(job(), "out", "2026-01-09"), false);
assert.equal(canOnWay(job(), "back", "2026-01-12"), false);
assert.equal(canOnWay(job({ status: "Out" }), "back", "2026-01-12"), true);
assert.equal(canOnWay(job({ status: "Out" }), "back", "2026-01-11"), false);
assert.equal(canOnWay(order(), "out", "2026-01-11"), false);

// ---- Twilio
// The example on https://www.twilio.com/docs/usage/webhooks/webhooks-security
const url = "https://example.com/myapp.php?foo=1&bar=2",
  fields = {
    CallSid: "CA1234567890ABCDE",
    Caller: "+14158675310",
    Digits: "1234",
    From: "+14158675310",
    To: "+18005551212",
  },
  right = "L/OH5YylLD5NRKLltdqwSvS0BnU=";
assert.equal(signature("12345", url, fields), right);
assert.ok(signed("12345", url, fields, right));
assert.ok(!signed("12345", url, { ...fields, Digits: "1235" }, right));
assert.ok(!signed("12346", url, fields, right));
for (const none of [undefined, null, "", "x"])
  assert.ok(!signed("12345", url, fields, none));
assert.equal(textProblem(20003).whose, "token");
assert.match(textProblem(30008).words, /error 30008/);
assert.ok(problemOf("number") && problemOf("account"));
// "On" is only said once a text arrived or Twilio approved the number.
const local = { number: "+17275550100" },
  free = { number: "+18335550100" };
for (const [data, state, reason] of [
  [{}, "off"],
  [local, "waiting", "test"],
  [{ ...local, proven: true }, "on"],
  [{ ...local, proven: true, trial: true }, "waiting", "trial"],
  [{ ...local, held: true }, "waiting", "held"],
  [{ ...free, approval: { status: "" } }, "waiting", "unasked"],
  [{ ...free, approval: { status: "" }, proven: true }, "waiting", "unasked"],
  [{ ...free, approval: { status: "IN_REVIEW" } }, "waiting", "asked"],
  [{ ...free, approval: { status: "TWILIO_APPROVED" } }, "on"],
  [{ ...free, approval: { status: "TWILIO_REJECTED" } }, "problem"],
  [{ ...free, approval: { status: "UNKNOWN" } }, "waiting", "test"],
  [{ ...local, proven: true, paused: true }, "paused"],
  [{ ...local, proven: true, paused: true, fault: "token" }, "problem"],
]) {
  const now = standing(data);
  assert.equal(now.state, state, JSON.stringify(data));
  assert.equal(now.why, reason, JSON.stringify(data));
}
console.log("Text message rules passed");
process.exit();
