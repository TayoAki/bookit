// The QuickBooks card on the Connections page: connecting a company, the questions before
// anything is sent, the list of bookings, and the buttons. What is sent and how is in
// quickbooks.mjs. Owners connect and choose; managers may look after the list.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { date, tax } from "../app/lib.js";
import { bookOf } from "./books.mjs";
import { few } from "./connections.mjs";
import {
  audit,
  brief,
  failure,
  guard,
  hash,
  need,
  needStaff,
  one,
  pool,
  session,
  token,
  tx,
} from "./db.mjs";
import { ready, returnTo, signInUrl, trade } from "./intuit.mjs";
import { clock } from "./letters.mjs";
import {
  fault,
  forgetCustomers,
  giveBack,
  hold,
  howTo,
  keep,
  letGo,
  lookAgain,
  mayRun,
  refresh,
  sealed,
  survey,
  turnOf,
  whole,
  work,
} from "./quickbooks.mjs";
import { imprint, seal } from "./secrets.mjs";

const PAGE = 50,
  desk = ["Owner", "Manager"],
  rowOf = (c, space) =>
    one(c, "select * from quickbooks where space=$1", space),
  storeOf = (c, space) =>
    one(c, `select ${brief} from spaces s where id=$1`, space),
  has = (list, id) => !!list?.some((v) => v.id === id),
  noStore = { headers: { "Cache-Control": "no-store" } };
const n = (v, one, many) => v + " " + (v === 1 ? one : many);
// Why nothing goes over while the plan does not allow it.
const planLine = (w) =>
  w.plan === "Starter"
    ? "Sending is part of Growth. Nothing is lost."
    : "Your plan needs attention. Bookings wait here and nothing is lost.";
async function countsOf(c, q) {
  const counts = { waiting: 0, problem: 0, sent: 0, left: 0 };
  if (q?.realm_hash)
    for (const r of (
      await c.query(
        "select status,count(*)::int as count from quickbooks_bookings where space=$1 and realm_hash=$2 group by status",
        [q.space, q.realm_hash],
      )
    ).rows)
      counts[r.status] = r.count;
  return counts;
}

// How the card stands, for the page around it, the menu and the overview.
export const quickbooks = {
  name: "QuickBooks",
  state: async (c, w, role) => {
    if (!ready() || !desk.includes(role)) return null;
    const q = await rowOf(c, w.id),
      may = mayRun(w);
    if (!q || q.state === "off")
      return {
        state: w.plan === "Starter" ? "locked" : "off",
        line: "Your bookings, payments and refunds go into your books on their own.",
      };
    // Before anything else: without the plan nothing about the connection can be put right.
    if (!may) return { state: "paused", line: planLine(w) };
    if (["stuck", "lost"].includes(q.state))
      return { state: "problem", line: await fault(q) };
    if (q.state === "setup")
      return {
        state: "waiting",
        line: "Connected to " + q.company + ". Nothing is sent yet.",
      };
    if (q.state === "paused")
      return {
        state: "paused",
        line: "Bookings wait here and go over when you turn it back on.",
      };
    const { problem } = await countsOf(c, q);
    return problem
      ? {
          state: "problem",
          line: n(problem, "booking needs", "bookings need") + " a look.",
        }
      : { state: "on", line: "Sending to " + q.company + "." };
  },
};

// ------------------------------------------------------------------ What the page gets
// Intuit wants its own button, unchanged. The operator puts the file in public/.
const button = () =>
  ["svg", "png"]
    .map((type) => "connect-to-quickbooks." + type)
    .filter((file) => existsSync(join(process.cwd(), "public", file)))
    .map((file) => "/" + file)[0] || null;
// The first days to choose from. The one chosen years ago stays one of them.
const range = (today, since) => {
  const year = (n) =>
      Number(today.slice(0, 4)) + n + today.slice(4).replace("02-29", "02-28"),
    from = year(-2);
  return { from: since && since < from ? since : from, to: year(1) };
};
// The products there have their account already. Only when that is gone there, new products
// need another one.
const locked = (q) =>
  Object.keys(q.items).length > 0 && has(q.choices.income, q.settings.income);
// The answers so far, or what most stores will choose.
function answers(q, today) {
  const { income, deposit, tax, taxNow, usesTax } = q.choices,
    s = q.settings;
  return {
    since: s.since || today,
    income: has(income, s.income)
      ? s.income
      : (income?.find((v) => /rent|sales|service/i.test(v.name)) || income?.[0])
          ?.id || "",
    deposit: has(deposit, s.deposit) ? s.deposit : deposit?.[0]?.id || "",
    tax: !usesTax
      ? "line"
      : (s.run && s.tax === "line") || has(tax, s.tax)
        ? s.tax
        : has(tax, taxNow)
          ? taxNow
          : tax?.length === 1
            ? tax[0].id
            : "",
  };
}
// How many bookings go over with this first day, and whether any of them has sales tax.
async function reach(q, since) {
  const w = await whole(q.space),
    how = { ...howTo(q, w), since };
  let count = 0,
    taxed = Number(w.data.settings.tax) > 0;
  for (const o of w.data.orders)
    if (bookOf(o, how)) {
      count++;
      taxed ||= tax(o) > 0;
    }
  return { count, taxed };
}
async function view(space, role, find = {}) {
  const w = await storeOf(pool, space),
    q = await rowOf(pool, space),
    owner = role === "Owner",
    { today } = clock(w),
    base = {
      space,
      card: await quickbooks.state(pool, w, role),
      plan: w.plan,
      allowed: mayRun(w),
      button: button(),
      state: q?.state || "off",
    };
  if (base.state === "off") return base;
  const counts = await countsOf(pool, q),
    status = Object.hasOwn(counts, find.status) ? find.status : null,
    text = String(find.q || "")
      .trim()
      .replace(/^#/, "")
      .slice(0, 100),
    page = Math.max(1, Math.min(10000, Math.floor(Number(find.page)) || 1)),
    list = (
      await pool.query(
        `select b.booking,p.f_name as name,b.total,b.status,b.sent,b.due,b.tries,b.code,b.problem,b.tid,b.docs ? 'invoice' as there,b.docs->'ask'->>'twin' as twin,b.code='removed' and ${unpaid("b.docs")} as anew,count(*) over()::int as found
           from quickbooks_bookings b
           left join orders o on o.space=b.space and o.id=b.booking
           left join customers p on p.space=b.space and p.id=o.customer
           where b.space=$1 and b.realm_hash=$2 and ($3::text is null or b.status=$3)
             and ($4='' or b.booking::text=$4 or p.f_name ilike '%'||$5||'%')
           order by b.status='problem' desc,b.booking desc limit ${PAGE} offset $6`,
        [
          space,
          q.realm_hash,
          status,
          text,
          text.replace(/[\\%_]/g, "\\$&"),
          (page - 1) * PAGE,
        ],
      )
    ).rows,
    { next } = await one(
      pool,
      "select min(due) as next from quickbooks_bookings where space=$1 and realm_hash=$2 and status='waiting' and tries>0",
      space,
      q.realm_hash,
    );
  return {
    ...base,
    company: q.company,
    run: q.settings.run || null,
    problem: ["stuck", "lost"].includes(q.state)
      ? { code: q.problem, text: await fault(q) }
      : null,
    counts,
    // QuickBooks did not answer; when Relay asks again.
    quiet: q.retry > new Date() ? q.retry : next > new Date() ? next : null,
    rows: list.map(({ found, tries, ...r }) => r),
    found: list[0]?.found || 0,
    page,
    ...(owner
      ? {
          by: q.who,
          settings: answers(q, today),
          choices: {
            income: q.choices.income || [],
            deposit: q.choices.deposit || [],
            tax: q.choices.tax || [],
            usesTax: !!q.choices.usesTax,
          },
          locked: locked(q),
          range: range(today, q.settings.since),
          ...(q.state === "setup" || q.problem === "rate"
            ? await reach(q, answers(q, today).since)
            : { count: null, taxed: true }),
        }
      : {}),
  };
}
const staff = async (c, req) => {
  need(ready(), "This is not available here.", 404);
  const s = await session(c, req);
  needStaff(s);
  need(desk.includes(s.kind), "Your role cannot open this.");
  return s;
};
export async function quickbooksGet(req) {
  try {
    const s = await tx((c) => staff(c, req));
    return Response.json(
      await view(s.space, s.kind, Object.fromEntries(req.nextUrl.searchParams)),
      noStore,
    );
  } catch (e) {
    return failure(e);
  }
}

// ------------------------------------------------------------------ The buttons
const WAIT = 8000,
  later = "Relay is sending right now. Try again in a minute.",
  silent =
    "QuickBooks is not answering. Nothing is lost. Try again in a few minutes.";
// Does something as the holder of the lease.
async function holding(space, fn) {
  const q = await hold(space, WAIT);
  need(q, later, 409);
  try {
    return await fn(q);
  } catch (e) {
    if (e.kind === "over") need(false, later, 409);
    throw e;
  } finally {
    await letGo(q);
  }
}
// Sends what is due while the person waits, as far as that goes in a few seconds. The worker
// does the rest.
async function send(q) {
  const until = Date.now() + WAIT,
    signal = AbortSignal.timeout(WAIT + 6000);
  while (Date.now() < until && (await work(turnOf(q, until, signal))));
}
const stateIs = (q, ...states) =>
  need(
    states.includes(q?.state),
    "This changed in the meantime. Look again.",
    409,
  );
function checked(q, b, today) {
  const { income, deposit, tax, usesTax } = q.choices,
    { from, to } = range(today, q.settings.since),
    since = String(b.since || ""),
    s = {
      since,
      income: String(b.income || ""),
      deposit: String(b.deposit || ""),
      tax: usesTax ? String(b.tax || "") : "line",
    };
  need(
    /^\d{4}-\d\d-\d\d$/.test(since) &&
      date(0, since) === since &&
      since >= from &&
      since <= to,
    "Choose a first day between two years ago and a year from now.",
    400,
  );
  need(has(income, s.income), "Choose the account for your income.", 400);
  need(has(deposit, s.deposit), "Choose where payments land.", 400);
  need(
    !s.tax || s.tax === "line" || has(tax, s.tax),
    "Choose your tax rate.",
    400,
  );
  need(
    !locked(q) || s.income === q.settings.income,
    "To change the income account, edit the products ending in (Relay) in QuickBooks.",
    409,
  );
  return s;
}
const change = (q, set, vals) =>
  pool.query(`update quickbooks set ${set} where space=$1`, [q.space, ...vals]);
// One booking on the list, in one of these states.
async function rowIn(q, b, ...statuses) {
  const row = await one(
    pool,
    "select booking,status,code,docs from quickbooks_bookings where space=$1 and realm_hash=$2 and booking=$3",
    q.space,
    q.realm_hash,
    Number.isSafeInteger(b.booking) ? b.booking : -1,
  );
  need(
    statuses.includes(row?.status),
    "This changed in the meantime. Look again.",
    409,
  );
  return row;
}
async function twinIn(q, b) {
  const { code, docs } = await rowIn(q, b, "problem");
  need(
    code === "twin" && b.twin && docs.ask?.twin === b.twin,
    "This changed in the meantime. Look again.",
    409,
  );
}
// No payment or refund went over for it. One that did stays with the invoice that was removed,
// and a new one would be open there for good.
const unpaid = (docs) =>
  `not exists(select from jsonb_object_keys(${docs}) k where k ~ '^-?[0-9]+$')`;
const again =
  "status='waiting',due=now(),first=now(),tries=0,code=null,problem=null,tid=null";
const mark = (q, set, where, ...args) =>
  pool.query(
    `update quickbooks_bookings set ${set} where space=$1 and realm_hash=$2 and ${where}`,
    [q.space, q.realm_hash, ...args],
  );

// Each gets the request, who asks, the store without its orders and the connection as it
// was. It returns {audit, message, …}.
const owners = {
  async connect(b, s, w, q) {
    need(
      mayRun(w),
      w.plan === "Starter"
        ? "QuickBooks is part of the Growth plan."
        : "Your plan needs attention first.",
      409,
    );
    need(
      !["on", "paused"].includes(q?.state),
      "Disconnect from QuickBooks first.",
      409,
    );
    await few(w.id, "quickbooks");
    const state = token();
    await pool.query(
      `insert into quickbooks(space,nonce,nonce_who,nonce_until) values($1,$2,$3,now()+interval '10 minutes')
         on conflict(space) do update set nonce=excluded.nonce,nonce_who=excluded.nonce_who,nonce_until=excluded.nonce_until`,
      [w.id, hash(state), s.who],
    );
    return { url: signInUrl(state) };
  },
  async save(b, s, w, q) {
    // An answer before the start, from a page that does not know yet that it has started
    // somewhere else, is no change of settings.
    stateIs(q, "setup", ...(b.first ? [] : ["on", "paused", "stuck"]));
    const { today } = clock(w),
      set = checked(q, b, today),
      fixed = q.state === "stuck" && ["account", "rate"].includes(q.problem),
      run = q.settings.run;
    // Whatever changes goes over at once, without the usual wait.
    await change(
      q,
      "settings=settings||$2,planned=null" +
        (fixed ? ",state=$3,problem=null" : ""),
      [set, ...(fixed ? [run || "setup"] : [])],
    );
    return {
      ...(await reach(q, set.since)),
      ...(run
        ? { audit: "Changed the QuickBooks settings", message: "Saved" }
        : {}),
    };
  },
  async start(b, s, w, q) {
    need(mayRun(w), planLine(w), 409);
    stateIs(q, "setup", "paused");
    const first = q.state === "setup",
      set = first ? checked(q, b, clock(w).today) : {};
    if (first && q.choices.usesTax && !set.tax)
      need(
        !(await reach(q, set.since)).taxed,
        "Choose which QuickBooks tax rate is your sales tax.",
        400,
      );
    const { rowCount } = await pool.query(
      "update quickbooks set state='on',settings=settings||$2,problem=null,retry=null,planned=case when $3 then null else planned end where space=$1 and state=$4",
      [q.space, { ...set, run: "on" }, first, q.state],
    );
    need(rowCount, "This changed in the meantime. Look again.", 409);
    // The worker may have it already, and then it does this too.
    const mine = await hold(q.space);
    if (mine)
      try {
        await send(mine);
      } finally {
        await letGo(mine);
      }
    return {
      audit: first
        ? "Started sending to QuickBooks"
        : "Turned QuickBooks back on",
      message: "Relay sends your bookings to QuickBooks now",
    };
  },
  async pause(b, s, w, q) {
    stateIs(q, "on");
    const { rowCount } = await pool.query(
      `update quickbooks set state='paused',settings=settings||'{"run":"paused"}' where space=$1 and state='on'`,
      [q.space],
    );
    need(rowCount, "This changed in the meantime. Look again.", 409);
    return { audit: "Paused sending to QuickBooks", message: "Paused" };
  },
  async check(b, s, w, q) {
    stateIs(q, "setup", "on", "paused", "stuck");
    await few(w.id, "quickbooks");
    return holding(w.id, async (q) => {
      stateIs(q, "setup", "on", "paused", "stuck");
      const x = turnOf(q, Date.now() + WAIT + 4000, AbortSignal.timeout(20000));
      try {
        await refresh(x);
      } catch (e) {
        if (["quiet", "busy", "time"].includes(e.kind))
          need(false, silent, 409);
        if (e.kind !== "stopped") throw e;
        // The key was refused, which is no proof yet that the connection ended.
        need(!(q.retry > new Date()), silent, 409);
        return {};
      }
      if (q.state === "stuck" && !(q.problem === "rate" && !q.settings.tax))
        await keep(q, { state: q.settings.run || "setup", problem: null });
      await mark(q, "due=now()", "status='waiting' and tries>0");
      if (q.state === "on") await send(q);
      return { message: "Checked with QuickBooks" };
    });
  },
  async disconnect(b, s, w, q) {
    need(
      q && q.state !== "off",
      "This changed in the meantime. Look again.",
      409,
    );
    await few(w.id, "quickbooks");
    return holding(w.id, async (q) => {
      await giveBack(q.space, q.tokens, AbortSignal.timeout(9000));
      const { run, ...settings } = q.settings;
      // The list of what is there stays, for when the same company is connected again.
      await keep(q, {
        state: "off",
        tokens: null,
        realm: null,
        company: null,
        access_until: null,
        refresh_until: null,
        nonce: null,
        nonce_who: null,
        nonce_until: null,
        grants: 0,
        retry: null,
        problem: null,
        planned: null,
        who: null,
        choices: {},
        settings,
      });
      await forgetCustomers(pool, q.space);
      return {
        audit: "Disconnected QuickBooks",
        message: "Disconnected from QuickBooks",
      };
    });
  },
};
// How it went, for the message at the bottom of the screen.
async function outcome(q) {
  const { waiting, problem } = await countsOf(pool, q);
  if (q.state !== "on") return "QuickBooks needs attention";
  if (problem) return n(problem, "booking needs", "bookings need") + " a look";
  const quiet = await one(
    pool,
    "select 1 from quickbooks_bookings where space=$1 and realm_hash=$2 and status='waiting' and tries>0 limit 1",
    q.space,
    q.realm_hash,
  );
  return quiet || q.retry > new Date()
    ? "QuickBooks is not answering. Relay tries again by itself"
    : waiting
      ? n(waiting, "booking goes", "bookings go") +
        (waiting > 20 ? " over one after another" : " over in the next minutes")
      : "Everything is in QuickBooks";
}
// Puts bookings back in the queue, and sends at once unless sending is off.
const queue = (more) => (b, s, w, q) =>
  holding(w.id, async (q) => {
    stateIs(q, "on", "paused", "stuck", "lost");
    const done = (await more(q, b)) || {};
    if (q.state !== "on" || !mayRun(w))
      return { ...done, message: "It goes over when Relay sends again" };
    await keep(q, { retry: null });
    await send(q);
    return { ...done, message: await outcome(q) };
  });
const both = {
  now: queue(async (q) => {
    stateIs(q, "on");
    await few(q.space, "quickbooks");
    await mark(q, "due=now()", "status='waiting'");
  }),
  retry: queue(async (q, b) => {
    if (b.booking === undefined)
      return void (await mark(q, again, "status='problem'"));
    await rowIn(q, b, "problem");
    await mark(q, again, "booking=$3", b.booking);
  }),
  replace: queue(async (q, b) => {
    const { code, docs } = await rowIn(q, b, "problem"),
      // The one there was removed, so this one is new, and asked for with an id of its own.
      anew = code === "removed",
      { rowCount } =
        docs.invoice && (anew || code === "hand")
          ? await mark(
              q,
              again +
                (anew
                  ? `,docs=jsonb_set(docs,'{invoice,void}','true')||jsonb_build_object('n',coalesce((docs->>'n')::int,0)+1)`
                  : `,docs=jsonb_set(docs,'{invoice,force}','true')`),
              "booking=$3" + (anew ? " and " + unpaid("docs") : ""),
              b.booking,
            )
          : {};
    need(rowCount, "This changed in the meantime. Look again.", 409);
    return {
      audit: anew
        ? "Sent a new invoice for booking " + b.booking + " to QuickBooks"
        : "Put Relay's version of booking " + b.booking + " in QuickBooks",
    };
  }),
  // The two answers to whether something there is this booking's. `twin` is what the person
  // saw, as there may be one more to ask about.
  same: queue(async (q, b) => {
    await twinIn(q, b);
    await mark(
      q,
      again + ",docs=jsonb_set(docs,'{ask,yes}','true')",
      "booking=$3",
      b.booking,
    );
    return {
      audit:
        "Matched booking " + b.booking + " with what QuickBooks has for it",
    };
  }),
  apart: queue(async (q, b) => {
    await twinIn(q, b);
    await mark(
      q,
      again +
        ",docs=docs-'ask'||jsonb_build_object('apart',coalesce(docs->'apart','[]')||(docs->'ask'->'twin'))",
      "booking=$3",
      b.booking,
    );
    return {
      audit:
        "Sent booking " +
        b.booking +
        " to QuickBooks apart from what is there with its number",
    };
  }),
  send: queue(async (q, b) => {
    await rowIn(q, b, "left");
    await mark(q, again, "booking=$3", b.booking);
    return { audit: "Sent booking " + b.booking + " to QuickBooks after all" };
  }),
  leave: (b, s, w) =>
    holding(w.id, async (q) => {
      await rowIn(q, b, "waiting", "problem");
      await mark(
        q,
        "status='left',due=null,code=null,problem=null,tid=null,tries=0",
        "booking=$3",
        b.booking,
      );
      return {
        audit: "Left booking " + b.booking + " out of QuickBooks",
        message: "Left out of QuickBooks",
      };
    }),
};
export async function quickbooksPost(req) {
  try {
    const b = await req.json();
    await guard(req, b);
    const s = await tx((c) => staff(c, req));
    // Sent back by the page, which may still show another business of the same person.
    need(
      !b.space || b.space === s.space,
      "Workspace changed. Refresh first.",
      409,
    );
    const op = [both, owners].find((ops) => Object.hasOwn(ops, b.op));
    need(op, "This is not available here.", 400);
    need(op === both || s.kind === "Owner", "Your role cannot do this.");
    const { audit: line, ...done } = await op[b.op](
      b,
      s,
      await storeOf(pool, s.space),
      await rowOf(pool, s.space),
    );
    if (line) await audit(pool, s.space, s.email, line);
    return Response.json(
      {
        ...done,
        card: await quickbooks.state(
          pool,
          await storeOf(pool, s.space),
          s.kind,
        ),
      },
      noStore,
    );
  } catch (e) {
    return failure(e);
  }
}

// ------------------------------------------------------------------ Back from Intuit
// Always a redirect and never a page: the address holds a code that must not be shared with
// anything. The page turns the word into a sentence.
export async function quickbooksReturn(req) {
  if (!ready()) return new Response(null, { status: 404 });
  let word = "";
  try {
    word = await arrive(req);
  } catch (e) {
    console.error(
      "QuickBooks could not be connected",
      e.kind || e.code || e.name,
    );
    word = "failed";
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location:
        process.env.RELAY_ORIGIN +
        "/" +
        (word ? "?quickbooks=" + word : "") +
        "#Connections",
      "Cache-Control": "no-store",
    },
  });
}
async function arrive(req) {
  const given = req.nextUrl.searchParams,
    code = given.get("code"),
    error = given.get("error"),
    realm = given.get("realmId") || "";
  // Also where Intuit sends someone who disconnected Relay over there.
  if (!code && !error) return "";
  const s = await tx((c) => session(c, req));
  if (s?.kind !== "Owner") return "failed";
  // Used up before anything else happens: a code works once, and the second try of one can
  // end the connection that the first made.
  const asked = await one(
    pool,
    "update quickbooks set nonce=null,nonce_who=null,nonce_until=null where space=$1 and nonce=$2 and nonce_who=$3 and nonce_until>now() returning space",
    s.space,
    hash(given.get("state") || ""),
    s.who,
  );
  // The same address once more, such as when the answer to the first time got lost.
  if (!asked)
    return ["setup", "on", "paused"].includes(
      (await rowOf(pool, s.space))?.state,
    )
      ? "connected"
      : "expired";
  if (error) return error === "access_denied" ? "denied" : "failed";
  if (!/^\d{1,30}$/.test(realm)) return "failed";
  const w = await storeOf(pool, s.space);
  if (!mayRun(w)) return "failed";
  const q = await hold(s.space, WAIT);
  if (!q) return "failed";
  try {
    if (["on", "paused"].includes(q.state)) return "failed";
    const signal = AbortSignal.timeout(25000),
      keys = await trade(
        { grant_type: "authorization_code", code, redirect_uri: returnTo() },
        signal,
      ),
      mark = imprint(realm),
      taken = () =>
        one(
          pool,
          "select 1 from quickbooks where realm_hash=$1 and state<>'off' and space<>$2",
          mark,
          s.space,
        );
    // Relay's access is one for the whole company: taking it back would cut off the other
    // business too.
    if (await taken()) return "taken";
    const same = q.realm_hash === mark,
      old = !same && q.tokens,
      seen = {
        ...q,
        ...sealed(s.space, keys),
        realm: seal(s.space, realm),
      },
      { country, company, choices } = await survey({
        ...turnOf(seen, Date.now() + 20000, signal),
      });
    const no = !["US", "USA"].includes(country)
      ? "country"
      : choices.home !== (w.data.settings.currency || "USD")
        ? "currency"
        : "";
    if (no) {
      await giveBack(s.space, seen.tokens, signal);
      return no;
    }
    if (old) await giveBack(s.space, old, AbortSignal.timeout(5000));
    const run = same && ["stuck", "lost"].includes(q.state) && q.settings.run;
    // What is not on the list of these bookings may be there all the same, such as when this
    // database came back from a backup: it is looked for before it is sent.
    if (same)
      await pool.query(
        "update quickbooks_bookings set docs=jsonb_set(docs,'{invoice,found}','true') where space=$1 and realm_hash=$2 and docs ? 'invoice'",
        [s.space, mark],
      );
    try {
      await keep(q, {
        tokens: seen.tokens,
        access_until: seen.access_until,
        refresh_until: seen.refresh_until,
        realm: seen.realm,
        realm_hash: mark,
        company,
        choices,
        settings: {
          ...(same ? q.settings : {}),
          connected: clock(w).today,
        },
        items: same ? q.items : {},
        seen: same ? await lookAgain(q, mark) : null,
        state: run || "setup",
        problem: null,
        grants: 0,
        retry: null,
        planned: null,
        who: s.email,
      });
    } catch (e) {
      // Another business was quicker.
      if (e.code === "23505") return "taken";
      throw e;
    }
    await audit(pool, s.space, s.email, "Connected QuickBooks");
    return "connected";
  } finally {
    await letGo(q);
  }
}
