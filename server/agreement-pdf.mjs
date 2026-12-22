// The rental agreement PDF Relay sends to SignuDoc for signing: the booking as it
// stands, the store's terms, and a signature box whose position is returned so the
// envelope's signature field lands on it.
//
// The same order gives the same bytes every time (fixed dates and font name), so a
// retried send matches SignuDoc's idempotency fingerprint and gets the first envelope.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { lineTotal, tax, total } from "../app/lib.js";

const W = 612, // US Letter, in points
  H = 792,
  M = 54;
const ink = rgb(0.1, 0.12, 0.16),
  quiet = rgb(0.38, 0.42, 0.48);
// Letters without a decomposition that the font may lack.
const plain = {
  Ł: "L",
  ł: "l",
  Ø: "O",
  ø: "o",
  Đ: "D",
  đ: "d",
  ß: "ss",
  Æ: "AE",
  æ: "ae",
  Œ: "OE",
  œ: "oe",
  "№": "No.",
};

// With `quote` ({ days }), the document is a quote: signing it accepts the booking. It
// names no dates of its own, so a retried send builds the same bytes on any day.
export async function agreementPdf(w, o, quote) {
  const kind = quote ? "Quote" : "Rental agreement";
  const s = w.data.settings,
    currency = s.currency || "USD",
    customer = w.data.people.find((p) => p.id === o.c) || {};
  const money = (v) => currency + " " + (Number(v || 0) / 100).toFixed(2);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const fixed = new Date((o.created || "2000-01-01") + "T00:00:00Z");
  doc.setTitle(kind + " · booking #" + o.id);
  doc.setCreator("Relay");
  doc.setProducer("Relay");
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(
    await readFile(path.join(process.cwd(), "public", "urbanist.ttf")),
    { subset: true, customName: "Urbanist" },
  );
  const glyphs = font.embedder.font;
  // Text the font can draw: accents it lacks are dropped, other missing letters
  // become "?" (SignuDoc's own pages and certificate show every script correctly).
  const clean = (v) =>
    [...String(v ?? "")]
      .map((ch) => {
        if (ch === "\n" || glyphs.hasGlyphForCodePoint(ch.codePointAt(0)))
          return ch;
        const base =
          plain[ch] ?? ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return [...base].every((c) =>
          glyphs.hasGlyphForCodePoint(c.codePointAt(0)),
        ) && base
          ? base
          : "?";
      })
      .join("");
  const width = (t, size) => font.widthOfTextAtSize(t, size);
  // Splits text into lines no wider than `max`, breaking words that are too long.
  const lines = (text, size, max) => {
    const out = [];
    for (const para of clean(text).split("\n")) {
      let line = "";
      for (let word of para.split(/\s+/).filter(Boolean)) {
        while (width(word, size) > max) {
          let cut = word.length - 1;
          while (cut > 1 && width(word.slice(0, cut), size) > max) cut--;
          if (line) out.push(line);
          out.push(word.slice(0, cut));
          line = "";
          word = word.slice(cut);
        }
        const next = line ? line + " " + word : word;
        if (width(next, size) > max && line) {
          out.push(line);
          line = word;
        } else line = next;
      }
      out.push(line);
    }
    return out;
  };
  let page = doc.addPage([W, H]),
    y = H - M;
  const room = (h) => {
    if (y - h < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };
  const write = (text, size = 10, color = ink, gap = 4) => {
    for (const line of lines(text, size, W - 2 * M)) {
      room(size + gap);
      if (line) page.drawText(line, { x: M, y: y - size, size, font, color });
      y -= size + gap;
    }
  };
  // A label on the left (wrapped) and an amount on the right.
  const row = (label, value, size = 10) => {
    const v = clean(value),
      wrapped = lines(
        String(label ?? "").replace(/\s+/g, " "),
        size,
        W - 2 * M - width(v, size) - 16,
      );
    room((size + 4) * wrapped.length);
    page.drawText(v, {
      x: W - M - width(v, size),
      y: y - size,
      size,
      font,
      color: ink,
    });
    for (const line of wrapped) {
      page.drawText(line, { x: M, y: y - size, size, font, color: ink });
      y -= size + 4;
    }
  };

  write(kind, 20, ink, 8);
  write([s.name, s.email].filter(Boolean).join(" · "), 10, quiet, 14);
  write("Booking #" + o.id, 12, ink, 4);
  write(
    "Customer: " + [customer.name, customer.email].filter(Boolean).join(" · "),
  );
  write(
    "Rental period: " +
      [o.start, o.fromTime].filter(Boolean).join(" ") +
      " to " +
      [o.end, o.toTime].filter(Boolean).join(" "),
    10,
    ink,
    12,
  );
  for (const l of o.lines)
    row(l.qty + " × " + (l.name ?? ""), money(lineTotal(l, o)));
  for (const l of o.extras || [])
    if (!l.section)
      row(l.qty + " × " + (l.name ?? ""), money(l.qty * l.amount));
  if (o.fee) row(o.feeName || "Fee", money(o.fee));
  if (o.discount) row("Discount", "−" + money(o.discount));
  row("Tax", money(tax(o)));
  row("Total", money(total(o)), 12);
  if (o.deposit) row("Refundable security deposit", money(o.deposit));
  y -= 10;
  for (const f of o.fields || [])
    if (f.show?.includes(quote ? "Quote" : "Contract"))
      write((f.label ?? "") + ": " + (f.value ?? ""));
  if (s.terms) {
    y -= 6;
    write("Terms", 12, ink, 6);
    write(s.terms, 9.5, ink, 3);
  }

  // Signature block, kept together on one page.
  room(130);
  y -= 16;
  write(
    quote
      ? "This quote is valid for " +
          quote.days +
          " days from the date it was sent. By signing, the customer accepts it and books the rental on the terms above."
      : "By signing, the customer agrees to the booking and terms above.",
    10,
    quiet,
    10,
  );
  const box = { x: M, top: y - 6, width: 240, height: 54 };
  page.drawRectangle({
    x: box.x,
    y: box.top - box.height,
    width: box.width,
    height: box.height,
    borderColor: quiet,
    borderWidth: 0.6,
  });
  page.drawText("Customer signature", {
    x: box.x,
    y: box.top - box.height - 14,
    size: 9,
    font,
    color: quiet,
  });
  page.drawText(lines(customer.name, 10, W - 2 * M)[0] || "", {
    x: box.x,
    y: box.top - box.height - 27,
    size: 10,
    font,
    color: ink,
  });
  return {
    pdf: await doc.save(),
    // Where SignuDoc places the signature field: fractions of the page from its top left.
    signature: {
      page: doc.getPageCount(),
      x: box.x / W,
      y: (H - box.top) / H,
      width: box.width / W,
      height: box.height / H,
    },
  };
}
