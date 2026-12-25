// Files a store keeps: its logo, icon and home screen photo, pictures of its items, files of
// its orders and photos customers add to an answer. Each is a row of the table media. The
// bytes are in the row, or in S3 when RELAY_MEDIA_BUCKET is set: the file under object_key, its
// small copy under the same name with "-s". A row that goes puts its object_key in media_trash
// (a trigger in commerce.sql), and the worker deletes what is in there from S3.
import sharp from "sharp";
import { createHash, randomUUID } from "node:crypto";
import { active } from "../app/lib.js";
import { runsOut } from "../app/photos.js";
import { beat, beats, need, one, pool, tx } from "./db.mjs";
import { remove, upload } from "./object.mjs";

export const MAX = 10_000_000;
// The most bytes of the home screen photo: on a computer, and the small copy for a phone.
export const COVER = { large: 300_000, small: 120_000 };
export const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// What a crew may see of an order's files. Only the office sees "other".
export const crewKinds = ["setup", "damage", "certificate", "permit", "answer"];
export const broken =
  "We could not read this photo. Choose it again, or take a new one.";

// What a file is, by how it starts. Its name and the type it was sent with prove nothing.
const typeOf = (b) =>
  b.length > 12 && b.readUInt32BE(0) === 0x89504e47
    ? "png"
    : b.length > 12 && b.readUIntBE(0, 3) === 0xffd8ff
      ? "jpeg"
      : b.toString("latin1", 0, 4) === "RIFF" &&
          b.toString("latin1", 8, 12) === "WEBP"
        ? "webp"
        : b.subarray(0, 1024).includes("%PDF-")
          ? "pdf"
          : null;
// One picture at a time: a large one takes a few hundred MB while it is open.
let turn = Promise.resolve();
const inTurn = (fn) => (turn = turn.then(fn, fn));
// A picture is made again, upright and without what the phone wrote into it, such as where
// it was taken. A PDF stays as it is, and only an order can have one. The home screen photo
// is a picture of the store ("brand") of the kind "cover".
export async function convert(buffer, purpose, kind) {
  const type = typeOf(buffer);
  if (type === "pdf" && purpose === "order")
    return {
      mime: "application/pdf",
      src: buffer,
      small: null,
      bytes: buffer.length,
    };
  need(
    type && type !== "pdf",
    purpose === "order"
      ? "Choose a photo or a PDF."
      : "Choose a JPEG, PNG or WebP photo.",
    400,
  );
  const cover = purpose === "brand" && kind === "cover",
    png = purpose === "brand" && !cover && type === "png",
    sized = (edge) =>
      sharp(buffer, {
        limitInputPixels: purpose === "answer" ? 2.5e7 : 6e7,
        autoOrient: true,
      }).resize(edge, edge, { fit: "inside", withoutEnlargement: true }),
    copy = (edge, quality) => {
      const picture = sized(edge);
      return (
        png
          ? picture.png()
          : picture
              .flatten({ background: "#fff" })
              .jpeg({ quality, mozjpeg: true })
      ).toBuffer();
    };
  // The home screen photo is the first thing a visitor waits for, and one of a lawn has three
  // times as many bytes as one of a wall. So each copy has a limit, and gets the best quality
  // that fits. A phone shows the photo as wide as its screen, about 1200 of its small dots.
  async function within(edge, most) {
    const { data, info: raw } = await sized(edge)
      .flatten({ background: "#fff" })
      .toColorspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (const quality of [82, 76, 70, 64, 58, 52, 46]) {
      const made = await sharp(data, { raw })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
      if (made.length <= most) return made;
    }
    return within(Math.round(edge * 0.8), most);
  }
  try {
    const [src, small] = await inTurn(async () =>
      cover
        ? [await within(1800, COVER.large), await within(1200, COVER.small)]
        : purpose === "brand"
          ? [await copy(1000, 85), null]
          : [await copy(1600, 80), await copy(800, 75)],
    );
    return {
      mime: png ? "image/png" : "image/jpeg",
      src,
      small,
      bytes: src.length + (small?.length || 0),
    };
  } catch (e) {
    need(
      !/pixel limit/.test(e.message),
      "This picture is too large. Choose a smaller one.",
      400,
    );
    need(false, broken, 400);
  }
}

// On a phone the store shows an item in 110 to 200 points, which are 330 to 600 pixels. The
// small copy is about twice as large as that in bytes, and photos are most of what the page
// loads. So a phone gets one more, made from the small copy when somebody first asks for it
// and kept in memory: nothing more is stored, and photos from before have one too.
const PHONE = 540,
  MOST = 500;
const tiny = new Map();
// `read` gives the small copy. It is only asked when this one is not there yet.
export async function forPhone(id, read) {
  const made =
    tiny.get(id) ??
    read().then((small) =>
      sharp(small)
        .resize(PHONE, PHONE, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 72, mozjpeg: true })
        .toBuffer()
        // Whatever sharp cannot make smaller, the browser may still show.
        .catch(() => small),
    );
  // The one nobody asked for the longest goes first.
  tiny.delete(id);
  tiny.set(id, made);
  if (tiny.size > MOST) tiny.delete(tiny.keys().next().value);
  return made.catch((e) => {
    tiny.delete(id);
    throw e;
  });
}

const unused = (key) =>
  pool
    .query("insert into media_trash(key) values($1) on conflict do nothing", [
      key,
    ])
    .catch((e) => console.error("Left in S3:", key, e.code || e.name));
// Puts a file where files go and returns the row to insert. The bytes leave for S3 here, so
// never call it while a transaction is open.
export async function put({ space, src, small, mime, ...row }) {
  if (!process.env.RELAY_MEDIA_BUCKET)
    return { space, src, small, mime, ...row };
  const object_key = space + "/" + randomUUID();
  try {
    await upload(process.env.RELAY_MEDIA_BUCKET, object_key, src, mime);
    if (small)
      await upload(
        process.env.RELAY_MEDIA_BUCKET,
        object_key + "-s",
        small,
        mime,
      );
  } catch (e) {
    // S3 may have it all the same.
    await unused(object_key);
    console.error("S3 did not take a file", e.name);
    need(
      false,
      "Relay could not save this file. Try again in a few minutes.",
      503,
    );
  }
  return { space, mime, ...row, object_key };
}
// Puts a file away and has `write(row)` save it. Without a row in the end, S3 forgets it.
export async function keep(file, write) {
  const row = await put(file);
  let saved;
  try {
    return (saved = await write(row));
  } finally {
    if (!saved && row.object_key) await unused(row.object_key);
  }
}
const columns = [
  "id",
  "space",
  "mime",
  "src",
  "small",
  "object_key",
  "bytes",
  "purpose",
  "booking",
  "kind",
  "name",
  "shared",
  "expires",
  "author",
];
export const insert = (c, row, returning = "id") => {
  const given = columns.filter((k) => row[k] != null);
  return one(
    c,
    `insert into media(${given}) values(${given.map((_, i) => "$" + (i + 1))}) returning ${returning}`,
    ...given.map((k) => row[k]),
  );
};

// The photos of an item as its form sends them, checked. Undefined stays undefined: whoever
// did not say anything about photos changes none.
export async function itemPhotos(c, space, photos) {
  if (photos == null) return undefined;
  need(Array.isArray(photos), "Check the photos.", 400);
  need(photos.length <= 8, "An item can have 8 photos.", 400);
  const list = photos.map((p) => ({
      id: String(p?.id || "").toLowerCase(),
      alt: String(p?.alt || "")
        .trim()
        .slice(0, 150),
    })),
    ids = [...new Set(list.map((p) => p.id))];
  need(ids.length === list.length, "Add each photo once.", 400);
  need(
    ids.every((id) => uuid.test(id)) &&
      (
        await c.query(
          "select from media where space=$1 and purpose='item' and id=any($2::uuid[])",
          [space, ids],
        )
      ).rowCount === ids.length,
    "One of the photos is no longer here. Add it again.",
    409,
  );
  return list;
}
// Ties the photos a customer sent with an answer to their booking, called `name` there. Runs
// as the store page's role, before the booking is saved: the database looks for the booking
// when all of it is. Someone who knows a photo's id is the one who sent it, and a photo that
// belongs to a booking already cannot be taken for another.
export async function claim(c, space, ids, order, name) {
  if (!ids?.length) return;
  const known =
      ids.length <= 3 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => uuid.test(id)),
    { rowCount } = known
      ? await c.query(
          "update media set booking=$1,name=$2,shared=true where space=$3 and purpose='answer' and booking is null and id=any($4::uuid[])",
          [
            order,
            String(name || "")
              .trim()
              .slice(0, 120),
            space,
            ids,
          ],
        )
      : {};
  need(
    rowCount === ids.length,
    "One of your photos is no longer here. Add it again.",
    409,
    // The question it answers, for faultAt in steps.js.
    { at: "question", ask: name },
  );
}

// How many files each order has: {12: 3}. A crew's page counts only the kinds it may see.
export const fileCounts = async (c, space, kinds = null) =>
  Object.fromEntries(
    (
      await c.query(
        "select booking,count(*)::int as n from media where space=$1 and booking is not null and ($2::text[] is null or kind=any($2)) group by booking",
        [space, kinds],
      )
    ).rows.map((r) => [r.booking, r.n]),
  );
// Upcoming orders whose certificate runs out before the rental ends, soonest rental first.
export async function expiring(c, space, d) {
  const papers = Map.groupBy(
    (
      await c.query(
        "select booking,kind,expires::text as expires,added from media where space=$1 and kind='certificate'",
        [space],
      )
    ).rows,
    (r) => r.booking,
  );
  return d.orders
    .filter(active)
    .map((o) => ({ o, expires: runsOut(papers.get(o.id) || [], o.end) }))
    .filter((v) => v.expires)
    .sort((a, b) => a.o.start.localeCompare(b.o.start))
    .map(({ o, expires }) => ({ order: o.id, expires }));
}
// What a customer may open: files the store ticked, on bookings the customer knows of, under
// any of the records that are theirs (ownRecords in app/api/accounts.js).
const open =
  "m.shared and m.purpose in ('order','answer') and o.customer=any($2::int[]) and (o.f_status<>'Draft' or o.record ? 'asked')";
export async function customerFiles(c, space, customers) {
  const files = {};
  for (const { booking, ...file } of (
    await c.query(
      `select m.booking,m.id,m.kind,m.name,m.mime='application/pdf' as pdf from media m join orders o on o.space=m.space and o.id=m.booking
         where m.space=$1 and ${open} order by m.added`,
      [space, customers],
    )
  ).rows)
    (files[booking] ??= []).push(file);
  return files;
}
export const customerMay = async (c, space, customers, id) =>
  !!(await one(
    c,
    `select 1 as yes from media m join orders o on o.space=m.space and o.id=m.booking where m.space=$1 and ${open} and m.id=$3`,
    space,
    customers,
    id,
  ));
// Bytes a store uses, small copies included.
export const storage = async (c, space) =>
  Number(
    (
      await one(
        c,
        "select coalesce(sum(coalesce(bytes,octet_length(src))),0) as used from media where space=$1",
        space,
      )
    ).used,
  );

// Deletes files from S3 and takes them off the list, media_trash. One that S3 does not have
// is done too. Any other stays on the list for the next round.
export async function discard(files, signal) {
  let fault;
  for (const { key, small = true } of files) {
    if (signal?.aborted) break;
    try {
      for (const name of small ? [key, key + "-s"] : [key])
        await remove(name, signal).catch((e) => {
          if (e.$metadata?.httpStatusCode !== 404) throw e;
        });
      await pool.query("delete from media_trash where key=$1", [key]);
    } catch (e) {
      fault = e;
    }
  }
  if (fault) throw fault;
}
// Items from before Relay kept photos in media have one inside their own record. It moves
// over in the background, without anybody's page getting out of date (`rev` stays).
const old =
  "record->>'photo' like 'data:image/%' and not record ? 'photoStuck'";
export async function movePhotos(signal) {
  const { rows } = await pool.query(
    `select space,id from products where ${old} order by space,id limit 200`,
  );
  for (const { space, id } of rows) {
    if (signal?.aborted) break;
    await movePhoto(space, id);
  }
}
async function movePhoto(space, id) {
  // Nothing is locked while the picture is made and sent.
  const { photo } =
    (await one(
      pool,
      `select record->>'photo' as photo from products where space=$1 and id=$2 and ${old}`,
      space,
      id,
    )) || {};
  if (!photo) return;
  const same = createHash("md5").update(photo).digest("hex"),
    // Only if the item still has that photo. The store is locked for a moment, so that
    // nobody saves the item with its old photo in between.
    change = (write) =>
      tx(async (c) => {
        await c.query("select from spaces where id=$1 for update", [space]);
        return (
          (await one(
            c,
            "select from products where space=$1 and id=$2 and md5(record->>'photo')=$3",
            space,
            id,
            same,
          )) && write(c)
        );
      }),
    record = (c, set, value) =>
      c.query(
        "update products set record=" + set + " where space=$1 and id=$2",
        [space, id, value],
      );
  let made;
  try {
    made = await convert(
      Buffer.from(photo.slice(photo.indexOf(",") + 1), "base64"),
      "item",
    );
  } catch (e) {
    if (!e.status) throw e;
    await change((c) => record(c, "record||$3::jsonb", { photoStuck: true }));
    return;
  }
  await keep({ space, purpose: "item", author: "Relay", ...made }, (file) =>
    change(async (c) => {
      const row = await insert(c, file);
      await record(c, "(record-'photo')||$3::jsonb", {
        photos: [{ id: row.id, alt: "" }],
      });
      return row;
    }),
  );
}
// Once an hour, files nothing uses go: item photos and pictures of the store after two days,
// time enough to finish a form that is open, and photos of a booking that was never made after
// one. Each round, what is on the list goes from S3. The items that have a photo are counted,
// although one would do: then the database uses the index item_photos, and not all items each
// time.
export async function tidy(signal) {
  if (
    !(await one(
      pool,
      "select from heartbeat where id=$1 and at>now()-interval '1 hour'",
      beats.tidy,
    ))
  ) {
    await pool.query(
      `delete from media m using spaces s where s.id=m.space and (
         m.purpose='item' and m.added<now()-interval '2 days' and (select count(*) from products p where p.record->'photos' @> jsonb_build_array(jsonb_build_object('id',m.id::text)))=0
         or m.purpose='brand' and m.added<now()-interval '2 days' and not coalesce(m.id::text=any(array[s.config#>>'{draft,logo}',s.config#>>'{draft,icon}',s.config#>>'{draft,cover}',s.config#>>'{live,logo}',s.config#>>'{live,icon}',s.config#>>'{live,cover}']),false)
         or m.purpose='answer' and m.booking is null and m.added<now()-interval '1 day')`,
    );
    await beat(pool, beats.tidy);
  }
  if (!process.env.RELAY_MEDIA_BUCKET) return;
  // Never one that a row still points to, whatever put it on the list.
  await pool.query(
    "delete from media_trash t using media m where m.object_key=t.key",
  );
  await discard(
    (await pool.query("select key from media_trash order by at limit 100"))
      .rows,
    signal,
  );
}
