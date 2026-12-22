// What a store's contract may contain, shared by the editor (ContractEditor.jsx), the
// server that saves it and the PDF that prints it. A contract is the editor's document
// (Tiptap JSON); anything not listed here is refused on save, so everything saved prints.
import { place } from "./areas.js";
import { lineText } from "./lib.js";

// Blanks Relay fills in from the booking.
export const contractFields = {
  store_name: "Store name",
  store_email: "Store email",
  booking_number: "Booking number",
  customer_name: "Customer name",
  customer_email: "Customer email",
  customer_phone: "Customer phone",
  customer_address: "Customer address",
  delivery_address: "Delivery address",
  pickup: "Pickup",
  return: "Return",
  items: "Items",
  total: "Total",
  tax: "Tax",
  deposit: "Security deposit",
};
const longDate = (day, time) =>
  day
    ? new Date(day + "T00:00:00Z").toLocaleDateString("en-US", {
        dateStyle: "long",
        timeZone: "UTC",
      }) + (time ? " at " + time : "")
    : "";
// The field's text for this booking; empty when the booking does not have it.
export function fieldValue(
  name,
  { store, customer, order, money, total, tax },
) {
  return String(
    {
      store_name: store.name,
      store_email: store.email,
      booking_number: order.id,
      customer_name: customer.name,
      customer_email: customer.email,
      customer_phone: order.phone || customer.phone,
      // The country is always set, so on its own it is not an address.
      customer_address:
        customer.address &&
        [customer.address, customer.country].filter(Boolean).join(", "),
      delivery_address: place(order),
      pickup: longDate(order.start, order.fromTime),
      return: longDate(order.end, order.toTime),
      items: (order.lines || []).map(lineText).join(", "),
      total: money(total),
      tax: money(tax),
      deposit: money(order.deposit),
    }[name] ?? "",
  );
}

// Each document a contract can print in.
export const contractUses = {
  agreement: "Rental agreements",
  quote: "Quotes",
};
export const CONTRACT_LIMITS = {
  contracts: 20,
  name: 80,
  characters: 100000,
  nodes: 10000,
  columns: 12,
  rows: 300,
  depth: 14,
};

const marks = ["bold", "italic", "underline", "strike"];
const blocks = [
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "horizontalRule",
];
// Which nodes each node may hold. A table inside a table or a list, or a page break
// anywhere but between paragraphs, has no sensible printed form.
const holds = {
  doc: [...blocks, "table", "pageBreak"],
  paragraph: ["text", "hardBreak", "field"],
  heading: ["text", "hardBreak", "field"],
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: blocks,
  table: ["tableRow"],
  tableRow: ["tableCell", "tableHeader"],
  tableCell: blocks,
  tableHeader: blocks,
};
const whole = (v, min, max, otherwise) =>
  Number.isInteger(v) && v >= min && v <= max ? v : otherwise;
const attributes = {
  paragraph: (a) => align(a),
  heading: (a) => ({ level: whole(a.level, 1, 3, 3), ...align(a) }),
  orderedList: (a) => ({
    start: whole(a.start, 0, 9999, 1),
    ...(["1", "a", "A", "i", "I"].includes(a.type) ? { type: a.type } : {}),
  }),
  tableCell: (a) => cell(a),
  tableHeader: (a) => cell(a),
};
const align = (a) =>
  ["center", "right"].includes(a.textAlign) ? { textAlign: a.textAlign } : {};
const cell = (a) => {
  const colspan = whole(a.colspan, 1, CONTRACT_LIMITS.columns, 1);
  return {
    colspan,
    rowspan: whole(a.rowspan, 1, CONTRACT_LIMITS.rows, 1),
    colwidth:
      Array.isArray(a.colwidth) &&
      a.colwidth.length === colspan &&
      a.colwidth.every((v) => whole(v, 0, 5000, -1) >= 0)
        ? a.colwidth
        : null,
  };
};

const styled = (node) => {
  const used = marks.filter(
    (m) =>
      Array.isArray(node.marks) && node.marks.some((v) => v && v.type === m),
  );
  return used.length ? { marks: used.map((type) => ({ type })) } : {};
};

// Where a table's cells sit: for each row its { col, span, cell, last, starts, ends },
// one entry for every row a merged cell covers. `last` is the last row it covers.
export function tableGrid(rows) {
  const open = []; // the latest cell in each column
  let columns = 0;
  const placed = rows.map((row, r) => {
    const out = [];
    let col = 0;
    const covered = () => {
      while (open[col]?.last >= r) {
        const above = open[col];
        out.push({ ...above, starts: false, ends: above.last === r });
        col += above.span;
      }
    };
    for (const cell of row.content || []) {
      covered();
      const span = cell.attrs?.colspan || 1,
        last = Math.min(rows.length - 1, r + (cell.attrs?.rowspan || 1) - 1),
        entry = { col, span, cell, last };
      open[col] = entry;
      for (let i = 1; i < span; i++) open[col + i] = undefined;
      out.push({ ...entry, starts: true, ends: last === r });
      col += span;
    }
    covered();
    columns = Math.max(columns, col);
    return out;
  });
  return { placed, columns };
}

export const cleanContract = (doc) =>
  cleanDocument(doc, {
    noun: "contract",
    fields: contractFields,
    limits: CONTRACT_LIMITS,
    holds,
  });
// Returns the document with only what Relay prints, or throws an Error worded for the
// owner. Never trusts the browser: the result is built afresh from known pieces. The
// store's emails (emails.js) use the same format with other fields and fewer pieces.
export function cleanDocument(doc, { noun, fields: known, limits: L, holds }) {
  const refuse = (message) => {
    throw Object.assign(Error(message), { status: 400 });
  };
  let nodes = 0,
    characters = 0,
    fields = 0;
  const visit = (node, depth) => {
    if (++nodes > L.nodes || depth > L.depth)
      refuse("This " + noun + " is too long or too deeply nested.");
    const { type } = node;
    if (type === "text") {
      const text = String(node.text ?? "").replaceAll("\u0000", "");
      characters += text.length;
      if (characters > L.characters)
        refuse(
          "This " +
            noun +
            " is too long. Keep it under " +
            L.characters.toLocaleString("en-US") +
            " characters.",
        );
      return { type, text, ...styled(node) };
    }
    if (type === "field") {
      const name = node.attrs?.name;
      if (!Object.hasOwn(known, name))
        refuse("This " + noun + " has a field Relay does not know. Remove it.");
      fields++;
      return { type, attrs: { name }, ...styled(node) };
    }
    if (!Object.hasOwn(holds, type)) return { type };
    const attrs = attributes[type]?.(node.attrs || {});
    const content = [];
    for (const child of Array.isArray(node.content) ? node.content : []) {
      if (!child || !holds[type].includes(child.type))
        refuse(
          "This " +
            noun +
            " has " +
            (child?.type === "table"
              ? "a table inside a table or list"
              : child?.type === "pageBreak"
                ? "a page break inside a table or list"
                : "something") +
            " that Relay cannot print. Remove it, then save.",
        );
      const kept = visit(child, depth + 1);
      if (kept.type !== "text" || kept.text) content.push(kept);
    }
    if (type === "table") {
      if (content.length > L.rows)
        refuse("Keep tables to " + L.rows + " rows or fewer.");
      const { columns } = tableGrid(content);
      if (!columns) return { type: "paragraph", content: [] };
      if (columns > L.columns)
        refuse("Keep tables to " + L.columns + " columns or fewer.");
    }
    return {
      type,
      ...(attrs && Object.keys(attrs).length ? { attrs } : {}),
      content,
    };
  };
  if (doc?.type !== "doc") refuse("This " + noun + " could not be read.");
  const clean = visit(doc, 0);
  if (!characters && !fields)
    refuse("Write something in the " + noun + " first.");
  return clean;
}

// Starting points an owner can edit. Square brackets mark what the store has to decide;
// `blanks` finds the ones still there.
const text = (v) => ({ type: "text", text: v });
// Text with {field} names in it, as the pieces the editor uses.
export const inline = (parts) =>
  parts
    .flatMap((v) => (typeof v === "string" ? v.split(/(\{\w+\})/) : [v]))
    .filter(Boolean)
    .map((v) =>
      typeof v === "string" && /^\{\w+\}$/.test(v)
        ? { type: "field", attrs: { name: v.slice(1, -1) } }
        : typeof v === "string"
          ? text(v)
          : v,
    );
export const p = (...v) => ({ type: "paragraph", content: inline(v) });
const h = (level, v) => ({
  type: "heading",
  attrs: { level },
  content: [text(v)],
});
const list = (...rows) => ({
  type: "bulletList",
  content: rows.map((v) => ({ type: "listItem", content: [p(v)] })),
});
const facts = (...rows) => ({
  type: "table",
  content: rows.map(([label, value]) => ({
    type: "tableRow",
    content: [
      { type: "tableHeader", attrs: { colwidth: [172] }, content: [p(label)] },
      { type: "tableCell", attrs: { colwidth: [500] }, content: [p(value)] },
    ],
  })),
});
export const contractStarters = {
  rental: {
    name: "Rental contract",
    body: {
      type: "doc",
      content: [
        h(1, "Rental contract"),
        p(
          "This contract is between {store_name} (the store) and {customer_name} (the customer).",
        ),
        facts(
          ["Booking", "#{booking_number}"],
          ["Email", "{customer_email}"],
          ["Phone", "{customer_phone}"],
          ["Pickup", "{pickup}"],
          ["Return", "{return}"],
          ["Total", "{total}"],
          ["Security deposit", "{deposit}"],
        ),
        h(2, "1. Equipment"),
        p(
          "The customer rents: {items}. The equipment stays the property of the store.",
        ),
        h(2, "2. Pickup and return"),
        p(
          "The rental starts on {pickup} and ends on {return}. The customer checks the equipment at pickup and tells the store about any problem before using it.",
        ),
        p(
          "Equipment returned late is charged at [late fee] for each day or part of a day.",
        ),
        h(2, "3. Payment and deposit"),
        p(
          "The customer pays {total} for the rental and a refundable security deposit of {deposit}. The store returns the deposit within [number] days of the return, less any amount owed under this contract.",
        ),
        h(2, "4. Care of the equipment"),
        p("The customer agrees to:"),
        list(
          "use the equipment only for its intended purpose and follow the store's instructions;",
          "keep it secure and protected from weather and theft;",
          "not lend it, rent it out, alter it or repair it without the store's written agreement;",
          "return it clean, complete and in the condition it was received, apart from normal wear.",
        ),
        h(2, "5. Loss and damage"),
        p(
          "The customer is responsible for loss of or damage to the equipment from pickup until return, and pays the reasonable cost of repair or, if it cannot be repaired, its replacement value.",
        ),
        h(2, "6. Cancellation"),
        p(
          "The customer may cancel up to [number] days before pickup for a full refund. After that, the store may keep [percentage] of the rental total.",
        ),
      ],
    },
  },
  waiver: {
    name: "Damage waiver",
    body: {
      type: "doc",
      content: [
        h(1, "Damage waiver"),
        p(
          "For booking #{booking_number}, {customer_name} accepts this optional damage waiver from {store_name}.",
        ),
        h(2, "What it covers"),
        p(
          "For a fee of [waiver fee], the store will not charge the customer for accidental damage to the rented equipment up to [limit], after the first [amount the customer pays].",
        ),
        h(2, "What it does not cover"),
        list(
          "loss or theft, or missing parts and accessories;",
          "damage caused on purpose, by misuse or by carelessness;",
          "damage while someone other than the customer was using the equipment;",
          "damage the customer did not report to the store within [number] hours.",
        ),
        p("This waiver is not insurance."),
      ],
    },
  },
};
// The store's plain terms as a contract, one paragraph per line.
export const termsContract = (terms) => ({
  type: "doc",
  content: String(terms || "")
    .split(/\n+/)
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => ({ type: "paragraph", content: [text(v)] })),
});
// What the owner still has to fill in, such as "[late fee]".
export function blanks(doc) {
  const found = new Set();
  const visit = (node) => {
    const words = (node.content || [])
      .map((n) => (n.type === "text" ? n.text : " "))
      .join("");
    for (const [v] of words.matchAll(/\[[^[\]]{3,60}\]/g)) found.add(v);
    (node.content || []).forEach(visit);
  };
  visit(doc);
  return [...found];
}
// The contracts a store prints in this kind of document.
export const contractsFor = (w, kind) =>
  (w.contracts || []).filter((v) => v.uses.includes(kind));
// The kinds of document that print the store's own contracts.
export const contractKinds = (w) =>
  Object.keys(contractUses).filter((kind) => contractsFor(w, kind).length);
