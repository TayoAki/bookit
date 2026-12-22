// A small page writer over pdf-lib: styled text that wraps, page breaks, tables and page
// numbers. Used for rental agreements, quotes and the store's own contracts.
//
// The same calls give the same bytes every time (fixed dates and font names), so a
// retried send matches SignuDoc's idempotency fingerprint and gets the first envelope.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { need } from "./db.mjs";

export const W = 612, // US Letter, in points
  H = 792,
  M = 54;
const PAGES = 60; // more than this is a mistake, and would tie up the server
const FOOT = 20; // kept free above the bottom margin for the page number
export const ink = rgb(0.1, 0.12, 0.16),
  quiet = rgb(0.38, 0.42, 0.48),
  line = rgb(0.72, 0.75, 0.8),
  shade = rgb(0.945, 0.953, 0.965);

// Stand-ins for characters the font may lack that have no decomposition.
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
  "☐": "[ ]",
  "□": "[ ]",
  "☑": "[x]",
  "☒": "[x]",
  "✓": "[x]",
  "✔": "[x]",
  "\u2010": "-",
  "\u2011": "-",
  "\t": "    ",
  "\u202f": "\u00a0",
};
const files = {
  regular: "public/urbanist.ttf",
  bold: "server/fonts/urbanist-bold.ttf",
  italic: "server/fonts/urbanist-italic.ttf",
  boldItalic: "server/fonts/urbanist-bold-italic.ttf",
};
const loaded = {};
const load = (name) =>
  (loaded[name] ??= readFile(path.join(process.cwd(), files[name])).catch(
    (e) => {
      delete loaded[name]; // read it again next time
      throw e;
    },
  ));

export async function pdfWriter({ title, created, foot = title }) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const fixed = new Date((created || "2000-01-01") + "T00:00:00Z");
  doc.setTitle(title);
  doc.setCreator("Relay");
  doc.setProducer("Relay");
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.registerFontkit(fontkit);
  const fonts = {};
  for (const name of Object.keys(files))
    fonts[name] = await doc.embedFont(await load(name), {
      subset: true,
      customName: "Urbanist-" + name,
    });
  const glyphs = fonts.regular.embedder.font; // every style covers the same characters
  const has = (s) =>
    [...s].every((c) => glyphs.hasGlyphForCodePoint(c.codePointAt(0)));
  const unprintable = new Set();
  // Text the font can draw: accents it lacks are dropped, other missing letters become
  // "?" and are reported (SignuDoc's own pages and certificate show every script).
  const clean = (v) =>
    [...String(v ?? "").replace(/[\u200b-\u200d\ufeff\u00ad\r]/g, "")]
      .map((ch) => {
        if (ch === "\n" || (ch !== "\t" && has(ch))) return ch;
        const base =
          plain[ch] ?? ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (base && has(base)) return base;
        if (/[\s\p{Z}]/u.test(ch)) return " ";
        if (/[\p{Cc}\p{Cf}]/u.test(ch)) return "";
        unprintable.add(ch);
        return "?";
      })
      .join("");
  const width = (t, size, font = fonts.regular) =>
    font.widthOfTextAtSize(t, size);

  // Lays runs of { text, bold, italic, underline, strike } into lines no wider than
  // `max`. Breaks at spaces; a word that is too long is cut. Returns lines of segments
  // { text, font, x, w, underline, strike }.
  const layout = (runs, size, max) => {
    max = Math.max(max, size);
    const out = [];
    let row = [],
      x = 0,
      gap = []; // spaces waiting for the next word
    const span = (part) => width(part.text, size, part.font);
    const push = () => {
      const segments = [];
      let at = 0;
      for (const part of row) {
        const last = segments.at(-1);
        if (
          last &&
          last.font === part.font &&
          last.underline === part.underline &&
          last.strike === part.strike
        ) {
          last.text += part.text;
          last.w += part.w;
        } else segments.push({ ...part, x: at });
        at += part.w;
      }
      out.push({ segments, width: at });
      row = [];
      x = 0;
      gap = [];
    };
    const add = (part) => {
      row.push(part);
      x += part.w;
    };
    let word = []; // pieces of one word, which may change style inside
    const settle = () => {
      if (!word.length) return;
      const w = word.reduce((n, p) => n + p.w, 0),
        before = gap.reduce((n, p) => n + p.w, 0);
      if (x + before + w <= max) {
        gap.forEach(add);
        gap = [];
        word.forEach(add);
      } else {
        if (row.length) push();
        gap = [];
        if (w <= max) word.forEach(add);
        else
          for (const part of word) {
            let text = "",
              used = 0;
            const flush = () => {
              if (text) add({ ...part, text, w: used });
              text = "";
              used = 0;
            };
            for (const ch of part.text) {
              const cw = width(ch, size, part.font);
              if (x + used + cw > max && (row.length || text)) {
                flush();
                push();
              }
              text += ch;
              used += cw;
            }
            flush();
          }
      }
      word = [];
    };
    for (const run of runs) {
      const style = {
        font: fonts[
          run.bold
            ? run.italic
              ? "boldItalic"
              : "bold"
            : run.italic
              ? "italic"
              : "regular"
        ],
        underline: !!run.underline,
        strike: !!run.strike,
      };
      for (const text of clean(run.text).split(/(\n| +)/)) {
        if (!text) continue;
        const part = { ...style, text };
        part.w = text === "\n" ? 0 : span(part);
        if (text === "\n") {
          settle();
          push();
        } else if (text[0] === " ") {
          settle();
          gap.push(part);
        } else word.push(part);
      }
    }
    settle();
    push();
    return out;
  };

  const pen = {
    page: doc.addPage([W, H]),
    y: H - M,
    layout,
    width,
    clean,
    fonts,
    unprintable,
    top: H - M,
    bottom: M + FOOT,
    newPage() {
      need(
        doc.getPageCount() < PAGES,
        "This document is over " + PAGES + " pages. Shorten the contract.",
        400,
      );
      pen.page = doc.addPage([W, H]);
      pen.y = pen.top;
    },
    // Starts a new page unless `h` more points fit on this one.
    room(h) {
      if (pen.y - h < pen.bottom) pen.newPage();
    },
    // One laid-out line whose top is at `top`, starting `left` points from the edge.
    drawLine({ segments }, left, top, size, color = ink) {
      for (const s of segments) {
        if (!s.text) continue;
        const x = left + s.x,
          y = top - size;
        pen.page.drawText(s.text, { x, y, size, font: s.font, color });
        for (const [on, at] of [
          [s.underline, y - size * 0.13],
          [s.strike, y + size * 0.27],
        ])
          if (on)
            pen.page.drawLine({
              start: { x, y: at },
              end: { x: x + s.w, y: at },
              thickness: size / 16,
              color,
            });
      }
    },
    write(text, size = 10, color = ink, gap = 4) {
      for (const l of layout([{ text }], size, W - 2 * M)) {
        pen.room(size + gap);
        pen.drawLine(l, M, pen.y, size, color);
        pen.y -= size + gap;
      }
    },
    // A label on the left (wrapped) and an amount on the right.
    row(label, value, size = 10) {
      const amount = layout([{ text: value }], size, W)[0],
        wrapped = layout(
          [{ text: String(label ?? "").replace(/\s+/g, " ") }],
          size,
          W - 2 * M - amount.width - 16,
        );
      pen.room((size + 4) * wrapped.length);
      pen.drawLine(amount, W - M - amount.width, pen.y, size);
      for (const l of wrapped) {
        pen.drawLine(l, M, pen.y, size);
        pen.y -= size + 4;
      }
    },
    pageCount: () => doc.getPageCount(),
    // Numbers every page and returns the file.
    async finish() {
      const pages = doc.getPages();
      pages.forEach((page, i) => {
        pen.page = page;
        const [l] = layout(
          [{ text: `${foot} · page ${i + 1} of ${pages.length}` }],
          8,
          W - 2 * M,
        );
        pen.drawLine(l, M, M + 6, 8, quiet);
      });
      return doc.save();
    },
  };
  return pen;
}
