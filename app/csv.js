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
