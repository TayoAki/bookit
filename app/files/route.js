import { valid } from "../../server/commercial.mjs";
import { upload, download } from "../../server/object.mjs";
import { randomUUID } from "node:crypto";
import { tx, session, need, one, failure } from "../../server/db.mjs";
export async function POST(req) {
  try {
    need(req.headers.get("origin") === process.env.RELAY_ORIGIN);
    need(
      Number(req.headers.get("content-length")) <= 2000000,
      "File too large.",
      413,
    );
    const src = Buffer.from(await req.arrayBuffer());
    need(
      src.length > 12 && src.length <= 2000000,
      "Choose a PNG or JPEG up to 2 MB.",
      400,
    );
    const mime =
      src.readUInt32BE(0) === 0x89504e47
        ? "image/png"
        : src.readUInt16BE(0) === 0xffd8
          ? "image/jpeg"
          : null;
    need(mime, "PNG or JPEG only.", 400);
    return await tx(async (c) => {
      const s = await session(c, req);
      need(s?.kind === "Owner" && s.space === req.headers.get("workspace"));
      need(
        valid(
          await one(c, "select * from spaces where id=$1 for update", s.space),
        ),
        "Restore subscription first.",
        402,
      );
      const key = process.env.RELAY_MEDIA_BUCKET
        ? s.space + "/" + randomUUID()
        : null;
      if (key) await upload(process.env.RELAY_MEDIA_BUCKET, key, src, mime);
      return Response.json(
        await one(
          c,
          "insert into media(space,mime,src,object_key,bytes) values($1,$2,$3,$4,$5) returning id",
          s.space,
          mime,
          key ? null : src,
          key,
          src.length,
        ),
      );
    });
  } catch (e) {
    return failure(e);
  }
}
export async function GET(req) {
  return tx(async (c) => {
    const r = await one(
      c,
      "select mime,src,object_key from media join spaces s on s.id=space where media.id::text=$1 and (space=$2 or (not s.suspended and s.config->>'published'='true' and (s.state in ('active','internal') or s.state='trialing' and trial>now() or s.state='past_due' and grace>now()) and (s.config->'live'->>'logo'=media.id::text or s.config->'live'->>'icon'=media.id::text)))",
      req.nextUrl.searchParams.get("id"),
      (await session(c, req))?.space || null,
    );
    return r
      ? new Response(r.object_key ? await download(r.object_key) : r.src, {
          headers: {
            "Content-Type": r.mime,
            "X-Content-Type-Options": "nosniff",
          },
        })
      : new Response(null, { status: 404 });
  });
}
