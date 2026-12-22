// What a store's own address must be, what its DNS records say about it and when Relay
// looks again (server/domains.mjs), with a stand-in for DNS and for the visit.
import assert from "node:assert/strict";
Object.assign(process.env, {
  RELAY_ORIGIN: "https://app.example.net",
  RELAY_DOMAIN_TARGET: "stores.example.net",
  // Written another way than DNS answers it.
  RELAY_DOMAIN_IP: "203.0.113.10, 2001:0DB8:1:0::10",
});
delete process.env.RELAY_LOCAL;
const { answer, checkDomain, domain, hostOf, next, zoneOf } =
  await import("./server/domains.mjs");
const { hostName, ours } = await import("./server/host.mjs");
const { home, storeLink } = await import("./server/letters.mjs");

// ---- What an owner may type
for (const [typed, host] of [
  ["rent.yourco.com", "rent.yourco.com"],
  [" HTTPS://Rent.YourCo.com/about?x=1#y ", "rent.yourco.com"],
  ["rent.yourco.com.", "rent.yourco.com"],
  ["rent.yourco.com:8443", "rent.yourco.com"],
  ["yourco.co.uk", "yourco.co.uk"],
  ["www.bücher.com", "www.xn--bcher-kva.com"],
])
  assert.equal(hostOf(typed), host, typed);
for (const typed of [
  "",
  undefined,
  "yourco",
  "rent yourco.com",
  "10.0.0.1",
  "0x7f.1",
  "[::1]",
  "owner@yourco.com",
  "*.yourco.com",
  "_relay.yourco.com",
  "-a.yourco.com",
  "yourco.c",
  "a".repeat(64) + ".com",
  "a.".repeat(130) + "com",
  "shop.localhost",
  "shop.local",
  "shop.internal",
  "shop.test",
  "shop.invalid",
  "shop.example",
])
  assert.throws(() => hostOf(typed), /Enter an address like/, String(typed));
for (const typed of [
  "app.example.net",
  "https://app.example.net/",
  "a.app.example.net",
  "stores.example.net",
  "x.stores.example.net",
])
  assert.throws(() => hostOf(typed), /belongs to Relay/, typed);

// ---- Whose request it is
assert.equal(hostName("Rent.YourCo.com:443"), "rent.yourco.com");
assert.equal(hostName("rent.yourco.com."), "rent.yourco.com");
for (const name of [
  "app.example.net",
  "127.0.0.1",
  "192.168.1.5",
  "[::1]",
  "localhost",
  "relay",
  "relay.railway.internal",
  "",
])
  assert(ours(name), name);
for (const name of ["rent.yourco.com", "example.net", "app.example.net.co"])
  assert(!ours(name), name);

// ---- Links in emails
const w = { slug: "bounce", plan: "Growth", domain: "rent.yourco.com" };
assert.equal(storeLink(w), "https://rent.yourco.com/");
assert.equal(
  storeLink({ ...w, domain: null }),
  "https://app.example.net/?store=bounce",
);
assert.equal(home({ ...w, plan: "Starter" }), "https://app.example.net");

// ---- DNS
const space = "4b1c2f0e-1111-4222-8333-444455556666",
  proof = { "_relay.rent.yourco.com": { TXT: [["v=x"], [space]] } },
  relay = {
    "stores.example.net": { A: ["203.0.113.10"], AAAA: ["2001:db8:1::10"] },
    "yourco.com": { SOA: [{ nsname: "ns" }], NS: ["ns1.p.registrar.com"] },
  };
const fail = (code) => Object.assign(Error(code), { code, syscall: "query" });
// The same names resolveX() uses. `broken` names do not answer at all.
const dns = (zones, broken = []) => {
  const of = (kind) => async (name) => {
    for (let at = name; ;) {
      if (broken.includes(at)) throw fail("ETIMEOUT");
      const known = zones[at];
      if (!known) throw fail("ENOTFOUND");
      if (kind !== "CNAME" && known.CNAME) at = known.CNAME[0];
      else if (known[kind]) return known[kind];
      else throw fail("ENODATA");
    }
  };
  return {
    resolve4: of("A"),
    resolve6: of("AAAA"),
    resolveCname: of("CNAME"),
    resolveTxt: of("TXT"),
    resolveNs: of("NS"),
    resolveCaa: of("CAA"),
    // resolveSoa gives one record and not a list.
    resolveSoa: async (name) => (await of("SOA")(name))[0],
  };
};
assert.equal(await zoneOf("a.rent.yourco.com", dns(relay)), "yourco.com");
assert.equal(await zoneOf("yourco.com", dns(relay)), "yourco.com");
assert.equal(await zoneOf("nobody.org", dns(relay)), "");
// www is a CNAME to the bare domain, whose SOA record DNS then gives for www too.
assert.equal(
  await zoneOf(
    "www.yourco.com",
    dns({ ...relay, "www.yourco.com": { CNAME: ["yourco.com"] } }),
  ),
  "yourco.com",
);
assert.equal(
  await zoneOf("nobody.co.uk", dns({ "co.uk": { SOA: [{}] } })),
  "",
  "co.uk is nobody's own",
);
await assert.rejects(zoneOf("x.yourco.com", dns(relay, ["yourco.com"])));

const row = {
    space,
    host: "rent.yourco.com",
    other: null,
    zone: "yourco.com",
    state: "waiting",
    proof: null,
  },
  works = { status: 200, body: answer(space) + "\n" },
  other = { status: 200, body: "<html>" },
  asked = [];
// Looks at `row` with these records on top; `shows` is what each address answers.
async function check(zones, shows = {}, change = {}, broken) {
  asked.length = 0;
  let proven = 0;
  const r = await checkDomain(
    { ...row, ...change },
    {
      dns: dns({ ...relay, ...zones }, broken),
      get: async (host, ip, path) => {
        asked.push([host, ip, path].join(" "));
        return shows[ip] || { error: "ECONNREFUSED" };
      },
      prove: async () => (assert.equal(asked.length, 0), proven++),
    },
  );
  return { ...r, proven };
}
const to = (records) => ({ "rent.yourco.com": records }),
  good = to({ CNAME: ["stores.example.net"] }),
  both = { "203.0.113.10": works, "2001:db8:1::10": works };

// Nothing there yet.
let r = await check({});
assert.deepEqual([r.state, r.problem, r.proof], ["waiting", "", false]);
assert.deepEqual(asked, []);
// The records are right but nothing proves whose they are: no visit, so no certificate.
r = await check(good, both);
assert.deepEqual([r.state, r.problem, r.proof], ["waiting", "", false]);
assert.deepEqual(asked, []);
// Someone else's id is no proof. Quotation marks around the right one are.
r = await check({
  ...good,
  "_relay.rent.yourco.com": { TXT: [["4b1c2f0e-0000"]] },
});
assert.equal(r.proof, false);
r = await check(
  { ...good, "_relay.rent.yourco.com": { TXT: [['"' + space, '" ']] } },
  both,
);
assert.deepEqual([r.state, r.proof, r.proven], ["live", true, 1]);
// Both right: proven, then visited on each address, by name.
r = await check({ ...good, ...proof }, both);
assert.deepEqual([r.state, r.problem, r.proven], ["live", "", 1]);
assert.deepEqual(asked, [
  "rent.yourco.com 203.0.113.10 /domain-check",
  "rent.yourco.com 2001:db8:1::10 /domain-check",
]);
// Proven before: the record may be gone.
r = await check(good, both, { proof: new Date() });
assert.deepEqual([r.state, r.proven], ["live", 0]);
// This server has no IPv6 of its own to try it with.
r = await check({ ...good, ...proof }, { "203.0.113.10": works });
assert.equal(r.state, "live");
// The certificate is not there yet.
r = await check({ ...good, ...proof });
assert.deepEqual([r.state, r.problem], ["cert", ""]);
for (const [rules, problem] of [
  [
    [{ critical: 0, issue: "digicert.com; x=1" }],
    "A CAA record only allows digicert.com to make certificates. Add letsencrypt.org.",
  ],
  [
    [{ issue: ";" }],
    "A CAA record only allows nobody to make certificates. Add letsencrypt.org.",
  ],
  [[{ issue: "pki.goog" }, { issue: "letsencrypt.org" }], ""],
  [[{ iodef: "mailto:x@yourco.com" }], ""],
]) {
  r = await check({
    ...good,
    ...proof,
    "yourco.com": { ...relay["yourco.com"], CAA: rules },
  });
  assert.deepEqual([r.state, r.problem], ["cert", problem]);
}

// ---- What is wrong with the records
const cases = [
  [
    "an old AAAA beside the right A",
    to({ A: ["203.0.113.10"], AAAA: ["2001:db8:9::1"] }),
    { "203.0.113.10": works, "2001:db8:9::1": other },
    "There is an AAAA record that points somewhere else. Delete it.",
  ],
  [
    "the same when that address is silent",
    to({ A: ["203.0.113.10"], AAAA: ["2001:db8:9::1"] }),
    { "203.0.113.10": works },
    "There is an AAAA record that points somewhere else. Delete it.",
  ],
  [
    "a second A",
    to({ A: ["203.0.113.10", "198.51.100.4"] }),
    { "203.0.113.10": works, "198.51.100.4": other },
    "There is a second record for rent.yourco.com that points to 198.51.100.4. Delete it.",
  ],
  [
    "a name that leads elsewhere",
    to({ A: ["198.51.100.4"] }),
    { "198.51.100.4": other },
    "rent.yourco.com points somewhere else. Change its record to the one shown here.",
  ],
  [
    "Cloudflare in between",
    {
      ...to({ A: ["104.21.3.4"], AAAA: ["2606:4700:3000::1"] }),
      "yourco.com": { SOA: [{}], NS: ["ana.ns.cloudflare.com"] },
    },
    {},
    "Cloudflare's proxy is on. Set this record to DNS only.",
  ],
  [
    "a website that Cloudflare keeps for someone else",
    to({ A: ["104.21.3.4"] }),
    {},
    "rent.yourco.com points somewhere else. Change its record to the one shown here.",
  ],
];
for (const [name, zones, shows, problem] of cases) {
  r = await check({ ...proof, ...zones }, shows);
  assert.deepEqual([r.state, r.problem], ["waiting", problem], name);
}
// Cloudflare's proxy may well show the store. What the address shows decides.
r = await check(
  { ...proof, ...cases[4][1] },
  { "104.21.3.4": works, "2606:4700:3000::1": works },
);
assert.equal(r.state, "live");
// The bare domain and www have a website: the way out is another name.
const bare = { host: "yourco.com", other: "www.yourco.com", proof: new Date() };
r = await check(
  { "yourco.com": { ...relay["yourco.com"], A: ["198.51.100.4"] } },
  { "198.51.100.4": other },
  bare,
);
assert.equal(
  r.problem,
  "yourco.com shows another website. Point it here, or use rent.yourco.com and keep that website.",
);
// The company that keeps the records is down: no reason to change them.
r = await check(proof, {}, { proof: new Date() }, ["rent.yourco.com"]);
assert.equal(
  r.problem,
  "The company that keeps the records of yourco.com does not answer. Try again later or ask them.",
);
// Relay calls no address inside its own network, whatever the record says.
for (const ip of [
  "10.1.2.3",
  "127.0.0.1",
  "169.254.169.254",
  "172.20.0.1",
  "192.168.0.1",
  "100.64.0.1",
  "0.0.0.0",
]) {
  r = await check({ ...proof, ...to({ A: [ip] }) }, { [ip]: works });
  assert.deepEqual([r.state, asked], ["waiting", []], ip);
}
for (const ip of ["::1", "::ffff:10.0.0.1", "fd00::1", "fe80::1"]) {
  r = await check({ ...proof, ...to({ AAAA: [ip] }) }, { [ip]: works });
  assert.deepEqual([r.state, asked], ["waiting", []], ip);
}

// ---- The records shown, each with what was found
const wide = {
    id: space,
    slug: "bounce",
    plan: "Growth",
    state: "active",
    config: {},
  },
  seen = async (zones, shows, change = {}) => {
    const now = { ...row, ...change },
      r = await check(zones, shows, change);
    return (
      await domain.view(null, wide, {
        ...now,
        ...r,
        due: new Date(),
        stage: r.state,
        state: r.state === "live" ? "on" : "waiting",
      })
    ).records.map((v) => [v.type, v.name, v.value, v.found]);
  };
assert.deepEqual(await seen({}), [
  ["CNAME", "rent", "stores.example.net", false],
  ["TXT", "_relay.rent", space, false],
]);
assert.deepEqual(await seen({ ...proof, ...to({ A: ["198.51.100.4"] }) }), [
  ["CNAME", "rent", "stores.example.net", "198.51.100.4"],
  ["TXT", "_relay.rent", space, true],
]);
// Some companies answer with the address behind a CNAME and not with the CNAME.
assert.deepEqual(await seen(to({ A: ["203.0.113.10"] })), [
  ["CNAME", "rent", "stores.example.net", true],
  ["TXT", "_relay.rent", space, false],
]);
assert.deepEqual(
  await seen(
    {
      "yourco.com": { ...relay["yourco.com"], A: ["203.0.113.10"] },
      "www.yourco.com": { CNAME: ["old.example.org"] },
      "old.example.org": { A: ["198.51.100.4"] },
    },
    {},
    { ...bare, proof: null },
  ),
  [
    ["A", "@", "203.0.113.10", true],
    ["AAAA", "@", "2001:db8:1::10", false],
    ["TXT", "_relay", space, false],
    ["CNAME", "www", "stores.example.net", "old.example.org"],
  ],
);

// An A record that leads elsewhere says nothing about the AAAA record.
assert.deepEqual(
  (
    await seen(
      { "yourco.com": { ...relay["yourco.com"], A: ["198.51.100.4"] } },
      {},
      { ...bare, proof: null },
    )
  ).slice(0, 2),
  [
    ["A", "@", "203.0.113.10", "198.51.100.4"],
    ["AAAA", "@", "2001:db8:1::10", false],
  ],
);
// ---- What is said while visitors find no store there
const said = async (change, stage = "live", more = {}) => {
  const v = await domain.view(
    null,
    { ...wide, config: { published: true }, ...change },
    {
      ...row,
      state: stage === "live" ? "on" : "problem",
      stage,
      seen: {},
      problem: "It broke.",
      ...more,
    },
  );
  return v.line;
};
assert.equal(await said({}), "Your store is at https://rent.yourco.com");
assert.equal(
  await said({ config: { published: false } }),
  "https://rent.yourco.com works. Visitors see your store there once you publish it in Business.",
);
for (const change of [
  { state: "canceled" },
  { state: "trialing", trial: new Date(0) },
  { items: 1001 },
])
  assert.equal(
    await said(change),
    "https://rent.yourco.com works. Your store is offline. Open Business to bring it back.",
  );
assert.equal(
  await said({}, "broken"),
  "It broke. Your store still works at https://app.example.net/?store=bounce",
);
assert.equal(
  await said({ config: { published: false } }, "broken"),
  "It broke.",
);

// ---- When to look again
const start = 1.8e12,
  minute = 60000,
  hour = 60 * minute,
  day = 24 * hour,
  after = (from, state, age, fails = 0, asked) => {
    const v = next(
      { state: from, fails, created: new Date(start), host: row.host },
      { state, problem: "" },
      start + age,
      asked,
    );
    return [v.state, v.due - start - age, v.problem];
  };
for (const [age, wait] of [
  [0, 2 * minute],
  [59 * minute, 2 * minute],
  [hour, 15 * minute],
  [3 * day - 1, 15 * minute],
  [3 * day, hour],
  [14 * day, day],
  [30 * day, Infinity],
])
  assert.deepEqual(after("waiting", "waiting", age), ["waiting", wait, ""]);
// The wait for a certificate starts when the records are right.
assert.deepEqual(after("waiting", "cert", 5 * day), ["cert", 2 * minute, ""]);
assert.deepEqual(after("cert", "cert", 14 * minute), ["cert", 2 * minute, ""]);
assert.match(after("cert", "cert", 15 * minute)[2], /We keep trying/);
// Live: once a day, and two bad looks are forgiven.
assert.deepEqual(after("cert", "live", 0), ["live", day, ""]);
assert.deepEqual(after("live", "live", 9 * day, 2), ["live", day, ""]);
assert.deepEqual(after("live", "cert", 0, 0).slice(0, 2), [
  "live",
  15 * minute,
]);
assert.deepEqual(after("live", "waiting", 0, 1).slice(0, 2), [
  "live",
  15 * minute,
]);
// Pressing the button does not use them up.
assert.deepEqual(after("live", "waiting", 0, 2, true).slice(0, 2), [
  "live",
  15 * minute,
]);
assert.equal(after("broken", "waiting", hour, 3, true)[0], "broken");
// It was live long ago, but the fault starts now.
assert.deepEqual(after("live", "waiting", 90 * day, 2), [
  "broken",
  hour,
  "There is no DNS record for rent.yourco.com.",
]);
assert.deepEqual(after("broken", "waiting", 2 * day, 9).slice(0, 2), [
  "broken",
  hour,
]);
assert.deepEqual(after("broken", "cert", 4 * day, 99).slice(0, 2), [
  "broken",
  day,
]);
assert.deepEqual(after("broken", "live", 90 * day, 99), ["live", day, ""]);
console.log("Store domain rules passed");
