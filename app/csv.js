import { BRIEF, tidy } from "./lib.js";
// A table as text a spreadsheet opens. Numbers stay numbers, so a column adds up. Text is
// quoted, and one that starts like a formula gets an apostrophe, so it is never run.
const cell = (v) =>
  typeof v === "number" && Number.isFinite(v)
    ? String(v)
    : '"' +
      String(v ?? "")
        .replace(/^[=+@-]/, "'$&")
        .replaceAll('"', '""') +
      '"';
export const csv = (rows) =>
  rows.map((row) => row.map(cell).join(",")).join("\r\n");
const or = new Intl.ListFormat("en-US", { type: "disjunction" }),
  again = "Save the list as “CSV UTF-8” and choose it again.";
// The text of a CSV file, whatever program wrote it, and whether its accents are a guess:
// Excel on Windows leaves out which letters it means.
export function fileText(buffer) {
  const bytes = new Uint8Array(buffer),
    as = (kind, how) => new TextDecoder(kind, how).decode(bytes),
    mark = bytes[0] * 256 + bytes[1];
  let text,
    guess = false;
  if (mark === 0xfffe || mark === 0xfeff)
    text = as(mark === 0xfffe ? "utf-16le" : "utf-16be");
  else
    try {
      text = as("utf-8", { fatal: true });
    } catch {
      text = as("windows-1252");
      guess = true;
    }
  if (/[\0-\x08]/.test(text)) throw Error("This is not a CSV file. " + again);
  const lost = /[^\s,;"]*[\x80-\x9f\uFFFD][^\s,;"]*/.exec(text);
  if (lost)
    throw Error(`Some letters cannot be read, as in “${lost[0]}”. ` + again);
  return { text, guess };
}
// Reads a file of new records: rows as objects, keyed by the lowercase heading. The columns
// are found by their headings. Further ones are left alone, so an exported list with figures
// in it can be imported again. `more` are columns that a file may leave out.
export function parseCSV(text, headers, more = []) {
  const lines = [];
  let row = [],
    value = "",
    quoted = false,
    number = 1; // of the row in the spreadsheet, where an empty one counts too
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
  // Where a comma is part of the price, spreadsheets put a semicolon between two columns.
  const top = text.slice(0, text.indexOf("\n")),
    between = [",", ";", "\t"].find((c) => top.includes(c)) || ",";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === between || c === "\n")) {
      row.push(value.trim());
      value = "";
      if (c === "\n") {
        if (row.some(Boolean)) lines.push({ cells: row, number });
        row = [];
        number++;
      }
    } else value += c;
  }
  if (quoted)
    throw Error(
      'A quotation mark (") is opened in this file and never closed. Check its quotation marks.',
    );
  const first = (lines.shift()?.cells || []).map((v) => v.toLowerCase()),
    missing = headers.filter((h) => !first.includes(h.toLowerCase()));
  if (missing.length)
    throw Error(
      `This file has no column named ${or.format(missing.map((h) => `“${h}”`))}. Its first row needs these column names: ${headers.join(", ")}.`,
    );
  if (!lines.length || lines.length > 500)
    throw Error(
      `Choose a file with 1 to 500 records. This one has ${lines.length || "none"}.`,
    );
  return lines.map(({ cells, number }) => {
    const wrong = (why) => {
      throw Error("Check row " + number + ": " + why);
    };
    if (cells.length !== first.length)
      wrong(
        `it has ${cells.length} columns, and the first row has ${first.length}.`,
      );
    const item = Object.fromEntries(
      [...headers, ...more.filter((h) => first.includes(h.toLowerCase()))].map(
        (h) => [
          h.toLowerCase(),
          cells[first.indexOf(h.toLowerCase())].replace(/^'(?=[=+@-])/, ""),
        ],
      ),
    );
    if (!item.name) wrong("it has no name.");
    if ("rate" in item) {
      if (!/^\d+$/.test(item.stock))
        wrong(
          `the stock of “${item.name}” must be a whole number, such as 40.`,
        );
      if (!/^\d+(\.\d{1,2})?$/.test(item.rate))
        wrong(`the daily rate of “${item.name}” must be a price like 2.50.`);
      item.rate = Math.round(Number(item.rate) * 100);
      item.stock = Number(item.stock);
    }
    const { "delivery only": only, "short facts": brief, ...rest } = item;
    if (brief !== undefined) {
      rest.brief = tidy(brief);
      if (rest.brief.length > BRIEF)
        wrong(
          `the short facts of “${item.name}” must fit in ${BRIEF} characters.`,
        );
    }
    if (only !== undefined) {
      if (!/^(yes|no|)$/i.test(only))
        wrong(`“Delivery only” of “${item.name}” must be yes or no.`);
      rest.deliveryOnly = /^yes$/i.test(only);
    }
    return rest;
  });
}
