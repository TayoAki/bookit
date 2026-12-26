// Is anything ever recorded twice in QuickBooks, or with a wrong amount? Random bookings
// (books-life.mjs) live in a real store and go to the stand-in (quickbooks-fixture.mjs) while
// everything goes wrong: the server dies at any step, answers are lost, QuickBooks hangs after
// it wrote, forgets request ids, bookings change while they are sent, also to another
// customer, payments that are there get another day, the owner puts invoices on other
// customers or makes one customer of two over there, two servers work at once. A backup of some
// days ago is restored, and then bookings have both another customer and another day, a different
// booking has the number of one that is gone, and money is typed in again on a later day. In the
// end the stand-in's books are compared with Relay's
// figures to the cent. Runs from quickbooks-qa.sh.
//   LIVES=2000 FROM=1 node quickbooks-lives.mjs    more of them, or the ones from a seed
//   FOCUS=backup LIVES=500 node quickbooks-lives.mjs    one kind of trouble most of the time
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
if (process.env.PGDATABASE !== "relaycoretest" || process.env.DATABASE_URL)
  throw Error("Use the test database");
if (process.env.INTUIT_CLIENT_ID !== "relay_intuit_fixture")
  throw Error("Use the stand-in");
const { pool } = await import("./server/db.mjs");
const { imprint, seal } = await import("./server/secrets.mjs");
const { trade } = await import("./server/intuit.mjs");
const { bookOf, centsOf, customerNames, emailOf, products, todo } =
  await import("./server/books.mjs");
const { lookAgain, sealed, survey, sweepQuickbooks, turnOf } =
  await import("./server/quickbooks.mjs");
const { born, compare, dice, happen } = await import("./books-life.mjs");
const { byCard } = await import("./app/cards.js");
const { date, typed } = await import("./app/lib.js");
const STAND = "http://127.0.0.1:3201",
  LIVES = Number(process.env.LIVES) || 120,
  FROM = Number(process.env.FROM) || 1,
  // One kind of trouble more often than the others, such as "backup".
  FOCUS = process.env.FOCUS,
  itemKey = Object.fromEntries(
    Object.entries(products).map(([k, name]) => [name + " (Relay)", k]),
  );
// The real ones, whatever a test does to them below.
const query = pool.query.bind(pool),
  connect = pool.connect.bind(pool),
  web = globalThis.fetch;
const stand = async (path, body) => {
  const r = await web(
    STAND + "/__" + path,
    body && { method: "POST", body: JSON.stringify(body) },
  );
  assert.ok(r.ok, path + " " + (r.ok ? "" : await r.text()));
  return r.json();
};
const errors = console.error;
console.error = () => {};

const people = [
  { id: 1, name: "Pat Doe", email: "pat@example.com", phone: "555 0100" },
  // The same person as a guest once more, and one with another's name.
  { id: 2, name: "Pat D.", email: "PAT@example.com" },
  { id: 3, name: "Pat Doe", email: "other@example.com" },
  { id: 4, name: "Zoë Łuk'asz: Party\\Co", email: "zoe@example.com" },
  // The name of a supplier in the stand-in, and somebody without letters it takes.
  { id: 5, name: "Paper Moon" },
  { id: 6, name: "桌子", email: "桌@example.com" },
];
async function clean() {
  await query("delete from spaces where slug like 'qblife-%'");
}
// A connected store, as the pages would have left it.
async function store(n, orders, more = {}) {
  const space = randomUUID(),
    realm = more.realm || "9130" + String(n).padStart(10, "0");
  await query(
    "insert into spaces(id,slug,state,plan,data) values($1,$2,'active','Pro',$3)",
    [
      space,
      "qblife-" + space.slice(0, 8),
      {
        rev: 1,
        settings: { name: "Lives", email: "", tax: 0 },
        products: [1, 2, 3, 4].map((id) => ({
          id,
          name: "Item " + id,
          stock: 99,
          rate: 100,
        })),
        people,
        orders,
      },
    ],
  );
  if (more.prefs) await stand("prefs", { realm, ...more.prefs });
  const keys = await signIn(space, realm),
    busy = randomUUID(),
    row = {
      space,
      busy,
      busy_until: new Date(Date.now() + 60000),
      state: "on",
      realm: seal(space, realm),
      realm_hash: imprint(realm),
      settings: {
        since: more.since || "2026-01-01",
        income: "2",
        deposit: "4",
        tax: "3",
        run: "on",
        connected: more.connected || "2026-01-01",
      },
      ...keys,
    },
    cols = Object.keys(row);
  await query(
    `insert into quickbooks(${cols}) values(${cols.map((_, i) => "$" + (i + 1))})`,
    Object.values(row),
  );
  const { company, choices } = await survey(
    turnOf({ ...row, grants: 0 }, Date.now() + 9000),
  );
  await query(
    "update quickbooks set company=$2,choices=$3,busy=null,busy_until=null where space=$1",
    [space, company, choices],
  );
  // `lost`: what is there about bookings that are gone since a backup was restored.
  return { space, realm, orders, rev: 1, lost: new Map() };
}
// The owner says yes at Intuit.
async function signIn(space, realm) {
  const { code } = await stand("code", { realm });
  return sealed(space, await trade({ grant_type: "authorization_code", code }));
}
// Relay died with new keys that it had not saved yet, and the old ones are of no use any
// more: the owner is asked to connect again.
async function reconnect(s) {
  const { rowCount } = await query(
    "select from quickbooks where space=$1 and state='lost'",
    [s.space],
  );
  if (!rowCount) return;
  count("lost");
  const { tokens, access_until, refresh_until } = await signIn(
    s.space,
    s.realm,
  );
  await query(
    `update quickbooks set state='on',problem=null,planned=null,tokens=$2,access_until=$3,refresh_until=$4,settings=settings||'{"connected":"2026-12-01"}' where space=$1`,
    [s.space, tokens, access_until, refresh_until],
  );
  const { rows } = await query("select * from quickbooks where space=$1", [
    s.space,
  ]);
  await query("update quickbooks set seen=$2 where space=$1", [
    s.space,
    await lookAgain(rows[0], rows[0].realm_hash),
  ]);
  await query(
    "update quickbooks_bookings set docs=jsonb_set(docs,'{invoice,found}','true') where space=$1 and docs ? 'invoice'",
    [s.space],
  );
}
const put = (s) =>
  query(
    "update spaces set data=core_load(id,data)||jsonb_build_object('orders',$2::jsonb,'rev',$3::int) where id=$1",
    [s.space, JSON.stringify(s.orders), ++s.rev],
  );
// Time goes by: what waits is due, and a holder that died has lost the lease.
const later = (s, lease = true) =>
  Promise.all([
    query(
      "update quickbooks set retry=null" +
        (lease ? ",busy=null,busy_until=null" : "") +
        " where space=$1",
      [s.space],
    ),
    query(
      "update quickbooks_bookings set due=now() where space=$1 and status='waiting'",
      [s.space],
    ),
  ]);
const rows = async (s) =>
  (
    await query(
      "select * from quickbooks_bookings where space=$1 order by booking",
      [s.space],
    )
  ).rows;

// From step `k` on nothing works any more, neither the database nor the network. With
// `after`, that last step was still done and only its answer is lost. `between` is called
// before each step. Returns how many steps there were.
async function round({ k = Infinity, after = false, between, ms = 9000 } = {}) {
  let n = 0;
  const part =
    (real) =>
    async (...args) => {
      const mine = ++n;
      if (between) await between(mine, args);
      if (mine > k || (mine === k && !after)) throw Error("dead");
      const done = await real(...args);
      if (mine === k) {
        // A server that died has no connection to the database any more.
        done?.release?.(true);
        throw Error("dead");
      }
      return done;
    };
  pool.query = part(query);
  // pool.query calls it too, with a callback.
  pool.connect = (done) => (done ? connect(done) : part(connect)());
  globalThis.fetch = part(web);
  try {
    await sweepQuickbooks({ signal: AbortSignal.timeout(ms), time: ms }).catch(
      (e) => {
        if (k === Infinity) throw e;
      },
    );
  } finally {
    pool.query = query;
    pool.connect = connect;
    globalThis.fetch = web;
  }
  return n;
}
// Everything works again: rounds until nothing waits. An invoice that was changed by hand
// is put right the way the button does it.
async function finish(s, say) {
  await stand("mode", {});
  for (let i = 0; i < 60; i++) {
    await later(s);
    await reconnect(s);
    await round();
    const list = await rows(s),
      bad = list.filter((r) => r.status === "problem");
    for (const r of bad) {
      if (r.code === "twin") {
        // The owner knows which of the two buttons is right.
        const { twin } = r.docs.ask,
          ours = !s.lost.has(twin);
        count(ours ? "same" : "apart");
        if (ours) s.same = true;
        await query(
          "update quickbooks_bookings set status='waiting',due=now(),docs=" +
            (ours
              ? "jsonb_set(docs,'{ask,yes}','true')"
              : "docs-'ask'||jsonb_build_object('apart',coalesce(docs->'apart','[]')||(docs->'ask'->'twin'))") +
            " where space=$1 and booking=$2",
          [s.space, r.booking],
        );
        continue;
      }
      if (r.code === "removed" && s.restored) {
        // Relay voided it after the backup, as the booking came to nothing. The owner wants a
        // new one. Money never was on it.
        const { Invoice } = await stand("books?realm=" + s.realm),
          v = Invoice.find((v) => v.Id === r.docs.invoice.id);
        assert.match(v.PrivateNote, /^Voided/, say());
        assert.ok(!Object.keys(r.docs).some((k) => /^-?\d+$/.test(k)), say());
        count("anew");
        await query(
          `update quickbooks_bookings set status='waiting',due=now(),docs=jsonb_set(docs,'{invoice,void}','true')||jsonb_build_object('n',coalesce((docs->>'n')::int,0)+1) where space=$1 and booking=$2`,
          [s.space, r.booking],
        );
        continue;
      }
      if (r.code === "off" && s.restored) {
        // It went over with a day chosen after the backup. The owner puts it on that of Relay.
        const { payments } = s.orders.find((o) => o.id === r.booking);
        count("off");
        for (const [i, p] of payments.entries())
          if (r.docs[i] && typed(p))
            await stand("edit", {
              realm: s.realm,
              entity: p.amount < 0 ? "RefundReceipt" : "Payment",
              id: r.docs[i].id,
              set: { TxnDate: p.date },
            });
        await query(
          "update quickbooks_bookings set status='waiting',due=now() where space=$1 and booking=$2",
          [s.space, r.booking],
        );
        continue;
      }
      assert.equal(r.code, "hand", r.problem + " " + say());
      s.hands = (s.hands || 0) + 1;
      await query(
        "update quickbooks_bookings set status='waiting',due=now(),docs=jsonb_set(docs,'{invoice,force}','true') where space=$1 and booking=$2",
        [s.space, r.booking],
      );
    }
    if (!bad.length && list.every((r) => r.status === "sent")) return list;
  }
  const { rows: q } = await query(
    "select state,problem,retry from quickbooks where space=$1",
    [s.space],
  );
  assert.fail("no end to it " + JSON.stringify(q) + say());
}
const NOTE =
    /^(?:Voided - )?Relay booking (\d+)(?: \(ref ([0-9a-f]+)\))?(?=,|\.|$)/,
  text = ({ SyncToken, MetaData, CustomerRef, ...v }) => JSON.stringify(v);
// The books of the company against the store.
async function audit(s, list, say) {
  const there = await stand("books?realm=" + s.realm),
    why = () =>
      say() +
      "\n" +
      [there.Invoice, there.Payment, there.RefundReceipt, there.Customer]
        .flat()
        .map((v) => JSON.stringify(v))
        .join("\n"),
    items = Object.fromEntries(there.Item.map((v) => [v.Id, itemKey[v.Name]])),
    // What is about a booking that is gone, whose number another one has now, is not of that.
    of = (list, id) =>
      list.filter(
        (v) =>
          Number(NOTE.exec(v.PrivateNote)?.[1]) === id && !s.lost.has(v.Id),
      ),
    cents = (v) => centsOf(v.TotalAmt),
    tax = (v) => centsOf(v.TxnTaxDetail?.TotalTax || 0),
    lines = (v) =>
      v.Line.filter((l) => l.DetailType === "SalesItemLineDetail").map((l) => ({
        item: items[l.SalesItemLineDetail.ItemRef.value],
        cents: centsOf(l.Amount),
        taxed: l.SalesItemLineDetail.TaxCodeRef.value === "TAX",
      }));
  assert.deepEqual(there.wrong, [], why());
  let known = 0;
  // And that stays as it was.
  for (const v of [there.Invoice, there.Payment, there.RefundReceipt].flat()) {
    if (!s.lost.has(v.Id)) continue;
    assert.equal(text(v), s.lost.get(v.Id), "taken for another " + why());
    if (!there.Invoice.includes(v)) known++;
  }
  for (const o of s.orders) {
    const row = list.find((r) => r.booking === o.id),
      docs = row?.docs || {},
      invoices = of(there.Invoice, o.id).filter(
        (v) => !/^Voided/.test(v.PrivateNote),
      ),
      money = Object.entries(docs).filter(
        ([k]) => !["n", "look", "ask", "apart", "invoice"].includes(k),
      ),
      book = bookOf(o, { today: "2026-12-31", sent: docs, since: s.since }),
      // Sent after the backup that came back, and then taken back in Relay: a refund that
      // failed, a mistake put right, or an unpaid booking that was canceled or comes to
      // nothing. Relay has no reason to look for it any more, so it stays there, see the
      // README.
      asks = (i) =>
        [book?.payments, book?.refunds].flat().some((r) => r?.i === i),
      left = (p) =>
        s.restored &&
        !money.some(([, d]) => d.id === p.Id) &&
        o.payments.some(
          (r, i) => Math.abs(r.amount) === cents(p) && !docs[i] && !asks(i),
        ),
      all = [of(there.Payment, o.id), of(there.RefundReceipt, o.id)],
      [payments, refunds] = all.map((v) => v.filter((p) => !left(p)));
    known += all.flat().length;
    if (all.flat().some(left)) count("stranded");
    assert.ok(invoices.length <= 1, "two invoices " + why());
    const [v] = invoices;
    if (s.restored && v && !docs.invoice && !book) {
      count("stranded");
      continue;
    }
    assert.equal(!!v, !!docs.invoice && !docs.invoice.void, why());
    if (v) {
      assert.equal(v.Id, docs.invoice.id, why());
      assert.deepEqual(
        [cents(v), v.TxnDate],
        [docs.invoice.total, docs.invoice.date],
        why(),
      );
    }
    // One entry there for each that Relay knows of, and the other way round.
    assert.deepEqual(
      [...payments, ...refunds].map((p) => [p.Id, cents(p), p.TxnDate]).sort(),
      money.map(([, d]) => [d.id, d.cents, d.date]).sort(),
      why(),
    );
    // On the day it has in Relay by now, unless the owner said "Yes, use it" to one of another day
    // after a backup.
    if (!s.same)
      for (const [i, d] of money)
        // What came before payments were listed (-1) has the day of the booking.
        if (i !== "-1")
          assert.equal(d.date, o.payments[i].date, "on another day " + why());
    for (const p of payments) {
      assert.equal(p.Line[0].LinkedTxn[0].TxnId, v.Id, why());
      assert.equal(p.CustomerRef.value, v.CustomerRef.value, why());
    }
    // It is in the name of who it was sent for, unless the owner chose another there.
    if (v && !s.moved) {
      const who = people.find((p) => p.id === docs.invoice.who),
        c = there.Customer.find((c) => c.Id === v.CustomerRef.value),
        email = c.PrimaryEmailAddr?.Address || "";
      assert.ok(
        emailOf(who)
          ? email.toLowerCase() === emailOf(who).toLowerCase()
          : !email && customerNames(who).includes(c.DisplayName),
        "another customer " + why(),
      );
    }
    for (const e of [v, ...payments, ...refunds])
      if (e) marks.push([NOTE.exec(e.PrivateNote)[2], o.mark, why]);
    // And they are what the booking asks for today.
    assert.deepEqual(todo(book, docs), [], why());
    if (!book) continue;
    // With sales tax off, QuickBooks has the tax as a line of its own.
    const own = (v) => lines(v).filter((l) => l.item === "tax"),
      as = (v) => ({
        total: cents(v),
        cents: cents(v),
        tax: tax(v) + own(v).reduce((n, l) => n + l.cents, 0),
        lines: lines(v)
          .filter((l) => l.item !== "tax")
          .map((l, i) => (s.untaxed ? { ...l, taxed: asked(v)[i] } : l)),
      }),
      // Without sales tax there, what is taxed can only be told from what was sent.
      asked = (v) =>
        (v === invoices[0]
          ? book.invoice
          : book.refunds.find((r) => docs[r.i].id === v.Id)
        ).lines.map((l) => !!l.taxed);
    const how = compare(
      o,
      {
        invoice: v ? as(v) : null,
        payments: Object.fromEntries(payments.map((p) => [p.Id, cents(p)])),
        refunds: Object.fromEntries(refunds.map((p) => [p.Id, as(p)])),
        // See above.
        days:
          !s.same &&
          Object.fromEntries(
            [...payments, ...refunds].map((p) => [p.Id, p.TxnDate]),
          ),
      },
      why,
    );
    seen[how] = (seen[how] || 0) + 1;
    if (v)
      assert.equal(
        centsOf(v.Balance),
        cents(v) - all[0].reduce((n, p) => n + cents(p), 0),
        why(),
      );
  }
  assert.equal(known, there.Payment.length + there.RefundReceipt.length, why());
  // Nobody twice, and one person's bookings under one customer.
  const mails = there.Customer.filter((c) => c.Active)
    .map((c) => c.PrimaryEmailAddr?.Address?.toLowerCase())
    .filter(Boolean);
  assert.equal(new Set(mails).size, mails.length, "a customer twice " + why());
  assert.ok(there.Item.length <= Object.keys(products).length, why());
  seen.entries = (seen.entries || 0) + known + there.Invoice.length;
}
const seen = {},
  // Which mark each entry has and which its booking.
  marks = [],
  count = (k) => (seen[k] = (seen[k] || 0) + 1);
await stand("reset", {});
await clean();

// ---- The server dies at each step in turn, before it and after it
if (FROM === 1)
  for (const [n, seed] of [11, 12, 13].entries()) {
    const scene = (d) => {
        const orders = [1, 2, 3].map((id) => born(d, id, "2026-05-1" + id));
        for (const [i, o] of orders.entries())
          for (let e = 0; e < 6; e++)
            happen(d, o, date(e + i, "2026-04-20"), orders);
        return orders;
      },
      // Then every one changes, so that the second half is made of updates.
      change = (d, s) => {
        for (const o of s.orders)
          for (let e = 0; e < 3; e++)
            happen(d, o, "2026-05-0" + (e + 1), s.orders);
      };
    let steps = 1,
      done = 0;
    for (let k = 1; k <= steps; k++)
      for (const after of [false, true]) {
        const d = dice(seed),
          s = await store(
            100000 + n * 10000 + k * 2 + (after ? 1 : 0),
            scene(d),
          ),
          say = () => JSON.stringify({ seed, k, after, orders: s.orders });
        let took = await round({ k, after });
        const first = took;
        if (took < k) {
          // Past the end of the first round: it dies in the second.
          change(d, s);
          await put(s);
          await later(s);
          took += await round({ k: k - took, after });
        }
        steps = Math.max(steps, first < k ? took : k + 1);
        await audit(s, await finish(s, say), say);
        await query("delete from spaces where id=$1", [s.space]);
        done++;
      }
    seen["crash" + (n + 1)] = done;
  }

// ---- Another store had this company before, and its bookings have the same numbers and no marks
{
  const plain = (orders) => orders.map((o) => ({ ...o, mark: undefined })),
    orders = plain([1, 2, 3].map((id) => born(dice(id), id, "2026-05-1" + id))),
    say = () => "two stores, one company",
    one = await store(200001, orders);
  await finish(one, say);
  const was = (await stand("books?realm=" + one.realm)).Invoice.map(text);
  await query(
    "update quickbooks set state='off',tokens=null,realm=null where space=$1",
    [one.space],
  );
  const two = await store(200001, plain(orders), {
      realm: one.realm,
      connected: "2026-12-01",
    }),
    list = await finish(two, say),
    { Invoice } = await stand("books?realm=" + one.realm);
  assert.ok(was.length);
  assert.deepEqual(
    [Invoice.slice(0, was.length).map(text), Invoice.length],
    [was, was.length * 2],
    "one store took the invoices of another",
  );
  assert.deepEqual(
    list.map((r) => r.status),
    was.map(() => "sent"),
  );
  await query("delete from spaces where id=any($1)", [[one.space, two.space]]);
  seen.shared = was.length;
}

// ---- Random lives with random trouble
const markOf = (d) => d.int(16 ** 6, 16 ** 7 - 1).toString(16);
const troubles = [
  ...["500after", "cutafter", "hang", "duplicate"].map((mode) => [mode, mode]),
  ...["down", "deaf", "429", "stale"].map((mode) => [mode, mode]),
];
for (let n = FROM; n < FROM + LIVES; n++) {
  const d = dice(n * 7919),
    first = "2026-05-" + String(d.int(1, 28)).padStart(2, "0"),
    untaxed = d.chance() < 0.2,
    // Most stores have marks on their bookings. In the others they are all from before that,
    // or some of them.
    old = d.pick([0, 0, 0, 0, 0.5, 1]),
    make = (id, start) => ({
      ...born(d, id, start),
      ...(d.chance() < old ? {} : { mark: markOf(d) }),
    }),
    s = await store(
      n,
      Array.from({ length: d.int(2, 4) }, (_, i) => make(i + 1, first)),
      {
        prefs: {
          numbers: d.chance() < 0.5,
          ...(untaxed ? { tax: false } : {}),
        },
        // Connected before all this, or after: then it looks before it sends.
        connected: d.chance() < 0.4 ? "2026-12-01" : "2026-01-01",
      },
    ),
    said = [],
    say = () => "\n" + JSON.stringify({ n, said, orders: s.orders });
  s.untaxed = untaxed;
  let day = "2026-04-01",
    kept = null;
  // The owner puts what a customer has there on another one, and may remove the first.
  const elsewhere = async () => {
    const there = await stand("books?realm=" + s.realm),
      from = there.Customer.filter((c) => c.Active);
    if (from.length < 1) return;
    const old = d.pick(from),
      to =
        from.length > 1 && d.chance() < 0.5
          ? d.pick(from.filter((c) => c !== old))
          : (
              await stand("edit", {
                realm: s.realm,
                entity: "Customer",
                id: "none",
                set: { DisplayName: "Somebody " + ++s.others },
              })
            ).Customer,
      edit = (entity, id, set) =>
        stand("edit", { realm: s.realm, entity, id, set }),
      gone = d.chance() < 0.6,
      one = d.pick(there.Invoice.filter((v) => v.CustomerRef.value === old.Id));
    if (!gone && !one) return;
    s.moved = true;
    count(gone ? "merged" : "elsewhere");
    said.push(gone ? "merged" : "elsewhere");
    for (const entity of ["Invoice", "Payment", "RefundReceipt"])
      for (const v of there[entity])
        if (
          gone
            ? v.CustomerRef.value === old.Id
            : v.Id === one.Id || v.Line[0].LinkedTxn?.[0].TxnId === one.Id
        )
          await edit(entity, v.Id, { CustomerRef: { value: to.Id } });
    if (gone)
      await edit("Customer", old.Id, {
        Active: false,
        DisplayName: old.DisplayName + " (deleted " + ++s.others + ")",
      });
  };
  s.others = 0;
  const event = async () => {
    day = date(d.int(0, 4), day);
    const o = d.pick(s.orders);
    if (d.chance() < 0.12) {
      o.c = d.pick(people).id;
      said.push("customer" + o.id + "=" + o.c);
      count("customer");
      return put(s);
    }
    if (d.chance() < 0.08) {
      o.c = d.pick(people.filter((p) => p.id !== o.c)).id;
      const more = d.int(1, 9);
      for (const k of ["start", "end"]) o[k] = date(more, o[k]);
      said.push("both" + o.id + "=" + o.c + "," + o.start);
      count("both");
      return put(s);
    }
    const did = happen(d, o, day, s.orders);
    if (!did) return;
    said.push(did + o.id);
    count(did);
    await put(s);
  };
  for (let i = d.int(2, 9); i--;) {
    for (let e = d.int(0, 3); e--;) await event();
    if (d.chance() < 0.08) await elsewhere();
    if (d.chance() < 0.85) await later(s, d.chance() < 0.9);
    const what = d.pick([
      "fine",
      "trouble",
      "trouble",
      "crash",
      "crash",
      "moving",
      "two",
      "over",
      "backup",
      ...(FOCUS ? Array(9).fill(FOCUS) : []),
    ]);
    said.push("[" + what + "]");
    count(what);
    if (what === "fine") await round();
    else if (what === "trouble") {
      const [mode] = d.pick(troubles);
      said.push(mode);
      count(mode);
      await stand("mode", { mode, left: d.int(1, 2) });
      if (["hang", "deaf"].includes(mode)) await round({ ms: 250 });
      else await round();
      await stand("mode", { expired: d.chance() < 0.3 });
    } else if (what === "crash")
      await round({ k: d.int(1, 70), after: d.chance() < 0.5 });
    else if (what === "moving")
      // The booking changes while it is being sent.
      await round({
        between: async (step) => {
          if (step > 12 && d.chance() < 0.06) await event();
        },
      });
    else if (what === "two") {
      await stand("mode", { mode: "slow", ms: 3 });
      await Promise.all([round(), round()]);
      pool.query = query;
      pool.connect = connect;
      globalThis.fetch = web;
      await stand("mode", {});
    } else if (what === "over") {
      // The holder is so slow that another takes over, and then both are at it.
      await stand("prefs", { realm: s.realm, loose: true });
      await stand("mode", { mode: "slow", ms: 10 });
      let other;
      const at = d.int(8, 40);
      await round({
        between: async (step) => {
          if (step !== at || other) return;
          await later(s);
          other = sweepQuickbooks({});
        },
      });
      await other;
      await stand("mode", {});
      await stand("prefs", { realm: s.realm, loose: false });
    } else if (d.chance() < 0.5 || !kept)
      kept = {
        rows: await rows(s),
        seen: (
          await query(
            "select to_jsonb(q)->'seen' as seen from quickbooks q where space=$1",
            [s.space],
          )
        ).rows[0].seen,
      };
    else {
      // Relay's list goes back to how it was. Its bookings are typed in again.
      said.push("restored");
      count("restored");
      s.restored = true;
      // That was some days ago: what Intuit still answers from memory is as old.
      const days = d.int(0, 3),
        ago = (v) => v && new Date(new Date(v) - days * 86400000).toISOString();
      await stand("mode", { days });
      for (const r of kept.rows) {
        r.sent = ago(r.sent);
        if (r.flight?.at) r.flight.at = ago(r.flight.at);
      }
      for (const v of Object.values(kept.seen || {}))
        v.from = ago(v.from).slice(0, 19) + "Z";
      await query("delete from quickbooks_bookings where space=$1", [s.space]);
      if (kept.seen !== null)
        await query("update quickbooks set seen=$2 where space=$1", [
          s.space,
          JSON.stringify(kept.seen),
        ]);
      for (const r of kept.rows)
        await query(
          `insert into quickbooks_bookings select * from jsonb_populate_record(null::quickbooks_bookings,$1)`,
          [r],
        );
      // The keys of then are of no use, so the owner has to connect again, on a later day.
      await query(
        `update quickbooks set planned=null,items=case when $2 then '{}' else items end,settings=settings||'{"connected":"2026-12-01","compare":0}' where space=$1`,
        [s.space, d.chance() < 0.5],
      );
      await query(
        "update quickbooks_bookings set docs=jsonb_set(docs,'{invoice,found}','true') where space=$1 and docs ? 'invoice'",
        [s.space],
      );
      // Intuit no longer knows the request ids of then.
      if (d.chance() < 0.7) await stand("mode", { forget: true });
      const there = await stand("books?realm=" + s.realm);
      for (const [i, o] of s.orders.entries()) {
        const row = kept.rows.find((r) => r.booking === o.id);
        // Made after the backup, so it is gone, and a different one got its number.
        if (!row && d.chance() < 0.4) {
          for (const v of [
            there.Invoice,
            there.Payment,
            there.RefundReceipt,
          ].flat())
            if (Number(NOTE.exec(v.PrivateNote)?.[1]) === o.id)
              s.lost.set(v.Id, text(v));
          s.orders[i] = {
            ...born(d, o.id, date(d.int(0, 20), first)),
            mark: markOf(d),
          };
          said.push("another" + o.id);
          count("another");
        }
        // Money that is not in the backup is typed in again, on the day of then or of now.
        else if (d.chance() < 0.4)
          for (const [i, p] of o.payments.entries())
            if (!row?.docs[i] && !row?.flight && !byCard(p)) {
              p.date = date(20, p.date);
              said.push("typed" + o.id + "." + i);
              count("typed");
            }
        // A day that was chosen after the backup is what it was before.
        for (const [i, p] of o.payments.entries()) {
          const was = row?.docs[i]?.day;
          if (!was || !typed(p) || p.date === was) continue;
          p.entered ??= p.date;
          if (p.entered === was) delete p.entered;
          p.date = was;
          said.push("back" + o.id + "." + i);
          count("backdated");
        }
      }
      await put(s);
      kept = null;
    }
  }
  await audit(s, await finish(s, say), say);
  // The whole again: nothing is asked for that is there.
  await query("update quickbooks set planned=null where space=$1", [s.space]);
  await stand("log", {});
  await round();
  assert.deepEqual(
    (await stand("log")).filter((r) => r.method === "POST"),
    [],
    "sent again " + say(),
  );
  await query("delete from spaces where id=$1", [s.space]);
  if (s.hands) seen.hands = (seen.hands || 0) + s.hands;
}
// At the end, as what is wrong in the books says more.
for (const [is, mark, why] of marks)
  assert.equal(is, mark, "not its mark " + (is === mark || why()));
seen.marked = marks.filter(([is]) => is).length;
await clean();
console.error = errors;
console.log(JSON.stringify(seen));
await pool.end();
