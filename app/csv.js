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
// Reads a file of new records: rows as objects, keyed by the lowercase heading. The headings
// asked for come first, in order. Further columns are left alone, so an exported list with
// figures in it can be imported again.
export function parseCSV(text, headers) {
  const lines = [];
  let row = [],
    value = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(value.trim());
      value = "";
      if (c === "\n") {
        if (row.some(Boolean)) lines.push(row);
        row = [];
      }
    } else value += c;
  }
  const first = lines.shift() || [];
  if (
    quoted ||
    headers.some((h, i) => first[i]?.toLowerCase() !== h.toLowerCase())
  )
    throw Error("Check quotation marks and column names.");
  if (!lines.length || lines.length > 500)
    throw Error("Choose a file with 1 to 500 records.");
  return lines.map((cells, i) => {
    if (cells.length !== first.length || !cells[0])
      throw Error("Check row " + (i + 2));
    const item = Object.fromEntries(
      headers.map((h, j) => [
        h.toLowerCase(),
        cells[j].replace(/^'(?=[=+@-])/, ""),
      ]),
    );
    if ("rate" in item) {
      if (!/^\d+(\.\d{1,2})?$/.test(item.rate) || !/^\d+$/.test(item.stock))
        throw Error("Check stock and daily rate on row " + (i + 2));
      item.rate = Math.round(Number(item.rate) * 100);
      item.stock = Number(item.stock);
    }
    return item;
  });
}
