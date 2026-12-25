import { valid, scope, plans } from "../../server/commercial.mjs";
import { download } from "../../server/object.mjs";
import {
  audit,
  failure,
  guard,
  hash,
  hits,
  need,
  needStaff,
  one,
  originOk,
  session,
  tx,
  visitorIp,
} from "../../server/db.mjs";
import {
  MAX,
  convert,
  crewKinds,
  customerMay,
  forPhone,
  insert,
  keep,
  storage,
  uuid,
} from "../../server/media.mjs";
import { signedIn, signedRecords } from "../api/accounts";
import { crewOrders } from "../api/crew";
import { date } from "../lib";
import { KINDS } from "../photos";
import { questionsOf } from "../questions";
export const dynamic = "force-dynamic";
const office = ["Owner", "Manager", "Clerk"];
// A store without the whole of its document, which a page full of pictures would load again
// for each of them. `products` is only how many there are, for valid().
async function store(c, by, value) {
  const w = await one(
    c,
    `select id,slug,config,plan,state,suspended,trial,grace,data->'settings' as settings,
       (select count(*)::int from products where space=spaces.id) as length from spaces where ${by}=$1`,
    value,
  );
  return w && { ...w, data: { products: { length: w.length } } };
}
const live = (w) => w.config.published !== false && valid(w);
// Whether this order is one a crew's login works on. Only that order is loaded.
async function crewHas(c, s, id) {
  const d = await one(
    c,
    `select w.data->'settings' as settings,o.record||jsonb_strip_nulls(jsonb_build_object('status',o.f_status,'start',o.f_start,'end',o.f_end))||jsonb_build_object('id',o.id,'c',o.customer,'lines',
       coalesce((select jsonb_agg(l.record||jsonb_strip_nulls(jsonb_build_object('qty',l.f_qty,'name',l.f_name))||jsonb_build_object('id',l.product) order by seq) from booking_lines l where l.space=o.space and l.booking=o.id),'[]')) as order
       from orders o join spaces w on w.id=o.space where o.space=$1 and o.id=$2`,
    s.space,
    id,
  );
  return (
    !!d && crewOrders({ settings: d.settings, orders: [d.order] }, s).length > 0
  );
}
// One file of an order as its list shows it.
const fields =
  "id,booking,purpose,mime,kind,name,shared,expires::text as expires,author,added";
const shown = (m, s) => ({
  id: m.id,
  pdf: m.mime === "application/pdf",
  kind: m.kind,
  name: m.name,
  expires: m.expires,
  added: m.added,
  mine: m.author === s.email,
  ...(s.kind === "Crew" ? {} : { shared: m.shared, author: m.author }),
});

const forever = "public, max-age=604800, immutable",
  never = "private, no-store";
// Whether this visitor may open a file: how long a browser may keep it, or null.
async function access(c, req, m, w) {
  const { logo, icon, cover } = w.config.live || {},
    accounts = w.settings?.accounts || "Off";
  if (m.purpose === "brand" && live(w) && [logo, icon, cover].includes(m.id))
    return forever;
  const listed =
    m.purpose === "item" &&
    live(w) &&
    (await one(
      c,
      "select from products where space=$1 and f_visible and record->'photos' @> $2::jsonb",
      m.space,
      JSON.stringify([{ id: m.id }]),
    ));
  if (listed && accounts !== "Browse") return forever;
  const s = await session(c, req);
  if (s?.space === m.space) {
    if (w.suspended)
      return m.purpose === "brand" && s.kind === "Owner" ? never : null;
    if (["brand", "item"].includes(m.purpose)) return never;
    if (
      m.booking &&
      (s.kind !== "Crew" ||
        (crewKinds.includes(m.kind) && (await crewHas(c, s, m.booking))))
    )
      return never;
  }
  if (!live(w) || accounts === "Off" || !(listed || (m.shared && m.booking)))
    return null;
  await scope(c, m.space);
  const customers = await signedRecords(c, req, w.slug, m.space);
  return customers &&
    (listed || (await customerMay(c, m.space, customers, m.id)))
    ? never
    : null;
}
async function open(c, req, id, small) {
  const m = await one(
      c,
      "select id,space,purpose,booking,kind,name,shared,mime,object_key from media where id=$1::uuid",
      id,
    ),
    cache = m && (await access(c, req, m, await store(c, "id", m.space)));
  if (!cache) return null;
  if (m.object_key) {
    // Logos and documents have no small copy, the home screen photo has one.
    if (
      small &&
      (m.purpose !== "brand" || m.kind === "cover") &&
      m.mime.startsWith("image/")
    )
      m.object_key += "-s";
  } else
    m.src = (
      await one(
        c,
        `select ${small ? "coalesce(small,src)" : "src"} as src from media where id=$1`,
        id,
      )
    ).src;
  return { ...m, cache };
}
async function list(c, req, q) {
  const s = await session(c, req);
  needStaff(s);
  need(
    !(await store(c, "id", s.space)).suspended,
    "Workspace suspended. Contact support.",
  );
  const whole = (v) => Number.isSafeInteger(v) && v < 2 ** 31;
  // The orders of a customer, who can be on the list more than once.
  if (q.has("customer")) {
    const people = q.getAll("customer").map(Number);
    need(people.every(whole), "Not found.", 404);
    need(s.kind === "Owner");
    const { rows } = await c.query(
      `select booking as order,kind,name,added,$3||id as url from media where space=$1 and purpose in ('order','answer')
         and booking in (select id from orders where space=$1 and customer=any($2::int[])) order by booking,added`,
      [s.space, people, process.env.RELAY_ORIGIN + "/files?id="],
    );
    return { files: rows };
  }
  const number = Number(q.get("order")),
    crew = s.kind === "Crew";
  need(whole(number), "Not found.", 404);
  need(!crew || (await crewHas(c, s, number)), "Order unavailable.", 404);
  const { rows } = await c.query(
    `select ${fields} from media where space=$1 and booking=$2 and purpose in ('order','answer') and ($3::text[] is null or kind=any($3)) order by added desc,id`,
    [s.space, number, crew ? crewKinds : null],
  );
  return { files: rows.map((m) => shown(m, s)) };
}
export async function GET(req) {
  try {
    const q = req.nextUrl.searchParams;
    if (q.has("order") || q.has("customer"))
      return Response.json(await tx((c) => list(c, req, q)), {
        headers: { "Cache-Control": "no-store" },
      });
    // `s` asks for a small copy: 1, or 2 for the smaller one of an item for phones.
    const id = q.get("id") || "",
      size = q.get("s"),
      m =
        uuid.test(id) &&
        (await tx((c) =>
          open(c, req, id.toLowerCase(), ["1", "2"].includes(size)),
        ));
    // The same answer for what is not there and what is not theirs.
    if (!m)
      return new Response(null, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    const read = async () =>
      m.object_key
        ? download(m.object_key).catch((e) => {
            console.error("S3 did not give a file", e.name);
            need(false, "This file cannot be opened right now.", 503);
          })
        : m.src;
    const src = await (size === "2" && m.purpose === "item"
      ? forPhone(m.id, read)
      : read());
    return new Response(src, {
      headers: {
        "Content-Type": m.mime,
        "Cache-Control": m.cache,
        ...(m.mime === "application/pdf"
          ? {
              "Content-Disposition":
                "attachment; filename=\"file.pdf\"; filename*=UTF-8''" +
                encodeURIComponent(
                  (m.name || KINDS[m.kind] || "file").replace(
                    /(\.pdf)?$/i,
                    ".pdf",
                  ),
                ).replace(
                  /['()*]/g,
                  (v) => "%" + v.charCodeAt(0).toString(16).toUpperCase(),
                ),
            }
          : {}),
      },
    });
  } catch (e) {
    const answer = failure(e);
    answer.headers.set("Cache-Control", "no-store");
    return answer;
  }
}

const words = (v, max = 120) =>
  String(v ?? "")
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ")
    .trim()
    .slice(0, max);
const until = (kind, v) => {
  if (kind !== "certificate" || !v) return null;
  need(
    /^\d{4}-\d\d-\d\d$/.test(v) && date(0, v) === v,
    "Check the date the certificate runs out.",
    400,
  );
  return v;
};
const kindOk = (kind) =>
  need(
    kind !== "answer" && Object.hasOwn(KINDS, kind),
    "Choose what it is.",
    400,
  );
const busy = "Too many photos at once. Wait a few minutes and try again.";
// Who may add this file and whether there is room for it. Asked before any of the file is
// read, and again when its row is written.
// `there` is a file of an order that Relay has already: its answer was lost on the way.
async function allowed(c, req, f, bytes = 0) {
  if (f.purpose === "answer") return visitor(c, req, f.store);
  const s = await session(c, req);
  needStaff(s);
  need(s.space === f.workspace, "Workspace changed. Refresh first.", 409);
  const w = await store(c, "id", s.space),
    crew = s.kind === "Crew",
    room = (plans[w.plan]?.[3] ?? Infinity) * 1e9;
  need(valid(w), "Restore subscription first.", 402);
  need(
    f.purpose === "brand"
      ? s.kind === "Owner"
      : f.purpose === "item"
        ? ["Owner", "Manager"].includes(s.kind)
        : office.includes(s.kind) ||
          (crew && ["setup", "damage"].includes(f.kind)),
    "Your role cannot make this change.",
  );
  if (f.purpose === "order") {
    need(
      crew
        ? await crewHas(c, s, f.order)
        : await one(
            c,
            "select from orders where space=$1 and id=$2",
            w.id,
            f.order,
          ),
      "Order unavailable.",
      404,
    );
    const there =
      f.id &&
      (await one(
        c,
        `select ${fields} from media where id=$1 and space=$2 and booking=$3 and author=$4`,
        f.id,
        w.id,
        f.order,
        s.email,
      ));
    if (there) return { w, s, there };
    need(
      (
        await one(
          c,
          "select count(*)::int as n from media where space=$1 and booking=$2",
          w.id,
          f.order,
        )
      ).n < 40,
      "An order can have 40 files. Remove one first.",
      409,
    );
  }
  need(
    (await storage(c, w.id)) + bytes <= room,
    crew
      ? "There is no room for more photos. Tell the office."
      : "Photos and files fill the " +
          room / 1e9 +
          " GB of your plan. Remove some, or choose a larger plan in Business.",
    409,
  );
  return { w, s };
}
// A customer at checkout, before there is a booking. Only stores that ask for a photo take
// one, and nobody can open it until it belongs to a booking.
async function visitor(c, req, slug) {
  const w = slug && (await store(c, "slug", slug));
  need(w && live(w), "Store offline", 404);
  need(w.settings.open, "Bookings are paused.");
  need(
    questionsOf(w.settings).some((q) => q.kind === "Photo"),
    "This store does not ask for photos.",
  );
  await scope(c, w.id);
  if (["Browse", "Checkout"].includes(w.settings.accounts))
    need((await signedIn(c, req, w.slug)) != null, "Sign in to continue.", 401);
  need(
    (
      await one(
        c,
        "select count(*)::int as n from media where space=$1 and purpose='answer' and booking is null",
        w.id,
      )
    ).n < 200,
    "Photos cannot be added right now. Book without it and send it to us later.",
    409,
  );
  return { w };
}
// The file itself, given up on as soon as it is too large: what the browser says about its
// size may not be true.
async function body(req) {
  const large = "This file is over 10 MB. Choose a smaller one.",
    parts = [];
  let size = 0;
  need(!(Number(req.headers.get("content-length")) > MAX), large, 413);
  for await (const part of req.body || []) {
    size += part.length;
    need(size <= MAX, large, 413);
    parts.push(part);
  }
  need(size, "Choose a file.", 400);
  return Buffer.concat(parts);
}
async function add(req) {
  const head = (k) => req.headers.get(k) || "",
    f = {
      purpose: head("purpose") || "brand",
      workspace: head("workspace"),
      store: req.nextUrl.searchParams.get("store"),
      order: Number(head("order")),
      kind: head("kind"),
      // The browser names a file of an order, so that one it sends again is not there twice.
      id: uuid.test(head("id")) ? head("id") : null,
    },
    open = f.purpose === "answer";
  need(
    open
      ? await originOk(req)
      : head("origin") && head("origin") === process.env.RELAY_ORIGIN,
    "Invalid origin",
  );
  need(
    ["brand", "item", "order", "answer"].includes(f.purpose),
    "Choose what it is.",
    400,
  );
  const row = { purpose: f.purpose };
  if (f.purpose === "order") {
    kindOk(f.kind);
    need(
      Number.isSafeInteger(f.order) && f.order > 0 && f.order < 2 ** 31,
      "Order unavailable.",
      404,
    );
    let name = "";
    try {
      name = decodeURIComponent(head("name"));
    } catch {}
    Object.assign(row, {
      id: f.id,
      booking: f.order,
      kind: f.kind,
      name: words(name),
      expires: until(f.kind, head("expires")),
    });
  } else if (open) row.kind = "answer";
  else if (f.purpose === "brand" && f.kind === "cover") row.kind = f.kind;
  // Nothing stays locked while a phone sends, the picture is made or S3 answers.
  let { w, s, there } = await tx((c) => allowed(c, req, f));
  if (there) return shown(there, s);
  if (open) {
    const ip = visitorIp(req);
    need(
      ip == null || (await hits("photo:" + w.id + ":" + hash(ip))) <= 20,
      busy,
      429,
    );
    need((await hits("photos:" + w.id)) <= 60, busy, 429);
  } else need((await hits("files:" + s.who)) <= 120, busy, 429);
  const made = await convert(await body(req), f.purpose, row.kind);
  Object.assign(row, made, {
    space: w.id,
    shared: s && s.kind !== "Crew" && row.kind && head("shared") === "1",
    author: s ? s.email : "Customer",
  });
  const saved = await keep(row, (file) =>
    tx(async (c) => {
      // One at a time for each store, so that its limits hold.
      await c.query(
        "select pg_advisory_xact_lock(hashtextextended('media/'||$1,0))",
        [w.id],
      );
      ({ there } = await allowed(c, req, f, made.bytes));
      if (there) return;
      const m = await insert(c, file, fields);
      if (s)
        await audit(
          c,
          w.id,
          s.email,
          m.booking
            ? "Added a file to #" + m.booking
            : "Added a picture for " +
                (m.purpose === "item" ? "an item" : "the store page"),
        );
      return m.booking ? shown(m, s) : { id: m.id };
    }),
  );
  return saved || shown(there, s);
}
// Changing what is known about a file of an order, or removing it.
async function change(req, b) {
  await guard(req, b);
  return tx(async (c) => {
    const s = await session(c, req);
    needStaff(s);
    need(s.space === b.workspace, "Workspace changed. Refresh first.", 409);
    need(
      valid(await store(c, "id", s.space)),
      "Restore subscription first.",
      402,
    );
    const crew = s.kind === "Crew";
    need(
      ["update", "remove"].includes(b.op) &&
        (office.includes(s.kind) || (crew && b.op === "remove")),
      "Your role cannot make this change.",
    );
    const m =
      uuid.test(b.id) &&
      (await one(
        c,
        `select ${fields} from media where space=$1 and id=$2 and purpose in ('order','answer') and booking is not null for update`,
        s.space,
        b.id,
      ));
    need(
      m &&
        (!crew || (m.author === s.email && (await crewHas(c, s, m.booking)))),
      "This file is no longer here.",
      404,
    );
    if (b.op === "remove") {
      await c.query("delete from media where id=$1", [m.id]);
      await audit(c, s.space, s.email, "Removed a file from #" + m.booking);
      return {};
    }
    const kind =
      m.purpose === "answer" || b.kind === undefined ? m.kind : b.kind;
    if (m.purpose === "order") kindOk(kind);
    const after = await one(
      c,
      `update media set kind=$2,name=$3,shared=$4,expires=$5 where id=$1 returning ${fields}`,
      m.id,
      kind,
      b.name === undefined ? m.name : words(b.name),
      b.shared === undefined ? m.shared : b.shared === true,
      until(kind, b.expires === undefined ? m.expires : b.expires),
    );
    await audit(c, s.space, s.email, "Changed a file of #" + m.booking);
    return shown(after, s);
  });
}
export async function POST(req) {
  try {
    return Response.json(
      req.headers.get("content-type")?.startsWith("application/json")
        ? await change(req, await req.json())
        : await add(req),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
