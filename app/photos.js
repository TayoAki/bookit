// Photos and files as every screen names and addresses them, and how a browser sends one.
import { worded, words } from "./words.js";
export const kindsFor = worded((our) => ({
  setup: "Setup photo",
  damage: "Damage photo",
  certificate: "Certificate of insurance",
  permit: "Permit",
  other: "Other",
  answer: `From the ${our.person}`,
}));
export const KINDS = kindsFor(words());
const isPdf = (name) => /\.pdf$/i.test(name || "");
// What a file is kept as. A PDF is no photo, whatever was chosen for the pictures with it.
export const kindOf = (kind, name) =>
  isPdf(name) && ["setup", "damage"].includes(kind) ? "other" : kind;
// Where a file is, or the small copy of a picture.
export const photoUrl = (id, small) =>
  "/files?id=" + id + (small ? "&s=1" : "");
// The small copy of an item's photo for the store page. A phone shows two items side by side,
// or the photo beside the text, and takes the smaller one of 540 pixels (server/media.mjs).
export const forStore = ({ id, small }) => ({
  src: small,
  ...(id && {
    srcSet: `/files?id=${id}&s=2 540w, ${small} 800w`,
    sizes: "(max-width: 720px) 46vw, 800px",
  }),
});
// The photo of the store's home screen: at most 120 KB for a phone and 300 KB for a computer
// (server/media.mjs). The sizes are not the true ones: with those, a sharp phone would take
// the large copy.
export const forCover = (id) => ({
  src: photoUrl(id, true),
  srcSet: `${photoUrl(id, true)} 1200w, ${photoUrl(id)} 1800w`,
  sizes: "(max-width: 720px) 300px, 1400px",
});
// The pictures of an item, the cover first. An older item has one inside its own record.
export const pictures = (p) =>
  p.photos?.length
    ? p.photos.map(({ id, alt }) => ({
        id,
        src: photoUrl(id),
        small: photoUrl(id, true),
        alt: alt || "",
      }))
    : p.photo
      ? [{ src: p.photo, small: p.photo, alt: "" }]
      : [];
// The day the insurance of an order ends, when that is before its rental does. Of several
// certificates the latest date counts, unless a newer one has none.
export function runsOut(files, end) {
  const all = files.filter((f) => f.kind === "certificate"),
    dated = all.filter((f) => f.expires),
    newest = (list) => Math.max(0, ...list.map((f) => +new Date(f.added)));
  if (!dated.length || newest(all) > newest(dated)) return null;
  const last = dated
    .map((f) => f.expires)
    .sort()
    .at(-1);
  return last < end ? last : null;
}

// ------------------------------------------------------------------ In the browser
// With this list an iPhone hands over a JPEG. With image/* it would hand over a HEIC, which
// most browsers cannot open. Its camera gives a JPEG either way.
export const LIBRARY = "image/jpeg,image/png,image/webp";
const MAX = 10_000_000,
  LARGE = "This file is over 10 MB. Choose a smaller one.",
  LOST = "It did not go through. Check your signal and try again.";

// One photo at a time: a large one takes about 190 MB while it is open.
let turn = Promise.resolve();
const inTurn = (fn) => (turn = turn.then(fn, fn));
// A photo as it is sent: upright, at most `edge` pixels long and without what the phone
// wrote into it. A PDF stays as it is, and so does a photo this browser cannot open: the
// server may still read it. `png` keeps a see-through background, and `pdf` says that this
// place takes PDFs.
export const shrink = (file, options) => inTurn(() => smaller(file, options));
async function smaller(file, { edge = 2000, png = false, pdf = false } = {}) {
  const name = (file.name || "").toLowerCase(),
    fits = () => {
      if (file.size > MAX) throw Error(LARGE);
      return file;
    };
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return fits();
  const url = URL.createObjectURL(file),
    canvas = document.createElement("canvas");
  try {
    const img = new Image();
    await new Promise((yes, no) => {
      img.onload = yes;
      img.onerror = no;
      img.src = url;
    });
    const scale = Math.min(
      1,
      edge / Math.max(img.naturalWidth, img.naturalHeight),
    );
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const c = canvas.getContext("2d");
    if (!png) {
      c.fillStyle = "#fff";
      c.fillRect(0, 0, canvas.width, canvas.height);
    }
    c.imageSmoothingQuality = "high";
    c.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((yes) =>
      canvas.toBlob(yes, png ? "image/png" : "image/jpeg", 0.88),
    );
    // A phone short of memory gives nothing.
    if (!blob) throw Error();
    return blob;
  } catch {
    if (LIBRARY.split(",").includes(file.type)) return fits();
    throw Error(
      /hei[cf]/.test(file.type + name)
        ? "This browser cannot open this kind of photo (HEIC). Add it from the iPhone that took it, or save it as a JPEG first."
        : pdf
          ? "Choose a photo or a PDF."
          : "Choose a JPEG, PNG or WebP photo.",
    );
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}
async function ask(address, options) {
  let response, reply;
  try {
    response = await fetch(address, {
      cache: "no-store",
      // A minute, and longer for a large file: a slow line takes minutes for 10 MB.
      signal: AbortSignal.timeout(60000 + (options?.body?.size || 0) / 45),
      ...options,
    });
    reply = await response.json();
  } catch {
    // No connection, or an answer that is not from Relay.
    throw Error(LOST);
  }
  if (!response.ok) throw Error(reply.error || LOST);
  return reply;
}
// Sends what shrink() made. `store` is a store's address name, for a customer who adds a
// photo to an answer; everyone else gives their `workspace`.
export function upload(blob, { store, name, shared, ...about }) {
  const headers = { "Content-Type": blob.type || "application/octet-stream" };
  for (const [k, v] of Object.entries({
    ...about,
    name: name && encodeURIComponent(name),
    shared: shared && "1",
  }))
    if (v) headers[k] = String(v);
  return ask("/files" + (store ? "?store=" + encodeURIComponent(store) : ""), {
    method: "POST",
    headers,
    body: blob,
  });
}
export const filesOf = (order) => ask("/files?order=" + order);
// `ids` are all the records of one person.
export const filesOfCustomer = async (ids) =>
  (await ask("/files?customer=" + ids.join("&customer="))).files;
export const changeFile = (workspace, op, id, more) =>
  ask("/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, workspace, id, ...more }),
  });

// Files of orders on their way to the server, {order: [{key, name, kind, …}]}. They are kept
// here and not in a dialog, so that closing it loses nothing: a crew often has no signal.
const none = [],
  unsent = new Map(),
  watchers = new Set();
let count = 0;
export const waiting = (order) => unsent.get(order) || none;
export const watch = (fn) => {
  watchers.add(fn);
  return () => watchers.delete(fn);
};
// The browser asks before it closes a page with something in here.
const stay = (e) => e.preventDefault();
function set(order, list) {
  if (list.length) unsent.set(order, list);
  else unsent.delete(order);
  window.removeEventListener("beforeunload", stay);
  if (unsent.size) window.addEventListener("beforeunload", stay);
  for (const fn of watchers) fn();
}
const update = (order, key, change) =>
  set(
    order,
    waiting(order).map((f) => (f.key === key ? { ...f, ...change } : f)),
  );
export function forget(order, key) {
  URL.revokeObjectURL(waiting(order).find((f) => f.key === key)?.url);
  set(
    order,
    waiting(order).filter((f) => f.key !== key),
  );
}
// Adds files to an order, one after another. `about` is {workspace, kind, …} for upload().
export async function addFiles(order, files, about) {
  const rows = [...files].map((file) => ({
    key: ++count,
    order,
    file,
    // So that trying again after a lost answer does not add it twice.
    id: crypto.randomUUID?.(),
    // Phones call every photo image.jpg.
    name: isPdf(file.name) ? file.name.replace(/\.pdf$/i, "") : "",
    ...about,
    kind: kindOf(about.kind, file.name),
  }));
  set(order, [...waiting(order), ...rows]);
  for (const row of rows) await sendFile(row);
}
export async function sendFile(row) {
  const { key, order } = row;
  update(order, key, { failed: "" });
  try {
    if (!row.blob) {
      row = { ...row, blob: await shrink(row.file, { pdf: true }) };
      // From here on the small one is enough.
      update(order, key, {
        blob: row.blob,
        file: null,
        url: row.blob.type.startsWith("image/")
          ? URL.createObjectURL(row.blob)
          : null,
      });
    }
    const { id, workspace, kind, name, shared, expires } = row;
    await upload(row.blob, {
      purpose: "order",
      order,
      id,
      workspace,
      kind,
      name,
      shared,
      expires,
    });
    if (seen.has(order)) seen.get(order).n++;
    forget(order, key);
  } catch (e) {
    update(order, key, { failed: e.message });
  }
}

// How many files an order has: what the page was told when it loaded, or what this browser
// knows since, until the page is told something else.
const seen = new Map();
export const known = (order, told = 0) =>
  seen.get(order)?.told === told ? seen.get(order).n : told;
export const learn = (order, told = 0, n = known(order, told)) =>
  seen.set(order, { told, n });
