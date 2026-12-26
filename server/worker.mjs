import { pathToFileURL } from "node:url";
import { backup } from "./backup.mjs";
import { brief, pool, tx, one, local, beat, beats } from "./db.mjs";
import { sweep } from "./jobs.mjs";
import { askAgain, unsettled } from "./cards.mjs";
import { STRANGE } from "./hooks.mjs";
import { sweepAgreements } from "./agreements.mjs";
import { announce } from "./announcements.mjs";
import { MISSED, fresh, remind, stale, waits } from "./emails.mjs";
import { tellStanding } from "./standing.mjs";
import { contact } from "./contacts.mjs";
import { lacks, mailStuck, missing, OUTDATED, saySettings } from "./checks.mjs";
import { checkStoreDomains } from "./domains.mjs";
import { sendTexts } from "./text-send.mjs";
import { orderOf } from "./texts.mjs";
import { keepSites } from "./stats.mjs";
import { movePhotos, tidy } from "./media.mjs";
import { sweepQuickbooks } from "./quickbooks.mjs";
import { keepSquare } from "./square-account.mjs";
import { lookAtMoney, squareRound } from "./square-news.mjs";
import {
  checkSenders,
  lastTry,
  letterKey,
  ownSender,
  refuse,
  triedFrom,
} from "./sending.mjs";
import {
  deliver,
  delivery,
  quotaReached,
  sender,
  senderRejected,
} from "../app/api/delivery.js";
import { emailKinds, validEmail } from "../app/emails.js";
// Emails that are not kept, and what stays of the others: their text without its links,
// which open a customer's payment page.
const passing = "(kind is null or kind in ('account','test'))",
  unlinked = "regexp_replace(body,'https?://[^[:space:]]+','[link]','g')",
  // A try sets the time of the next one, so an email that is tried counts from its start.
  expired =
    "(due<now()-interval '7 days' or (tries between 1 and 5 and created<now()-interval '7 days'))";
const OFFERS_A_ROUND = 10;
// Tells the operator, once an hour at most, or once a day with `daily`. `why` is what went
// wrong this time. It does not make it another alert.
async function alert(kind, { why = "", daily } = {}) {
  console.error(
    "Relay needs attention",
    kind + (why && ": " + why.replace(/\s+/g, " ")),
  );
  if (!process.env.RELAY_ALERT_EMAIL || !delivery()) return;
  const id = kind + new Date().toISOString().slice(0, daily ? 10 : 13);
  if (
    await one(
      pool,
      "insert into alert_log(id) values($1) on conflict do nothing returning id",
      id,
    )
  )
    // An alert that cannot be sent must not stop the rest of this worker cycle.
    await deliver({
      code: id,
      email: process.env.RELAY_ALERT_EMAIL,
      subject: "Relay operational alert",
      body: [kind, why].filter(Boolean).join("\n\n"),
    }).catch(async (e) => {
      console.error("Relay alert email could not be sent", kind);
      if (senderRejected(e)) await beat(pool, beats.mailRejected);
    });
}
// One part of a round. A fault in it is logged under its name and never stops the parts
// after it. `fn` gets a signal that ends after `ms`, to pass to every call it makes to
// another service; it starts nothing new once that has ended.
async function step(name, ms, fn) {
  let ok = true;
  try {
    await fn(ms ? AbortSignal.timeout(ms) : undefined);
  } catch (e) {
    ok = false;
    console.error("Worker step failed:", name, e.code || e.message);
  }
  await beat(pool, beats.worker);
  return ok;
}
// What a part of a round has to tell whoever runs Relay, if anything.
async function say(part) {
  const why = await part;
  if (why) await alert(why, { daily: true });
}
// On tables of an earlier version only half of what is due would work: a reminder leaves,
// and that it left cannot be saved. So nothing starts before the SQL files are applied.
async function ready() {
  const names = await missing();
  if (names.length) await alert(OUTDATED, { why: lacks(names) });
  return !names.length;
}
// Returns whether every part went well.
export async function run() {
  const { bad, strange } = await one(
    pool,
    `select exists(select 1 from failed_hooks where at>now()-interval '5 minutes' and kind not like '%'||$1)
       or exists(select 1 from jobs where tries>=6 and sent is null and coalesce(state,'queued')='queued') or ${mailStuck} as bad,
       exists(select 1 from failed_hooks where at>now()-interval '5 minutes' and kind like '%'||$1) as strange`,
    STRANGE,
  );
  if (bad) await alert("Check webhook or email failures");
  if (strange)
    await alert(
      "Webhooks with a wrong signature. If you just set one up, check its signing secret. If not, it was a stranger",
      { daily: true },
    );

  await beat(pool, beats.worker);
  if (!["relaytest", "relaycoretest"].includes(process.env.PGDATABASE))
    startBackup();

  // What customers wait for goes first, then what calls slower services, each with its own
  // time, so that none of them holds up the others for long.
  const went = [
    await step("stores", 0, stores),
    await step("booking emails", 0, sendEmails),
    await step("texts", 15000, sendTexts),
    await step("card payments", 15000, (signal) =>
      askAgain(unsure.stripe, signal),
    ),
    await step("square payments", 15000, (signal) =>
      say(squareRound(unsure.square, signal)),
    ),
    await step("agreements", 15000, sweepAgreements),
    await step("quickbooks", 15000, (signal) => sweepQuickbooks({ signal })),
    await step("square accounts", 15000, (signal) =>
      say(keepSquare({ signal, also: lookAtMoney })),
    ),
    await step("store domains", 10000, (signal) =>
      checkStoreDomains({ signal }),
    ),
    await step("email domains", 10000, (signal) => checkSenders({ signal })),
    await step("visitor sites", 10000, keepSites),
    await step("old photos", 10000, movePhotos),
    await step("tidy", 10000, tidy),
    await step("cleanups", 0, cleanUp),
  ];
  return went.every(Boolean);
}
// A backup goes on beside the rounds: a large one takes hours, and nobody's email waits for
// it. After a fault the next try is ten minutes later.
let saving,
  nextBackup = 0;
function startBackup() {
  if (saving || Date.now() < nextBackup) return;
  saving = backup()
    .catch((e) => {
      nextBackup = Date.now() + 600000;
      return alert(
        "PostgreSQL backup failed",
        // What pg_dump said, when it was that.
        { why: (e.stderr || e.message || e.name).trim().slice(0, 500) },
      );
    })
    .catch((e) => console.error("Worker error", e.code || e.message))
    .finally(() => (saving = undefined));
}
// Orders that Stripe or Square is asked about, as this round found them.
let unsure = { stripe: [], square: [] };
async function stores() {
  let fault;
  unsure = { stripe: [], square: [] };
  for (const { id } of (await pool.query("select id from spaces")).rows)
    await tx(async (c) => {
      const w = await one(
        c,
        "select * from spaces where id=$1 for update skip locked",
        id,
      );
      if (!w) return;
      for (const o of w.data.orders) {
        const by = unsettled(o);
        if (by)
          // Money that waits for an answer goes first.
          unsure[by][o.awaiting ? "unshift" : "push"]({ space: id, id: o.id });
      }
      await sweep(c, w);
      await remind(c, w);
      await tellStanding(c, w);
      // An announcement that cannot go on must not undo the reminders before it.
      await c.query("savepoint announcement");
      await announce(c, w).catch(async (e) => {
        await c.query("rollback to savepoint announcement");
        fault = e;
        console.error("Worker announcement failed:", id, e.code || e.message);
      });
    }).catch((e) => {
      // The stores after it still get their turn.
      fault = e;
      console.error("Worker store failed:", id, e.code || e.message);
    });
  if (fault) throw fault;
}
// What is kept about people who never became customers or joined the list: a cart they asked
// for goes after a week, and what is left of the email about it after 90 days. Until then its
// unsubscribe link has to work.
async function tidyMail() {
  if (
    await one(
      pool,
      "select 1 as done from heartbeat where id=$1 and at>now()-interval '1 hour'",
      beats.tidyMail,
    )
  )
    return;
  // And which rows a save changed, for a server that has read the store within a day.
  await pool.query(
    `delete from core_changes where at<now()-interval '1 day';
     delete from carts where changed<now()-interval '7 days';
     update jobs set recipient='',subject='',body='',html=null
       where kind='cart' and customer is null and recipient<>'' and created<now()-interval '90 days' and (sent is not null or state<>'queued');
     delete from contacts k where consent is null and unsubscribed is null and bounced is null and created<now()-interval '90 days'
       and not exists(select from customers p where p.space=k.space and lower(p.f_email)=k.email)
       and not exists(select from jobs j where j.space=k.space and lower(j.recipient)=k.email and j.offer and j.created>now()-interval '90 days');
     delete from announcements where state in ('sent','stopped') and ended<now()-interval '2 years'`,
  );
  await beat(pool, beats.tidyMail);
}
async function cleanUp() {
  await tidyMail();
  await pool.query(
    "delete from limits where expires<now();delete from sessions where expires<now();delete from tickets where expires<now()",
  );
  // Relay's own emails are gone after a week, and one with a code or link to sign in after a day,
  // as that has run out long before. Those to customers, and texts, stay for two years as
  // the store's record; one that could not leave for a week is given up on.
  await pool.query(
    `delete from jobs where created<now()-interval '2 years'
       or (${passing} and (sent<now()-interval '7 days' or (sent is null and ${expired})))
       or (sent is null and (kind='account' or kind is null and space is null) and tries<6 and created<now()-interval '1 day');
     update jobs set state='failed',detail='Relay could not send it for a week.',body=${unlinked},html=null
       where not ${passing} and sent is null and state='queued' and ${expired};
     delete from texts where created<now()-interval '2 years';
     delete from failed_hooks where at<now()-interval '90 days'`,
  );
}
// What Relay sends by itself on its day. It goes after what somebody is waiting for.
const reminders = [
  "ready",
  "tomorrow",
  "back",
  "overdue",
  "finish",
  "balance",
  "review",
  "rain",
];
// Whether Resend said no to this one email. Anything else, such as no answer, a fault of its
// own, too many at once or a refused key, is no fault of the email: it is tried until it goes.
const refusedLetter = (e) =>
  e.resendStatus >= 400 &&
  e.resendStatus < 500 &&
  ![401, 403, 408, 429].includes(e.resendStatus);
const EMAIL_TIME = 25000,
  LANES = 5,
  UNLUCKY = 20;
// Whether the last round had more emails than time, so that the next one starts soon.
let moreEmails;
async function sendEmails() {
  moreEmails = false;
  if (delivery()) {
    // Booking emails go before reminders, and those before any store's offers. Among each the
    // stores take turns, and one store's offers cannot fill a round: each store gets a few,
    // and the rest wait for the next. What could not leave for a week is not sent any more;
    // cleanUp gives up on it.
    // Once Resend takes no more for now, offers wait and use up none of their tries.
    const offers = {},
      had = {},
      refused = new Map(),
      until = Date.now() + EMAIL_TIME;
    let full = false,
      // How many in a row had no luck through no fault of their own. After twenty the rest waits
      // for the next round, and goes at once when Resend is back.
      unlucky = 0,
      sent = 0,
      fault;
    const next = () =>
      tx(async (c) => {
        const m = await one(
          c,
          `select j.*,s.data->'settings'->>'name' as store,s.data->'settings'->>'email' as reply,s.emails->>'paused' as paused,s.emails ? 'domain' as domain,
               exists(select from announcements a where a.space=j.space and a.id=j.announcement and a.state='stopped') as stopped,
               exists(select from jobs n where n.space=j.space and n.booking=j.booking and (n.kind=j.kind or j.kind='requested' and n.kind in ('reserved','paid','credit','link')) and n.created>j.created and n.state in ('queued','sent','delivered')) as newer
             from jobs j left join spaces s on s.id=j.space
             where j.sent is null and j.tries<6 and j.due<=now() and j.due>=now()-interval '7 days' and coalesce(j.state,'queued')='queued'
               and not (j.offer and ($2 or j.space=any($1::uuid[])))
             order by j.offer,coalesce(j.kind=any($3::text[]),false),coalesce(($4::jsonb->>j.space::text)::int,0),j.due limit 1 for update of j skip locked`,
          Object.keys(offers).filter((k) => offers[k] >= OFFERS_A_ROUND),
          full,
          reminders,
          JSON.stringify(had),
        );
        if (!m) return false;
        if (m.space) had[m.space] = (had[m.space] || 0) + 1;
        const known = m.kind && (await contact(c, m.space, m.recipient)),
          before = lastTry(m),
          w =
            m.kind &&
            (m.domain || m.booking) &&
            (await one(
              c,
              `select ${brief} from spaces s where s.id=$1`,
              m.space,
            )),
          o = m.kind && m.booking && (await orderOf(c, m.space, m.booking));
        // Asked again now: things may have changed since it was queued.
        const stop = known?.bounced
            ? "Email to this address bounces."
            : m.offer && (!known || known.unsubscribed)
              ? "They unsubscribed."
              : m.offer && m.paused
                ? "Offers are paused for this store."
                : emailKinds[m.kind]?.joined && !known.consent
                  ? "They have not signed up for offers."
                  : // It was on its way when someone pressed Stop, and came back.
                    m.stopped
                    ? "The announcement was stopped."
                    : // Resend knows an email it already took for a day.
                      m.offer && before && Date.now() - before.at > 23 * 3600000
                      ? "It may have arrived the first time, so Relay did not send it again."
                      : "",
          old = !stop && m.kind && m.booking ? stale(m, w, o) : "";
        if (stop || old) {
          await c.query(
            `update jobs set state=$3,detail=$2,body=${unlinked},html=null where id=$1`,
            [m.id, stop || old, stop || old === MISSED ? "blocked" : "dropped"],
          );
          return true;
        }
        const later = waits(m, o);
        if (later) {
          await c.query("update jobs set due=$2 where id=$1", [m.id, later]);
          return true;
        }
        if (o) {
          const { body, html } = fresh(m, w, o);
          if (body !== m.body)
            await c.query("update jobs set body=$2,html=$3 where id=$1", [
              m.id,
              body,
              html,
            ]);
          Object.assign(m, { body, html });
        }
        if (m.offer) offers[m.space] = (offers[m.space] || 0) + 1;
        const own = !(m.kind && m.domain)
          ? ""
          : before?.address.endsWith("@" + w.emails.domain?.name)
            ? before.address
            : before || refused.has(m.space)
              ? ""
              : ownSender(w);
        let from = own;
        const go = (own) =>
          deliver({
            ...m,
            email: m.recipient,
            code: letterKey(m.id, own),
            ...(m.kind
              ? {
                  from: sender(m.store, m.offer, own),
                  reply: validEmail(m.reply) ? m.reply : "",
                }
              : { reply: "" }),
            // The unsubscribe button mail apps show beside the sender's name.
            headers: m.offer && {
              "List-Unsubscribe":
                "<" + process.env.RELAY_ORIGIN + "/list?k=" + known.key + ">",
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }).catch((e) => {
            // A try that got no answer arrived after all, with what was true then.
            if (!before || e.resendName !== "invalid_idempotent_request")
              throw e;
            return null;
          });
        try {
          const id = await go(own).catch(async (e) => {
            // The store's own address does not work now. That is no fault of Relay's, and no
            // reason for a customer to wait.
            if (!own || e.resendStatus !== 403) throw e;
            const id = await go((from = ""));
            // Only now is it sure that the address was the reason, and not Relay's account.
            refused.set(m.space, own);
            return id;
          });
          await c.query(
            `update jobs set sent=now(),provider=$2,detail=null,state=case when kind is null then null else 'sent' end,html=null,
               body=case when ${passing} then '' else ${unlinked} end where id=$1`,
            [m.id, id],
          );
          await beat(c, beats.mailAccepted);
          unlucky = 0;
        } catch (e) {
          if (!refusedLetter(e)) unlucky++;
          if (senderRejected(e)) await beat(c, beats.mailRejected);
          if (e.resendStatus === 429) full = true;
          if (m.offer && full)
            await c.query(
              "update jobs set due=now()+$2::interval where id=$1",
              [m.id, quotaReached(e) ? "1 hour" : "1 minute"],
            );
          else
            // Only what Resend says no to is given up after six tries.
            await c.query(
              "update jobs set tries=case when $3 then tries+1 else least(tries+1,5) end,due=now()+least(interval '15 minutes',interval '1 minute'*power(2,tries)),detail=$2 where id=$1",
              [
                m.id,
                before?.address === from ||
                (e.resendStatus >= 400 && e.resendStatus < 500)
                  ? m.detail
                  : triedFrom(from),
                refusedLetter(e),
              ],
            );
        }
        return true;
      });
    // One after the other. When Resend takes its time, a few more go beside each other.
    const lanes = [],
      lane = async () => {
        while (!fault && unlucky < UNLUCKY && Date.now() < until) {
          const began = Date.now();
          try {
            if (!(await next())) return;
            if (++sent % 10 === 0) await beat(pool, beats.worker);
          } catch (e) {
            fault = e;
          }
          if (Date.now() - began > 1000 && lanes.length < LANES)
            lanes.push(lane());
        }
      };
    lanes.push(lane());
    // The list grows while this goes through it.
    for (const v of lanes) await v;
    moreEmails = !fault && unlucky < UNLUCKY && Date.now() >= until;
    for (const v of refused) await refuse(...v);
    if (fault) throw fault;
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--inbox")) {
    if (!local()) throw Error("Local only");
    console.table(
      (
        await pool.query(
          "select recipient,subject,body from jobs where sent is null order by due desc limit 10",
        )
      ).rows,
    );
  } else {
    saySettings();
    // A rejection seen before this start may have been fixed by the restart's settings;
    // the next send records a fresh verdict either way.
    await pool.query("delete from heartbeat where id=$1", [beats.mailRejected]);
    do {
      try {
        const well = (await ready()) && (await run());
        if (!well && process.argv.includes("--once")) process.exitCode = 1;
      } catch (e) {
        console.error("Worker error", e.code || e.message);
        if (process.argv.includes("--once")) {
          await saving;
          throw e;
        }
      }
      if (process.argv.includes("--once")) {
        await saving;
        break;
      }
      await new Promise((r) => setTimeout(r, moreEmails ? 1000 : 30000));
    } while (true);
  }
  await pool.end();
}
