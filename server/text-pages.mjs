// The rest of texts: the history and buttons on an order and a customer (/texts), who can be
// told that somebody is on the way, and what Twilio calls (/text-hook).
import {
  audit,
  brief,
  failure,
  guard,
  hash,
  hits,
  need,
  one,
  pool,
  session,
  tx,
  visitorIp,
} from "./db.mjs";
import { valid } from "./commercial.mjs";
import { row } from "./connections.mjs";
import { notifyOwners } from "./jobs.mjs";
import { clock } from "./letters.mjs";
import {
  agreeByStaff,
  consentOf,
  mayText,
  numberOf,
  orderOf,
  personOf,
  STOPPED,
  textId,
  textNow,
  whoMay,
  whyNot,
} from "./texts.mjs";
import { account, proven } from "./text-account.mjs";
import { learnFrom, noMore, sendOne, unlinked } from "./text-send.mjs";
import { timeText } from "./text-card.mjs";
import { signed } from "./twilio.mjs";
import { crewSees } from "../app/api/crew.js";
import { date, total } from "../app/lib.js";
import { phoneText } from "../app/phone.js";
import { canOnWay, meaning, textKinds, textSetup } from "../app/texts.js";
import { words } from "../app/words.js";

const desk = ["Owner", "Manager", "Clerk"],
  legs = ["out", "back"];
const staff = async (c, req, kinds) => {
  const s = await session(c, req);
  need(s, "Staff access required", 401);
  need(kinds.includes(s.kind), "Your role cannot open this.");
  return s;
};
const load = (c, id, lock = "") =>
  one(c, `select ${brief} from spaces s where id=$1` + lock, id);
const reply = (body) =>
  Response.json(body, { headers: { "Cache-Control": "no-store" } });

// ---- What staff see
const shown = (w) => (t) => ({
  id: t.ref,
  kind: t.kind,
  name: textKinds[t.kind]?.name || t.kind,
  // One that waits still has its payment link.
  body: t.body.replace(/https?:\/\/\S+/g, "[link]"),
  state: t.state,
  why: t.detail || "",
  parts: t.parts,
  // "Waiting" says until when, if that is not a matter of seconds.
  due:
    t.state === "queued" && new Date(t.due) - Date.now() > 90000
      ? timeText(w, t.due)
      : "",
  at: t.sent || t.created,
});
const history = async (c, w, where, ...args) =>
  (
    await c.query(
      `select * from texts where space=$1 and (${where}) order by created desc,kind='hello',id desc limit 100`,
      [w.id, ...args],
    )
  ).rows.map(shown(w));
// How one text fares, for the person who pressed the button. A crew hears only whether it
// went.
const outcome = (w, t, crew) =>
  t && {
    state: t.state,
    at: timeText(w, t.sent || t.tried || t.created),
    ...(crew ? {} : { why: t.detail || "" }),
  };
const known = (c, id) => one(c, "select * from texts where id=$1", id);
const owes = (o) =>
  ["Reserved", "Out", "Returned"].includes(o.status) && total(o) > o.paid;

export async function textsGet(req) {
  try {
    const q = req.nextUrl.searchParams;
    return await tx(async (c) => {
      const s = await staff(c, req, [...desk, "Viewer"]),
        w = await load(c, s.space),
        r = await row(c, w.id, "texts"),
        used = !!r && r.state !== "off",
        view = { space: w.id, edit: s.kind !== "Viewer" };
      if (q.has("order")) {
        const o = await orderOf(c, w.id, Number(q.get("order")) || 0);
        need(o, "Order unavailable.", 404);
        const list = await history(c, w, "booking=$2", o.id);
        if (!used) return reply({ ...view, list });
        const person = await personOf(c, w.id, o.c),
          { today } = clock(w),
          leg = legs.find((leg) => canOnWay(o, leg, today));
        return reply({
          ...view,
          list,
          onway: leg && {
            leg,
            why: await whyNot(c, w, r, "onway", person),
            sent: outcome(w, await known(c, textId.onway(w, o, leg))),
          },
          balance: owes(o) && {
            why: await whyNot(c, w, r, "balance", person),
            sent: outcome(w, await known(c, textId.balance(w, o))),
          },
        });
      }
      const p = await personOf(c, w.id, Number(q.get("customer")) || 0);
      need(p, `${words(w.data.settings).Person} unavailable.`, 404);
      const phone = numberOf(w, p.phone),
        list = await history(
          c,
          w,
          "customer=$2 or phone=$3",
          p.id,
          phone || "-",
        );
      if (!used) return reply({ ...view, list });
      const v = phone && (await consentOf(c, w.id, phone)),
        no = v?.stopped || v?.said?.[p.id]?.no;
      return reply({
        ...view,
        list,
        ask: true,
        phone: p.phone || "",
        // What this number said: yes, no, stop (only they can undo that) or nothing yet.
        answer: !String(p.phone || "").trim()
          ? "none"
          : !phone
            ? "unread"
            : mayText(v, p.id)
              ? "yes"
              : no
                ? v.stopped && v.via === STOPPED
                  ? "stop"
                  : "no"
                : "ask",
        since: no || v?.consent,
        source: no ? (v.stopped ? v.via : "My bookings") : v?.source,
        by: no ? "" : v?.by,
        wording: no ? "" : v?.wording,
        number: phoneText(r.data.number),
      });
    });
  } catch (e) {
    return failure(e);
  }
}

export async function textsPost(req) {
  try {
    const b = await req.json();
    await guard(req, b);
    need(
      ["agree", "refuse", "balance", "onway"].includes(b.op),
      "Invalid action",
      400,
    );
    // `look` only asks how a text of before fares. It writes nothing.
    need(!b.look || b.op === "onway", "Invalid action", 400);
    const done = await tx(async (c) => {
      const s = await staff(
        c,
        req,
        b.op === "onway" ? [...desk, "Crew"] : desk,
      );
      need(s.space === b.space, "Workspace changed. Refresh first.", 409);
      // Nobody can change the order or the customer between looking and writing.
      const w = await load(c, s.space, b.look ? "" : " for update of s"),
        r = await row(c, w.id, "texts"),
        our = words(w.data.settings);
      need(
        valid(w),
        "Subscription expired. Open Business to restore access.",
        402,
      );
      if (["agree", "refuse"].includes(b.op)) {
        need(r && r.state !== "off", "Connect Twilio first.", 409);
        const person = await personOf(c, w.id, Number(b.customer) || 0);
        need(person, `${our.Person} unavailable.`, 404);
        need(
          (person.phone || "") === b.phone,
          "The phone number changed. Look again.",
          409,
        );
        const phone = numberOf(w, person.phone);
        need(phone, "Relay cannot read this phone number.", 400);
        if (b.op === "agree") {
          const how = String(b.how || "")
            .replace(/[\p{Cc}]+/gu, " ")
            .trim()
            .slice(0, 300);
          need(how, "Write down how they agreed.", 400);
          const v = await agreeByStaff(c, w, {
            phone,
            person,
            wording: how,
            by: s.email,
          });
          need(
            mayText(v, person.id),
            "They replied STOP. They have to text START to " +
              phoneText(r.data.number) +
              " to get texts again.",
            409,
          );
        } else await noMore(c, w.id, phone, "Removed by " + s.email);
        await audit(
          c,
          w.id,
          s.email,
          b.op === "agree" ? "Agreed to texts" : "Wants no texts",
        );
        return { body: {} };
      }
      const o = await orderOf(c, w.id, Number(b.id) || 0),
        leg = legs.includes(b.leg) ? b.leg : "out",
        { today } = clock(w);
      need(
        o &&
          (s.kind !== "Crew" ||
            crewSees({ settings: w.data.settings, orders: [o] }, s, o, leg)),
        "Order unavailable.",
        404,
      );
      // Pressed before, on another phone or in an older page: say what became of it.
      const before = await known(c, textId[b.op](w, o, leg));
      if (before) return { id: before.id, w, s, look: b.look };
      // The page only asks how it fares.
      need(!b.look, "Nothing was sent.", 404);
      need(
        b.op === "onway" ? canOnWay(o, leg, today) : owes(o),
        b.op === "onway"
          ? "This order has no stop to be on the way to today."
          : "Nothing is owed on this order.",
        409,
      );
      const person = await personOf(c, w.id, o.c),
        why = await whyNot(c, w, r, b.op, person);
      need(
        !why,
        s.kind === "Crew"
          ? `Relay cannot text this ${our.person}. Text them from your own phone.`
          : why,
        409,
      );
      const keys = o.payKeys,
        id = await textNow(c, w, r, b.op, { o, person, leg });
      // The payment link in it works from now on.
      if (o.payKeys !== keys)
        await c.query(
          "update orders set record=record||jsonb_build_object('payKeys',$3::jsonb) where space=$1 and id=$2",
          [w.id, o.id, JSON.stringify(o.payKeys)],
        );
      await audit(
        c,
        w.id,
        s.email,
        (b.op === "onway" ? "Texted on our way" : "Texted the balance") +
          " #" +
          o.id,
      );
      return { id, w, s };
    });
    // Not for the worker's next round: someone is standing at the van.
    return reply(
      done.id
        ? {
            sent: outcome(
              done.w,
              await (done.look ? known(pool, done.id) : sendOne(done.id)),
              done.s.kind === "Crew",
            ),
          }
        : done.body,
    );
  } catch (e) {
    return failure(e);
  }
}

// For the run sheet and the crew's page: who can be told today that somebody is
// on the way, and who was. Null while the store does not do that.
export async function onwayView(c, w, orders) {
  const r = await row(c, w.id, "texts");
  if (r?.state !== "on" || !textSetup(r.data, "onway").on) return null;
  const { today } = clock(w),
    tomorrow = date(1, today),
    recent = date(-7, today),
    jobs = orders.flatMap((o) =>
      !o.delivery || o.start > tomorrow || o.end < recent
        ? []
        : legs.map((leg) => [o, leg]),
    ),
    ids = new Map(
      jobs.map(([o, leg]) => [textId.onway(w, o, leg, today), [o.id, leg]]),
    ),
    ready = new Set(
      jobs.filter(([o, leg]) => canOnWay(o, leg, today)).map(([o]) => o.c),
    ),
    numbers = new Map(
      w.data.people
        .filter((p) => ready.has(p.id))
        .map((p) => [p.id, numberOf(w, p.phone)]),
    ),
    can = await whoMay(c, w.id, numbers),
    sent = {};
  for (const t of (
    await c.query("select * from texts where id=any($1::text[])", [
      [...ids.keys()],
    ])
  ).rows) {
    const [id, leg] = ids.get(t.id);
    (sent[id] ??= {})[leg] = outcome(w, t, true);
  }
  return {
    // As "12/out": the order and which leg of it.
    can: jobs
      .filter(([o, leg]) => canOnWay(o, leg, today) && can(o.c))
      .map(([o, leg]) => o.id + "/" + leg),
    sent,
  };
}

// ---- What Twilio calls: how a text fared (with `t`, the ref of the row), and what people
// text back. Whoever cannot sign it with the store's own Auth Token learns nothing.
const LIMIT = 16384;
async function read(req) {
  let text = "";
  const decoder = new TextDecoder();
  for await (const part of req.body || []) {
    text += decoder.decode(part, { stream: true });
    if (text.length > LIMIT) return null;
  }
  return Object.fromEntries(new URLSearchParams(text));
}
const xml = (v) =>
  v.replace(
    /[<>&"']/g,
    (k) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[k],
  );
const answer = (said) =>
  new Response(
    '<?xml version="1.0" encoding="UTF-8"?><Response>' +
      (said ? "<Message>" + xml(said) + "</Message>" : "") +
      "</Response>",
    { headers: { "Content-Type": "text/xml; charset=utf-8" } },
  );
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function textHook(req) {
  const q = req.nextUrl.searchParams,
    space = q.get("s"),
    ref = q.get("t");
  try {
    const f = await read(req),
      { r, a } =
        f && uuid.test(space || "")
          ? await account(pool, space).catch(() => ({}))
          : {};
    if (
      !a ||
      f.AccountSid !== a.sid ||
      !signed(
        a.token,
        // The address Relay gave Twilio, whatever a proxy made of it on the way.
        process.env.RELAY_ORIGIN + req.nextUrl.pathname + req.nextUrl.search,
        f,
        req.headers.get("x-twilio-signature"),
      )
    ) {
      // Only what is refused counts: nobody can use up the store's share of STOP replies.
      const ip = visitorIp(req);
      return new Response(null, {
        status: ip && (await hits("text-hook:" + hash(ip))) > 60 ? 429 : 403,
      });
    }
    if (ref) {
      if (uuid.test(ref)) await fared(space, r, ref, f);
      return answer();
    }
    return answer(await heard(space, r, f));
  } catch (e) {
    console.error("Texts: a call from Twilio failed", e.code || e.name);
    // Twilio tries the other address of the number, or shows it in its log.
    return new Response(null, { status: 500 });
  }
}
const steps = {
  sent: "sent",
  delivered: "delivered",
  read: "delivered",
  undelivered: "failed",
  failed: "failed",
};
// Reports can arrive in any order, and before Relay itself knows that the text went.
async function fared(space, r, ref, f) {
  const state = steps[String(f.MessageStatus || f.SmsStatus).toLowerCase()],
    sid = f.MessageSid || f.SmsSid,
    code = Number(f.ErrorCode) || null;
  if (!state || !sid) return;
  const t = await one(
    pool,
    "select * from texts where space=$1 and ref=$2",
    space,
    ref,
  );
  if (!t || (t.provider && t.provider !== sid)) return;
  // Not what the store's new number says about the one it had before.
  const current = !f.From || f.From === r.data.number;
  const { words: why } =
    state !== "failed"
      ? {}
      : current
        ? await learnFrom(t, code)
        : { words: "It did not arrive." };
  await pool.query(
    `update texts set state=$3,provider=$4,code=$5,detail=$6,sent=coalesce(sent,now()),body=${unlinked}
       where space=$1 and ref=$2 and (provider is null or provider=$4)
         and (state in ('queued','sending','skipped') or (state='sent' and $3<>'sent') or (state='failed' and provider is null))`,
    [space, ref, state, sid, state === "failed" ? code : null, why || null],
  );
  if (state === "delivered" && t.kind === "test" && current)
    await proven(space, { quiet: true });
}
// The customer with this number who was added last.
async function whose(c, w, phone) {
  const { rows } = await c.query(
    `select id,f_name as name,f_phone as phone from customers
       where space=$1 and regexp_replace(f_phone,'[^0-9]','','g') like '%'||$2 order by id desc`,
    [w.id, phone.slice(-7)],
  );
  return rows.find((p) => numberOf(w, p.phone) === phone);
}
// What somebody texted. Returns what Relay answers, if anything: Twilio itself answers the
// plain words STOP, START and HELP.
async function heard(space, r, f) {
  const from = String(f.From || ""),
    sid = f.MessageSid || f.SmsMessageSid || f.SmsSid,
    said = String(f.Body || "")
      .slice(0, 1600)
      .trim();
  if (!/^\+[1-9]\d{7,14}$/.test(from) || !sid) return;
  // The store's Twilio account may be set to other words than these.
  let means =
    { STOP: "stop", START: "start", HELP: "help" }[f.OptOutType] ||
    meaning(said);
  // Twilio may send the same one twice: `fresh` is false then, and owners hear of it once.
  const { w, person, fresh } = await tx(async (c) => {
    const w = await load(c, space),
      person = await whose(c, w, from),
      before = await consentOf(c, space, from);
    if (means === "yes") means = before?.stopped ? "start" : "";
    const { rowCount } = await c.query(
      "insert into texts(id,space,phone,customer,kind,body,state,provider,sent) values($1,$2,$3,$4,'reply',$5,'received',$6,now()) on conflict do nothing",
      [
        [space, sid].join("/"),
        space,
        from,
        person?.id ?? null,
        said || (Number(f.NumMedia) ? "[picture]" : ""),
        sid,
      ],
    );
    // Only the first time: an old START that comes again must not undo a later STOP.
    if (rowCount && ["stop", "asked"].includes(means))
      await noMore(c, space, from, STOPPED);
    if (rowCount && means === "start")
      await c.query(
        `insert into text_consents(space,phone,consent,source,wording) values($1,$2,now(),'Texted START',$3)
         on conflict(space,phone) do update set stopped=null,via=null,consent=coalesce(text_consents.consent,excluded.consent),
           source=coalesce(text_consents.source,excluded.source),wording=coalesce(text_consents.wording,excluded.wording),
           said=coalesce((select jsonb_object_agg(s.key,s.value-'no') from jsonb_each(text_consents.said) s),'{}')`,
        [space, from, said],
      );
    return { w, person, fresh: !!rowCount };
  });
  const store = w.data.settings.name;
  if (means === "help")
    return (
      store +
      ": texts about your booking. " +
      (r.data.call ? "Call " + r.data.call + ". " : "") +
      "Reply STOP to stop."
    );
  // A number that is not the one Relay uses only counts for STOP: the store may have it for
  // something else.
  const other = f.To !== r.data.number;
  if (["", "asked"].includes(means) && fresh && !other) {
    if ((await hits(["reply", space, hash(from)].join(":"))) <= 5)
      await tx((c) =>
        notifyOwners(
          c,
          w,
          "Text from " + (person?.name || phoneText(from)),
          "“" +
            (said || "They sent a picture. Look at it in Twilio.") +
            "”\n\n" +
            (means === "asked"
              ? "Relay took this as asking for no more texts, and sends them none."
              : "Relay does not answer texts.") +
            " Call or text them from your own phone: " +
            phoneText(from),
        ),
      );
  }
  // A guess, so easy to undo.
  if (means === "asked" && !other)
    return (
      store +
      ": you will not get more texts. Reply START if you still want them."
    );
}
