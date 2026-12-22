// Which address a request came to. proxy.js asks this for every page, so nothing here may
// load the database.
export const hostName = (v) =>
  String(v || "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
// Relay's own address, or one no store can have: this computer, a plain IP address or a
// name inside a private network. Everything there works as it always did.
export const ours = (name) =>
  !process.env.RELAY_ORIGIN ||
  !name.includes(".") ||
  /^\[|^\d+(\.\d+){3}$|\.(localhost|local|internal)$/.test(name) ||
  name === new URL(process.env.RELAY_ORIGIN).hostname;
