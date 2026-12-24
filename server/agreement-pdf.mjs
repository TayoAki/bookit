// The rental agreement or quote PDF Relay sends to SignuDoc for signing: the booking as it
// stands, the store's contracts for that kind of document (or its plain terms when it has
// none), and a signature box whose position is returned so the envelope's signature field
// lands on it. The same order and contracts give the same bytes every time (pdf-writer.mjs).
import {
  addedRows,
  adjustment,
  adjustText,
  fullDay,
  lineText,
  lineTotal,
  spanText,
  tax,
  total,
} from "../app/lib.js";
import { place } from "../app/areas.js";
import { contractsFor } from "../app/contract.js";
import { words } from "../app/words.js";
import { pdfWriter, W, H, M, ink, quiet } from "./pdf-writer.mjs";
import { printContract } from "./contract-pdf.mjs";

// What the file is called, such as "rental-agreement-12.pdf". A download's name goes in a
// header, which takes plain letters only: a store's word loses its accents there, and one
// with other letters is left out.
export function fileName(w, kind, id, more = "") {
  const word = words(w.data.settings)
      .booking.normalize("NFD")
      .replace(/[\p{M}'’]/gu, "")
      .toLowerCase(),
    slug = /^[a-z -]+$/.test(word) ? word.replace(/[ -]+/g, "-") + "-" : "";
  return (
    (kind === "quote" ? "quote" : slug + "agreement") + `-${id}${more}.pdf`
  );
}
// With `quote` ({ days }), the document is a quote: signing it accepts the booking. It
// names no dates of its own, so a retried send builds the same bytes on any day. A copy
// for signing on paper has no sending date to go by, so it names one (`quote.from`).
// `contracts` replaces the store's own, to preview one that is still being written.
export async function agreementPdf(
  w,
  o,
  quote,
  contracts = contractsFor(w, quote ? "quote" : "agreement"),
) {
  const s = w.data.settings,
    our = words(s),
    kind = quote ? "Quote" : `${our.Booking} agreement`,
    currency = s.currency || "USD",
    customer = w.data.people.find((p) => p.id === o.c) || {};
  const money = (v) => currency + " " + (Number(v || 0) / 100).toFixed(2);
  const pen = await pdfWriter({
    title: kind + " · booking #" + o.id,
    created: o.created,
  });
  const { write, row } = pen;

  write(kind, 20, ink, 8);
  write([s.name, s.email].filter(Boolean).join(" · "), 10, quiet, 14);
  write("Booking #" + o.id, 12, ink, 4);
  write(
    `${our.Person}: ` +
      [customer.name, customer.email].filter(Boolean).join(" · "),
  );
  write(
    "Dates: " + spanText({ ...o, timed: !!o.fromTime }),
    10,
    ink,
    place(o) ? 4 : 12,
  );
  if (place(o)) write("Delivered to: " + place(o), 10, ink, 12);
  for (const l of o.lines) row(lineText(l), money(lineTotal(l, o)));
  for (const l of o.extras || [])
    if (!l.section)
      row(l.qty + " × " + (l.name ?? ""), money(l.qty * l.amount));
  if (o.fee) row(o.feeName || "Fee", money(o.fee));
  if (o.discount) row("Discount", "−" + money(o.discount));
  if (adjustment(o)) row(adjustText, money(adjustment(o)));
  row("Tax", money(tax(o)));
  for (const r of addedRows(o)) row(r.text, money(r.amount));
  row("Total", money(total(o)), 12);
  if (o.deposit) row("Refundable security deposit", money(o.deposit));
  pen.y -= 10;
  for (const f of o.fields || [])
    if (f.show?.includes(quote ? "Quote" : "Contract"))
      write((f.label ?? "") + ": " + (f.value ?? ""));
  const missing = new Set();
  if (contracts.length)
    for (const { body } of contracts) {
      if (pen.y < pen.top) pen.y -= 14;
      printContract(
        pen,
        body,
        {
          store: s,
          customer,
          order: o,
          money,
          total: total(o),
          tax: tax(o),
        },
        missing,
      );
    }
  else if (s.terms) {
    pen.y -= 6;
    write("Terms", 12, ink, 6);
    write(s.terms, 9.5, ink, 3);
  }

  // Signature block, kept together on one page.
  pen.room(130);
  pen.y -= 16;
  write(
    quote
      ? "This quote is valid for " +
          quote.days +
          " days from " +
          (quote.from ? fullDay(quote.from) : "the date it was sent") +
          `. By signing, the ${our.person} accepts it and books the ${our.booking} on the terms above.`
      : `By signing, the ${our.person} agrees to the booking and terms above.`,
    10,
    quiet,
    4,
  );
  pen.y -= 6;
  const box = { x: M, top: pen.y - 6, width: 240, height: 54 };
  pen.page.drawRectangle({
    x: box.x,
    y: box.top - box.height,
    width: box.width,
    height: box.height,
    borderColor: quiet,
    borderWidth: 0.6,
  });
  const under = (text, size, top, color) =>
    pen.drawLine(
      pen.layout([{ text }], size, W - 2 * M)[0],
      box.x,
      box.top - box.height - top,
      size,
      color,
    );
  under(`${our.Person} signature`, 9, 5, quiet);
  under(customer.name || "", 10, 17, ink);
  const page = pen.pageCount();
  return {
    pdf: await pen.finish(),
    // Where SignuDoc places the signature field: fractions of the page from its top left.
    signature: {
      page,
      x: box.x / W,
      y: (H - box.top) / H,
      width: box.width / W,
      height: box.height / H,
    },
    // For the owner's preview: fields this booking leaves blank, and characters the
    // document's font does not have (printed as "?").
    missing: [...missing],
    unprintable: [...pen.unprintable],
  };
}
