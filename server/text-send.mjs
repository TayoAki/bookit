// Sends the texts that are queued. Twilio cannot recognise a text it already got, so a row is
// "sending" before Relay calls, and when no answer comes Relay reads Twilio's own list before
// it ever sends again.
import { brief, one, pool } from "./db.mjs";
import { valid, validStore } from "./commercial.mjs";
import {
  balanceNow,
  consentOf,
  datesOf,
  known,
  mayText,
  numberOf,
  orderOf,
  personOf,
  refuse,
  STOPPED,
  textOpening,
  whyNoTexts,
} from "./texts.mjs";
import {
  account,
  checkAgain,
  faulty,
  hookUrl,
  unready,
} from "./text-account.mjs";
import { clock } from "./letters.mjs";
import { sendMessage, sentTo, textProblem } from "./twilio.mjs";
import { asks, total } from "../app/lib.js";
import { words } from "../app/words.js";
export const LOST = "Relay could not find out whether it went out.";
// A payment link must not stay readable in the history.
export const unlinked =
  "regexp_replace(body,'https?://[^[:space:]]+','[link]','g')";
// Someone at the store pressed a button and waits for it: it goes whatever the hour.
const atOnce = (t) =>
  ["onway", "test"].includes(t.kind) || t.id.includes("/balance/hand/");
// Why a text that waited is not true any more, or "".
export function stale(t, o, person, w, at = Date.now()) {
  if (["hello", "test"].includes(t.kind)) return "";
  if (!o || !person) return "The booking is gone.";
  const our = words(w.data.settings);
  if (numberOf(w, person.phone) !== t.phone)
    return `The ${our.whose("person")} phone number changed.`;
  const now = clock(w, at);
  if (o.status === "Canceled") return "The booking was canceled first.";
  if (t.kind === "onway")
    return at - new Date(t.created) > 30 * 60000
      ? "It could not go out in time."
      : "";
  if (t.kind === "balance")
    return asks(o) || (total(o) > (o.paid || 0) && atOnce(t))
      ? ""
      : "The balance was paid first.";
  if (t.kind === "overdue")
    return o.status !== "Out"
      ? `The ${our.things} came back first.`
      : o.end < now.today
        ? ""
        : "The return changed first.";
  if (o.status !== "Reserved")
    return o.status === "Out"
      ? `The ${our.person} already had the ${our.things}.`
      : "The booking is not confirmed any more.";
  if (t.kind === "tomorrow")
    return o.start === now.tomorrow
      ? ""
      : "It could not go out the day before.";
  return o.start < now.today
    ? `The ${our.booking} had already started.`
    : t.about && t.about !== datesOf(o)
      ? "The dates changed first."
      : "";
}
const settled = (t, change) =>
  one(
    pool,
    `update texts set state=$3,detail=$4,code=$5,due=coalesce($6,due),tries=$7,provider=coalesce(provider,$8),parts=coalesce(parts,$9),
       sent=case when $3='sent' then coalesce(sent,now()) else sent end,
       body=case when $3 in ('sent','failed','skipped') then ${unlinked} else body end
     where id=$1 and state='sending' and tries=$2 returning *`,
    t.id,
    t.tries,
    change.state,
    change.detail ?? null,
    change.code ?? null,
    change.due ?? null,
    change.tries ?? t.tries,
    change.provider ?? null,
    change.parts ?? null,
  );
// Sends one row, or finds out that it must not go. Returns the row as it is then. Safe to
// call from anywhere at any time: whoever takes the row first sends it.
export async function sendOne(id, { signal } = {}) {
  const began = Date.now(),
    t = await one(
      pool,
      "update texts set state='sending',tries=tries+1,tried=now(),due=now()+interval '1 minute' where id=$1 and state='queued' returning *",
      id,
    );
  if (!t) return known(pool, id);
  // Back in the queue as if nothing had happened.
  const hold = (due) =>
    settled(t, { state: "queued", tries: t.tries - 1, due });
  let w, a, r;
  try {
    // All of it is asked again now: hours may have passed since it was queued.
    w = await one(pool, `select ${brief} from spaces s where id=$1`, t.space);
    const o = t.booking && (await orderOf(pool, t.space, t.booking)),
      person = t.customer && (await personOf(pool, t.space, t.customer));
    if (t.kind !== "test") {
      const v = await consentOf(pool, t.space, t.phone),
        why = mayText(v, t.customer)
          ? stale(t, o, person, w)
          : whyNoTexts(v, t.customer);
      if (why) return await settled(t, { state: "skipped", detail: why });
      const next = !atOnce(t) && textOpening(w);
      if (next || !valid(w)) return await hold(next);
      // One that waited names what is left to pay now.
      if (t.kind === "balance" && t.about && t.about !== balanceNow(w, o)) {
        t.body = t.body.replace(t.about, () => balanceNow(w, o));
        await pool.query("update texts set body=$2,about=$3 where id=$1", [
          t.id,
          t.body,
          balanceNow(w, o),
        ]);
      }
    }
    try {
      ({ a, r } = await account(pool, t.space));
    } catch (e) {
      console.error("Texts: the Auth Token cannot be read", e.code || e.name);
      await faulty(t.space, "key");
      return await hold();
    }
    if (!a || (t.kind !== "test" && r.state !== "on")) return await hold();
  } catch (e) {
    await hold();
    throw e;
  }
  // Slower than the minute after which another worker may look at this row.
  if (Date.now() - began > 40000) return hold();
  try {
    const m = await sendMessage(
      a,
      {
        To: t.phone,
        From: r.data.number,
        Body: t.body,
        SmartEncoded: "true",
        ValidityPeriod: t.kind === "onway" ? "1800" : "14400",
        StatusCallback: hookUrl(t.space, t.ref),
      },
      { signal },
    );
    // Without its id nobody can tell later which one it was: ask for the list.
    if (!m.sid) return known(pool, t.id);
    return (
      (await settled(t, {
        state: "sent",
        provider: m.sid,
        parts: Number(m.num_segments) || null,
      })) || known(pool, t.id)
    );
  } catch (e) {
    if (!e.twilio) throw e;
    // It may have gone. The row stays as it is, and the next round looks for it.
    if (!e.sure) return known(pool, t.id);
    if (!e.http || e.http === 429 || e.code === 20429)
      return t.tries >= 6
        ? settled(t, { state: "failed", detail: "Twilio did not answer." })
        : settled(t, {
            state: "queued",
            due: new Date(Date.now() + 2 ** (t.tries - 1) * 60000),
          });
    return refused(t, e.code);
  }
}
// No more texts to this number, not even the ones that wait.
export async function noMore(c, space, phone, via) {
  await refuse(c, space, phone, via);
  await c.query(
    `update texts set state='skipped',detail=$3,body=${unlinked} where space=$1 and phone=$2 and state='queued' and kind<>'test'`,
    [space, phone, whyNoTexts({ stopped: true, via })],
  );
}
// What an error says about more than this one text: the account or the number, which stops
// every text until the owner has put it right, or the person, who replied STOP.
export async function learnFrom(t, code) {
  const { whose, words: why } = textProblem(code),
    stops = ["token", "number", "account"].includes(whose);
  if (stops) await faulty(t.space, whose);
  else if (["approval", "trial"].includes(whose)) await unready(t.space, whose);
  if (code === 21610) await noMore(pool, t.space, t.phone, STOPPED);
  return { stops, words: why };
}
// Twilio said no at once. When nothing can go out, the text waits with the others.
async function refused(t, code) {
  const { stops, words: why } = await learnFrom(t, code);
  return stops && t.kind !== "test"
    ? settled(t, { state: "queued", tries: t.tries - 1 })
    : settled(t, { state: "failed", code, detail: why });
}
const letters = (v) =>
  String(v)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
// A row that has been "sending" for a minute: Twilio did not answer, or the worker died. If
// the text is on Twilio's list it went. Only if it is not, it goes back in the queue.
async function lookUp(id, { signal }) {
  const t = await one(
    pool,
    "update texts set due=now()+interval '1 minute' where id=$1 and state='sending' and due<=now() returning *",
    id,
  );
  if (!t) return;
  let list;
  try {
    const { a } = await account(pool, t.space);
    if (!a)
      return await settled(t, {
        state: "failed",
        detail: LOST,
      });
    list = await sentTo(a, t.phone, { signal });
  } catch (e) {
    if (!e.twilio)
      console.error("Texts: no answer about a text", e.code || e.name);
    else if (e.sure && textProblem(e.code).whose === "token")
      await faulty(t.space, "token");
    return;
  }
  const taken = new Set(
      (
        await pool.query(
          "select provider from texts where space=$1 and phone=$2 and provider is not null and id<>$3",
          [t.space, t.phone, t.id],
        )
      ).rows.map((v) => v.provider),
    ),
    m = list.find(
      (v) =>
        !taken.has(v.sid) &&
        !String(v.direction).startsWith("inbound") &&
        // Two clocks: theirs may be a little behind ours.
        Date.parse(v.date_created) >= new Date(t.tried) - 120000 &&
        // A trial account puts words of Twilio's own in front.
        letters(v.body).endsWith(letters(t.body)),
    );
  await (m
    ? settled(t, {
        state: "sent",
        provider: m.sid,
        parts: Number(m.num_segments) || null,
      })
    : settled(t, { state: "queued", due: new Date() }));
}
// The worker's part: 10 a store and 50 a round, until its time is up.
export async function sendTexts(signal) {
  await checkAgain(signal);
  await pool.query(
    `update texts set state='skipped',detail='Texts were not working then.',body=${unlinked} where state='queued' and due<now()-interval '24 hours'`,
  );
  await pool.query(
    `update texts set state='failed',detail='${LOST}',body=${unlinked} where state='sending' and tried<now()-interval '24 hours'`,
  );
  const seen = [],
    stores = {};
  while (seen.length < 50 && !signal?.aborted) {
    const t = await one(
      pool,
      `select t.id,t.space,t.state from texts t join spaces s on s.id=t.space left join connections c on c.space=t.space and c.kind='texts'
         where t.state in ('queued','sending') and t.due<=now() and (t.state='sending' or t.kind='test' or c.state='on' and ${validStore})
           and not t.id=any($1::text[]) and not t.space=any($2::uuid[])
         order by t.due,t.kind='hello' desc,t.created,t.kind='balance',t.id limit 1`,
      seen,
      Object.keys(stores).filter((k) => stores[k] >= 10),
    );
    if (!t) break;
    seen.push(t.id);
    stores[t.space] = (stores[t.space] || 0) + 1;
    await (t.state === "queued" ? sendOne : lookUp)(t.id, { signal });
  }
}
