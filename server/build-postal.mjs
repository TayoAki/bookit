// Rebuilds server/postal/*.txt, the middle of every postal code Relay knows, from the
// public files below. Run it once a year or when customers report a missing code:
//   node server/build-postal.mjs
// US: the Census Bureau's 2020 ZIP Code areas, plus GeoNames for the PO box and single-
// company ZIP Codes that have no area. Elsewhere GeoNames (CC BY 4.0, geonames.org), and
// in Great Britain also: Contains Royal Mail data, Royal Mail copyright and database right.
// Each line is a group of codes that start alike: the start, how many characters follow,
// the lowest latitude and longitude in thousandths of a degree, then for every code its
// last characters and how far it lies above those two, three base 36 digits each.
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { lands } from "./places.mjs";
const census =
    "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2026_Gazetteer/2026_Gaz_zcta_national.zip",
  geonames = "https://download.geonames.org/export/zip/";
// A folder of files already downloaded, to work without a connection.
const cache = process.argv[2],
  out = process.argv[3] || "server/postal",
  work = await mkdtemp(path.join(tmpdir(), "postal-"));
async function table(url, split) {
  const name = url.split("/").at(-1);
  let zip = cache && path.join(cache, name);
  if (!zip) {
    const r = await fetch(url, { signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw Error(url + " answered " + r.status);
    await writeFile(
      (zip = path.join(work, name)),
      Buffer.from(await r.arrayBuffer()),
    );
  }
  const text = execFileSync("unzip", ["-p", zip, "[!r]*.txt"], {
    maxBuffer: 1 << 30,
    encoding: "utf8",
  });
  return text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => l.split(split).map((v) => v.trim()));
}
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];
await mkdir(out, { recursive: true });
for (const [land, { code, files = [land] }] of Object.entries(lands)) {
  const found = new Map(),
    add = (raw, lat, lng) => {
      const key = raw
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .match(code)
        ?.slice(1)
        .find(Boolean);
      if (!key || !(lat || lng)) return;
      if (!found.has(key)) found.set(key, []);
      found.get(key).push([lat, lng]);
    };
  for (const name of files)
    for (const r of await table(geonames + name + ".zip", "\t"))
      // Company mail in France, and American bases abroad, are nowhere a store delivers.
      if (!/CEDEX/i.test(r[1]) && !/^[AFD]PO /.test(r[2]))
        add(r[1], +r[9], +r[10]);
  if (land === "US") {
    const [head, ...rows] = await table(census, /[|\t]/),
      at = (name) => head.indexOf(name);
    for (const r of rows)
      found.set(r[at("GEOID")], [[+r[at("INTPTLAT")], +r[at("INTPTLONG")]]]);
  }
  const groups = new Map();
  for (const key of [...found.keys()].sort()) {
    const list = found.get(key),
      point = [0, 1].map((i) =>
        Math.round(middle(list.map((p) => p[i])) * 1000),
      ),
      // A line stays on one side of the map: 968 is Hawaii and also Wake Island.
      start = [key.slice(0, 3), key.length - 3, point[1] < 0];
    if (!groups.has(start + "")) groups.set(start + "", { start, rows: [] });
    groups.get(start + "").rows.push([key.slice(3), ...point]);
  }
  const digits = (n) => {
    if (n >= 46656)
      throw Error(land + ": codes that start alike lie too far apart");
    return n.toString(36).padStart(3, 0);
  };
  const lines = [...groups.values()].map(({ start, rows }) => {
    const low = [1, 2].map((i) => Math.min(...rows.map((r) => r[i])));
    return [
      ...start.slice(0, 2),
      ...low,
      rows
        .map(
          ([end, lat, lng]) =>
            end + digits(lat - low[0]) + digits(lng - low[1]),
        )
        .join(""),
    ].join(" ");
  });
  await writeFile(path.join(out, land + ".txt"), lines.join("\n") + "\n");
  console.log(
    land,
    found.size,
    "codes,",
    Math.round(lines.join("\n").length / 1024),
    "KB",
  );
}
await rm(work, { recursive: true });
