// What a phone asks a store for when somebody puts it on the home screen: which store the
// address is for, and its icon. The names and the colors are in app/look.js.
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { readable } from "../app/lib.js";
import { groundOf } from "../app/look.js";
import { brand, valid } from "./commercial.mjs";
import { brief, hash, one, pool } from "./db.mjs";
import { storeByHost } from "./domains.mjs";
import { hostName, ours } from "./host.mjs";
import { download } from "./object.mjs";

// Whether a visitor may see this store at all. What the owner has not opened yet, what Relay
// has closed and what never was all look the same from outside.
export const isOpen = (w) =>
  !!w && !w.suspended && w.config.published !== false && valid(w);
// The store at an address of its own, or the one named in an address of Relay's, as
// app/store/lookup.js finds it for the page. Nothing for a page that leads somewhere else.
export async function storeAt(host, slug) {
  const here = hostName(host);
  if (ours(here)) {
    const w =
      slug &&
      (await one(pool, `select ${brief} from spaces s where slug=$1`, slug));
    return isOpen(w) ? { w, own: false } : null;
  }
  const w = await storeByHost(here);
  return isOpen(w) && w.plan !== "Starter" && w.at === here
    ? { w, own: true }
    : null;
}

export const SIZES = [180, 192, 512];
// Changes with everything the icon shows. It is part of the address of the icon, so that a
// phone keeps an icon for long and still gets the new one.
export function lookOf(w) {
  const { icon, logo, theme, font, accent } = brand(w);
  return hash(
    JSON.stringify([w.id, icon, logo, theme, font, accent, letterOf(w)]),
  ).slice(0, 12);
}
const letterOf = (w) =>
  [...(w.data.settings.name || "")]
    .find((c) => /[\p{L}\p{N}]/u.test(c))
    ?.toUpperCase()[0] || "";

// Made when somebody first asks for it, and kept in memory: a drawing takes some
// milliseconds, and an address without a password must not cost them each time.
const drawn = new Map(),
  MOST = 300;
// `whole` leaves the edge free, where Android cuts the icon to the shape of its others.
export function iconOf(w, size, whole) {
  const key = [lookOf(w), size, whole ? 1 : 0].join(),
    icon = drawn.get(key) ?? draw(w, size, whole);
  // The one nobody asked for the longest goes first.
  drawn.delete(key);
  drawn.set(key, icon);
  if (drawn.size > MOST) drawn.delete(drawn.keys().next().value);
  return icon.catch((e) => {
    drawn.delete(key);
    throw e;
  });
}
async function draw(w, size, whole) {
  const { icon, logo, theme, font, accent } = brand(w);
  for (const id of [icon, logo].filter(Boolean)) {
    const made = await picture(w, id, size, groundOf(theme), whole).catch(
      (e) => {
        // The file is gone or is no picture any more. The next best will do.
        console.error("No icon from a store's picture", e.code || e.name);
      },
    );
    if (made) return made;
  }
  return letter(
    letterOf(w),
    size,
    readable(accent || w.data.settings.brand || ""),
    font === "Playful",
  );
}

// The owner's picture. One without a see-through part goes to the edges when it is square,
// and keeps its own color around it when it is not. The others stand on the store's ground.
async function picture(w, id, size, ground, whole) {
  const m = await one(
    pool,
    "select src,object_key from media where space=$1 and id::text=$2 and purpose='brand' and mime like 'image/%'",
    w.id,
    id,
  );
  if (!m) return null;
  const file = m.object_key ? await download(m.object_key) : m.src,
    { width, height } = await sharp(file).metadata(),
    solid = (await sharp(file).stats()).isOpaque,
    square = Math.abs(width / height - 1) < 0.1;
  let background = ground;
  if (solid) {
    const [r, g, b] = await sharp(file)
      .extract({ left: 0, top: 0, width: 1, height: 1 })
      .toColorspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer();
    background = { r, g, b };
  }
  const edge = Math.round(size * (whole ? 0.6 : solid && square ? 1 : 0.76)),
    // A logo often has an empty edge of its own.
    shown = solid ? file : await sharp(file).trim().png().toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 3, background },
  })
    .composite([
      {
        input: await sharp(shown)
          .resize(edge, edge, { fit: solid && square ? "cover" : "inside" })
          .png()
          .toBuffer(),
      },
    ])
    .png()
    .toBuffer();
}

// The first letter of the store's name in white on its color. The server may have no fonts of
// its own, so the letter is drawn as a shape from the files Relay brings along.
const fonts = new Map(),
  open = (file) => {
    if (!fonts.has(file))
      fonts.set(
        file,
        readFile(path.join(process.cwd(), file)).then(
          (v) => fontkit.create(v),
          (e) => {
            fonts.delete(file); // read it again next time
            throw e;
          },
        ),
      );
    return fonts.get(file);
  };
async function letter(text, size, color, playful) {
  let mark;
  for (const file of [
    ...(playful
      ? ["public/titan-one.woff2", "public/titan-one-ext.woff2"]
      : []),
    "server/fonts/urbanist-bold.ttf",
  ]) {
    const font = await open(file);
    if (!text || !font.hasGlyphForCodePoint(text.codePointAt(0))) continue;
    const { path: shape } = font.layout(text).glyphs[0],
      { minX, minY, maxX, maxY } = shape.bbox,
      scale = Math.min(50 / (maxY - minY), 56 / (maxX - minX));
    mark = `<path fill="#fff" transform="translate(50 50) scale(${scale} ${-scale}) translate(${-(minX + maxX) / 2} ${-(minY + maxY) / 2})" d="${shape.toSVG()}"/>`;
    break;
  }
  // No file has this letter, such as a Greek one: a calendar, for what every store does.
  mark ??= `<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(26 25) scale(2)"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></g>`;
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="${color}"/>${mark}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}
