// How many people visit a store and how many of them book: counting a visit, the numbers for
// the Visitors page, and one website in Umami for each store. Umami may be slow or gone. No
// customer ever waits for it, and no visitor's name, email or address goes there.
import {
  brief,
  failure,
  hash,
  hits,
  need,
  one,
  originOk,
  pool,
  session,
  spaceAt,
  tx,
  visitorIp,
} from "./db.mjs";
import { valid, validStore } from "./commercial.mjs";
import { row } from "./connections.mjs";
import { hostName } from "./host.mjs";
import { clock, storeLink } from "./letters.mjs";
import { addSite, dropSite, read, record, stats } from "./umami.mjs";
import { date } from "../app/lib.js";
import { knownCountry } from "../app/phone.js";
export { stats };

// Whether this server counts visits to this store at all.
export const counts = (w) => stats() && ["Growth", "Pro"].includes(w.plan);
// Where the law wants people asked before they are counted: the EU, the countries that follow
// its rules, the UK, and what belongs to them.
const asking = new Set(
  "Åland Islands,Austria,Belgium,Britain (UK),Bulgaria,Croatia,Cyprus,Czech Republic,Denmark,Estonia,Finland,France,French Guiana,Germany,Gibraltar,Greece,Guadeloupe,Guernsey,Hungary,Iceland,Ireland,Isle of Man,Italy,Jersey,Latvia,Liechtenstein,Lithuania,Luxembourg,Malta,Martinique,Mayotte,Netherlands,Norway,Poland,Portugal,Romania,Réunion,Slovakia,Slovenia,Spain,St Martin (French),Svalbard & Jan Mayen,Sweden,Switzerland".split(
    ",",
  ),
);
// Why a store only counts the people who say yes, or "" when it counts whoever did not
// object. A country Relay cannot read may be one of those above.
export function askFirst(w) {
  const country = knownCountry(w.config?.country);
  return !country ? "unknown" : asking.has(country) ? "law" : "";
}
// What the store's own pages are told: "ask", "count", or null when nothing is counted.
export const counting = (w, r) =>
  counts(w) && r?.state === "on" ? (askFirst(w) ? "ask" : "count") : null;

// ---- One visit. The answer is always 204, before Umami hears of it.
const events = [
  "item_viewed",
  "cart_added",
  "checkout_started",
  "booking_requested",
  "quote_requested",
];
const pages = { visit: "/", account: "/bookings", policies: "/policies" };
const remembered = new Map();
async function find(slug) {
  const known = remembered.get(slug);
  if (known && Date.now() - known.at < 60000) return known.v;
  const w = await one(
      pool,
      `select ${brief} from spaces s where slug=$1`,
      slug,
    ),
    r = w && (await row(pool, w.id, "visitors")),
    how = w && w.config.published !== false && valid(w) ? counting(w, r) : null,
    v = how && {
      space: w.id,
      site: r.data.site,
      how,
      items: new Set(
        (
          await pool.query(
            "select id from products where space=$1 and coalesce(f_visible,true)",
            [w.id],
          )
        ).rows.map((p) => p.id),
      ),
    };
  if (remembered.size > 2000) remembered.clear();
  remembered.set(slug, { at: Date.now(), v });
  return v;
}
// Only the name of the site they came from, never the page. Whoever comes back from paying or
// signing did not find the store there.
const nameOf = (url) => URL.parse(url || "")?.hostname;
function cameFrom(from, own) {
  try {
    const { protocol, hostname } = new URL(from);
    return /^https?:$/.test(protocol) &&
      !/(^|\.)stripe\.com$/.test(hostname) &&
      ![
        own,
        nameOf(process.env.RELAY_ORIGIN),
        nameOf(process.env.SIGNUDOC_URL),
      ].includes(hostname)
      ? "https://" + hostname + "/"
      : "";
  } catch {
    return "";
  }
}
function campaign(utm) {
  const q = new URLSearchParams();
  for (const k of ["source", "medium", "campaign"]) {
    const v = String(utm?.[k] ?? "")
      .replace(/[^\w .-]/g, "")
      .trim()
      .slice(0, 60);
    if (v) q.set("utm_" + k, v);
  }
  return q.size ? "?" + q : "";
}
const reason = (e) => e.cause?.code || e.code || e.name;
let complained = 0;
const complain = (e) => {
  if (Date.now() - complained < 3600000) return;
  complained = Date.now();
  console.error("Visitor stats: a visit was not counted", reason(e));
};
async function take(req) {
  const { headers } = req;
  if (
    !stats() ||
    headers.get("dnt") === "1" ||
    headers.get("sec-gpc") === "1" ||
    Number(headers.get("content-length")) > 2048 ||
    !(await originOk(req))
  )
    return;
  const text = await req.text();
  if (text.length > 2048) return;
  const b = JSON.parse(text) || {},
    ip = visitorIp(req);
  if (!Object.hasOwn(pages, b.name) && !events.includes(b.name)) return;
  if (ip && (await hits("visit:" + hash(ip))) > 120) return;
  const w = await find(String(b.store || "").slice(0, 150));
  if (!w || (w.how === "ask" && b.agreed !== true)) return;
  // On a store's own address, a visit to that store alone.
  const host = hostName(headers.get("host"));
  if (
    headers.get("origin") !== process.env.RELAY_ORIGIN &&
    (await spaceAt(host)) !== w.space
  )
    return;
  if (b.name === "item_viewed" && !w.items.has(b.item)) return;
  const key = req.cookies.get("relay")?.value;
  if (
    key &&
    (await one(
      pool,
      "select 1 from sessions s join roles r on r.who=s.who where s.token=$1 and s.expires>now() and r.space=$2",
      hash(key),
      w.space,
    ))
  )
    return;
  const link = b.name === "visit" ? campaign(b.utm) : "",
    visit = {
      website: w.site,
      hostname: host,
      ip: ip || "127.0.0.1",
      userAgent: String(headers.get("user-agent") || "").slice(0, 500),
      // One origin for each visit: a link that says where it stands knows best.
      referrer:
        b.name === "visit" && !link.includes("utm_source")
          ? cameFrom(b.from, host)
          : "",
    },
    url =
      b.name === "visit"
        ? "/" + link
        : b.name === "item_viewed"
          ? "/item/" + b.item
          : pages[b.name] || "/",
    // A page they saw, something they did, or for an item both.
    list = [];
  if (!events.includes(b.name) || b.name === "item_viewed")
    list.push({ ...visit, url });
  if (events.includes(b.name)) list.push({ ...visit, url, name: b.name });
  record(list)
    .catch((e) => {
      complain(e);
      // The worker makes it again, with the same id.
      if (e.unknown)
        return pool.query(
          "update connections set state='waiting',due=now(),tries=0 where space=$1 and kind='visitors' and state='on'",
          [w.space],
        );
    })
    .catch(complain);
}
export async function visitPost(req) {
  try {
    await take(req);
  } catch (e) {
    if (!(e instanceof SyntaxError)) complain(e);
  }
  return new Response(null, { status: 204 });
}

// ---- The Visitors page
// When a day begins in the store's zone, also on the days the clocks change.
export function dayStart(zone, day) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  });
  const wanted = Date.parse(day + "T00:00:00Z");
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const f = Object.fromEntries(
      format.formatToParts(at).map((v) => [v.type, +v.value]),
    );
    at -= Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute) - wanted;
  }
  return at;
}
const sites = [
  [/^(.*\.)?google\.[a-z.]+$|^google$/, "Google"],
  [/^(.*\.)?(facebook\.com|fb\.(com|me))$|^(facebook|fb)$/, "Facebook"],
  [/^(.*\.)?instagram\.com$|^(instagram|ig)$/, "Instagram"],
  [/^(.*\.)?bing\.com$|^bing$/, "Bing"],
  [/^(.*\.)?yelp\.[a-z.]+$|^yelp$/, "Yelp"],
  [/^(.*\.)?nextdoor\.[a-z.]+$|^nextdoor$/, "Nextdoor"],
  [/^(.*\.)?tiktok\.com$|^tiktok$/, "TikTok"],
  [/^(.*\.)?youtube\.com$|^youtu\.be$|^youtube$/, "YouTube"],
];
const siteName = (v) =>
  sites.find(([is]) => is.test(v.toLowerCase()))?.[1] ||
  v.replace(/^www\./, "");
const devices = {
  mobile: "Phone",
  tablet: "Tablet",
  laptop: "Computer",
  desktop: "Computer",
};
// The same name once, the most first.
function together(list) {
  const all = new Map();
  for (const { name, n } of list) all.set(name, (all.get(name) || 0) + n);
  return [...all]
    .map(([name, n]) => ({ name, n }))
    .filter((v) => v.n)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
async function gather(w, r, days) {
  const zone = w.prefs.zone || "America/New_York",
    { today } = clock(w),
    from = date(1 - days, today),
    earlier = date(1 - 2 * days, today),
    [seen, orders, names] = await Promise.all([
      read(r.data.site, {
        from: dayStart(zone, from),
        to: dayStart(zone, date(1, today)) - 1,
        zone,
        events,
      }),
      // Relay's own orders, so what the store reads here is what it has. A quote request that
      // was declined is a canceled order, but nobody booked anything.
      pool.query(
        `select left(record->>'created',10) as day,f_status<>'Draft' and record->'declined' is null as booked,coalesce(record->>'asked','')<>'' as asked,count(*)::int as n
           from orders where space=$1 and record->>'online'='true' and left(record->>'created',10)>=$2 group by 1,2,3`,
        [w.id, earlier],
      ),
      pool.query("select id,f_name as name from products where space=$1", [
        w.id,
      ]),
    ]);
  const { quotes = "Off" } = w.data.settings,
    // A store that prices each rental first gets quote requests in place of bookings.
    instead = quotes === "Instead",
    sum = (list) => list.reduce((n, v) => n + v.n, 0),
    made = (is, start, end) =>
      sum(orders.rows.filter((v) => v[is] && v.day >= start && v.day <= end)),
    before = date(-1, from),
    known = new Map(names.rows.map((p) => ["/item/" + p.id, p.name])),
    did = seen.events[instead ? "quote_requested" : "booking_requested"],
    // Orders say that they came from the store since the same version of Relay that counts
    // visits, so both start on the same day.
    since = clock(w, Date.parse(r.data.since) || Date.now()).today,
    first = since > from ? since : from,
    origins = together(
      [...seen.sites, ...seen.campaigns]
        .filter((v) => v.name)
        .map((v) => ({ ...v, name: siteName(v.name) })),
    );
  return {
    days,
    from,
    to: today,
    now: seen.now,
    quotes,
    asks: askFirst(w),
    visitors: seen.visitors,
    before: seen.before,
    // Nothing to compare with when Relay did not count all of the time before.
    compare: since <= earlier,
    // The day the counting began, if that is in this period.
    since: since > from ? since : "",
    // Visitors who booked or asked, fewer than the orders when somebody does it twice.
    booked: did,
    share: seen.visitors < 20 ? null : (100 * did) / seen.visitors,
    bookings: made("booked", first, today),
    bookingsBefore: made("booked", earlier, before),
    asked: made("asked", first, today),
    askedBefore: made("asked", earlier, before),
    series: Array.from({ length: days }, (_, i) => {
      const day = date(i, from);
      return day < since
        ? { day }
        : {
            day,
            visitors: seen.days.get(day) || 0,
            bookings: made(instead ? "asked" : "booked", day, day),
          };
    }),
    steps: [
      { label: "Visited", n: seen.visitors },
      { label: "Looked at an item", n: seen.events.item_viewed },
      { label: "Added something", n: seen.events.cart_added },
      { label: "Started checkout", n: seen.events.checkout_started },
      !instead && { label: "Booked", n: seen.events.booking_requested },
      quotes !== "Off" && {
        label: "Asked for a quote",
        n: seen.events.quote_requested,
      },
    ].filter(Boolean),
    origins: together([
      ...origins,
      {
        name: "Directly, or from an app",
        n: Math.max(0, seen.visitors - sum(origins)),
      },
    ]).slice(0, 8),
    items: together(
      seen.paths
        .filter((v) => v.name.startsWith("/item/"))
        .map((v) => ({ ...v, name: known.get(v.name) || "Removed item" })),
    ).slice(0, 8),
    devices: together(
      seen.devices.map((v) => ({ ...v, name: devices[v.name] || "Other" })),
    ),
  };
}
// Kept for a minute, so that a page left open or pressed again asks Umami once.
const reports = new Map();
function report(w, r, days) {
  const key = [w.id, days].join("/"),
    known = reports.get(key);
  if (known && Date.now() - known.at < 60000) return known.v;
  const v = gather(w, r, days).catch((e) => {
    console.error("Visitor stats: no answer", reason(e));
    // Asked again soon, but not by every page at once.
    if (reports.get(key)?.v === v) reports.get(key).at = Date.now() - 50000;
    return { down: true };
  });
  if (reports.size > 500) reports.clear();
  reports.set(key, { at: Date.now(), v });
  return v;
}
const load = (c, id) => one(c, `select ${brief} from spaces s where id=$1`, id);
export async function visitorsGet(req) {
  try {
    const asked = Number(req.nextUrl.searchParams.get("days")),
      days = [7, 30, 90].includes(asked) ? asked : 30;
    const { w, r } = await tx(async (c) => {
      const s = await session(c, req);
      need(s, "Staff access required", 401);
      need(
        ["Owner", "Manager"].includes(s.kind),
        "Your role cannot open this.",
      );
      const w = await load(c, s.space);
      need(counts(w), "Visitor stats are not available.", 404);
      return { w, r: await row(c, w.id, "visitors") };
    });
    return Response.json(
      {
        space: w.id,
        store: storeLink(w),
        ...(r?.state === "on"
          ? await report(w, r, days)
          : { waiting: waitLine(w) }),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}

// ---- The card on the Connections page. There is nothing to set up.
const open = (w) => w.config.published !== false && valid(w);
const waitLine = (w) =>
  open(w)
    ? "Getting ready, a minute or two."
    : "Relay counts visits while your store is online.";
const notice = (asks) =>
  "We count visits to this store to see what works. This uses no cookies and does not follow you to other sites. We keep the page, the site you came from, your kind of device and browser, and your rough area, not your name or your internet address. " +
  (asks
    ? "We only do this if you allow it on this page."
    : "You can switch it off on this page.");
export const visitors = {
  name: "Visitor stats",
  shown: () => stats(),
  async view(c, w, r) {
    if (!counts(w))
      return {
        state: "locked",
        line: "See how many people visit your store and how many book.",
      };
    const asks = askFirst(w),
      base = { asks, notice: notice(asks) };
    if (r?.state !== "on")
      return {
        ...base,
        state: open(w) ? "waiting" : "paused",
        line: waitLine(w),
      };
    // Nobody waits for Umami here: `late` tells the page to look again.
    let known;
    report(w, r, 30).then((v) => (known = v));
    await new Promise((done) => setImmediate(done));
    return {
      ...base,
      state: open(w) ? "on" : "paused",
      ready: true,
      late: !known,
      line: !open(w)
        ? waitLine(w)
        : !known
          ? "Relay counts who visits your store."
          : known.down
            ? "Visitor stats are not answering. Your store is not affected."
            : known.visitors === 1
              ? "1 visitor in the last 30 days."
              : known.visitors.toLocaleString("en-US") +
                " visitors in the last 30 days.",
    };
  },
  ops: {},
};

// ---- The worker's part. A store gets its website when it is first online; Umami hears of it
// after it is written down here, always with the same id, so there is never a second one.
const later = (tries) =>
  new Date(Date.now() + Math.min(60, 2 ** tries) * 60000);
export async function keepSites(signal) {
  if (!stats()) return;
  // Side by side: while Umami hangs, new stores must not take the turn of deleted ones.
  await Promise.all([makeSites(signal), dropSites(signal)]);
}
async function makeSites(signal) {
  await pool.query(
    `insert into connections(space,kind,state,data,due)
       select s.id,'visitors','waiting',jsonb_build_object('site',gen_random_uuid()),now() from spaces s
         where s.plan in ('Growth','Pro') and ${validStore} and s.config->>'published' is distinct from 'false'
           and not exists(select 1 from connections c where c.space=s.id and c.kind='visitors') limit 20
     on conflict do nothing`,
  );
  const { rows } = await pool.query(
    `select c.space,c.data->>'site' as site,c.tries,s.slug from connections c join spaces s on s.id=c.space
       where c.kind='visitors' and c.state='waiting' and c.due<=now() order by c.due limit 20`,
  );
  for (const { space, site, tries, slug } of rows) {
    if (signal?.aborted) break;
    try {
      await addSite(site, slug, { signal });
      const { rowCount } = await pool.query(
        "update connections set state='on',due=null,tries=0,checked=now(),data=data||jsonb_build_object('since',$2::text) where space=$1 and kind='visitors'",
        [space, new Date().toISOString()],
      );
      // The business was deleted while Umami made it.
      if (!rowCount) await leave(pool, site);
    } catch (e) {
      console.error("Visitor stats: no website", space, reason(e));
      await pool.query(
        "update connections set tries=tries+1,due=$2 where space=$1 and kind='visitors' and state='waiting'",
        [space, later(tries)],
      );
    }
  }
}
async function dropSites(signal) {
  const gone = await pool.query(
    "select id,tries from stats_gone where due<=now() order by due limit 20",
  );
  for (const { id, tries } of gone.rows) {
    if (signal?.aborted) break;
    try {
      await dropSite(id, { signal });
      await pool.query("delete from stats_gone where id=$1", [id]);
    } catch (e) {
      console.error("Visitor stats: not deleted yet", id, reason(e));
      await pool.query(
        "update stats_gone set tries=tries+1,due=$2 where id=$1",
        [id, later(tries)],
      );
    }
  }
}
const leave = (c, id) =>
  c.query(
    "insert into stats_gone(id) values($1) on conflict(id) do update set due=now()",
    [id],
  );
// A business is being deleted: its visits have to go too, when Umami answers.
export async function forgetVisits(c, space) {
  const r = await row(c, space, "visitors");
  if (r?.data.site) await leave(c, r.data.site);
}
