// A store's own address for the emails Relay sends its customers, such as hello@partyco.com.
// Resend sends them, so the domain is registered there, in Relay's own account, with a key
// that may do more than send (RESEND_DOMAINS_KEY). The owner adds the DNS records Resend
// asks for, and one of Relay's that names the store: Resend's records prove the domain to
// Relay, not whose store it is. Everything is in spaces.emails.domain:
// - name, local: the address is local@name. zone: the domain whose records these are.
// - id, status, records: as Resend gave them. status is "expired" once Relay gave up.
// - proven: when the store's own record was seen. No email leaves from the domain before.
// - created, checked, next: when it was set up, last asked about, and is asked about again.
// - since: when it first worked. told: which address the owners were last told about.
// - refused: when Resend last turned down an email from it. refusals: how often it did.
// - away: since when the plan has none.
// - dmarc: false when the domain has no DMARC record. All times are in milliseconds.
import { brief, hash, need, one, pool, tx } from "./db.mjs";
import { valid } from "./commercial.mjs";
import { few } from "./connections.mjs";
import { ask, resolver, shape, zoneOf } from "./domains.mjs";
import { hostName } from "./host.mjs";
import { notifyOwners } from "./jobs.mjs";
import { deliver, delivery } from "../app/api/delivery.js";
import { validEmail } from "../app/emails.js";
import { words } from "../app/words.js";
const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
export const offered = () => !!process.env.RESEND_DOMAINS_KEY;
const works = (d) =>
  !!d?.id &&
  !!d.proven &&
  !d.refused &&
  // Resend still sends from a domain that is partly verified.
  ["verified", "partially_verified"].includes(d.status);
const mayUse = (w) => valid(w) && w.plan !== "Starter";
// The address this store's emails leave from, or "" for Relay's.
export const ownSender = (w) =>
  offered() && works(w.emails?.domain) && mayUse(w)
    ? w.emails.domain.local + "@" + w.emails.domain.name
    : "";

// ---- Resend. Resolves to {status, ok, body}; status 0 is no answer.
async function call(method, path, body, signal) {
  const limit = AbortSignal.timeout(9000);
  try {
    const r = await fetch("https://api.resend.com/domains" + path, {
      method,
      headers: {
        Authorization: "Bearer " + process.env.RESEND_DOMAINS_KEY,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    const said = await r.json().catch((e) => {
      // An answer nobody can read is none: an empty list would mean the domain is gone.
      if (r.ok) throw e;
      return {};
    });
    return { status: r.status, ok: r.ok, body: said };
  } catch {
    return { status: 0, ok: false, body: {} };
  }
}
const busy = (r) => !r.status || r.status === 429 || r.status >= 500;
// The operator hears about what no store can solve. Never with the key or an address.
async function alarm(r) {
  const name = String(r.body.name || r.status).slice(0, 60);
  console.error("Email domain setup failed", name);
  if (process.env.RELAY_ALERT_EMAIL && delivery())
    await deliver({
      code: "domains-" + name + new Date().toISOString().slice(0, 13),
      email: process.env.RELAY_ALERT_EMAIL,
      subject: "Relay operational alert",
      body:
        "Email domain setup failed: " +
        name +
        ". Check RESEND_DOMAINS_KEY and how many domains your Resend plan includes.",
    }).catch(() => {});
}
// Relay's own list of domains at Resend, looked through for one name: {id, made}, where
// `made` is when it was added there.
async function inAccount(name, signal) {
  let after = "";
  for (let page = 0; page < 20; page++) {
    const r = await call("GET", "?limit=100" + after, undefined, signal);
    if (!r.ok) return { fault: r };
    const list = r.body.data || [],
      found = list.find((v) => v.name === name);
    if (found)
      return {
        id: found.id,
        // "2026-04-26 20:21:26.347412+00"
        made: Date.parse(
          String(found.created_at)
            .replace(" ", "T")
            .replace(/([+-]\d\d)$/, "$1:00"),
        ),
      };
    if (!r.body.has_more || !list.length) return {};
    after = "&after=" + encodeURIComponent(list.at(-1).id);
  }
  return {};
}
// Deletes a domain at Resend and, once it is gone, its note in senders_gone.
export async function forget(id, signal) {
  if (!offered()) return false;
  const r = await call(
    "DELETE",
    "/" + encodeURIComponent(id),
    undefined,
    signal,
  );
  if (r.ok || r.status === 404)
    await pool.query("delete from senders_gone where id=$1", [id]);
  return r.ok || r.status === 404;
}
// A domain no store uses any more. The note stays until Resend has deleted it, and only a
// domain with a note may be set up by a store while it still stands in Relay's account.
export const letGo = (c, d) =>
  c.query(
    "insert into senders_gone(id,name,due) values($1,$2,now()+interval '1 minute') on conflict(id) do update set due=excluded.due",
    [d.id, d.name],
  );

// ---- Names
const mailboxes =
    /^(gmail|googlemail|yahoo|ymail|rocketmail|outlook|hotmail|live|msn|icloud|aol|proton|protonmail|gmx)\.(com?\.)?[a-z]{2,3}$|^(me|mac)\.com$|^(comcast|att|verizon|sbcglobal|bellsouth|cox)\.net$/,
  domainOf = (from) =>
    hostName(
      String(from || "")
        .replace(/>\s*$/, "")
        .split("@")[1],
    ),
  within = (a, b) => !!a && !!b && (a === b || a.endsWith("." + b));
// What an owner typed or pasted, as a domain's name. `shared` lets a public mailbox through.
function nameOf(typed) {
  let name = "";
  try {
    name = new URL(
      "https://" +
        String(typed || "")
          .trim()
          .slice(0, 300)
          .replace(/^[a-z]+:\/\//i, "")
          .replace(/^[^/]*@/, ""),
    ).hostname.replace(/^www\.|\.$/g, "");
  } catch {}
  return name;
}
function domainName(typed) {
  const name = nameOf(typed);
  need(
    name.length >= 4 && name.length <= 253 && shape.test(name),
    "Enter a domain like partyco.com.",
    400,
  );
  need(
    !mailboxes.test(name),
    "Use a domain you own, like partyco.com. " +
      name +
      " is a shared mailbox service.",
    400,
  );
  need(
    ![
      hostName(new URL(process.env.RELAY_ORIGIN).hostname),
      domainOf(process.env.RELAY_FROM),
      domainOf(process.env.RELAY_FROM_OFFERS),
    ].some((v) => within(name, v) || within(v, name)),
    "That domain belongs to Relay. Enter a domain of your own.",
    400,
  );
  return name;
}
function localPart(typed) {
  const v = String(typed || "")
    .trim()
    .toLowerCase()
    .replace(/@.*$/, "");
  need(
    /^[a-z0-9](?:[a-z0-9._-]{0,38}[a-z0-9])?$/.test(v) && !v.includes(".."),
    "Before the @, use letters, numbers, dots and dashes.",
    400,
  );
  return v;
}
// The whole name of a record. Resend gives names as most companies ask for them, without
// the domain: "send.mail" for mail.partyco.com is send.mail.partyco.com.
export function fullName(name, domain) {
  if (!name || name === "@") return domain;
  if (within(name, domain)) return name;
  const a = name.split("."),
    b = domain.split(".");
  for (let n = Math.min(a.length, b.length); n > 0; n--)
    if (a.slice(-n).join(".") === b.slice(0, n).join("."))
      return [...a, ...b.slice(n)].join(".");
  return name + "." + domain;
}

// ---- What DNS says
// Whether the store's own record is there. A long one comes in pieces, and some people copy
// the quotation marks too.
const proof = async (name, space, dns) =>
  (await ask(dns, "Txt", "_relay." + name).catch(() => [])).some(
    (v) =>
      [v]
        .flat()
        .join("")
        .replace(/["“”\s]/g, "") === space,
  );
// Whether the domain, or the one above it, tells mailboxes what to do with fakes. Undefined
// when DNS does not say.
async function hasDmarc(name, zone, dns) {
  for (const v of new Set([name, zone || name])) {
    const rows = await ask(dns, "Txt", "_dmarc." + v).catch(() => null);
    if (!rows) return;
    if (rows.some((t) => /^v=DMARC1/i.test([t].flat().join("")))) return true;
  }
  return false;
}

// ---- Keeping it
const load = (c, id, lock = "") =>
  one(c, `select ${brief} from spaces s where s.id=$1` + lock, id);
const lock = (id, fn) =>
  tx(async (c) => fn(c, await load(c, id, " for update of s")));
const keep = async (c, w) => {
  await c.query("update spaces set emails=$2 where id=$1", [w.id, w.emails]);
};
const page =
  "\n\nOpen Connections in Relay: " +
  process.env.RELAY_ORIGIN +
  "/#Connections";
// Why a domain that worked does not work now.
const fault = (d) =>
  d.refused
    ? "The email service turned down an email from " +
      d.local +
      "@" +
      d.name +
      "."
    : "A DNS record of " + d.name + " is missing or was changed.";
// Tells the owners when the address their emails come from has changed, once each way.
async function tell(c, w) {
  const d = w.emails.domain,
    now = ownSender(w);
  if (!mayUse(w) || (d.told || "relay") === (now ? "own" : "relay")) return;
  d.told = now ? "own" : "relay";
  if (now)
    await notifyOwners(
      c,
      w,
      "Your emails now come from " + now,
      `${words(w.data.settings).People} see ` +
        now +
        " as the sender from now on. Their replies go to " +
        (w.data.settings.email || "your store email") +
        ", as before." +
        page,
    );
  else
    await notifyOwners(
      c,
      w,
      "Your emails go out from Relay's address again",
      fault(d) +
        " Nothing is lost: your emails go out from Relay's address, and Relay switches back by itself once " +
        d.name +
        " works again." +
        page,
    );
}
const wait = (d, now = Date.now()) =>
  works(d)
    ? DAY
    : d.status === "temporary_failure"
      ? HOUR
      : now - (d.broken || d.created) < 3 * DAY
        ? 10 * MINUTE
        : 6 * HOUR;
// Puts what Resend and DNS said on the store, whose row is locked.
async function apply(c, w, v) {
  const now = Date.now(),
    d = w.emails.domain;
  if (v.gone) {
    const was = d.told === "own" || d.since;
    delete w.emails.domain;
    await keep(c, w);
    if (was && mayUse(w))
      await notifyOwners(
        c,
        w,
        "Your emails go out from Relay's address again",
        "The email service does not know " +
          d.name +
          " any more, so your emails go out from Relay's address. Nothing is lost. Set your domain up again to use it." +
          page,
      );
    return;
  }
  d.status = v.status || d.status;
  if (v.records) d.records = v.records;
  if (v.proven) d.proven ||= now;
  if (v.dmarc !== undefined) d.dmarc = v.dmarc;
  d.checked = now;
  // Used again after an hour, and after twice as long each time it is turned down once more,
  // or the owners would hear every hour that their address changed.
  if (
    d.refused &&
    d.status === "verified" &&
    now - d.refused > HOUR * 2 ** Math.min((d.refusals || 1) - 1, 7)
  )
    delete d.refused;
  if (works(d)) {
    d.since ||= now;
    delete d.broken;
  } else if (d.since) d.broken ||= now;
  d.next = now + wait(d, now);
  await tell(c, w);
  await keep(c, w);
}
// Asks Resend and DNS about a store's domain, and Resend to look again where it gave up.
// Resolves to what apply() takes, or {fault} when there is no answer to go by.
async function look(d, space, { dns = resolver(), signal } = {}) {
  const at = "/" + encodeURIComponent(d.id);
  if (["not_started", "failed", "partially_failed"].includes(d.status))
    await call("POST", at + "/verify", undefined, signal);
  const [r, proven, dmarc] = await Promise.all([
    call("GET", at, undefined, signal),
    d.proven || proof(d.name, space, dns),
    hasDmarc(d.name, d.zone, dns),
  ]);
  if (r.status === 404) return { gone: true };
  if (!r.ok) return { fault: r };
  return {
    status: String(r.body.status || ""),
    records: recordsOf(r.body),
    proven: !!proven,
    dmarc,
  };
}
const recordsOf = (body) =>
  (Array.isArray(body.records) ? body.records : [])
    .slice(0, 20)
    .map(({ record, type, name, value, ttl, priority, status }) => ({
      record,
      type,
      name,
      value,
      ttl,
      priority,
      status,
    }));

// ---- The owner's operations. Each reads, asks Resend and only then locks the store.
const slow = "The email service did not answer. Try again in a minute.",
  other = "Another store on Relay uses this domain.",
  closed = "This domain cannot be set up here. Write to support.",
  broken = "Relay cannot set up domains right now. Write to support.";
const note = (name) => "new:" + name;
// Whether a domain in Relay's account came from setting it up here, since the note was
// written. Anything older is the operator's own: no store may take it, and nothing here may
// delete it. A minute is left for clocks that differ.
const ours = (mine, since) => mine.made >= +new Date(since) - MINUTE;
// Registers a name at Resend and resolves to the domain as it is there. Until the store has
// it, a note says since when Relay itself is setting it up: if the answer gets lost, the next
// try finds it in Relay's account and may take it, and the worker clears away what nobody took.
async function register(name) {
  const { since } = await one(
    pool,
    "insert into senders_gone(id,name,due) values($1,$2,now()+interval '20 minutes') on conflict(id) do update set due=excluded.due returning since",
    note(name),
    name,
  );
  const drop = () =>
    pool.query("delete from senders_gone where id=$1", [note(name)]);
  let r = await call("POST", "", { name });
  if (r.status === 403 && /registered|already/i.test(r.body.message || "")) {
    const mine = await inAccount(name);
    need(!mine.fault, slow, 503);
    if (!mine.id) {
      await drop();
      need(
        false,
        "This domain is already used with the same email service by another account. Remove it there, or use a part of it, like mail." +
          name +
          ".",
        409,
      );
    }
    // Put off, so that the worker does not delete it at this moment.
    const left = await one(
      pool,
      "update senders_gone set due=now()+interval '20 minutes' where id=$1 returning id",
      mine.id,
    );
    if (!left && !ours(mine, since)) {
      await drop();
      need(false, closed, 409);
    }
    r = await call("GET", "/" + encodeURIComponent(mine.id));
    need(r.status !== 404, slow, 503);
  }
  if (r.ok && r.body.id) return r.body;
  if (busy(r) || r.ok) need(false, slow, 503);
  await drop();
  need(r.status !== 422, "Check the spelling of your domain.", 400);
  await alarm(r);
  need(false, broken, 503);
}
const used = (c, name, space) =>
  one(
    c,
    "select 1 as hit from spaces where id<>$1 and emails->'domain'->>'name'=$2 and emails->'domain'->>'id' is not null",
    space,
    name,
  );
export const ops = {
  async domainSet(w, b) {
    need(mayUse(w), "Your own address needs the Growth or Pro plan.", 402);
    const name = domainName(b.name),
      local = localPart(b.local);
    // Pressed twice, or pressed again because the answer got lost.
    if (w.emails.domain?.id && w.emails.domain.name === name)
      return ops.domainLocal(w, b);
    need(!(await used(pool, name, w.id)), other, 409);
    await few(w.id, "email");
    // Someone who mistyped should hear so now, not after three days of waiting. Without an
    // answer from DNS, Resend is asked all the same.
    const zone = await zoneOf(name).catch(() => null);
    need(
      zone !== "",
      "We could not find this domain. Check the spelling, or buy it first.",
      400,
    );
    const made = await register(name);
    await call("POST", "/" + encodeURIComponent(made.id) + "/verify");
    try {
      await lock(w.id, async (c, w) => {
        need(mayUse(w), "Your own address needs the Growth or Pro plan.", 402);
        need(!(await used(c, name, w.id)), other, 409);
        const had = w.emails.domain,
          now = Date.now();
        if (had?.id && had.id !== made.id) await letGo(c, had);
        w.emails.domain = {
          name,
          local,
          zone: zone || undefined,
          id: made.id,
          // A domain that was here before can be verified already. Its records say nothing
          // about this store.
          status: String(made.status || "not_started"),
          records: recordsOf(made),
          created: now,
          next: now + MINUTE,
        };
        await keep(c, w);
        await c.query("delete from senders_gone where id=any($1::text[])", [
          [made.id, note(name)],
        ]);
      });
    } catch (e) {
      // Not this store's after all: the worker deletes it.
      await letGo(pool, { id: made.id, name }).catch(() => {});
      if (e.code === "23505") need(false, other, 409);
      throw e;
    }
  },
  async domainLocal(w, b) {
    const local = localPart(b.local);
    await lock(w.id, async (c, w) => {
      need(w.emails.domain?.id, "Your domain was removed.", 409);
      w.emails.domain.local = local;
      await keep(c, w);
    });
  },
  async domainCheck(w) {
    const d = w.emails.domain;
    need(d?.id, "Your domain was removed.", 409);
    await few(w.id, "email");
    const v = await look(d, w.id);
    need(!v.fault || !busy(v.fault), slow, 503);
    if (v.fault) {
      await alarm(v.fault);
      need(false, broken, 503);
    }
    await lock(w.id, async (c, w) => {
      if (w.emails.domain?.id === d.id) await apply(c, w, v);
    });
    return { message: "We looked just now." };
  },
  async domainDrop(w, b) {
    let gone;
    await lock(w.id, async (c, w) => {
      const d = w.emails.domain;
      // Changed in another window since this page was opened.
      need(
        !d || !b.name || b.name === d.name,
        "Your domain is " + d?.name + " now.",
        409,
      );
      if (d?.id) await letGo(c, d);
      gone = d?.id;
      delete w.emails.domain;
      await keep(c, w);
    });
    if (gone) await forget(gone).catch(() => {});
    return { message: "Domain removed." };
  },
};

// ---- The worker's turn
export async function checkSenders({ dns, signal } = {}) {
  if (!offered()) return;
  let failed;
  const each = async (rows, fn) => {
    for (const row of rows) {
      if (signal?.aborted) return;
      await fn(row).catch((e) => (failed = e));
    }
  };
  // Put off before the call, so that one that cannot be deleted does not come first for ever.
  const gone = await pool.query(
    `update senders_gone set tries=tries+1,due=now()+least(interval '1 day',interval '5 minutes'*power(2,tries))
       where id in(select id from senders_gone where due<=now() order by due limit 5) returning id,name,since`,
  );
  await each(gone.rows, async ({ id, name, since }) => {
    const real = id.startsWith("new:") ? await inAccount(name, signal) : { id };
    if (real.fault) return;
    if (real.made !== undefined && !ours(real, since)) delete real.id;
    const store =
      real.id &&
      (await one(
        pool,
        "select 1 as hit from spaces where emails->'domain'->>'id'=$1",
        real.id,
      ));
    if (real.id && !store && !(await forget(real.id, signal))) return;
    await pool.query("delete from senders_gone where id=$1", [id]);
  });
  const due = await pool.query(
    `select id from spaces where emails->'domain'->>'id' is not null and not suspended
       and coalesce((emails->'domain'->>'next')::numeric,0)<=$1 order by (emails->'domain'->>'next')::numeric nulls first limit 5`,
    [Date.now()],
  );
  await each(due.rows, async ({ id }) => {
    let w;
    await lock(id, async (c, now) => {
      const d = now.emails.domain;
      if (!d?.id) return;
      d.next = Date.now() + 10 * MINUTE;
      // Without the plan the domain stands unused. It is kept for a month.
      if (mayUse(now)) delete d.away;
      else d.away ||= Date.now();
      const over =
        d.away && Date.now() - d.away > 30 * DAY
          ? "away"
          : !d.since && Date.now() - d.created > 14 * DAY
            ? "expired"
            : "";
      if (over) {
        await letGo(c, d);
        if (over === "away") delete now.emails.domain;
        else
          now.emails.domain = {
            name: d.name,
            local: d.local,
            status: "expired",
          };
      } else w = now;
      await keep(c, now);
    });
    if (!w) return;
    const d = w.emails.domain,
      v = await look(d, id, { dns, signal });
    if (signal?.aborted) return;
    if (v.fault) {
      if (!busy(v.fault)) await alarm(v.fault);
      return;
    }
    await lock(id, async (c, now) => {
      if (now?.emails.domain?.id === d.id) await apply(c, now, v);
    });
  });
  if (failed) throw failed;
}
// Resend turned down an email from a store's own address: Relay's takes over, and Resend is
// asked about the domain at once.
export const refuse = (space, address) =>
  pool.query(
    `update spaces set emails=jsonb_set(jsonb_set(jsonb_set(emails,'{domain,refused}',to_jsonb($2::bigint)),'{domain,refusals}',to_jsonb(coalesce((emails->'domain'->>'refusals')::int,0)+1)),'{domain,next}','0')
       where id=$1 and emails->'domain'->>'id' is not null and (emails->'domain'->>'local')||'@'||(emails->'domain'->>'name')=$3`,
    [space, Date.now(), address],
  );
// Resend's webhook about a domain only says that there is something to ask about.
export const nudge = (id) =>
  pool.query(
    "update spaces set emails=jsonb_set(emails,'{domain,next}','0') where emails->'domain'->>'id'=$1",
    [String(id)],
  );
// The key for one letter from one address: Resend refuses to send the same key again under
// another sender for a day.
export const letterKey = (id, address) =>
  address ? id + "/" + hash(address).slice(0, 12) : id;
// A try that got no clear answer may have been taken: until Resend says no, the next one
// must come from the same address, or the customer has the email twice. The job's `detail`
// remembers it.
export const triedFrom = (address) =>
  `Tried ${new Date().toISOString()} from ${address || "Relay"}`;
export function lastTry(m) {
  const v = m.tries && /^Tried (\S+) from (\S+)$/.exec(m.detail || "");
  return v
    ? { at: Date.parse(v[1]), address: v[2] === "Relay" ? "" : v[2] }
    : null;
}

// ---- What the owner sees
function stage(w) {
  const d = w.emails?.domain;
  return !d
    ? "none"
    : d.status === "expired"
      ? "expired"
      : !mayUse(w)
        ? "paused"
        : works(d)
          ? "live"
          : d.since
            ? "broken"
            : "waiting";
}
const purposes = {
  SPF: (r) =>
    r.type === "MX"
      ? "Tells us when an email could not be delivered."
      : "Says that we may send email for you.",
  DKIM: () => "Signs your emails, so that nobody can pass for you.",
};
export function domainView(w, owner) {
  if (!offered()) return { state: "hidden" };
  const d = w.emails?.domain,
    state = stage(w),
    zone = d?.zone,
    email = String(w.data.settings.email || "").toLowerCase(),
    mine = validEmail(email) && !mailboxes.test(nameOf(email));
  return {
    state,
    owner,
    plan: mayUse(w),
    reply: w.data.settings.email || "",
    name: d?.name || (mine ? nameOf(email) : ""),
    local: d?.local || (mine ? email.split("@")[0] : "hello"),
    checked: d?.checked || null,
    dmarc: d?.dmarc === false && ["live", "waiting"].includes(state),
    // One of its records may be there and the domain refused all the same.
    refused: !!d?.refused,
    zone: zone || d?.name || "",
    records: d?.id
      ? [
          ...(d.records || []).map((r) => ({
            type: r.type,
            name: r.name,
            full: fullName(r.name, d.name),
            value: r.value,
            priority: r.priority,
            found: r.status === "verified",
            purpose: purposes[r.record]?.(r),
          })),
          {
            type: "TXT",
            name:
              "_relay" +
              (zone && zone !== d.name
                ? "." + d.name.slice(0, -zone.length - 1)
                : ""),
            full: "_relay." + d.name,
            value: w.id,
            found: !!d.proven,
            purpose: "Shows Relay that the domain is yours.",
          },
        ]
      : [],
  };
}
const locked =
  "Your own address needs the Growth or Pro plan. Your emails go out from Relay's address.";
export const card = {
  name: "The address your emails come from",
  state: async (c, w) => {
    if (!offered()) return null;
    const d = w.emails?.domain;
    return {
      none: mayUse(w)
        ? {
            state: "off",
            line: `${words(w.data.settings).People} see an address at your own domain, such as hello@partyco.com, instead of Relay's. You need a domain and access to its settings.`,
          }
        : { state: "locked", line: locked },
      expired: {
        state: "off",
        line:
          "We did not find the records of " + d?.name + " within two weeks.",
      },
      paused: { state: "paused", line: locked },
      waiting: {
        state: "waiting",
        line: "Waiting for your DNS records. Until then your emails go out as before.",
      },
      live: {
        state: "on",
        line: "Your emails come from " + d?.local + "@" + d?.name + ".",
      },
      broken: {
        state: "problem",
        line:
          "Your emails go out from Relay's address for now. " +
          (d ? fault(d) : ""),
      },
    }[stage(w)];
  },
};
