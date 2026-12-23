// A store's own web address: which DNS records its owner has to add, whether they are there
// yet, and which store a visitor on that address gets. One row for each store, in
// store_domains:
// - `host` is the address, `other` the same one with or without "www.", which leads to it.
// - `proof` is when the TXT record with the store's id was seen. Only that says whose
//   address it is: anyone can type any name. From then on Caddy may ask for a certificate.
// - `state` is waiting (for the records), cert (they are right, but the address does not
//   answer as this store yet), live, or broken (it was live and stopped).
// - `created` is when the present wait or fault began and `due` when to look next; infinity
//   is after we gave up. `seen` is what DNS said at the last look.
// spaces.domain is the address to put in links. It is set only while the address is live.
//   node server/domains.mjs <store> <address>   gives a store an address the operator has
// set up at the host, where Relay does not see the records (README).
import https from "node:https";
import { BlockList, isIP, isIPv6 } from "node:net";
import { Resolver } from "node:dns/promises";
import { pathToFileURL } from "node:url";
import { brief, hash, local, need, one, pool, tx } from "./db.mjs";
import { hostName } from "./host.mjs";
import { valid } from "./commercial.mjs";
import { notifyOwners } from "./jobs.mjs";
import { few } from "./connections.mjs";
import { words } from "../app/words.js";

// ---- Settings: the name stores' CNAME records point at, and Relay's own addresses for
// domains without "www." in front, which cannot have a CNAME. Owners are told to enter
// these at their DNS service, so what cannot stand there counts as not set (settings.mjs
// says so in the log).
export const target = (env = process.env) => nameIn(env.RELAY_DOMAIN_TARGET);
export const addresses = () =>
  (process.env.RELAY_DOMAIN_IP || "")
    .split(",")
    .map((v) => v.trim())
    .filter(isIP)
    // As DNS answers it, however it was typed.
    .map((v) =>
      isIPv6(v) ? new URL("http://[" + v + "]").hostname.slice(1, -1) : v,
    );
export const offered = () => !!target() || addresses().length > 0;

// ---- Names
export const shape =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/;
// The domain in what somebody typed, whatever they pasted around it, or "".
function nameIn(text) {
  const typed = String(text || "").trim();
  let name = "";
  try {
    const url = new URL(
      /^[a-z]+:\/\//i.test(typed) ? typed : "https://" + typed,
    );
    if (!url.username) name = hostName(url.hostname);
  } catch {}
  return name.length <= 253 && shape.test(name) ? name : "";
}
// The domain an owner typed for the store.
export function hostOf(text) {
  const name = nameIn(text);
  need(
    name && !/\.(localhost|local|internal|test|invalid|example)$/.test(name),
    "Enter an address like rent.yourcompany.com.",
    400,
  );
  need(
    ![new URL(process.env.RELAY_ORIGIN).hostname, target()].some(
      (v) => v && (name === v || name.endsWith("." + v)),
    ),
    "That address belongs to Relay. Enter a domain of your own.",
    400,
  );
  return name;
}
const twin = (host, zone) =>
  host === zone ? "www." + zone : host === "www." + zone ? zone : null;

// ---- DNS. Its own resolver, so that answers this computer keeps are not used.
export const resolver = () => new Resolver({ timeout: 2000, tries: 2 });
// What DNS has for a name, [] when there is nothing. Any other fault is thrown.
export const ask = (dns, type, name) =>
  dns["resolve" + type](name).then(
    (v) => [v].flat(),
    (e) => {
      if (["ENODATA", "ENOTFOUND", "EBADRESP"].includes(e.code)) return [];
      throw e;
    },
  );
// Names like co.uk have records too, but nobody's domain is kept there.
const suffix =
  /^(ac|co|com|edu|gov|id|ltd|me|net|nsw|org|plc|sch|web)\.[a-z]{2}$/;
// The domain whose records these are: the name itself or one above it. "" if none exists.
export async function zoneOf(host, dns = resolver()) {
  for (
    let name = host;
    name.includes(".") && !suffix.test(name);
    name = name.slice(name.indexOf(".") + 1)
  )
    // DNS answers for a name with a CNAME with what the other name has.
    if (
      !(await ask(dns, "Cname", name)).length &&
      (await ask(dns, "Soa", name)).length
    )
      return name;
  return "";
}
const companies = [
  [/\.domaincontrol\.com$/, "GoDaddy"],
  [/\.registrar-servers\.com$/, "Namecheap"],
  [/\.cloudflare\.com$/, "Cloudflare"],
  [/\.(squarespacedns|googledomains)\.com$/, "Squarespace"],
  [/\.wixdns\.net$/, "Wix"],
];
const nets = (list) => {
  const all = new BlockList();
  for (const v of list) {
    const [net, bits] = v.split("/");
    all.addSubnet(net, Number(bits), isIPv6(net) ? "ipv6" : "ipv4");
  }
  return (ip) => all.check(ip, isIPv6(ip) ? "ipv6" : "ipv4");
};
// Where Cloudflare's proxy answers instead of the address in the record.
const cloudflare = nets([
  "104.16.0.0/12",
  "172.64.0.0/13",
  "188.114.96.0/20",
  "2606:4700::/32",
  "2a06:98c0::/29",
]);
// A record may name any address, and Relay must not call its own network for a stranger.
export const inside = nets([
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "224.0.0.0/3",
  "::/127",
  "64:ff9b::/96",
  "fc00::/7",
  "fe80::/10",
  "ff00::/8",
]);

// ---- Whether an address answers as the store
// Asks one server for a page as a visitor would. Resolves to {status, body}, or {error}
// when there is no answer or its certificate is not good.
export const visit = (host, address, path, { signal } = {}) =>
  new Promise((done) => {
    const limit = AbortSignal.timeout(4500);
    https
      .get(
        {
          host: address,
          servername: host,
          path,
          headers: { Host: host, "User-Agent": "Relay" },
          agent: false,
          signal: signal ? AbortSignal.any([signal, limit]) : limit,
        },
        (r) => {
          let body = "";
          r.setEncoding("utf8");
          r.on("data", (v) => (body += v).length > 200 && r.destroy());
          r.on("error", () => {});
          r.on("close", () => done({ status: r.statusCode, body }));
        },
      )
      .on("error", (e) => done({ error: e.code || e.name }));
  });
// What app/domain-check answers on a store's address.
export const answer = (space) => hash("domain:" + space);

// Looks at a row's records and, once the domain is proven, at what the address shows.
// `prove` keeps the proof before that, as Caddy asks for it during the visit. `dns` and
// `get` can be stand-ins. Resolves to {state, seen, problem, proof, zone, other}.
export async function checkDomain(
  row,
  { dns = resolver(), get = visit, prove = () => {}, signal } = {},
) {
  const { host, space } = row,
    stop = () => dns.cancel?.(),
    faults = [];
  // One fault must not hide what the other questions found.
  const look = (type, name) =>
    name
      ? ask(dns, type, name).catch(() => {
          faults.push(name);
          return [];
        })
      : [];
  signal?.addEventListener("abort", stop);
  try {
    const zone = row.zone || (await zoneOf(host, dns).catch(() => "")),
      other = twin(host, zone),
      [cname, a, aaaa, txt, to4, to6, ns, cname2, a2, aaaa2, blocked] =
        await Promise.all([
          look("Cname", host),
          look("4", host),
          look("6", host),
          row.proof ? [] : look("Txt", "_relay." + host),
          look("4", target()),
          look("6", target()),
          look("Ns", zone),
          look("Cname", other),
          look("4", other),
          look("6", other),
          row.state === "live" ? "" : caa(host, zone, dns),
        ]);
    // A long text record comes in pieces, and some people copy the quotation marks too.
    const proof =
      !!row.proof ||
      txt.some((v) => v.join("").replace(/["“”\s]/g, "") === space);
    if (proof && !row.proof) await prove();
    const relay = [...new Set([...addresses(), ...to4, ...to6])],
      all = [...a.slice(0, 4), ...aaaa.slice(0, 4)],
      said = {};
    await Promise.all(
      all.map(async (ip) => {
        said[ip] =
          proof && (local() || relay.includes(ip) || !inside(ip))
            ? await get(host, ip, "/domain-check", { signal })
            : {};
      }),
    );
    const good = (ip) =>
        said[ip].status === 200 && said[ip].body.trim() === answer(space),
      // What the address shows decides. Whose address it is only explains why it is not
      // the store, and helps where nothing answered: without settings nobody knows the
      // right one, and a server without IPv6 cannot try those at all.
      wrong = all.filter(
        (ip) =>
          !good(ip) &&
          !relay.includes(ip) &&
          !(
            said[ip].error &&
            (!relay.length || (cname.length && isIPv6(ip) && a.some(good)))
          ),
      ),
      seen = {
        cname: cname[0]?.toLowerCase() || "",
        a,
        aaaa,
        ours: relay,
        wrong,
        company:
          companies.find(([name]) =>
            ns.some((v) => name.test("." + v.toLowerCase())),
          )?.[1] || "",
        twin: other && {
          cname: cname2[0]?.toLowerCase() || "",
          a: a2,
          aaaa: aaaa2,
        },
      },
      state =
        !proof || !all.length || wrong.length
          ? "waiting"
          : all.some(good)
            ? "live"
            : "cert";
    return {
      proof,
      zone,
      other,
      state,
      seen,
      problem:
        state === "live"
          ? ""
          : state === "cert"
            ? blocked
            : !all.length && faults.includes(host)
              ? "The company that keeps the records of " +
                (zone || host) +
                " does not answer. Try again later or ask them."
              : reason(host, zone, seen, all),
    };
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}
// Why an address is not the store, in the order an owner can do something about it.
function reason(host, zone, { wrong, a, company }, all) {
  if (!wrong.length) return "";
  if (company === "Cloudflare" && wrong.every(cloudflare))
    return "Cloudflare's proxy is on. Set this record to DNS only.";
  if (a.length && wrong.every(isIPv6))
    return "There is an AAAA record that points somewhere else. Delete it.";
  if (wrong.length < all.length)
    return (
      "There is a second record for " +
      host +
      " that points to " +
      wrong[0] +
      ". Delete it."
    );
  return [zone, "www." + zone].includes(host)
    ? host +
        " shows another website. Point it here, or use rent." +
        zone +
        " and keep that website."
    : host +
        " points somewhere else. Change its record to " +
        (offered() ? "the one shown here." : "the one you got for your store.");
}
// A CAA record says who may make certificates. The nearest one going up counts.
async function caa(host, zone, dns) {
  for (let name = host; ; name = name.slice(name.indexOf(".") + 1)) {
    const rules = await ask(dns, "Caa", name).catch(() => null);
    if (!rules) return "";
    const allowed = rules.map((v) => v.issue).filter((v) => v !== undefined);
    if (allowed.length && !allowed.some((v) => /^letsencrypt\.org\b/.test(v)))
      return (
        "A CAA record only allows " +
        (allowed[0].split(";")[0].trim() || "nobody") +
        " to make certificates. Add letsencrypt.org."
      );
    if (rules.length || name === zone || !name.includes(".")) return "";
  }
}

// ---- When to look again
const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
const slow =
  "Records are right, but the certificate could not be made yet. We keep trying.";
// What to keep after a look. A live address may miss two looks in a row before it counts
// as broken: a server that restarts is no reason to alarm anyone. Those are the worker's
// looks, with time in between. Someone who presses the button again and again (`asked`)
// does not use them up.
export function next(row, r, now = Date.now(), asked = false) {
  if (r.state === "live")
    return { state: "live", fails: 0, problem: "", due: now + DAY };
  const fails = row.fails + (asked && row.state === "live" ? 0 : 1),
    problem = r.problem || (r.state === "cert" ? slow : "");
  if (row.state === "live" && fails < 3)
    return { state: "live", fails, problem, due: now + 15 * MINUTE };
  if (["live", "broken"].includes(row.state)) {
    const created = row.state === "broken" ? Number(row.created) : now;
    return {
      state: "broken",
      fails,
      problem: problem || "There is no DNS record for " + row.host + ".",
      created,
      due: now + (now - created < 3 * DAY ? HOUR : DAY),
    };
  }
  // A certificate takes minutes, however long the records took before.
  const created =
      r.state === "cert" && row.state !== "cert" ? now : Number(row.created),
    age = now - created,
    wait =
      age < HOUR
        ? 2 * MINUTE
        : age < 3 * DAY
          ? 15 * MINUTE
          : age < 14 * DAY
            ? HOUR
            : age < 30 * DAY
              ? DAY
              : Infinity;
  return {
    state: r.state,
    fails: 0,
    problem: r.problem || (age >= 15 * MINUTE ? problem : ""),
    created,
    due: now + wait,
  };
}
const at = (ms) => (ms === Infinity ? "infinity" : new Date(ms));

// ---- Keeping it
export const rowOf = (c, space, lock = "") =>
  one(c, "select * from store_domains where space=$1" + lock, space);
const store = (c, id) =>
  one(c, `select ${brief} from spaces s where id=$1 for update of s`, id);
const relayLink = (w) => process.env.RELAY_ORIGIN + "/?store=" + w.slug;
// Why visitors find no store, whatever the address: "" when it is open to them.
const closed = (w) =>
  !valid(w)
    ? "Your store is offline. Open Business to bring it back."
    : w.config.published === false
      ? "Visitors see your store there once you publish it in Business."
      : "";
const still = (w) =>
  closed(w) ? "" : " Your store still works at " + relayLink(w);
const page = () =>
  "Open Connections in Relay: " + process.env.RELAY_ORIGIN + "/#Connections";
// The domain is this store's from now on, and whoever had it loses it: the new owner of a
// domain can add the record, the old one cannot. Comes after alone().
async function claim(c, space, host, other) {
  const names = [host, other].filter(Boolean),
    rivals = await c.query(
      "select space from store_domains where space<>$1 and proof is not null and (host=any($2) or other=any($2)) order by space",
      [space, names],
    );
  for (const { space: id } of rivals.rows) {
    const w = await store(c, id),
      lost = await one(
        c,
        "delete from store_domains where space=$1 and proof is not null and (host=any($2) or other=any($2)) returning host",
        id,
        names,
      );
    if (!w || !lost) continue;
    await c.query("update spaces set domain=null where id=$1", [id]);
    await notifyOwners(
      c,
      w,
      "Your store's address was removed",
      "Another Relay store proved it owns " +
        lost.host +
        ", so it was removed from yours." +
        still(w).replace(" ", "\n\n") +
        "\n\n" +
        page(),
    );
  }
}
// One claim at a time, or two stores that prove a name in the same second do not see each
// other. Before any row is locked, or two claims could wait for each other.
const alone = (c) =>
  c.query("select pg_advisory_xact_lock(hashtext('store domains'))");
const prove = (space, host, other) =>
  tx(async (c) => {
    await alone(c);
    // Removed or changed while DNS was asked.
    if ((await rowOf(c, space, " for update"))?.host !== host) return;
    await claim(c, space, host, other);
    await c.query("update store_domains set proof=now() where space=$1", [
      space,
    ]);
  });
// Checks a row and keeps the outcome. Resolves to the row as it is now, or undefined when
// it was removed or changed meanwhile.
export async function look(row, { asked = false, ...how } = {}) {
  const r = await checkDomain(row, {
    ...how,
    prove: () => prove(row.space, row.host, row.other),
  });
  // Cut short: nothing was learned, so nothing changes.
  if (how.signal?.aborted) return row;
  // The last look before a live address counts as broken: if Relay cannot even reach its
  // own address, the fault is here and not with one store's domain.
  if (row.state === "live" && r.state !== "live" && row.fails >= 2)
    if (!(await relayAnswers(how))) return row;
  return tx(async (c) => {
    const w = await store(c, row.space),
      now = await rowOf(c, row.space, " for update");
    if (!w || now?.host !== row.host) return;
    const v = next(now, r, Date.now(), asked),
      kept = await one(
        c,
        `update store_domains set state=$2,fails=$3,problem=$4,due=$5,created=coalesce($6,created),checked=now(),
           live=case when $2='live' then coalesce(live,now()) else live end,
           seen=coalesce($7,seen),zone=coalesce($8,zone),other=case when $8::text is null then other else $9 end
         where space=$1 returning *`,
        row.space,
        v.state,
        v.fails,
        v.problem || null,
        at(v.due),
        v.created ? at(v.created) : null,
        r.seen || null,
        r.zone || null,
        r.other || null,
      ),
      link = v.state === "live" ? row.host : null;
    if (w.domain !== link) {
      // An address that an earlier version kept for a store that no longer proves it.
      if (link)
        await c.query(
          "update spaces set domain=null where domain=$1 and id<>$2",
          [link, w.id],
        );
      await c.query("update spaces set domain=$2 where id=$1", [w.id, link]);
    }
    if (
      v.state === "live" &&
      now.state !== "live" &&
      w.domain !== link &&
      w.plan !== "Starter"
    )
      await notifyOwners(
        c,
        w,
        (closed(w) ? "Your address is ready: " : "Your store is at ") +
          row.host,
        closed(w)
          ? "https://" + row.host + " works. " + closed(w)
          : "Your store now opens at https://" +
              row.host +
              `\n\nShare this address from now on. Relay uses it in the emails it sends your ${words(w.data.settings).people}. The old address still works.`,
      );
    if (v.state === "broken" && now.state === "live")
      await notifyOwners(
        c,
        w,
        "Your store's address stopped working",
        "https://" +
          row.host +
          " does not show your store any more. " +
          afar(v.problem, row.host) +
          (closed(w)
            ? "\n\n"
            : "\n\nYour store still works at " +
              relayLink(w) +
              " and your emails use that address until yours works again. ") +
          "We keep looking.\n\n" +
          page(),
      );
    return kept;
  });
}
// The reason in an email, where the records do not stand next to it.
const afar = (problem, host) =>
  problem
    .replace("this record", "the record of " + host)
    .replace("shown here", "shown in Connections")
    .replace("Point it here", "Point it to Relay");
async function relayAnswers({ dns = resolver(), get = visit, signal } = {}) {
  const { protocol, hostname } = new URL(process.env.RELAY_ORIGIN);
  if (protocol !== "https:") return true;
  const list = await Promise.all(
    ["4", "6"].map((v) => ask(dns, v, hostname).catch(() => [])),
  );
  for (const ip of list.flat().slice(0, 2))
    if ((await get(hostname, ip, "/health", { signal })).status) return true;
  return false;
}
// The worker's turn: the ten that are due longest, all at once. They are put off before
// the look, so that one that cannot be looked at does not come first for ever.
export async function checkStoreDomains(how = {}) {
  const { rows } = await pool.query(
    `update store_domains set due=now()+interval '5 minutes' where space in (
       select space from store_domains join spaces s on s.id=space where due<=now() and not s.suspended order by due limit 10
     ) returning *`,
  );
  const went = await Promise.allSettled(rows.map((row) => look(row, how))),
    bad = went.find((v) => v.status === "rejected");
  if (bad) throw bad.reason;
}

// ---- Serving
// The store whose address this is, with `at`, its main address, or undefined.
export const storeByHost = (host) =>
  one(
    pool,
    `select ${brief},d.host as at from store_domains d join spaces s on s.id=d.space where (d.host=$1 or d.other=$1) and d.proof is not null order by d.host=$1 desc limit 1`,
    hostName(host),
  );

// ---- The card on the Connections page
const line = "Your store at your own address, like rent.yourcompany.com.",
  shell = {
    waiting: "waiting",
    cert: "waiting",
    live: "on",
    broken: "problem",
  };
// The records an owner has to add. `found` is true, false, what is there instead, or left
// out before the first look.
function records({ host, other, zone, seen, proof, space }) {
  if (!offered() || !zone) return [];
  const short = (v) => (v === zone ? "@" : v.slice(0, -zone.length - 1)),
    to = target(),
    leads = (name, s, purpose) => {
      const found = (value) => {
        if (!s) return;
        // An A record says nothing about whether the AAAA record is there.
        const has = !isIP(value)
          ? [...s.a, ...s.aaaa]
          : isIPv6(value)
            ? s.aaaa
            : s.a;
        return (
          s.cname === value ||
          has.includes(value) ||
          // Some companies offer ALIAS or answer with the address behind a CNAME.
          (!isIP(value) && has.some((ip) => seen.ours.includes(ip))) ||
          s.cname ||
          has.find((ip) => !seen.ours.includes(ip)) ||
          false
        );
      };
      return (
        name !== zone && to
          ? [["CNAME", to]]
          : name !== zone && name === other
            ? [["CNAME", zone]]
            : addresses().map((ip) => [isIPv6(ip) ? "AAAA" : "A", ip])
      ).map(([type, value]) => ({
        type,
        name: short(name),
        full: name,
        value,
        found: found(value),
        purpose,
      }));
    };
  return [
    ...leads(host, seen.a && seen, "Leads visitors to your store."),
    {
      type: "TXT",
      name: short("_relay." + host),
      full: "_relay." + host,
      value: space,
      found: seen.a ? !!proof : undefined,
      purpose:
        "Shows that the domain is yours. You can remove it once your domain is on.",
    },
    ...(host === zone
      ? leads(other, seen.twin, "Makes " + other + " work too.")
      : []),
  ];
}
export const domain = {
  name: "Your store's address",
  // Its state is in store_domains, not in the table the other cards share.
  row: async (c, space) => {
    const d = await rowOf(c, space);
    return d && { ...d, stage: d.state, state: shell[d.state] };
  },
  shown: (w, d) => offered() || !!d,
  view: async (c, w, d) => {
    const bare = addresses().length > 0;
    if (!d)
      return { state: w.plan === "Starter" ? "locked" : "off", line, bare };
    const link = relayLink(w),
      base = {
        host: d.host,
        other: d.other,
        link,
        checked: d.checked,
        problem: d.problem,
      };
    if (w.plan === "Starter" && d.stage === "live")
      return {
        ...base,
        state: "paused",
        line:
          d.host +
          " sends visitors to your Relay address while you are on Starter.",
      };
    // Once the domain works, www. in front of it may still be missing.
    const list = records(d),
      late = list.filter((v) => v.full === d.other && v.found !== true);
    return {
      ...base,
      state: d.state,
      line: {
        waiting:
          d.due === Infinity
            ? "We stopped looking. Press Check now when the records are in."
            : "Waiting for your DNS records. We look every few minutes, you can close this page.",
        cert: "Your records are right. We are making the security certificate, a few minutes at most.",
        live: closed(w)
          ? "https://" + d.host + " works. " + closed(w)
          : "Your store is at https://" + d.host,
        broken: d.problem + still(w),
      }[d.stage],
      company: d.seen.company,
      // ALIAS is for a domain without anything in front.
      alias: d.host === d.zone && target(),
      records: d.stage === "live" ? late : list,
      // Not offered where the other name shows a website of its own.
      bare:
        d.other === d.zone && d.seen.twin && !d.seen.twin.a.length && bare
          ? addresses()
          : null,
    };
  },
  ops: {
    add: async (b, s, lock) => {
      const host = hostOf(b.domain);
      await few(s.space, "domain");
      // Whether it exists and where its records are kept is asked before anything is saved.
      const dns = resolver(),
        zone = await zoneOf(host, dns).catch(() =>
          need(
            false,
            "We could not look up this domain. Try again in a minute.",
            503,
          ),
        );
      need(
        zone,
        "We could not find this domain. Check the spelling, or buy it first.",
        400,
      );
      need(
        host !== zone || addresses().length,
        "Use www." +
          zone +
          " or rent." +
          zone +
          ". This server cannot take a bare domain.",
        400,
      );
      const row = await lock(async (c, w, d) => {
        need(
          valid(w),
          "Subscription expired. Open Business to restore access.",
          402,
        );
        need(
          w.plan !== "Starter",
          "Your own address comes with Growth and Pro.",
          402,
        );
        // Sent again, as when the first answer got lost on the way.
        if (d?.host === host) return rowOf(c, w.id);
        need(!d, "Remove " + d?.host + " first.", 409);
        return one(
          c,
          "insert into store_domains(space,host,other,zone) values($1,$2,$3,$4) returning *",
          w.id,
          host,
          twin(host, zone),
          zone,
        );
      });
      await look(row).catch(() => {});
      return {};
    },
    look: async (b, s, lock) => {
      await few(s.space, "domain");
      // Someone who looks has done something: the short waits begin again.
      let store;
      const row = await lock(async (c, w, d) => {
        need(d, "Your domain was removed.", 409);
        store = w;
        return one(
          c,
          "update store_domains set created=case when state in ('waiting','cert') then now() else created end where space=$1 returning *",
          w.id,
        );
      });
      const now = await look(row, { asked: true }),
        live = now?.state === "live";
      return {
        message:
          live && row.state !== "live" && store.plan !== "Starter"
            ? closed(store)
              ? now.host + " works now."
              : "Your store is at " + now.host + "."
            : live && now.problem
              ? "We could not open " +
                now.host +
                " just now. We look again in 15 minutes."
              : "We looked just now.",
      };
    },
    remove: async (b, s, lock) => {
      await lock(async (c, w, d) => {
        // Changed in another window since this page was opened.
        need(
          !d || !b.host || b.host === d.host,
          "Your domain is " + d?.host + " now.",
          409,
        );
        await c.query("delete from store_domains where space=$1", [w.id]);
        await c.query("update spaces set domain=null where id=$1", [w.id]);
      });
      return { message: "Domain removed." };
    },
  },
};

// ---- For the operator
async function give(slug, address) {
  need(slug && address, "Usage: node server/domains.mjs <store> <address>");
  const host = hostOf(address),
    zone = await zoneOf(host).catch(() => ""),
    other = twin(host, zone);
  await tx(async (c) => {
    await alone(c);
    const w = await one(c, "select id from spaces where slug=$1", slug);
    need(w, "There is no store " + slug + ".");
    await claim(c, w.id, host, other);
    await c.query("delete from store_domains where space=$1", [w.id]);
    await c.query(
      "insert into store_domains(space,host,other,zone,proof,state) values($1,$2,$3,$4,now(),'cert')",
      [w.id, host, other, zone || null],
    );
    await c.query("update spaces set domain=null where id=$1 and domain<>$2", [
      w.id,
      host,
    ]);
  });
  console.log(
    host +
      " belongs to " +
      slug +
      " now. The worker looks at it within a minute.",
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  give(...process.argv.slice(2))
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
