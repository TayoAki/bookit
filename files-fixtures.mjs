// Pictures and files for files-test.py, which cannot make them itself.
//   node files-fixtures.mjs <folder>    writes them there
//   node files-fixtures.mjs look        says what the picture on its standard input is
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";

if (process.argv[2] === "look") {
  const src = await buffer(process.stdin),
    { width, height, format, exif, icc, orientation, hasAlpha } =
      await sharp(src).metadata(),
    { data, info } = await sharp(src)
      .raw()
      .toBuffer({ resolveWithObject: true }),
    at = (x, y) => [
      ...data.subarray(
        (y * info.width + x) * info.channels,
        (y * info.width + x) * info.channels + info.channels,
      ),
    ],
    colors = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255] },
    name = ([r, g, b]) =>
      Object.keys(colors).find((k) =>
        colors[k].every((v, i) => Math.abs(v - [r, g, b][i]) < 40),
      ) || "white";
  console.log(
    JSON.stringify({
      width,
      height,
      format,
      alpha: hasAlpha,
      // Where it was taken, by which phone, and how it was held.
      told: !!exif || !!icc || !!orientation,
      // Top left, top right, bottom left, bottom right.
      corners: [
        at(9, 9),
        at(info.width - 10, 9),
        at(9, info.height - 10),
        at(info.width - 10, info.height - 10),
      ].map(name),
      see: at(info.width >> 1, info.height >> 1)[3] === 0,
    }),
  );
} else {
  const folder = process.argv[2];
  mkdirSync(folder, { recursive: true });
  const save = (name, bytes) => writeFileSync(join(folder, name), bytes),
    // A corner each in red, green and blue, the fourth white.
    drawn = (w, h) =>
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#fff"/><rect width="${w / 3}" height="${h / 3}" fill="#f00"/><rect x="${(w * 2) / 3}" width="${w / 3}" height="${h / 3}" fill="#0f0"/><rect y="${(h * 2) / 3}" width="${w / 3}" height="${h / 3}" fill="#00f"/></svg>`,
      ),
    exif = {
      IFD0: { Make: "Apple" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "27/1 46/1 0/1" },
    },
    // As a phone held upright saves it: lying on its side, with a note to turn it.
    phone = await sharp(
      await sharp(drawn(2400, 1800))
        .jpeg({ quality: 92 })
        .withExif(exif)
        .toBuffer(),
    )
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 92 })
      .toBuffer();
  save("phone.jpg", phone);
  save("half.jpg", phone.subarray(0, phone.length / 2));
  save("photo.webp", await sharp(drawn(1000, 700)).webp().toBuffer());
  save(
    "logo.png",
    await sharp({
      create: {
        width: 1400,
        height: 700,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: drawn(300, 300), left: 0, top: 0 }])
      .png()
      .toBuffer(),
  );
  save("small.png", await sharp(drawn(120, 90)).png().toBuffer());
  // As many bytes as a photo can have: every dot is another one, like grass from close by.
  save(
    "lawn.jpg",
    await sharp({
      create: {
        width: 3000,
        height: 2000,
        channels: 3,
        noise: { type: "gaussian", mean: 128, sigma: 40 },
      },
    })
      .composite([{ input: drawn(3000, 2000), blend: "multiply" }])
      .jpeg({ quality: 70 })
      .withExif(exif)
      .toBuffer(),
  );
  save(
    "square.png",
    await sharp({
      create: { width: 300, height: 300, channels: 3, background: "#0f0" },
    })
      .png()
      .toBuffer(),
  );
  save(
    "huge.png",
    await sharp({
      create: { width: 9000, height: 9000, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer(),
  );
  save(
    "large.png",
    await sharp({
      create: { width: 6000, height: 5000, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer(),
  );
  save("drawing.svg", drawn(100, 100));
  save("moving.gif", await sharp(drawn(100, 100)).gif().toBuffer());
  save("page.jpg", "<!doctype html><script>alert(1)</script>".repeat(9));
  save("over.jpg", Buffer.concat([phone, Buffer.alloc(10_000_001)]));
  save(
    "paper.pdf",
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
  );
}
