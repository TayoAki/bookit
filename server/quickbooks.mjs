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
import { randomUUID } from "node:crypto";
import { currencyAmount, date } from "../app/lib.js";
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
const PAGE = 1000;
export async function find(x, name, where) {
  const all = [];
  for (let from = 1; from < 20000; from += PAGE) {
    const { QueryResponse: r } = await call(x, {
        path: "query",
        query: {
          query: `select * from ${name}${where ? " where " + where : ""} STARTPOSITION ${from} MAXRESULTS ${PAGE}`,
        },
      }),
      found = r?.[name] || [];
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
// the owner gets to see it. `compare` is the last booking that was looked at.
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
    const ids = rows.map((r) => quoted(r.docs.invoice.id)).join(","),
      list =
        rows.length &&
        (await find(x, "Invoice", "Id in (" + ids + ")").catch(async (e) => {
          if (e.kind !== "refused") throw e;
          await shut(q, e);
          // Bookings go over all the same.
          console.error("QuickBooks invoices not compared:", q.space, e.code);
        }));
    if (!list) {
      await put("settings=settings-'compare',planned=null");
      delete q.settings.compare;
      q.planned = null;
      return;
    }
    const there = new Map(list.map((v) => [String(v.Id), v]));
    for (const row of rows) {
      const { invoice } = row.docs,
        v = there.get(invoice.id);
      if (centsOf(v?.TotalAmt) !== invoice.total || v.TxnDate !== invoice.date)
        await save(x, row, {
          docs: { ...row.docs, invoice: { ...invoice, hash: "" } },
        });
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
        !Object.keys(row.docs).some((k) => !["n", "look"].includes(k))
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
// Sends one request that changes something there, and notes what came of it.
//   {kind, op: create|change|void|delete, i: place of the row, body, set: what to note}
async function write(x, row, flight) {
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
      known = e.code === "600";
    // Only a clear no is an answer. The same request may be right later, but then as a new
    // one: Intuit would repeat this no.
    if (e.kind === "refused" || (known && op !== "create"))
      await save(x, row, {
        flight: null,
        docs: {
          ...next,
          // It may have got through the first time, and what is there is ours then.
          ...(op === "change" && flight.again
            ? { invoice: { ...row.docs.invoice, maybe: flight.set } }
            : {}),
          // Whatever is made next is looked for first.
          ...(op === "create" && flight.again ? { look: true } : {}),
        },
      });
    // For half an hour it was not to be found there: it never came to anything.
    else if (known && row.tries > 3)
      await save(x, row, { flight: { ...flight, id: undefined }, docs: next });
    if (known && op !== "create") return;
    throw e;
  }
  await land(x, row, flight, said[entity[kind]]);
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
  delete docs.look;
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
      ...(docs.invoice?.found && op === "change" ? { found: true } : {}),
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
    { kind, op, body, set, i } = flight;
  if (op === "create") {
    const name = entity[kind],
      list =
        kind === "customer"
          ? (
              await find(x, name, "DisplayName = " + quoted(body.DisplayName))
            ).filter(
              (v) =>
                (v.PrimaryEmailAddr?.Address || "").toLowerCase() ===
                (body.PrimaryEmailAddr?.Address || "").toLowerCase(),
            )
          : await there(x, row, { kind, body, set, i });
    if (list[0]) return found(x, row, flight, list[0]);
    // Not by that name: matched again from the start, which asks with the same id.
    if (kind === "customer") return save(x, row, { flight: null });
  }
  await write(x, row, { ...flight, again: true });
}
// What QuickBooks already has that is this very entry: by the customer, the note with the
// booking's number and, for money, the amount, the invoice and the real day. The day it was
// put on can be another by now, as the books may have been closed since. An invoice is looked
// for by its days too, today's and the rental's before it was canceled: the booking may have
// been for another customer when it was sent.
const dayOf = (v) =>
    /Real date (.+?)\.$/.exec(v.PrivateNote || "")?.[1] || day(v.TxnDate),
  noteOf = (v) =>
    (v.PrivateNote || "").replace(/\. Real date .*$/, "").replace(/\.$/, "");
async function there(x, row, { kind, body, set }) {
  const known = Object.values(row.docs).map((v) => v?.id),
    { start } = x.w.data.orders.find((o) => o.id === row.booking) || {},
    days = kind === "invoice" ? [body.TxnDate, start] : [];
  for (const where of new Set([
    "CustomerRef = " + quoted(body.CustomerRef.value),
    ...days.filter(Boolean).map((day) => "TxnDate = " + quoted(day)),
  ])) {
    const list = (await find(x, entity[kind], where)).filter(
      (v) =>
        noteOf(v) === noteOf(body) &&
        !known.includes(String(v.Id)) &&
        (kind === "invoice" ||
          (centsOf(v.TotalAmt) === set.cents && dayOf(v) === dayOf(body))) &&
        (kind !== "payment" ||
          v.Line?.some((l) =>
            l.LinkedTxn?.some(
              (t) => String(t.TxnId) === String(row.docs.invoice?.id),
            ),
          )),
    );
    if (list.length) return list;
  }
  return [];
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
// An invoice that was found there. When it says something else than it was sent with, it was
// changed since, and the next step looks at that. It stays with the customer it is on there.
const adopt = (x, row, { set, body }, v) => {
  const { look, ...docs } = row.docs;
  return save(x, row, {
    flight: null,
    ...(set.who === row.person && v.CustomerRef?.value
      ? { customer: String(v.CustomerRef.value) }
      : {}),
    docs: {
      ...docs,
      invoice: {
        ...set,
        id: String(v.Id),
        found: true,
        date: v.TxnDate,
        hash:
          centsOf(v.TotalAmt) === set.total &&
          dayOf(v) === day(set.day) &&
          readOff(v) === readOff(body)
            ? set.hash
            : "",
      },
    },
  });
};
// Sends something new. What dates from before this company was connected may be there from
// an earlier time that this database knows nothing of, such as before a backup was restored.
// The payments and refunds of an invoice made just now cannot be.
async function create(x, row, flight, day) {
  const { kind } = flight,
    { invoice } = row.docs;
  // The day a booking was made is counted in London and can be one ahead of the store's.
  if (
    row.docs.look ||
    (kind === "invoice"
      ? date(-1, day) <= x.q.settings.connected
      : invoice.found)
  ) {
    const [v] = await there(x, row, flight);
    if (v) return found(x, row, { ...flight, op: "create" }, v);
  }
  return write(x, row, { ...flight, op: "create" });
}

// The customer of a booking: the one of this person's other bookings, or theirs by email or
// by name, or a new one. Customers that are there are never changed.
async function customer(x, row) {
  if (row.customer) return row.customer;
  const { q, w } = x,
    person = w.data.people.find((p) => p.id === row.person) || {
      id: row.person,
      name: "",
    },
    { currency } = x.company(),
    // In a company with several currencies each customer has one, for good.
    usable = (v) =>
      v.Active !== false &&
      String(v.Id) !== x.gone &&
      (!currency || (v.CurrencyRef?.value || currency) === currency),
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
    names = customerNames(person),
    email = emailOf(person),
    first = (list) =>
      list.filter(usable).sort((a, b) => Number(a.Id) - Number(b.Id))[0],
    called = (name) => find(x, "Customer", "DisplayName = " + quoted(name)),
    found =
      known?.customer ||
      (email &&
        first(await find(x, "Customer", "PrimaryEmailAddr = " + quoted(email)))
          ?.Id) ||
      first(
        (await called(names[0])).filter((v) => !v.PrimaryEmailAddr?.Address),
      )?.Id;
  if (found) {
    await save(x, row, { customer: String(found) });
    return row.customer;
  }
  let bare = false;
  for (let n = 0; ;)
    try {
      await write(x, row, {
        kind: "customer",
        op: "create",
        who: person.id,
        body: customerBody(person, names[n], x.company(), bare),
      });
      return row.customer;
    } catch (e) {
      if (e.kind !== "refused") throw e;
      // They do not take the email or the phone: the booking goes over without.
      if (/^2\d{3}$/.test(e.code) && !bare) {
        bare = true;
        continue;
      }
      if (e.code !== "6240") throw e;
      if (++n < names.length) continue;
      // The last name has Relay's own number in it, so it is this person's.
      const own = first(await called(names.at(-1)));
      if (!own) throw e;
      await save(x, row, { customer: String(own.Id) });
      return row.customer;
    }
}
// Whether the invoice is on another customer there by now: the owner chose another one, or
// made one customer of two. Payments and refunds have to be for the same one.
async function follow(x, row, now) {
  const to = (now || (await read(x, row)))?.CustomerRef?.value;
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
const cents = (v) => ({ cents: centsOf(v.TotalAmt), date: v.TxnDate });
// The invoice as it is there now, or null once it was removed.
async function read(x, row) {
  try {
    const { Invoice: v } = await call(x, {
      path: "invoice/" + row.docs.invoice.id,
    });
    return v &&
      v.status !== "Deleted" &&
      !(centsOf(v.TotalAmt) === 0 && /^Voided/.test(v.PrivateNote || ""))
      ? v
      : null;
  } catch (e) {
    if (e.kind === "refused" && ["610", "404"].includes(e.code)) return null;
    throw e;
  }
}
const steps = {
  async invoice(x, row, { book, o }) {
    const v = book.invoice,
      who = await customer(x, row);
    await create(
      x,
      row,
      {
        kind: "invoice",
        body: invoiceBody(
          v,
          who,
          { ...(await company(x, v)), ...(x.plain ? { numbers: false } : {}) },
          row.booking,
        ),
        set: note(v),
      },
      String(o.created || v.day).slice(0, 10),
    );
  },
  async change(x, row, { book }) {
    const v = book.invoice,
      { invoice: had } = row.docs,
      now = await read(x, row);
    if (!now) throw trouble("problem", { code: "removed" });
    const is = cents(now),
      ours = [had, had.maybe].some(
        (h) => h && is.cents === h.total && is.date === h.date,
      );
    if (!ours && !had.force) {
      // Somebody made it say just what Relay says.
      if (is.cents === v.total && is.date === v.date)
        return save(x, row, {
          docs: { ...row.docs, invoice: { ...had, ...note(v) } },
        });
      throw trouble("problem", { code: "hand", got: is, meant: v.date });
    }
    if (had.who === v.who) await follow(x, row, now);
    // For somebody else now, but there is money on it that Relay has no note of, such as
    // after a restored backup or when the owner entered it there.
    else if (centsOf(now.Balance ?? now.TotalAmt) < is.cents)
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
      now = await read(x, row);
    if (!now)
      return save(x, row, {
        docs: { ...row.docs, invoice: { ...had, void: true, total: 0 } },
      });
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
        set: { cents: v.cents, date: v.date },
      },
      v.day,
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
        set: { cents: v.cents, date: v.date, split: v.split },
      },
      v.day,
    );
  },
  // Something QuickBooks had wrong: right by now?
  async look(x, row, { step }) {
    const had = row.docs[step.row.i],
      name = entity[step.of],
      got = cents(
        (await call(x, { path: name.toLowerCase() + "/" + had.id }))[name] ||
          {},
      ),
      meant = { cents: step.row.cents, date: had.date };
    if (got.cents !== meant.cents || got.date !== meant.date)
      throw trouble("problem", { code: "off", what: step.of, got, meant });
    const { bad, ...rest } = had;
    await save(x, row, {
      docs: { ...row.docs, [step.row.i]: { ...rest, cents: got.cents } },
    });
  },
  // The refund failed later, so its receipt has to go.
  async remove(x, row, { step: { i } }) {
    const had = row.docs[i],
      gone = () => {
        const { [i]: _, ...docs } = row.docs;
        return save(x, row, { docs });
      };
    let now;
    try {
      now = (await call(x, { path: "refundreceipt/" + had.id })).RefundReceipt;
    } catch (e) {
      if (e.kind === "refused" && ["610", "404"].includes(e.code))
        return gone();
      throw e;
    }
    if (!now || now.status === "Deleted") return gone();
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
  // An earlier change was asked again and is no longer possible: look at what is there. Or an
  // earlier customer has a name that is taken: go on with the next name.
  if (step.op && step.op !== "create" && once("again")) return true;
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
        ["invoice", "payment", "refund"].includes(step.kind)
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
  if (
    ["610", "2500", "6250", "6430"].includes(e.code) &&
    step.kind !== "look"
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
  return {
    removed:
      "This invoice was removed in QuickBooks. Choose Leave it out if that is right.",
    hand:
      "This invoice was changed in QuickBooks. " +
      (!row.total
        ? "In Relay this booking is canceled and nothing was paid."
        : "Relay has " +
          money(row.total) +
          (e.got?.cents === row.total && e.meant ? " on " + day(e.meant) : "") +
          "."),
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
        : "QuickBooks put this on another day than Relay. Correct the date there, then choose Try again.",
    closed:
      "Your books are closed" +
      (x.q.choices.closed ? " up to " + day(x.q.choices.closed) : "") +
      ". " +
      (step?.kind === "payment" || step?.kind === "refund"
        ? "Enter the " + step.kind + " of " + money(amount) + " there"
        : step?.kind === "remove"
          ? "A refund did not go through: delete the " +
            money(amount) +
            " refund receipt there"
          : step?.kind === "void"
            ? "The booking is canceled: void " + invoice + " there"
            : "Change " + invoice + " there to " + money(row.total)) +
      ", then choose Leave it out.",
    undo:
      "A refund that did not go through is still in QuickBooks. Delete the " +
      money(amount) +
      " refund receipt there, then choose Leave it out.",
    person: `This ${words(x.w.data.settings).person} was removed in QuickBooks. Bring them back there, then choose Try again.`,
    other:
      "QuickBooks did not accept this booking" +
      (e.text ? ": “" + e.text.replace(/[.\s]+$/, "") + "”" : "") +
      ". Fix it there, then choose Try again.",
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
