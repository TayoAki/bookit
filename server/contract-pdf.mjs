// Prints a store's contract (app/contract.js) with a page writer (pdf-writer.mjs): the
// same headings, lists, tables and alignment the editor shows, with its fields filled in
// from the booking.
//
// A block becomes a list of items: { h, draw(x, top) } for a line of text, { h } for
// space, plus `keep` on a heading's lines, which stay with what follows. Tables lay their
// cells out the same way and break between rows, or inside a row taller than a page.
import { fieldsFor, fieldValue, tableGrid } from "../app/contract.js";
import { words } from "../app/words.js";
import { W, M, line, shade } from "./pdf-writer.mjs";

const TEXT = 10,
  CELL = 9.5,
  PAD = 5,
  LEAD = 1.4,
  BLANK = "____________";
const headings = {
  1: { size: 16, before: 12, after: 6 },
  2: { size: 13, before: 10, after: 5 },
  3: { size: 11, before: 8, after: 4 },
};
const letters = (n) => {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(97 + ((n - 1) % 26)) + s;
  return s || "0";
};
const roman = (n) => {
  if (n < 1 || n > 3999) return String(n);
  let s = "";
  for (const [v, r] of [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ])
    for (; n >= v; n -= v) s += r;
  return s;
};
// Numbered lists count 1, a, i by depth unless the list says otherwise, as in the editor.
const number = (n, type) =>
  ({
    1: String(n),
    a: letters(n),
    A: letters(n).toUpperCase(),
    i: roman(n),
    I: roman(n).toUpperCase(),
  })[type] + ".";

export function printContract(pen, body, booking, missing = new Set()) {
  const fields = fieldsFor(words(booking.store));
  const runs = (node, bold) =>
    (node.content || []).map((n) => {
      const on = (m) => n.marks?.some((v) => v.type === m);
      const style = {
        bold: bold || on("bold"),
        italic: on("italic"),
        underline: on("underline"),
        strike: on("strike"),
      };
      if (n.type === "hardBreak") return { text: "\n" };
      if (n.type === "field") {
        const value = fieldValue(n.attrs.name, booking)
          .replace(/\s+/g, " ")
          .trim();
        if (!value) missing.add(fields[n.attrs.name]);
        return { ...style, text: value || BLANK };
      }
      return { ...style, text: n.text.replaceAll("\n", " ") };
    });
  const paragraph = (node, width, size, { bold, keep, lead = LEAD } = {}) =>
    pen.layout(runs(node, bold), size, width).map((l) => ({
      h: size * lead,
      keep,
      draw(x, top) {
        const free = Math.max(0, width - l.width),
          shift = { center: free / 2, right: free }[node.attrs?.textAlign] || 0;
        pen.drawLine(l, x + shift, top, size);
      },
    }));
  const items = (nodes, width, size, depth, bold) =>
    (nodes || []).flatMap((node) => {
      if (node.type === "paragraph")
        return [...paragraph(node, width, size, { bold }), { h: 5 }];
      if (node.type === "heading") {
        const s = headings[node.attrs?.level] || headings[3];
        return [
          { h: s.before, keep: true },
          ...paragraph(node, width, s.size, {
            bold: true,
            keep: true,
            lead: 1.25,
          }),
          { h: s.after, keep: true },
        ];
      }
      if (node.type === "horizontalRule")
        return [
          {
            h: 13,
            draw: (x, top) => rule(x, top - 6, x + width, top - 6),
          },
        ];
      if (node.type === "bulletList" || node.type === "orderedList")
        return list(node, width, size, depth, bold);
      return [];
    });
  const rule = (x1, y1, x2, y2) =>
    pen.page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: 0.6,
      color: line,
    });
  const list = (node, width, size, depth, bold) => {
    const { start = 1, type } = node.attrs || {},
      ordered = node.type === "orderedList",
      style = type || ["1", "a", "i"][depth % 3];
    const labels = (node.content || []).map(
      (_, i) =>
        pen.layout(
          [{ text: ordered ? number(start + i, style) : "•", bold }],
          size,
          width,
        )[0],
    );
    const indent = Math.max(18, ...labels.map((l) => l.width + 8));
    return (node.content || []).flatMap((item, i) => {
      const inner = items(
        item.content,
        Math.max(width - indent, size * 2),
        size,
        depth + 1,
        bold,
      ).map((it) => ({
        ...it,
        draw: it.draw && ((x, top) => it.draw(x + indent, top)),
      }));
      const first = inner.findIndex((it) => it.draw);
      const label = (x, top) =>
        pen.drawLine(labels[i], x + indent - 6 - labels[i].width, top, size);
      if (first < 0) return [{ h: size * LEAD, draw: label }];
      const { draw } = inner[first];
      inner[first].draw = (x, top) => {
        label(x, top);
        draw(x, top);
      };
      return inner;
    });
  };

  const table = (node) => {
    const { placed, columns } = tableGrid(node.content || []),
      total = W - 2 * M;
    // Widths dragged in the editor are pixels of a page drawn at 96 dpi, so they print
    // at 3/4 point each; the other columns share what is left, as on screen.
    const set = Array(columns).fill(0);
    for (const row of placed)
      for (const { col, span, cell, starts } of row)
        if (starts)
          for (let i = 0; i < span; i++)
            set[col + i] ||= (cell.attrs?.colwidth?.[i] || 0) * 0.75;
    const free = total - set.reduce((a, b) => a + b, 0),
      open = set.filter((v) => !v).length,
      least = Math.min(30, total / columns);
    // Nothing narrower than `least`; if that is too wide, wider columns give it up.
    const wide = set.map((v) => Math.max(least, v || free / open)),
      over = Math.max(0, wide.reduce((a, b) => a + b, 0) - total),
      spare = wide.reduce((a, b) => a + (b - least), 0) || 1,
      widths = wide.map((v) => v - (over * (v - least)) / spare),
      left = widths.map(
        (_, i) => M + widths.slice(0, i).reduce((a, b) => a + b, 0),
      );
    const rows = placed.map((cells) =>
      cells.map((c) => {
        const x = left[c.col],
          w = widths.slice(c.col, c.col + c.span).reduce((a, b) => a + b, 0),
          head = c.cell.type === "tableHeader";
        const content = c.starts
          ? items(c.cell.content, w - 2 * PAD, CELL, 0, head)
          : [];
        while (content.length && !content.at(-1).draw) content.pop();
        while (content.length && !content[0].draw) content.shift();
        return { ...c, x, w, head, content };
      }),
    );
    const tall = (list) => list.reduce((n, it) => n + it.h, 0);
    const least1 = CELL * LEAD + 2 * PAD;
    const height = (row) =>
      Math.max(least1, ...row.map((c) => tall(c.content) + 2 * PAD));
    // Draws a row (or, with `parts`, the piece of it that fits) at the pen.
    const draw = (row, h, parts, first = true, last = true) => {
      const top = pen.y,
        low = top - h;
      row.forEach((c, i) => {
        if (c.head)
          pen.page.drawRectangle({
            x: c.x,
            y: low,
            width: c.w,
            height: h,
            color: shade,
          });
        let y = top - PAD;
        for (const it of parts?.[i] || c.content) {
          it.draw?.(c.x + PAD, y);
          y -= it.h;
        }
      });
      for (const c of row) {
        rule(c.x, top, c.x, low);
        rule(c.x + c.w, top, c.x + c.w, low);
        if ((c.starts && first) || top === pen.top)
          rule(c.x, top, c.x + c.w, top);
        if (c.ends && last) rule(c.x, low, c.x + c.w, low);
      }
      pen.y = low;
    };
    const head =
      rows.length > 1 && rows[0].every((c) => c.head && c.ends)
        ? rows[0]
        : null;
    const headHeight = head && height(head) < 200 ? height(head) : 0;
    const turn = (row) => {
      // Close merged cells at the foot of the page, then repeat the heading row.
      for (const c of row) if (!c.starts) rule(c.x, pen.y, c.x + c.w, pen.y);
      pen.newPage();
      if (headHeight && row !== head) draw(head, headHeight);
    };
    const full = pen.top - pen.bottom - headHeight;
    rows.forEach((row, r) => {
      const h = height(row),
        next = r === 0 && head && rows[1] ? Math.min(height(rows[1]), 60) : 0;
      if (h <= full) {
        if (pen.y - h - next < pen.bottom) turn(row);
        return draw(row, h);
      }
      // Taller than a page: print as many lines of each cell as fit, page after page.
      const rest = row.map((c) => [...c.content]);
      for (
        let first = true;
        first || rest.some((v) => v.length);
        first = false
      ) {
        if (pen.y - pen.bottom < 60) turn(row);
        const space = pen.y - pen.bottom - 2 * PAD;
        const parts = rest.map((v) => {
          let used = 0,
            n = 0;
          while (n < v.length && used + v[n].h <= space) used += v[n++].h;
          return v.splice(0, n);
        });
        const last = !rest.some((v) => v.length);
        draw(
          row,
          Math.max(least1, ...parts.map((v) => tall(v) + 2 * PAD)),
          parts,
          first,
          last,
        );
        if (!last) {
          for (const c of row) rule(c.x, pen.y, c.x + c.w, pen.y);
          turn(row);
        }
      }
    });
    pen.y -= 8;
  };

  const flow = (list) => {
    list.forEach((it, i) => {
      if (!it.draw) {
        // Space at the top of a page is dropped.
        if (pen.y < pen.top) pen.y -= it.h;
        return;
      }
      // A heading moves to the next page with the line after it.
      let need = it.h;
      for (let j = i; list[j]?.keep && list[j + 1]; j++) need += list[j + 1].h;
      if (need > pen.top - pen.bottom) need = it.h;
      pen.room(need);
      it.draw(M, pen.y);
      pen.y -= it.h;
    });
  };
  // Tables and page breaks end a stretch of text; everything else flows together.
  let text = [];
  const settle = (before) => {
    // A heading right before a table keeps some of the table with it.
    if (before && text.at(-1)?.keep) text.push({ h: 45 });
    const spacer = before && text.at(-1)?.h === 45;
    flow(text);
    if (spacer) pen.y += 45;
    text = [];
  };
  for (const node of body.content || []) {
    if (node.type === "table") {
      settle(true);
      table(node);
    } else if (node.type === "pageBreak") {
      settle();
      if (pen.y < pen.top) pen.newPage();
    } else text.push(...items([node], W - 2 * M, TEXT, 0));
  }
  settle();
}
