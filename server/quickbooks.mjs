// Keeps a store's bookings in step in its QuickBooks Online company. books.mjs works out
// what a booking should look like there, this file sends it, and quickbooks-page.mjs is what
// the owner sees and presses.
//
// Nothing may be recorded twice, whatever goes wrong and whenever:
// - One at a time. Whoever sends for a store, the worker or a button, first takes the lease
//   (`busy`). Every write below asks for it again, so one that was overtaken stops.
// - No transaction and no lock is open while QuickBooks is asked. Each answer is saved
//   before the next question.
// - Before something is written there, the exact request goes into `flight` on the booking.
//   It leaves only with a clear answer. After a crash or silence the next round looks whether
//   it is there, and if not sends the very same request, before anything else. Intuit does
//   not do a request again whose id it knows. The id is worked out from what is sent, so a
//   restored backup asks with the same one too.
// - What is in `docs` is there and is never sent again. An invoice that says something else
//   than Relay last sent is left alone.
// - When something may be there that is not in `docs`, as a backup came back or an answer got
//   lost, it is looked for by the mark of the booking in its note, whatever was changed since.
//   Where that cannot tell, the owner is asked, and nothing is sent before they answered.
import { randomUUID } from "node:crypto";
import { currencyAmount, date, typed } from "../app/lib.js";
import { personKey } from "../app/figures.js";
import {
  bookOf,
  centsOf,
  customerBody,
  customerNames,
  digest,
  emailOf,
  invoiceBody,
  itemsIn,
  latin,
  mark,
  paymentBody,
  productsFor,
  quoted,
  refundBody,
  readOff,
  tagOf,
  todo,
  tookBack,
  want,
} from "./books.mjs";
import { valid } from "./commercial.mjs";
import { brief, one, pool, tx } from "./db.mjs";
import { ask, ready, revoke, trade, trouble } from "./intuit.mjs";
import { notifyOwners } from "./jobs.mjs";
import { clock } from "./letters.mjs";
import { reveal, seal } from "./secrets.mjs";
import { words } from "../app/words.js";

const LEASE = "now()+interval '3 minutes'",
  A_TURN = 5,
  // Minutes until the next try after QuickBooks did not answer.
  waits = [1, 5, 30, 120, 360, 1440];
export const minutes = (n) => new Date(Date.now() + n * 60000);

// ------------------------------------------------------------------ The lease
// Takes it, waiting up to `wait` ms. The row it returns is the holder's: `busy` is its key.
export async function hold(space, wait = 0) {
  const id = randomUUID(),
    until = Date.now() + wait;
  for (;;) {
    const q = await one(
      pool,
      `update quickbooks set busy=$2,busy_until=${LEASE} where space=$1 and (busy_until is null or busy_until<now()) returning *`,
      space,
      id,
    );
    if (q || Date.now() >= until) return q;
    await new Promise((done) => setTimeout(done, 200));
  }
}
export const letGo = (q) =>
  pool.query(
    "update quickbooks set busy=null,busy_until=null,served=now() where space=$1 and busy=$2",
    [q.space, q.busy],
  );
const list = (change, from) =>
  Object.keys(change)
    .map((k, i) => k + "=$" + (i + from))
    .join(",");
// Changes the store's row and the holder's copy of it.
export async function keep(q, change) {
  const { rowCount } = await pool.query(
    `update quickbooks set ${list(change, 3)} where space=$1 and busy=$2`,
    [q.space, q.busy, ...Object.values(change)],
  );
  if (!rowCount) throw trouble("over");
  Object.assign(q, change);
}
async function save(x, row, change) {
  const { q } = x,
    { rowCount } = await pool.query(
      `update quickbooks_bookings set ${list(change, 5)} where space=$1 and realm_hash=$2 and booking=$3
         and exists(select from quickbooks where space=$1 and busy=$4)`,
      [q.space, q.realm_hash, row.booking, q.busy, ...Object.values(change)],
    );
  if (!rowCount) throw trouble("over");
  Object.assign(row, change);
}

// ------------------------------------------------------------------ Asking
export const sealed = (space, t) => ({
  tokens: seal(space, JSON.stringify({ access: t.access, refresh: t.refresh })),
  access_until: t.until,
  refresh_until: t.end,
});
export const keysOf = (q) => JSON.parse(reveal(q.space, q.tokens));
// Takes Relay's access back at Intuit. Whether that works does not matter to who asks: they
// forget the keys either way, also keys that cannot be read any more.
export const giveBack = async (space, tokens, signal) => {
  try {
    if (tokens) await revoke(keysOf({ space, tokens }).refresh, signal);
  } catch {}
};
// An access key that works for two more minutes. A refresh key works once, so the new pair is
// saved before it is used, also by a holder that lost the lease in the meantime.
async function access(q, signal, anyway) {
  const keys = keysOf(q);
  if (!anyway && q.access_until - Date.now() > 120000) return keys.access;
  try {
    const t = await trade(
        { grant_type: "refresh_token", refresh_token: keys.refresh },
        signal,
      ),
      next = { ...sealed(q.space, t), grants: 0 };
    await pool.query(
      `update quickbooks set ${list(next, 3)} where space=$1 and tokens=$2`,
      [q.space, q.tokens, ...Object.values(next)],
    );
    Object.assign(q, next);
    return t.access;
  } catch (e) {
    if (e.kind !== "grant") throw e;
    // Intuit says the same while it has a fault of its own, so one time is not enough.
    const grants = q.grants + 1;
    if (grants < 3) await keep(q, { grants, retry: minutes(15) });
    else await stop(q, "lost");
    throw trouble("stopped");
  }
}
// The connection itself does not work any more. Bookings wait until the owner put it right.
async function stop(q, problem) {
  await keep(q, {
    state: problem === "lost" ? "lost" : "stuck",
    problem,
    grants: 0,
    retry: null,
  });
  throw trouble("stopped");
}
// Refusals that are not about a booking: Relay may not write there, or nobody may.
async function shut(q, { code }) {
  if (["3100", "120", "5020", "403"].includes(code)) await stop(q, "rights");
  if (["6190", "7001", "140"].includes(code)) await stop(q, "ended");
}
// Asks QuickBooks as long as there is time and the lease is ours.
export async function call(x, request) {
  const { q, signal } = x;
  if (signal?.aborted || Date.now() > x.until) throw trouble("time");
  const now = await one(
    pool,
    `update quickbooks set busy_until=${LEASE} where space=$1 and busy=$2 returning state`,
    q.space,
    q.busy,
  );
  // Paused meanwhile: what has not left yet stays.
  if (!now || (x.sending && now.state !== "on")) throw trouble("over");
  const realm = reveal(q.space, q.realm),
    go = async (anyway) =>
      ask(await access(q, signal, anyway), realm, request, signal);
  try {
    return await go();
  } catch (e) {
    if (e.kind !== "signedout") throw e;
    return await go(true).catch((e) => {
      if (e.kind !== "signedout") throw e;
      return stop(q, "lost");
    });
  }
}
async function part(x, name, where, from, most) {
  const { QueryResponse: r } = await call(x, {
    path: "query",
    query: {
      query: `select * from ${name}${where ? " where " + where : ""} STARTPOSITION ${from} MAXRESULTS ${most}`,
    },
  });
  return r?.[name] || [];
}
const PAGE = 1000;
export async function find(x, name, where) {
  const all = [];
  for (let from = 1; from < 20000; from += PAGE) {
    const found = await part(x, name, where, from, PAGE);
    all.push(...found);
    if (found.length < PAGE) break;
  }
  return all;
}
// What there is to choose from in the company, and how its books are kept.
export async function survey(x) {
  const { q } = x,
    realm = reveal(q.space, q.realm),
    { CompanyInfo: info } = await call(x, { path: "companyinfo/" + realm }),
    { Preferences: prefs } = await call(x, { path: "preferences" }),
    accounts = await find(x, "Account", "Active = true"),
    codes = await find(x, "TaxCode", "Active = true"),
    of = (v) => ({
      id: String(v.Id),
      name: latin(v.FullyQualifiedName || v.Name, 200),
    }),
    drawer = (v) => v.AccountSubType === "UndepositedFunds";
  return {
    company: latin(info?.CompanyName || info?.LegalName, 200) || "your company",
    country: String(info?.Country || "").toUpperCase(),

    choices: {
      income: accounts
        .filter((v) => v.AccountType === "Income")
        .map(of)
        .sort((a, b) => a.name.localeCompare(b.name)),
      deposit: accounts
        .filter((v) => ["Bank", "Other Current Asset"].includes(v.AccountType))
        .sort(
          (a, b) =>
            drawer(b) - drawer(a) ||
            a.AccountType.localeCompare(b.AccountType) ||
            String(a.Name).localeCompare(String(b.Name)),
        )
        .map((v) => ({ ...of(v), ...(drawer(v) ? { drawer: true } : {}) })),
      tax: codes.filter((v) => v.TaxGroup && !v.Hidden).map(of),
      taxNow: String(prefs?.TaxPrefs?.TaxGroupCodeRef?.value || ""),
      usesTax: !!prefs?.TaxPrefs?.UsingSalesTax,
      numbers: !!prefs?.SalesFormsPrefs?.CustomTxnNumbers,
      closed: String(prefs?.AccountingInfoPrefs?.BookCloseDate || "").slice(
        0,
        10,
      ),
      multi: !!prefs?.CurrencyPrefs?.MultiCurrencyEnabled,
      home: prefs?.CurrencyPrefs?.HomeCurrency?.value || "USD",
      read: new Date().toISOString(),
    },
  };
}
// Reads it again, once a day and when the owner asks. It also keeps the connection alive
// through a season without bookings: a refresh key that is not used for 100 days ends.
export async function refresh(x) {
  const { q } = x,
    { company, choices } = await survey(x).catch(async (e) => {
      if (e.kind !== "refused") throw e;
      await shut(q, e);
      throw trouble("quiet", { tid: e.tid });
    }),
    { deposit, tax } = q.settings,
    has = (list, id) => list.some((v) => v.id === id);
  await keep(q, { company, choices });
  if (
    q.settings.run &&
    (!has(choices.deposit, deposit) ||
      (choices.usesTax && tax && tax !== "line" && !has(choices.tax, tax)))
  )
    await stop(q, "account");
}

// After a backup of the database was restored (see the README), Relay's list is older than what
// it sent. An invoice that says something else there than on the list is taken for changed, so
// the owner gets to see it. One that went to another of the store's customers since is noted as
// theirs. A payment or a refund that staff typed in can have got another day after the backup, so
// that is looked at too. `compare` is the last booking that was looked at.
async function compare(x) {
  const { q } = x,
    put = (sql, ...args) =>
      pool.query(`update quickbooks set ${sql} where space=$1 and busy=$2`, [
        q.space,
        q.busy,
        ...args,
      ]);
  while (q.settings.compare !== undefined) {
    // As many ids as fit in an address.
    const rows = await rowsOf(
      x,
      "and booking>$3 and status<>'left' and docs ? 'invoice' and not docs->'invoice' ? 'void' order by booking limit 100",
      Number(q.settings.compare),
    );
    const those = (name, ids) =>
        find(x, name, "Id in (" + ids.map(quoted).join(",") + ")").catch(
          async (e) => {
            if (e.kind !== "refused") throw e;
            await shut(q, e);
            // Bookings go over all the same.
            console.error("QuickBooks invoices not compared:", q.space, e.code);
          },
        ),
      list =
        rows.length &&
        (await those(
          "Invoice",
          rows.map((r) => r.docs.invoice.id),
        ));
    if (!list) {
      const seen = await lookAgain(q, q.realm_hash);
      await put("settings=settings-'compare',planned=null,seen=$3", seen);
      delete q.settings.compare;
      Object.assign(q, { planned: null, seen });
      return;
    }
    const there = new Map(list.map((v) => [String(v.Id), v])),
      payer = (row) => payerOf(there.get(row.docs.invoice.id)),
      moved = rows.map(payer).filter((id, i) => id && id !== rows[i].customer),
      customers =
        (moved.length && (await those("Customer", [...new Set(moved)]))) || [];
    x.w ??= await whole(q.space);
    const days = new Map(),
      theirs = rows.flatMap((row) =>
        (
          x.w.data.orders.find((o) => o.id === row.booking)?.payments || []
        ).flatMap((p, i) =>
          row.docs[i]?.date && typed(p)
            ? [{ row, i, of: p.amount < 0 ? "refund" : "payment" }]
            : [],
        ),
      );
    for (const kind of ["payment", "refund"]) {
      const ids = theirs
        .filter((v) => v.of === kind)
        .map(({ row, i }) => row.docs[i].id);
      while (ids.length)
        for (const v of (await those(entity[kind], ids.splice(0, 100))) || [])
          days.set(kind + v.Id, v.TxnDate);
    }
    for (const row of rows) {
      const { invoice } = row.docs,
        v = there.get(invoice.id),
        who = !v
          ? invoice.who
          : payer(row) === row.customer
            ? row.person
            : personOf(
                x,
                customers.find((c) => String(c.Id) === payer(row)),
                invoice.who,
              );
      const docs = { ...row.docs };
      if (
        centsOf(v?.TotalAmt) !== invoice.total ||
        v.TxnDate !== invoice.date ||
        who !== invoice.who
      )
        docs.invoice = { ...invoice, who, hash: "" };
      for (const { row: its, i, of } of theirs) {
        const is = its === row && days.get(of + docs[i].id);
        if (is && is !== docs[i].date) docs[i] = { ...docs[i], day: "" };
      }
      if (Object.keys(docs).some((k) => docs[k] !== row.docs[k]))
        await save(x, row, { docs });
    }
    q.settings.compare = rows.at(-1).booking;
    await put(
      "settings=settings||jsonb_build_object('compare',$3::int)",
      q.settings.compare,
    );
  }
}

// An account or a rate is not there any more. The owner chooses from the lists as they are now.
async function lost(x) {
  await refresh(x);
  await stop(x.q, "account");
}

// ------------------------------------------------------------------ Planning
export const mayRun = (w) => w.plan !== "Starter" && valid(w);
export const howTo = (q, w) => ({
  since: q.settings.since,
  today: clock(w).today,
  closed: q.choices.closed,
});
const planKey = (q, w, rev) =>
  digest([String(rev), clock(w).today, q.settings.since, q.choices.closed]);
const rowsOf = async (x, more = "", ...args) =>
  (
    await pool.query(
      `select booking,person,customer,total,status,want,docs,flight,tries,first,due,code from quickbooks_bookings where space=$1 and realm_hash=$2 ${more}`,
      [x.q.space, x.q.realm_hash, ...args],
    )
  ).rows;
// Looks at every booking and puts what QuickBooks does not have yet in the queue. A booking
// that is being worked on goes 15 minutes after its last change, 2 hours after the first at
// most; right after connecting nothing waits.
async function plan(x) {
  const { q, w } = x,
    rows = new Map((await rowsOf(x)).map((r) => [r.booking, r])),
    how = howTo(q, w),
    queue = [],
    fine = [],
    drop = [];
  for (const o of w.data.orders) {
    const row = rows.get(o.id);
    if (row?.status === "left") continue;
    const book = bookOf(o, { ...how, sent: row?.docs }),
      open = row?.flight || todo(book, row?.docs).length > 0,
      it = book && {
        booking: o.id,
        person: book.invoice.who ?? o.c,
        total: book.invoice.total || 0,
        want: want(book),
      };
    if (!row) open && queue.push(it);
    else if (!it) {
      // Not on the list any more, such as after a later first day was chosen.
      if (
        !row.flight &&
        !Object.keys(row.docs).some(
          (k) => !["n", "look", "ask", "apart"].includes(k),
        )
      )
        drop.push(row.booking);
    } else if (!open)
      (row.status !== "sent" || row.want !== it.want) && fine.push(it);
    else if (row.want !== it.want || row.status === "sent") queue.push(it);
  }
  const mine = "exists(select from quickbooks where space=$1 and busy=$3)",
    base = [q.space, q.realm_hash, q.busy],
    shape = "as v(booking int,person int,total int,want text)",
    soon = !q.planned;
  if (queue.length)
    await pool.query(
      `insert into quickbooks_bookings(space,realm_hash,booking,person,total,want,first,due)
         select $1,$2,v.booking,v.person,v.total,v.want,now(),now()+case when $5 then interval '0' else interval '15 minutes' end
         from jsonb_to_recordset($4) ${shape} where ${mine}
       on conflict(space,realm_hash,booking) do update set
         customer=case when quickbooks_bookings.person is distinct from excluded.person then null else quickbooks_bookings.customer end,
         person=excluded.person,total=excluded.total,want=excluded.want,status='waiting',code=null,problem=null,tid=null,tries=0,
         first=case when quickbooks_bookings.status='waiting' then coalesce(quickbooks_bookings.first,now()) else now() end,
         due=case when $5 then now() else least(now()+interval '15 minutes',
           case when quickbooks_bookings.status='waiting' then coalesce(quickbooks_bookings.first,now()) else now() end+interval '2 hours') end`,
      [...base, JSON.stringify(queue), soon],
    );
  if (fine.length)
    await pool.query(
      `update quickbooks_bookings b set status='sent',total=v.total,want=v.want,sent=coalesce(b.sent,now()),code=null,problem=null,tid=null,tries=0,first=null,due=null
         from jsonb_to_recordset($4) ${shape} where b.space=$1 and b.realm_hash=$2 and b.booking=v.booking and ${mine}`,
      [...base, JSON.stringify(fine)],
    );
  if (drop.length)
    await pool.query(
      `delete from quickbooks_bookings where space=$1 and realm_hash=$2 and booking=any($4::int[]) and ${mine}`,
      [...base, drop],
    );
}

// ------------------------------------------------------------------ Writing
const entity = {
  customer: "Customer",
  invoice: "Invoice",
  payment: "Payment",
  refund: "RefundReceipt",
};
// Where the list has what a request is about.
const placeOf = ({ kind, i }) => (kind === "invoice" ? kind : i);
// Sends one request that changes something there, and notes what came of it.
//   {kind, op: create|change|void|delete, i: place of the row, body, set: what to note}
async function write(x, row, { sought, ...flight }) {
  const { q } = x;
  flight.id ??= digest([
    q.space,
    q.realm_hash,
    row.booking,
    flight.kind,
    flight.op,
    flight.i ?? "",
    row.docs.n || 0,
    flight.body,
  ]).slice(0, 40);
  // When it left: without an answer it is looked for among what was made since.
  flight.at = new Date().toISOString();
  await save(x, row, { flight });
  const { kind, op, body, id } = flight;
  let said;
  try {
    said = await call(x, {
      path: entity[kind].toLowerCase(),
      query: ["void", "delete"].includes(op) ? { operation: op } : {},
      body,
      id,
    });
  } catch (e) {
    const next = { ...row.docs, n: (row.docs.n || 0) + 1 },
      // They know this request, but not what came of it.
      known = e.code === "600",
      // Whatever is made next is looked for first, as this one may be there after all.
      look = op === "create" && flight.again && kind !== "customer";
    // Only a clear no is an answer. The same request may be right later, but then as a new
    // one: Intuit would repeat this no.
    if (e.kind === "refused" || (known && op !== "create")) {
      if (look) await lookFrom(x, entity[kind], flight.at);
      await save(x, row, {
        flight: null,
        docs: {
          ...next,
          // It may have got through the first time, and what is there is ours then.
          ...(op === "change" && flight.again
            ? {
                [placeOf(flight)]: {
                  ...row.docs[placeOf(flight)],
                  maybe: flight.set,
                },
              }
            : {}),
          ...(look ? { look } : {}),
        },
      });
    }
    // For half an hour it was not to be found there: it never came to anything.
    else if (known && row.tries > 3)
      await save(x, row, { flight: { ...flight, id: undefined }, docs: next });
    if (known && op !== "create") return;
    throw e;
  }
  const v = said[entity[kind]];
  // Intuit answers a request that it knows from memory, also one from before a backup came
  // back. What it made then can say something else by now, or be gone: then it is asked for
  // as a new one.
  if (
    op === "create" &&
    Date.parse(v?.MetaData?.CreateTime) < Date.parse(flight.at) - 60000
  ) {
    const now = await read(x, kind, v.Id);
    if (now) return found(x, row, flight, now);
    return save(x, row, {
      flight: null,
      docs: { ...row.docs, n: (row.docs.n || 0) + 1 },
    });
  }
  await land(x, row, flight, v);
}
async function land(x, row, { kind, op, i, set, who }, v) {
  const docs = { ...row.docs },
    done = { flight: null, docs };
  // An answer that is not one: as if there had been none.
  if (!v?.Id) throw trouble("quiet");
  if (kind === "customer") {
    if (who === row.person) done.customer = String(v.Id);
    return save(x, row, done);
  }
  // A change to something that is there says nothing about what is still looked for.
  if (op !== "change") {
    delete docs.look;
    delete docs.ask;
  }
  if (op === "void") {
    docs.invoice = { ...docs.invoice, void: true, total: 0 };
    // A new invoice for this booking must not get the answer of the first.
    docs.n = (docs.n || 0) + 1;
    return save(x, row, done);
  }
  if (op === "delete") {
    delete docs[i];
    return save(x, row, done);
  }
  const got = { cents: centsOf(v.TotalAmt), date: v.TxnDate },
    meant = {
      cents: kind === "invoice" ? set.total : set.cents,
      date: set.date,
    },
    right = got.cents === meant.cents && got.date === meant.date;
  if (kind === "invoice")
    docs.invoice = {
      ...set,
      id: String(v.Id),
      // Also a new one for one that is gone: its payments may still be there.
      ...(docs.invoice?.found ? { found: true } : {}),
      ...(docs.invoice?.paid && op === "change" ? { paid: true } : {}),
      ...(right ? {} : { total: got.cents, date: got.date, hash: "" }),
    };
  else docs[i] = { ...set, id: String(v.Id), ...(right ? {} : { bad: true }) };
  await save(x, row, done);
  if (!right) throw trouble("problem", { code: "off", what: kind, got, meant });
}
// A request without a clear end: is it there? If not, the same again.
async function settle(x, row) {
  const { flight } = row,
    { kind, op, body } = flight;
  if (op === "create" && kind === "customer") {
    const { DisplayName, PrimaryEmailAddr } = body,
      emailIn = (v) => (v?.Address || "").toLowerCase(),
      v = (
        await find(x, "Customer", "DisplayName = " + quoted(DisplayName))
      ).find((v) => emailIn(v.PrimaryEmailAddr) === emailIn(PrimaryEmailAddr));
    // Not by that name: matched again from the start, which asks with the same id.
    return v ? found(x, row, flight, v) : save(x, row, { flight: null });
  }
  if (op === "create") {
    const name = entity[kind];
    // Once for each time it left, however many turns the reading takes.
    if (!flight.sought) {
      await lookFrom(x, name, flight.at);
      await save(x, row, { flight: { ...flight, sought: true } });
    }
    const v = await there(x, row, flight, await unlisted(x, row, name));
    if (v) return found(x, row, flight, v);
  }
  await write(x, row, { ...flight, again: true });
}
// ------------------------------------------------------------------ What is there already
// QuickBooks can be asked for what was made or changed since a moment, but not for a note. So
// where something may be there that is not on the list, as after a restored backup, a lost
// answer or in a company that was just connected, Relay reads what was made in the time in
// question, once for the whole store, and notes what has the number of a booking:
// seen = {Invoice: {from, at, ids: {1042: [id]}}, …}. The oldest change comes first and the
// next page starts at the time of the last one: what is changed meanwhile comes again at the
// end, and what is deleted moves nothing. `at` is only more than 1 when a page was full of one
// second, and 0 at the end. A kind that was never read is read from the first booking on.
const LOOK = 500,
  // As their questions take it. "" when it says nothing.
  moment = (v) =>
    +new Date(v) ? new Date(v).toISOString().slice(0, 19) + "Z" : "",
  // A day earlier, as two clocks and two time zones are in it.
  dayBefore = (v) => moment(new Date(v) - 86400000),
  // Nothing of a booking can be there from before it was made.
  birth = (o) => /^\d{4}-\d\d-\d\d/.exec(o.created)?.[0] || "2000-01-01";
async function unlisted(x, row, name) {
  const { q } = x;
  let now = q.seen?.[name] || {
    from: dayBefore(x.w.data.orders.map(birth).sort()[0] || q.settings.since),
    at: 1,
    ids: {},
  };
  let listed;
  while (now.at) {
    const list = await part(
        x,
        name,
        `MetaData.LastUpdatedTime >= ${quoted(now.from)} ORDERBY MetaData.LastUpdatedTime`,
        now.at,
        LOOK,
      ),
      ids = { ...now.ids };
    // Also what is another store's here, which had this company before.
    listed ??= new Set(
      (
        await pool.query(
          "select b.docs from quickbooks q join quickbooks_bookings b on b.space=q.space and b.realm_hash=$1",
          [q.realm_hash],
        )
      ).rows.flatMap((r) => idsIn(r.docs)),
    );
    for (const v of list) {
      const n = tagOf(v)?.id,
        id = String(v.Id);
      if (n && !listed.has(id)) ids[n] = [...new Set([...(ids[n] || []), id])];
    }
    const last = moment(list.at(-1)?.MetaData?.LastUpdatedTime);
    now =
      list.length < LOOK
        ? { ...now, ids, at: 0 }
        : last > now.from
          ? { from: last, at: 1, ids }
          : { ...now, ids, at: now.at + LOOK };
    await keep(q, { seen: { ...q.seen, [name]: now } });
  }
  const ids = now.ids[row.booking];
  return ids ? find(x, name, "Id in (" + ids.map(quoted).join(",") + ")") : [];
}
// Has it read again from a time on. What was found before stays noted, and a time that was not
// read to its end stays in question too.
const reread = ({ from, at, ids }, time) => ({
  from: at && from < time ? from : time,
  at: 1,
  ids,
});
async function lookFrom({ q }, name, time) {
  if (time && q.seen?.[name])
    await keep(q, {
      seen: { ...q.seen, [name]: reread(q.seen[name], dayBefore(time)) },
    });
}
const idsIn = (docs) =>
  Object.values(docs).flatMap((v) => (v?.id ? [String(v.id)] : []));
// What to note when the list may have gone back: all it does not know was made after the last
// booking that it says was sent.
export async function lookAgain({ space, seen }, realm) {
  const { last } = await one(
    pool,
    "select max(sent) as last from quickbooks_bookings where space=$1 and realm_hash=$2",
    space,
    realm,
  );
  if (!seen || !last) return null;
  return Object.fromEntries(
    Object.entries(seen).map(([name, v]) => [name, reread(v, dayBefore(last))]),
  );
}
const madeOn = (v) => String(v.MetaData?.CreateTime || "").slice(0, 10),
  dayOf = (v) =>
    /Real date (.+?)\.$/.exec(v.PrivateNote || "")?.[1] || day(v.TxnDate),
  noteOf = (v) =>
    (v.PrivateNote || "")
      .replace(/ \(ref \w+\)/, "")
      .replace(/\. Real date .*$/, "")
      .replace(/\.$/, ""),
  voided = (v) =>
    centsOf(v.TotalAmt) === 0 && /^Voided/.test(v.PrivateNote || ""),
  // The same money: one amount, day and way. The day it was put on can be another by now, as
  // the books may have been closed since.
  alike = (v, cents, body) =>
    centsOf(v.TotalAmt) === cents &&
    dayOf(v) === dayOf(body) &&
    noteOf(v) === noteOf(body);
// Which of `list` is this very entry, or nothing. The booking's mark says whose it is, whatever
// was changed since. A booking from before the marks has only its number, which an earlier one
// may have had: its invoice has to be for the same customer or on one of its days, as today's
// or the first one before it was canceled. What may be it and may not is for the owner to say.
async function there(x, row, { kind, body, set, i }, list) {
  const o = x.w.data.orders.find((o) => o.id === row.booking) || {},
    { id, mark } = tagOf(body),
    not = [...idsIn(row.docs), ...(row.docs.apart || [])],
    // The payments of a booking are on its invoice.
    on = (v) =>
      v.Line?.some((l) =>
        l.LinkedTxn?.some((t) => String(t.TxnId) === row.docs.invoice?.id),
      ),
    maybe = list
      .filter((v) => {
        const its = tagOf(v);
        if (its?.id !== id || voided(v) || not.includes(String(v.Id)))
          return false;
        if (its.mark) return its.mark === mark;
        // From before the marks, or its note was changed there. Then it is not this booking's
        // when it is on another invoice or older than the booking.
        return kind === "payment" ? on(v) : madeOn(v) >= date(-1, birth(o));
      })
      .sort((a, b) => Number(a.Id) - Number(b.Id));
  if (!maybe.length) return;
  const who =
      !mark && (body.CustomerRef.value || (await customerThere(x, row))?.id),
    // Its note is as Relay writes it for this booking.
    own = (v) => tagOf(v).mark === mark,
    theirs = (v) => mark || String(v.CustomerRef?.value) === String(who);
  let sure,
    doubt = maybe;
  if (kind === "invoice") {
    const mine = maybe.filter(own);
    sure =
      mine.find(theirs) ||
      mine.find((v) => [body.TxnDate, o.start].includes(v.TxnDate));
  } else {
    sure = maybe.find(
      (v) =>
        alike(v, set.cents, body) &&
        (kind === "payment" ? on(v) : own(v) && theirs(v)),
    );
    // Not what is for other money of this booking, which is still to be found.
    const book = o.id && bookOf(o, { ...howTo(x.q, x.w), sent: row.docs }),
      others = book
        ? [...book.payments, ...book.refunds].filter(
            (r) => r.i !== i && !row.docs[r.i],
          )
        : [];
    doubt = maybe.filter((v) => centsOf(v.TotalAmt) === set.cents);
    // One for each: two of that amount are not both for one of them.
    for (const r of others) {
      const at = doubt.findIndex((v) =>
        alike(v, r.cents, { PrivateNote: r.note, TxnDate: r.date }),
      );
      if (at >= 0) doubt.splice(at, 1);
    }
  }
  const { ask } = row.docs,
    it =
      sure ||
      (ask?.yes && doubt.find((v) => String(v.Id) === ask.twin)) ||
      null;
  if (it || !doubt.length) return it;
  const [v] = doubt;
  await save(x, row, { docs: { ...row.docs, ask: { twin: String(v.Id) } } });
  throw trouble("problem", {
    code: "twin",
    what: kind,
    got: {
      ...cents(v),
      day: dayOf(v),
      whose: kind === "invoice" && v.CustomerRef?.name,
      number: v.DocNumber,
      noted: /Relay booking/.test(v.PrivateNote),
      loose: kind === "payment" && !on(v),
    },
    meant: dayOf(body),
  });
}
const found = (x, row, flight, v) =>
  flight.kind === "invoice"
    ? adopt(x, row, flight, v)
    : land(
        x,
        row,
        {
          ...flight,
          set: {
            ...flight.set,
            date: v.TxnDate,
            ...(flight.kind === "refund"
              ? { split: tookBack(v, flight.set.split, x.company().usesTax) }
              : {}),
          },
        },
        v,
      );
// An invoice that was found there. When it says something else than Relay does now, the booking
// or the invoice was changed since, and the next step looks at that. It stays with the customer
// it is on there, unless that is another one of the store's: then the booking was for them when
// it was sent.
async function adopt(x, row, { set, body }, v) {
  const { look, ask, ...docs } = row.docs,
    to = payerOf(v),
    who =
      body.CustomerRef.value || !to || to === row.customer
        ? set.who
        : personOf(
            x,
            (await find(x, "Customer", "Id in (" + quoted(to) + ")"))[0],
            set.who,
          ),
    dated = dayOf(v) === day(set.day);
  return save(x, row, {
    flight: null,
    ...(to && who === row.person ? { customer: to } : {}),
    docs: {
      ...docs,
      invoice: {
        ...set,
        who,
        id: String(v.Id),
        found: true,
        // The day it was put on, as the books may have been closed then.
        date: dated ? v.TxnDate : set.date,
        hash:
          who === set.who &&
          centsOf(v.TotalAmt) === set.total &&
          dated &&
          readOff(v) === readOff(body)
            ? set.hash
            : "",
      },
    },
  });
}
const payerOf = (v) => String(v?.CustomerRef?.value || "");
// Which of the store's customers `c`, a customer there, is: `who`, if it can be, or another
// one. Somebody whom Relay does not know there is the owner's choice for `who`.
function personOf({ w }, c, who) {
  const { people } = w.data,
    email = (c?.PrimaryEmailAddr?.Address || "").toLowerCase(),
    is = (p) =>
      email === emailOf(p).toLowerCase() &&
      (!!email || customerNames(p).includes(c.DisplayName));
  return !c || people.some((p) => p.id === who && is(p))
    ? who
    : (people.find(is)?.id ?? who);
}
// Sends something new, unless it is there already. It is looked for when it may be from an
// earlier time that this database knows nothing of, such as before a backup was restored.
// `ready` makes the request with the customer in it.
async function create(x, row, flight, earlier, ready = () => flight) {
  const v =
    (earlier || row.docs.look) &&
    (await there(x, row, flight, await unlisted(x, row, entity[flight.kind])));
  if (v) return found(x, row, { ...flight, op: "create" }, v);
  return write(x, row, { ...(await ready()), op: "create" });
}

// The customer of a booking who is there already: the one of this person's other bookings, or
// theirs by email or by name. Customers that are there are never changed.
const numbered = /^Relay customer \d+$| \(Relay \d+\)( \d)?$/;
async function customerThere(x, row) {
  const { q, w } = x,
    person = w.data.people.find((p) => p.id === row.person) || {
      id: row.person,
      name: "",
    },
    names = customerNames(person);
  if (row.customer) return { id: row.customer, person, names };
  const { currency } = x.company(),
    // In a company with several currencies each customer has one, for good.
    usable = (v) =>
      v.Active !== false &&
      String(v.Id) !== x.gone &&
      (!currency || (v.CurrencyRef?.value || currency) === currency),
    // A name with Relay's number for somebody may be of somebody else who had that number
    // before a backup was restored: then it is older than all bookings of this one.
    begun = w.data.orders
      .filter((o) => o.c === person.id)
      .map(birth)
      .sort()[0],
    first = (list) =>
      list.filter(usable).sort((a, b) => Number(a.Id) - Number(b.Id))[0]?.Id,
    called = async (name) =>
      first(
        (await find(x, "Customer", "DisplayName = " + quoted(name))).filter(
          (v) =>
            !v.PrimaryEmailAddr?.Address &&
            !(begun && numbered.test(name) && madeOn(v) < date(-1, begun)),
        ),
      ),
    known = await one(
      pool,
      // One that is left out may be of somebody who is not a customer any more.
      "select customer from quickbooks_bookings where space=$1 and realm_hash=$2 and person=any($3::int[]) and customer is not null and customer is distinct from $4 and status<>'left' order by booking limit 1",
      q.space,
      q.realm_hash,
      w.data.people
        .filter((p) => personKey(p) === personKey(person))
        .map((p) => p.id),
      x.gone || null,
    ),
    email = emailOf(person);
  return {
    person,
    names,
    called,
    id:
      known?.customer ||
      (email &&
        first(
          await find(x, "Customer", "PrimaryEmailAddr = " + quoted(email)),
        )) ||
      (await called(names[0])),
  };
}
// That one, or a new one.
async function customer(x, row) {
  if (row.customer) return row.customer;
  const { id, person, names, called } = await customerThere(x, row);
  if (id) {
    await save(x, row, { customer: String(id) });
    return row.customer;
  }
  let bare = false,
    more = 1;
  for (let n = 0; ;)
    try {
      await write(x, row, {
        kind: "customer",
        op: "create",
        who: person.id,
        body: customerBody(person, names[n], x.company(), bare),
      });
      // Not when Intuit only remembered one that is gone.
      if (row.customer) return row.customer;
    } catch (e) {
      if (e.kind !== "refused") throw e;
      // They do not take the email or the phone: the booking goes over without.
      if (/^2\d{3}$/.test(e.code) && !bare) {
        bare = true;
        continue;
      }
      if (e.code !== "6240") throw e;
      if (++n < names.length) continue;
      // The last name has Relay's own number in it, so it is this person's, or somebody's who
      // had that number before.
      const own = await called(names[n - 1]);
      if (own) {
        await save(x, row, { customer: String(own) });
        return row.customer;
      }
      if (++more > 9) throw e;
      names.push(names.at(-1).replace(/( \d)?$/, " " + more));
    }
}
// Whether the invoice is on another customer there by now: the owner chose another one, or
// made one customer of two. Payments and refunds have to be for the same one.
async function follow(x, row, now) {
  const to = (now || (await read(x, "invoice", row.docs.invoice.id)))
    ?.CustomerRef?.value;
  if (!to || String(to) === row.customer) return false;
  await save(x, row, { customer: String(to) });
  return true;
}
// Relay's products there, made when first needed. Names are unique, so none is made twice.
async function stock(x, names) {
  const { q } = x,
    called = productsFor(words(x.w.data.settings));
  for (const name of names) {
    if (q.items[name]) continue;
    const Name = (latin(called[name]) || name) + " (Relay)",
      body = {
        Name,
        Type: "Service",
        IncomeAccountRef: { value: q.settings.income },
      };
    let v;
    try {
      v = (
        await call(x, {
          path: "item",
          body,
          id: randomUUID(),
        })
      ).Item;
    } catch (e) {
      if (e.kind === "refused" && ["610", "2500", "6430"].includes(e.code))
        return lost(x);
      if (e.kind !== "refused" || e.code !== "6240") throw e;
      v = (await find(x, "Item", "Name = " + quoted(Name)))[0];
      if (!v) throw e;
    }
    if (!v?.Id) throw trouble("quiet");
    await keep(q, { items: { ...q.items, [name]: String(v.Id) } });
  }
}
// What the text of an entry needs from the company, with its products ready.
async function company(x, v) {
  const { usesTax } = x.company();
  if (usesTax && v.lines.some((l) => l.taxed) && !x.q.settings.tax)
    await stop(x.q, "rate");
  await stock(x, itemsIn(v, usesTax));
  return x.company();
}
const cents = (v) => ({ cents: centsOf(v.TotalAmt), date: v.TxnDate }),
  // Whether there is money on an invoice, also money that Relay has no note of, such as after
  // a restored backup or when the owner entered it there.
  paid = (v) => centsOf(v.Balance ?? v.TotalAmt) < centsOf(v.TotalAmt);
// An entry as it is there now, or null once it was removed.
async function read(x, kind, id) {
  try {
    const { [entity[kind]]: v } = await call(x, {
      path: entity[kind].toLowerCase() + "/" + id,
    });
    return v && v.status !== "Deleted" && v.Active !== false && !voided(v)
      ? v
      : null;
  } catch (e) {
    if (e.kind === "refused" && ["610", "404"].includes(e.code)) return null;
    throw e;
  }
}
// The memo that is there with the real day in it that `note` has, or none. What somebody added
// to it stays.
const realDay = /\. Real date \w+ \d+, \d{4}(\.$)?/,
  reminded = (had, note) =>
    had
      ? had
          .replace(realDay, "")
          .replace(/\.?$/, realDay.exec(note)?.[0] || "$&")
      : note;
const steps = {
  async invoice(x, row, { book, o }) {
    const v = book.invoice,
      about = {
        ...(await company(x, v)),
        ...(x.plain ? { numbers: false } : {}),
      },
      flight = (who) => ({
        kind: "invoice",
        body: invoiceBody(v, who, about, row.booking),
        set: note(v),
      });
    // One that is there needs no customer, so none is made for it.
    await create(
      x,
      row,
      flight(""),
      // Those two days are of different time zones.
      date(-1, birth(o)) <= x.q.settings.connected,
      async () => flight(await customer(x, row)),
    );
  },
  async change(x, row, { book }) {
    const v = book.invoice,
      { invoice: had } = row.docs,
      now = await read(x, "invoice", had.id);
    if (!now) throw trouble("problem", { code: "removed" });
    const is = cents(now),
      says = (h) => h && is.cents === h.total && is.date === h.date;
    if (!says(had) && !says(had.maybe) && !had.force) {
      if (!says(v))
        throw trouble("problem", { code: "hand", got: is, meant: v.date });
      // Somebody made it say just what Relay says. For another customer it is still to go to
      // the one Relay has now.
      if (had.who === v.who) {
        const { maybe, ...rest } = had;
        return save(x, row, {
          docs: { ...row.docs, invoice: { ...rest, ...note(v) } },
        });
      }
    }
    if (had.who === v.who) await follow(x, row, now);
    // For somebody else now, but with somebody's money on it.
    else if (paid(now))
      return save(x, row, {
        docs: { ...row.docs, invoice: { ...had, paid: true } },
      });
    const body = invoiceBody(
        v,
        await customer(x, row),
        { ...(await company(x, v)), numbers: false },
        row.booking,
      ),
      // What the owner filled in there stays: what an update leaves out is wiped.
      {
        TxnTaxDetail,
        MetaData,
        domain,
        TotalAmt,
        Balance,
        AllowOnlineCreditCardPayment: a,
        AllowOnlineACHPayment: b,
        EmailStatus: c,
        ...rest
      } = now;
    await write(x, row, {
      kind: "invoice",
      op: "change",
      body: {
        ...body,
        ...rest,
        CustomerRef: body.CustomerRef,
        TxnDate: body.TxnDate,
        DueDate: body.DueDate,
        PrivateNote: body.PrivateNote,
        Line: body.Line,
        AllowOnlineCreditCardPayment: a ?? false,
        AllowOnlineACHPayment: b ?? false,
        EmailStatus: c ?? "NotSet",
        sparse: false,
      },
      set: note(v),
    });
  },
  async void(x, row) {
    const { invoice: had } = row.docs,
      now = await read(x, "invoice", had.id);
    if (!now)
      return save(x, row, {
        docs: { ...row.docs, invoice: { ...had, void: true, total: 0 } },
      });
    // Relay only voids what it knows no money of. That payment would be lost there.
    if (paid(now)) throw trouble("problem", { code: "money" });
    const is = cents(now);
    if (
      !had.force &&
      ![had, had.maybe].some(
        (h) => h && is.cents === h.total && is.date === h.date,
      )
    )
      throw trouble("problem", { code: "hand" });
    await write(x, row, {
      kind: "invoice",
      op: "void",
      body: { Id: now.Id, SyncToken: now.SyncToken },
    });
  },
  async payment(x, row, { step: { row: v } }) {
    await create(
      x,
      row,
      {
        kind: "payment",
        i: v.i,
        body: paymentBody(
          v,
          await customer(x, row),
          x.company(),
          row.docs.invoice.id,
        ),
        set: { cents: v.cents, date: v.date, day: v.day },
      },
      // On an invoice that was made just now there cannot be any.
      row.docs.invoice.found,
    );
  },
  async refund(x, row, { step: { row: v } }) {
    await create(
      x,
      row,
      {
        kind: "refund",
        i: v.i,
        body: refundBody(v, await customer(x, row), await company(x, v)),
        set: { cents: v.cents, date: v.date, day: v.day, split: v.split },
      },
      row.docs.invoice.found,
    );
  },
  // Something QuickBooks had wrong: right by now?
  async look(x, row, { step: { of, row: v } }) {
    const had = row.docs[v.i],
      name = entity[of],
      got = cents(
        (await call(x, { path: name.toLowerCase() + "/" + had.id }))[name] ||
          {},
      ),
      meant = { cents: v.cents, date: had.date };
    // Staff may have given it another day meanwhile, and the owner that one there.
    if (got.cents !== meant.cents || ![had.date, v.date].includes(got.date))
      throw trouble("problem", { code: "off", what: of, got, meant });
    const { bad, ...rest } = had;
    await save(x, row, {
      docs: {
        ...row.docs,
        [v.i]: {
          ...rest,
          ...got,
          ...(got.date === had.date ? {} : { day: v.day }),
        },
      },
    });
  },
  // Staff gave a payment or a refund that is there another day. Only its date changes, and the
  // real one beside it where the books are closed.
  async date(x, row, { step: { of, row: v } }) {
    const had = row.docs[v.i],
      now = await read(x, of, had.id);
    if (!now) throw trouble("problem", { code: "removed", what: of });
    const is = cents(now),
      { closed } = x.q.choices,
      set = { ...had, cents: v.cents, date: v.date, day: v.day };
    delete set.id;
    delete set.maybe;
    if (
      is.cents !== v.cents ||
      ![had.date, had.maybe?.date, v.date, v.day].includes(is.date)
    )
      throw trouble("problem", { code: "off", what: of, got: is, meant: v });
    // It says so already: somebody was quicker there, or only an answer got lost. In books that
    // are closed the owner can put it on its real day, which Relay cannot.
    if (
      is.date === v.day
        ? is.date !== had.date || is.date <= closed || dayOf(now) === day(v.day)
        : is.date === v.date && dayOf(now) === day(v.day)
    )
      return save(x, row, {
        docs: { ...row.docs, [v.i]: { ...set, id: had.id, date: is.date } },
      });
    // Everything else stays as it is there: what an update leaves out is wiped. The tax goes
    // back as a sum, or it would be worked out again.
    const { MetaData, domain, TxnTaxDetail: tax, ...rest } = now;
    await write(x, row, {
      kind: of,
      op: "change",
      i: v.i,
      body: {
        ...rest,
        ...(tax
          ? {
              TxnTaxDetail: {
                TotalTax: tax.TotalTax,
                ...(tax.TxnTaxCodeRef
                  ? { TxnTaxCodeRef: tax.TxnTaxCodeRef }
                  : {}),
              },
            }
          : {}),
        TxnDate: v.date,
        PrivateNote: reminded(now.PrivateNote, v.note),
        sparse: false,
      },
      set,
    });
  },
  // The refund failed later, so its receipt has to go.
  async remove(x, row, { step: { i } }) {
    const had = row.docs[i],
      now = await read(x, "refund", had.id);
    if (!now) {
      const { [i]: _, ...docs } = row.docs;
      return save(x, row, { docs });
    }
    if (centsOf(now.TotalAmt) !== had.cents)
      throw trouble("problem", { code: "undo", meant: had.cents });
    await write(x, row, {
      kind: "refund",
      op: "delete",
      i,
      body: { Id: now.Id, SyncToken: now.SyncToken },
    });
  },
};
const note = (v) => ({
  total: v.total,
  date: v.date,
  day: v.day,
  who: v.who,
  hash: mark(v),
});

// QuickBooks said no. What can be put right here is, and true means: once more. `did` keeps
// each remedy to one time.
async function mend(x, row, e, step, did, book) {
  const { q } = x,
    { invoice } = row.docs,
    // For a new customer the one there now does not matter.
    theirs = invoice && !invoice.void && book?.invoice.who === invoice.who,
    once = (what) => !did.has(what) && !!did.add(what),
    problem = (code, more) => {
      throw trouble("problem", { code, tid: e.tid, ...more });
    };
  await shut(q, e);
  // An earlier change was asked again and is no longer possible: look at what is there. The
  // same for a payment of a booking that is somebody else's by now: its invoice goes first. Or
  // an earlier customer has a name that is taken: go on with the next name.
  if (
    step.op &&
    (step.op !== "create" || (invoice && !theirs)) &&
    once("again")
  )
    return true;
  if (
    step.kind === "customer" &&
    /^(6240|2\d{3})$/.test(e.code) &&
    once("name")
  )
    return true;
  if (e.code === "6140" && once("number")) return (x.plain = true);
  if (e.code === "5010" && once("stale")) return true;
  if (e.code === "5010") throw trouble("quiet", { tid: e.tid });
  if (["6200", "6210"].includes(e.code)) {
    const { closed } = q.choices;
    // Something new goes on the day after, once we know that the books were closed.
    if (once("closed")) {
      await refresh(x);
      if (
        q.choices.closed !== closed &&
        ["invoice", "payment", "refund", "date"].includes(step.kind)
      )
        return true;
    }
    problem("closed");
  }
  if (e.code === "6540" && step.kind === "remove") problem("undo");
  if (
    ["change", "payment", "refund"].includes(step.kind) &&
    theirs &&
    once("whose") &&
    (await follow(x, row))
  )
    return true;
  // Somebody may have removed it since it was read. Nothing else about it is Relay's doing.
  if (step.kind === "date" && e.code === "610" && once("gone")) return true;
  if (
    ["610", "2500", "6250", "6430"].includes(e.code) &&
    !["look", "date"].includes(step.kind)
  ) {
    if (row.customer) {
      const v = await call(x, { path: "customer/" + row.customer }).catch(
        (e) => {
          if (e.kind !== "refused") throw e;
        },
      );
      if (!v?.Customer || v.Customer.Active === false) {
        if (theirs || !once("person")) problem("person");
        x.gone = row.customer;
        await save(x, row, { customer: null });
        return true;
      }
    }
    if (once("items")) {
      // Products that were removed are found again by name, or made again.
      await keep(q, { items: {} });
      return true;
    }
    await lost(x);
  }
  problem("other", { text: latin(e.text, 200) });
}
const day = (v) =>
  new Date(v + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
// Why a booking did not go over, for the owner.
function why(x, row, e, step) {
  const money = (v) => currencyAmount(v, x.w.data.settings.currency || "USD"),
    invoice = x.q.choices.numbers
      ? "invoice R" + row.booking
      : "the invoice of booking " + row.booking,
    amount =
      step?.kind === "remove"
        ? row.docs[step.i]?.cents
        : (step?.row?.cents ?? row.total);
  // The payment or the refund that staff gave another day.
  const dated = step?.kind === "date",
    one = "the " + step?.of + " of " + money(amount),
    putRight =
      dated &&
      `Change the date of ${one} there to ${day(step.row.day)}, then choose Try again.`;
  return {
    removed:
      (e.what ? "T" + one.slice(1) : "This invoice") +
      " was removed in QuickBooks. Choose Leave it out if that is right.",
    hand:
      // After a restored backup it can be the booking that was changed.
      (row.docs.invoice?.found
        ? "This invoice says something else in QuickBooks. "
        : "This invoice was changed in QuickBooks. ") +
      (!row.total
        ? "In Relay this booking is canceled and nothing was paid."
        : "Relay has " +
          money(row.total) +
          (e.got?.cents === row.total && e.meant ? " on " + day(e.meant) : "") +
          "."),
    money:
      "In Relay this booking is canceled and nothing was paid, but QuickBooks has money on its invoice. If that payment is wrong, delete it there and choose Try again. If it is right, choose Leave it out.",
    off:
      e.got?.cents !== e.meant?.cents
        ? e.what === "invoice"
          ? "QuickBooks worked out " +
            money(e.got?.cents || 0) +
            " and Relay has " +
            money(e.meant?.cents || 0) +
            ". Check the tax on this invoice there."
          : "QuickBooks has " +
            money(e.got?.cents || 0) +
            " for a " +
            (e.what === "refund" ? "refund" : "payment") +
            " and Relay has " +
            money(e.meant?.cents || 0) +
            ". Correct it there, then choose Try again."
        : dated && e.got
          ? `QuickBooks has ${one} on ${day(e.got.date)}, and Relay has it on ${day(step.row.day)}. Correct the date there, then choose Try again.`
          : "QuickBooks put this on another day than Relay. Correct the date there, then choose Try again.",
    closed:
      "Your books are closed" +
      (x.q.choices.closed ? " up to " + day(x.q.choices.closed) : "") +
      ". " +
      (dated
        ? putRight
        : (step?.kind === "payment" || step?.kind === "refund"
            ? "Enter the " + step.kind + " of " + money(amount) + " there"
            : step?.kind === "remove"
              ? "A refund did not go through: delete the " +
                money(amount) +
                " refund receipt there"
              : step?.kind === "void"
                ? "The booking is canceled: void " + invoice + " there"
                : "Change " + invoice + " there to " + money(row.total)) +
          ", then choose Leave it out."),
    undo:
      "A refund that did not go through is still in QuickBooks. Delete the " +
      money(amount) +
      " refund receipt there, then choose Leave it out.",
    // Answered with the buttons "Yes, use it" and "No, send a new one".
    twin:
      "QuickBooks has " +
      (e.what === "invoice" ? "an invoice" : "a " + e.what) +
      " of " +
      money(e.got?.cents || 0) +
      (e.got?.whose ? " for " + latin(e.got.whose, 60) : "") +
      " on " +
      e.got?.day +
      (e.got?.number ? ", number " + latin(e.got.number, 40) : "") +
      (e.got?.noted
        ? (e.got.number ? "," : "") +
          " that says “Relay booking " +
          row.booking +
          "”"
        : "") +
      ", but Relay has no record of sending it. " +
      (e.got?.loose ? "It is not on this booking’s invoice there. " : "") +
      (e.what === "invoice"
        ? "An earlier booking may have had the same number. Is the invoice for this one?"
        : "In Relay the same amount is on " +
          e.meant +
          ". Is it the same " +
          e.what +
          "?"),
    person: `This ${words(x.w.data.settings).person} was removed in QuickBooks. Bring them back there, then choose Try again.`,
    other:
      "QuickBooks did not accept " +
      (dated ? "another date for " + one : "this booking") +
      (e.text ? ": “" + e.text.replace(/[.\s]+$/, "") + "”" : "") +
      ". " +
      (dated ? putRight : "Fix it there, then choose Try again."),
  }[e.code];
}

// QuickBooks has another sum: was sales tax switched on or off there since the last look?
async function switched(x, e, did) {
  const { usesTax } = x.company();
  if (
    e.code !== "off" ||
    e.what !== "invoice" ||
    e.got.cents === e.meant.cents ||
    did.has("tax")
  )
    return false;
  did.add("tax");
  await refresh(x);
  return x.company().usesTax !== usesTax;
}

// Everything one booking still needs. Returns "problem" when a person has to look at it.
async function deliver(x, row) {
  const did = new Set();
  let step;
  x.plain = false;
  x.gone = null;
  try {
    for (let n = 0; n < 200; n++) {
      const o = x.w.data.orders.find((o) => o.id === row.booking),
        book = o && bookOf(o, { ...howTo(x.q, x.w), sent: row.docs }),
        now = book && {
          person: book.invoice.who ?? row.person,
          total: book.invoice.total || 0,
        };
      // It changed since it was put in the queue.
      if (now && (now.person !== row.person || now.total !== row.total))
        await save(x, row, {
          ...now,
          customer: now.person === row.person ? row.customer : null,
        });
      try {
        if (row.flight) {
          const { kind, op, set } = row.flight;
          step = { kind, op, row: { cents: set?.cents } };
          await settle(x, row);
          continue;
        }
        [step] = todo(book, row.docs);
        if (!step) {
          await save(x, row, {
            status: "sent",
            sent: new Date(),
            ...(book ? { want: want(book) } : {}),
            code: null,
            problem: null,
            tid: null,
            tries: 0,
            first: null,
            due: null,
          });
          return "sent";
        }
        await steps[step.kind](x, row, { book, o, step });
      } catch (e) {
        if (e.kind === "refused") await mend(x, row, e, step, did, book);
        // Then the invoice is written once more, the other way.
        else if (!(await switched(x, e, did))) throw e;
      }
    }
    throw trouble("quiet");
  } catch (error) {
    // A no to a question that was only asked to put another right.
    const e =
      error.kind === "refused"
        ? trouble("problem", {
            code: "other",
            text: latin(error.text, 200),
            tid: error.tid,
          })
        : error;
    if (e.kind === "problem") {
      await save(x, row, {
        status: "problem",
        code: e.code,
        problem: why(x, row, e, step),
        tid: e.tid || null,
        due: null,
      });
      return "problem";
    }
    if (e.kind === "quiet") {
      await save(x, row, {
        tries: row.tries + 1,
        tid: e.tid || null,
        due: minutes(waits[Math.min(row.tries, waits.length - 1)]),
      });
      return "quiet";
    }
    throw e;
  }
}

// ------------------------------------------------------------------ A store's turn
const storeOf = (space) =>
  one(
    pool,
    `select ${brief},s.data->>'rev' as rev from spaces s where id=$1`,
    space,
  );
export const whole = (space) =>
  one(pool, "select * from spaces where id=$1", space);
export const turnOf = (q, until, signal) => ({
  q,
  until,
  signal,
  company: () => ({
    items: q.items,
    usesTax: q.choices.usesTax && q.settings.tax !== "line",
    rate: q.settings.tax,
    deposit: q.settings.deposit,
    numbers: q.choices.numbers,
    currency: q.choices.multi ? q.choices.home : "",
  }),
});
// The holder of the lease does what there is to do for the store, as far as time allows.
// Returns true when there is more.
export async function work(x) {
  const { q } = x;
  let bad = 0,
    may;
  try {
    const small = await storeOf(q.space);
    if (!small) return;
    may = mayRun(small);
    // Often enough to keep the connection alive also while nothing may be sent.
    if (!(Date.parse(q.choices.read) > Date.now() - 86400000 * (may ? 1 : 30)))
      await refresh(x);
    if (!may || !["on", "paused"].includes(q.state)) return;
    await compare(x);
    const key = planKey(q, small, small.rev),
      due = () =>
        rowsOf(
          x,
          "and status='waiting' and due<=now() order by due,booking limit " +
            A_TURN,
        );
    let rows = q.planned === key ? await due() : [];
    if (q.planned === key && !(rows.length && q.state === "on")) return;
    x.w = await whole(q.space);
    if (q.planned !== key) {
      await plan(x);
      await keep(q, { planned: planKey(q, x.w, x.w.data.rev) });
      rows = await due();
    }
    x.sending = true;
    if (q.state !== "on") return;
    for (const row of rows) {
      const went = await deliver(x, row);
      if (went === "problem") bad++;
      if (went === "quiet") return;
    }
    return rows.length === A_TURN;
  } catch (e) {
    if (["quiet", "busy"].includes(e.kind))
      await keep(q, { retry: minutes(e.kind === "busy" ? 1 : 5) }).catch(
        () => {},
      );
    else if (!e.kind) throw e;
  } finally {
    // Without the plan they can do nothing about it.
    if (may && (bad || ["stuck", "lost"].includes(q.state))) await tell(q);
  }
}
const n = (v, one, many) => v + " " + (v === 1 ? one : many);
export const waiting = async (q) =>
  Number(
    (
      await one(
        pool,
        "select count(*) from quickbooks_bookings where space=$1 and realm_hash=$2 and status='waiting'",
        q.space,
        q.realm_hash,
      )
    ).count,
  );
// What is wrong with the connection, for the owner.
export async function fault(q) {
  const left = q.problem === "lost" ? await waiting(q) : 0;
  return {
    lost:
      "QuickBooks no longer lets Relay in. Connect again. Nothing is lost" +
      (left ? ": " + n(left, "booking is", "bookings are") + " waiting." : "."),
    rights:
      "The person who connected QuickBooks cannot make changes there any more. Connect again as an admin of the company.",
    ended:
      "QuickBooks is not taking changes. Its subscription may have ended or a payment failed. Fix that there, then choose Check again.",
    account:
      "The account or tax rate you chose is not in QuickBooks any more. Choose again.",
    rate: "There is sales tax on your bookings now. Choose which QuickBooks tax rate it is.",
  }[q.problem];
}
// One email to the owners when something needs them, and no other for a week.
async function tell(q) {
  await tx(async (c) => {
    const first = await one(
      c,
      "update quickbooks set told=now() where space=$1 and (told is null or told<now()-interval '7 days') returning space",
      q.space,
    );
    if (!first) return;
    const w = await one(
        c,
        `select ${brief} from spaces s where id=$1`,
        q.space,
      ),
      { count } = await one(
        c,
        "select count(*)::int from quickbooks_bookings where space=$1 and realm_hash=$2 and status='problem'",
        q.space,
        q.realm_hash,
      );
    await notifyOwners(
      c,
      w,
      "QuickBooks needs a look",
      (["stuck", "lost"].includes(q.state)
        ? await fault(q)
        : n(count, "booking", "bookings") + " did not go over.") +
        "\n\nOpen Connections in Relay to see why: " +
        process.env.RELAY_ORIGIN +
        "/#Connections",
    );
  });
}
// The worker's part of a round: each connected store in turn, the one that waited longest
// first, and round again for those with more while there is time. Nothing new is asked after
// 10 seconds; `signal` ends what is under way.
export async function sweepQuickbooks({ signal, time = 10000 } = {}) {
  if (!ready()) return;
  const until = Date.now() + time,
    { rows } = await pool.query(
      "select space from quickbooks where state in('setup','on','paused') and (retry is null or retry<=now()) and (busy_until is null or busy_until<now()) order by served nulls first",
    ),
    line = rows.map((r) => r.space);
  let fault;
  for (const space of line) {
    if (signal?.aborted || Date.now() > until) break;
    const q = await hold(space);
    if (!q) continue;
    try {
      // It may have been paused or disconnected since the list was made.
      if (
        ["setup", "on", "paused"].includes(q.state) &&
        (await work(turnOf(q, until, signal)))
      )
        line.push(space);
    } catch (e) {
      // The stores after it still get their turn.
      fault = e;
      console.error("QuickBooks store failed:", space, e.code || e.name);
    } finally {
      await letGo(q);
    }
  }
  if (fault) throw fault;
}
// A request without an answer is kept, and one for a customer has their name, email and phone.
// It goes when they are anonymized, and for everybody when the store disconnects. Whether that
// customer was made is found out by looking for them, as always.
export const forgetCustomers = (c, space, people = null) =>
  c.query(
    "update quickbooks_bookings set flight=null where space=$1 and flight->>'kind'='customer' and ($2::int[] is null or (flight->>'who')::int=any($2))",
    [space, people],
  );
// Whether bookings of this store ever went to QuickBooks, or may have.
export const known = async (c, space) =>
  !!(await one(
    c,
    "select 1 from quickbooks where space=$1 and realm_hash is not null",
    space,
  ));
// For a business that is deleted: the call that takes Relay's access back at Intuit, or
// nothing. Asked for before its rows are gone, made after.
export async function leave(c, space) {
  const q = await one(
    c,
    "select tokens from quickbooks where space=$1 and tokens is not null",
    space,
  );
  if (q && ready()) return (signal) => giveBack(space, q.tokens, signal);
}
