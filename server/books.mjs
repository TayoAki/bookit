// What QuickBooks should hold for one booking, worked out from the booking alone. Nothing
// here calls QuickBooks (quickbooks.mjs does) and every amount is in whole cents.
//
// A booking is one invoice, one payment for each time money came in and one refund receipt
// for each time money went back. What was sent is never sent again: `sent` is what
// QuickBooks has of the booking,
//   {invoice: {id, who, total, date, day, hash}, 0: {id, cents, date, day}, 3: {…, split}}
// with the payments and refund receipts under the place of their row in o.payments, which
// never changes, as rows are only ever added. `day` is the row's own and `date` the one it was
// put on there. Only that day can change later, by staff.
import { createHash } from "node:crypto";
import { byCard, isTest } from "../app/cards.js";
import { validEmail } from "../app/emails.js";
import { counted, moneyParts, taxParts } from "../app/figures.js";
import {
  date,
  lineText,
  moved,
  openOf,
  openRefunds,
  total,
  typed,
} from "../app/lib.js";
import { hiddenAnswer } from "../app/questions.js";
import { words, worded } from "../app/words.js";
const add = (list, of) => list.reduce((n, v) => n + of(v), 0),
  between = (n, most) => Math.min(Math.max(n, 0), Math.max(most, 0));

// QuickBooks takes the letters of Western Europe only. Others lose their accents, and what
// is left over is dropped.
const plain = {
  "‘": "'",
  "’": "'",
  "‚": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "–": "-",
  "—": "-",
  "−": "-",
  Ł: "L",
  ł: "l",
  Đ: "D",
  đ: "d",
  ı: "i",
  Œ: "OE",
  œ: "oe",
  "€": "EUR",
};
export const latin = (v, most = 1000) =>
  [...String(v ?? "").normalize("NFC")]
    .map((ch) =>
      ch <= "\u00ff"
        ? ch
        : (plain[ch] ??
          ch.normalize("NFKD").replace(/\p{M}|[^\u0000-\u00ff]/gu, "")),
    )
    .join("")
    .replace(/[\u0000-\u0020\u007f-\u00a0]+/g, " ")
    .trim()
    .slice(0, most)
    .trim();
// A colon makes a sub-customer or a sub-product there.
const nameText = (v, most) => latin(String(v ?? "").replace(/:/g, " "), most);
const dayText = (day) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

// Rows that are nothing for the books: a refund that failed and the row that puts it back,
// and a payment that somebody typed and took back on the same day. The same day is that of the
// rows, not the one they were typed on: Relay's own reports have a payment of last Friday that
// was taken back today on both days, and so do the books. Whoever wants no trace of a mistake
// gives the refund the day of the payment. Once one of the two is there, both go; and when one
// gets another day later, they are a pair no more and go too.
function skipped(list, sent) {
  const out = new Set();
  list.forEach((p, i) => {
    // With a test key of Square no real money moves.
    if (p.reversed || p.note === "Refund failed" || isTest(p.pi))
      return out.add(i);
    if (p.amount >= 0 || !typed(p) || sent[i]) return;
    const twin = list.findLastIndex(
      (v, k) =>
        k < i &&
        !out.has(k) &&
        !sent[k] &&
        typed(v) &&
        v.amount === -p.amount &&
        v.method === p.method &&
        v.date === p.date,
    );
    if (twin >= 0) out.add(twin).add(i);
  });
  return out;
}
// What the note of every entry starts with. The number alone is not enough: after a restored
// backup the next booking gets the number of one that is gone, but never its mark.
const title = (o) =>
  "Relay booking " + o.id + (o.mark ? " (ref " + o.mark + ")" : "");
// And back again: {id, mark} of an entry there, or null when nothing in it points to a booking.
// `mark` is null in a note from before there were marks, and "" where the note is not as Relay
// wrote it, or only the number of the invoice is Relay's: that may be the booking's or not.
export function tagOf(v) {
  const note = v.PrivateNote || "",
    [, id, mark] =
      /\bRelay booking (\d+) \(ref ([0-9a-z]+)\)/.exec(note) ||
      /^(?:Voided - )?Relay booking (\d+)(?:[,.]|$)/.exec(note)?.concat(null) ||
      /\bRelay booking (\d+)()(?!\d)/.exec(note) ||
      /^R(\d+)()$/.exec(v.DocNumber) ||
      [];
  return id ? { id: Number(id), mark } : null;
}
const how = (method) =>
  byCard({ method }) ? "card" : latin(method, 60).toLowerCase();
function memo(o, r, p, date) {
  const [, way, other] = moved.exec(r.method) || [],
    what = other
      ? way === "Moved to"
        ? "moved to booking " + other + ". No money left your account"
        : "rain check from booking " + other + ". No money reached your account"
      : [
          r.amount < 0 && "refund",
          p?.deposit && r.amount > 0 && "security deposit kept",
          how(r.method),
        ]
          .filter(Boolean)
          .join(", ");
  return (
    [title(o), what].filter(Boolean).join(", ") +
    (date === r.date ? "" : ". Real date " + dayText(r.date)) +
    (other || date !== r.date ? "." : "")
  );
}

// What a refund takes back: [tax, taxed sales, tax kept from a canceled booking].
function share(r) {
  const tax = between(-r.tax, -r.amount),
    taxed = between(-r.taxed, -r.amount - tax);
  return [tax, taxed, between(-r.canceledTax, -r.amount - tax - taxed)];
}

// {invoice, payments, refunds, remove}, or null while the booking is none of QuickBooks'
// business. `since` is the first rental day the owner wants there, `closed` the last day of
// books that are closed: what falls in them goes on the day after.
//   invoice   {who, total, tax, day, date, note, lines: [{item, text, cents, taxed}]}, with
//             lines + tax = total, or {void: true}
//   payments  [{i, cents, day, date, note, first}], `first` being the day it was typed on if
//             staff gave it another
//   refunds   the same with `lines`, `tax` and `split`, see share()
//   remove    places of refund receipts that have to go, as the refund failed later
//
// The invoice comes to what the booking costs, or to all the money that came in when that
// is more, so the two never differ by what was paid and given back. Money that was given
// back and then paid again is on it too: then the balance is what Relay says is owed.
export function bookOf(
  o,
  { since = "", today = date(), closed = "", sent = {} } = {},
) {
  const list = o.payments || [],
    out = skipped(list, sent),
    // Without them, as a refund takes back what the money before it had paid. In the order it
    // was typed, not by the days that staff chose: then another day for a payment changes that
    // day there and nothing else, neither what a refund took back nor the invoice.
    all = moneyParts({
      ...o,
      // Test money of Square is in there too, and would come back as an earlier payment.
      paid: (o.paid || 0) - add([...out], (i) => list[i].amount),
      payments: list.map(({ entered, ...p }, i) =>
        out.has(i) ? { ...p, amount: 0 } : p,
      ),
    }),
    rows = all.filter((r) => r.i !== null && r.amount && !out.has(r.i)),
    canceled = o.status === "Canceled",
    // Given away, for all Relay knows: it does not ask for that either (asks in lib.js).
    gifts = openRefunds(o),
    there = !!sent.invoice && !sent.invoice.void;
  if (
    !(o.start >= since || sent.invoice) ||
    !(canceled || (counted(o) && (rows.length || o.start <= today || there)))
  )
    return null;
  const on = (day) => (closed && day <= closed ? date(1, closed) : day),
    came = rows.filter((r) => r.amount > 0),
    back = rows
      .filter((r) => r.amount < 0)
      .map((r) => {
        const had = sent[r.i]?.split,
          now = share(r);
        return {
          i: r.i,
          cents: -r.amount,
          // Once sent, it stays as it was sent.
          split: had || now,
          row: r,
          // Not when the booking changed since. Whatever else went back, the store said what
          // the customer owes, and the price says it too.
          given:
            gifts.includes(list[r.i]) &&
            (!had || had.every((n, k) => n === now[k]))
              ? openOf(list[r.i])
              : 0,
        };
      }),
    gross = add(came, (r) => r.amount),
    parts = taxParts(o),
    own = canceled ? 0 : total(o),
    again = add(back, (r) => r.cents - r.given),
    whole = canceled ? gross : Math.max(own + again, gross),
    remove = Object.keys(sent)
      .filter((k) => list[k]?.reversed)
      .map(Number);
  if (!whole)
    return there || remove.length
      ? { invoice: { void: true }, payments: [], refunds: [], remove }
      : null;
  const extra = whole - own,
    refunded = [0, 1, 2].map((k) => add(back, (r) => r.split[k])),
    lines = [],
    line = (item, text, cents, taxed = false) =>
      cents && lines.push({ item, text, cents, taxed });
  let tax = 0;
  if (canceled) {
    // Every refund receipt takes back its own share. What stays was kept, and the tax in it
    // is no income: the owner has to give it back or pay it.
    const kept = refunded[2] + add(all, (r) => r.canceledTax),
      taxed = between(refunded[1], extra - refunded[0]);
    tax = refunded[0];
    line("canceled", "Canceled booking", taxed, true);
    const held = between(kept, extra - tax - taxed);
    line("canceled", "Canceled booking", extra - tax - taxed - held);
    line("canceledtax", heldText, held);
  } else {
    for (const { kind, line: l, net, taxed } of parts.pieces)
      line(kind, pieceText(kind, l), net, taxed);
    line("missing", missingText(o), parts.missing);
    line("kept", "Security deposit kept", parts.kept);
    // Of what was refunded: the part that lowered the sale is not on the invoice again. It is no
    // more than nobody paid: a refund can also have been for missing pieces.
    const unpaid = [
        parts.tax - add(all, (r) => r.tax),
        parts.taxed - add(all, (r) => r.taxed),
      ],
      lost = unpaid.map((n, k) =>
        own + again > gross
          ? Math.min(
              Math.max(0, n),
              add(back, (r) => Math.round((r.split[k] * r.given) / r.cents)),
            )
          : n,
      ),
      more = between(refunded[0] - lost[0], extra),
      taxed = between(refunded[1] - lost[1], extra - more),
      text =
        extra > add(back, (r) => r.cents)
          ? "Paid over the total"
          : "Paid and later refunded";
    tax = parts.tax + more;
    line("refunds", text, taxed, true);
    line("refunds", text, extra - more - taxed);
  }
  const last = rows.at(-1),
    // Canceled before Relay noted when: on the day the last money was typed in.
    day = canceled
      ? o.canceledOn || list[last?.i]?.entered || last?.date || o.start
      : o.start,
    when = sent.invoice?.day === day ? sent.invoice.date : on(day);
  return {
    invoice: {
      // The customer it is for. Once there is money on it, that stays, also when the money
      // was only seen there.
      who:
        sent.invoice &&
        (sent.invoice.paid || Object.keys(sent).some((k) => Number(k) >= -1))
          ? sent.invoice.who
          : o.c,
      total: whole,
      tax,
      day,
      date: when,
      note:
        title(o) + (when === day ? "" : ". Real date " + dayText(day) + "."),
      lines,
    },
    payments: came.map((r) => ({
      i: r.i,
      cents: r.amount,
      day: r.date,
      first: list[r.i]?.entered,
      date: on(r.date),
      note: memo(o, r, list[r.i], on(r.date)),
    })),
    refunds: back.map(({ i, cents, split, row }) => {
      const [tax, taxed, kept] = split,
        to = moved.exec(row.method),
        text = to ? "Moved to booking " + to[2] : "Refund, booking " + o.id;
      return {
        i,
        cents,
        tax,
        split,
        day: row.date,
        first: list[i].entered,
        date: on(row.date),
        note: memo(o, row, list[i], on(row.date)),
        lines: [
          { item: "refunds", text, cents: taxed, taxed: true },
          { item: "refunds", text, cents: cents - tax - taxed - kept },
          {
            item: "canceledtax",
            text: heldText,
            cents: kept,
          },
        ].filter((l) => l.cents),
      };
    }),
    remove,
  };
}
// An answer stays in Relay, and erasing the customer changes nothing here.
const pieceText = (kind, line) => {
  const l = line.answer ? { ...line, name: hiddenAnswer } : line;
  return kind === "rental" || l.qty > 1
    ? latin(lineText({ ...l, name: latin(l.name) || "Item" }))
    : latin(l.name) || (kind === "delivery" ? "Delivery" : "Extra charge");
};
const missingText = (o) =>
  latin(
    "Missing or damaged: " +
      (o.missing || [])
        .filter((l) => l.amount)
        .map((l) => lineText({ ...l, name: latin(l.name) || "Item" }))
        .join(", "),
  );

export const digest = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
// What an invoice says, whatever day it had to go on. The store's own words stay out of its
// lines: on the day an owner changes them every invoice would be sent again.
const says = ({ who, total, tax, day, lines }) =>
  digest([who, total, tax, day, lines]);
export const mark = (invoice) => (invoice.void ? "void" : says(invoice));
// Everything a booking asks of QuickBooks, to see whether it changed.
export const want = (book) =>
  digest([
    mark(book.invoice),
    [...book.payments, ...book.refunds].map((r) => [r.i, r.cents, r.day]),
  ]);

// The day a payment or a refund had when it went over. Until staff could choose one that was the
// day it was typed on, and nobody noted it.
const sentDay = (r, row) => r.day ?? row.first ?? row.day;
// What is still to do so that QuickBooks holds `book`, in order. The invoice goes first:
// payments need it, and it is never lower than what was paid on it. `maybe` is a change that got
// no clear answer: it can be there, also when Relay is back to what it was before.
export function todo(book, sent = {}) {
  if (!book) return [];
  const had = sent.invoice,
    there = had && !had.void,
    steps = [];
  if (book.invoice.void) there && steps.push({ kind: "void" });
  else if (!there) steps.push({ kind: "invoice" });
  else if (had.hash !== mark(book.invoice) || had.maybe)
    steps.push({ kind: "change" });
  for (const [kind, rows] of [
    ["payment", book.payments],
    ["refund", book.refunds],
  ])
    for (const row of rows) {
      const r = sent[row.i];
      if (!r) steps.push({ kind, row });
      // QuickBooks has another amount or day than it was given.
      else if (r.bad || r.cents !== row.cents)
        steps.push({ kind: "look", of: kind, row });
      else if (sentDay(r, row) !== row.day || r.maybe)
        steps.push({ kind: "date", of: kind, row });
    }
  for (const i of book.remove) steps.push({ kind: "remove", i });
  return steps;
}

// ------------------------------------------------------------- What goes over the line
// `company` is what Relay knows of the QuickBooks company: {items: {rental: id, …}, usesTax,
// rate, deposit, currency, numbers}.
// productsFor(our) has their names in a store's own words. One that is there keeps the name it
// was made with: Relay knows it by its id.
export const productsFor = worded((our) => ({
  rental: our.Bookings,
  delivery: "Delivery",
  other: "Extras",
  missing: "Missing or damaged items",
  kept: "Deposits kept",
  canceled: "Canceled bookings",
  refunds: "Refunds",
  tax: "Sales tax",
  canceledtax: "Sales tax on canceled bookings",
}));
export const products = productsFor(words());
const taxText = "Sales tax",
  heldText = "Sales tax in money kept";
const dollars = (cents) => cents / 100,
  ref = (value) => ({ value: String(value) });
export const centsOf = (v) => Math.round(Number(v) * 100);
// Tax goes over as an amount. Without a taxed line, or with sales tax switched off in
// QuickBooks, it would be dropped there, so then it is a line of its own.
const ownLine = (v, usesTax) =>
  v.tax > 0 && !(usesTax && v.lines.some((l) => l.taxed));
const linesOf = (v, usesTax) => [
  ...v.lines,
  ...(ownLine(v, usesTax)
    ? [{ item: "tax", text: taxText, cents: v.tax }]
    : []),
];
export const itemsIn = (v, usesTax) => [
  ...new Set(linesOf(v, usesTax).map((l) => l.item)),
];
const sale = (v, { items, usesTax, rate, currency }) => ({
  // Never a unit price: QuickBooks would work the amount out again from it.
  Line: linesOf(v, usesTax).map((l) => ({
    DetailType: "SalesItemLineDetail",
    Amount: dollars(l.cents),
    Description: l.text,
    SalesItemLineDetail: {
      ItemRef: ref(items[l.item]),
      TaxCodeRef: ref(usesTax && l.taxed ? "TAX" : "NON"),
    },
  })),
  ...(usesTax && v.lines.some((l) => l.taxed)
    ? {
        TxnTaxDetail: {
          TotalTax: dollars(v.tax),
          TxnTaxCodeRef: ref(rate),
        },
      }
    : {}),
  ...(currency ? { CurrencyRef: ref(currency) } : {}),
});
export const invoiceBody = (v, customer, company, id) => ({
  CustomerRef: ref(customer),
  TxnDate: v.date,
  DueDate: v.date,
  PrivateNote: v.note,
  ...(company.numbers ? { DocNumber: "R" + id } : {}),
  ...sale(v, company),
  // Otherwise QuickBooks may ask the customer to pay a second time.
  AllowOnlineCreditCardPayment: false,
  AllowOnlineACHPayment: false,
  EmailStatus: "NotSet",
});
export const paymentBody = (v, customer, { deposit, currency }, invoice) => ({
  CustomerRef: ref(customer),
  TxnDate: v.date,
  TotalAmt: dollars(v.cents),
  PrivateNote: v.note,
  DepositToAccountRef: ref(deposit),
  ...(currency ? { CurrencyRef: ref(currency) } : {}),
  Line: [
    {
      Amount: dollars(v.cents),
      LinkedTxn: [{ TxnId: String(invoice), TxnType: "Invoice" }],
    },
  ],
});
export const refundBody = (v, customer, company) => ({
  CustomerRef: ref(customer),
  TxnDate: v.date,
  PrivateNote: v.note,
  DepositToAccountRef: ref(company.deposit),
  ...sale(v, company),
});

// What an entry that was found there says: its tax and its lines.
const soldOn = (v) =>
  v.Line.filter((l) => l.DetailType === "SalesItemLineDetail");
export const readOff = (v) =>
  JSON.stringify([
    centsOf(v.TxnTaxDetail?.TotalTax || 0),
    soldOn(v).map((l) => [
      centsOf(l.Amount),
      l.SalesItemLineDetail?.TaxCodeRef?.value,
    ]),
  ]);
// What a refund receipt that was found there took back, see share(). The booking's tax may
// have changed since it was sent. Without sales tax there no line is marked as taxed, but what
// is taxed comes first (refunds in bookOf).
export function tookBack(v, [, taxed], usesTax) {
  const of = (test) => add(soldOn(v).filter(test), (l) => centsOf(l.Amount)),
    tax =
      centsOf(v.TxnTaxDetail?.TotalTax || 0) +
      of((l) => l.Description === taxText),
    [first, rest] = soldOn(v)
      .filter((l) => ![taxText, heldText].includes(l.Description))
      .map((l) => centsOf(l.Amount));
  return [
    tax,
    usesTax
      ? of((l) => l.SalesItemLineDetail?.TaxCodeRef?.value === "TAX")
      : tax || rest
        ? first || 0
        : between(taxed, first || 0),
    of((l) => l.Description === heldText),
  ];
}

// The names to try for a customer, as no two there may have the same one, suppliers and
// employees included.
// An address that QuickBooks does not take would stop the booking, and without the letters it
// does not take it would be another one: left out.
export const emailOf = (p) => {
  const email = String(p.email || "").trim();
  return validEmail(email) &&
    email.length <= 100 &&
    latin(email) === email &&
    !/^\.|\.\.|\.@|@\.|\.$/.test(email)
    ? email
    : "";
};
export function customerNames(p) {
  const name = nameText(p.name, 100),
    email = nameText(emailOf(p), 100),
    last = (name || "Relay customer") + " (Relay " + p.id + ")";
  return name
    ? [name, ...(email ? [name + " (" + email + ")"] : []), last]
    : ["Relay customer " + p.id, last];
}
// `bare` is without the email and the phone, for when QuickBooks refuses one of them.
export const customerBody = (p, name, { currency }, bare) => ({
  DisplayName: name,
  ...(emailOf(p) && !bare ? { PrimaryEmailAddr: { Address: emailOf(p) } } : {}),
  ...(latin(p.phone) && !bare
    ? { PrimaryPhone: { FreeFormNumber: latin(p.phone, 30) } }
    : {}),
  ...(currency ? { CurrencyRef: ref(currency) } : {}),
});
// A value in one of their queries.
export const quoted = (v) => "'" + String(v).replace(/[\\']/g, "\\$&") + "'";
