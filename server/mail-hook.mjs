// What became of an email, told by Resend's webhooks: it arrived, it bounced, or the
// reader reported it as spam. Set RESEND_WEBHOOK_SECRET to the webhook's signing secret.
import { brief, need, one, tx, failure } from "./db.mjs";
import { ensureContact, leave, SPAM } from "./contacts.mjs";
import { letter } from "./hooks.mjs";
import { notifyOwners } from "./jobs.mjs";
import { nudge } from "./sending.mjs";
import { words } from "../app/words.js";
import { signedEvent } from "./signed.mjs";
import { deliver, delivery } from "../app/api/delivery.js";
// States only move forward, as webhooks can arrive out of order.
const rank = {
  queued: 0,
  sent: 1,
  delivered: 2,
  failed: 3,
  bounced: 4,
  complained: 5,
};
const outcomes = {
  "email.delivered": () => ["delivered", ""],
  // A full mailbox or a server that is down is no reason to give up on an address.
  "email.bounced": ({ bounce }) => [
    bounce?.type === "Permanent" ? "bounced" : "failed",
    bounce?.message || "The receiving mail server refused it.",
  ],
  // Resend itself holds back addresses that bounced or complained before.
  "email.suppressed": () => [
    "bounced",
    "This address refused earlier email, so it was not tried again.",
  ],
  "email.failed": ({ failed }) => [
    "failed",
    failed?.reason || "The email service could not send it.",
  ],
  "email.complained": () => ["complained", "They marked it as spam."],
};
// Mail providers cut off senders above 0.3% spam reports, and Resend may close an account,
// with every store on it, above 0.08%. So Relay stops one store's offers there. A few reports among a few emails can be chance, hence the least count.
const REPORTS = 3,
  SHARE = 0.0008;

export async function mailHook(req) {
  try {
    need(
      process.env.RESEND_WEBHOOK_SECRET,
      "Set RESEND_WEBHOOK_SECRET first.",
      503,
    );
    const e = signedEvent(
      req.headers,
      await letter(req),
      process.env.RESEND_WEBHOOK_SECRET,
      "svix",
    );
    need(e, "Invalid signature", 400);
    if (/^domain\.(updated|deleted|claimed)$/.test(e.type) && e.data?.id) {
      await nudge(e.data.id);
      return Response.json({});
    }
    const id = e.data?.email_id;
    if (!Object.hasOwn(outcomes, e.type) || !id) return Response.json({});
    const alarm = [];
    const response = await tx(async (c) => {
      const first = await one(
        c,
        "insert into events(id) values($1) on conflict do nothing returning id",
        "resend:" + e.id,
      );
      if (!first) return Response.json({});
      const m = await one(
        c,
        "select id,space,recipient,subject,kind,offer,state,customer,booking from jobs where provider=$1 for update",
        id,
      );
      if (!m)
        // Resend can be quicker than our own note of its id: ask it to come back. An older
        // one is about an email that is no longer kept.
        return Response.json(
          {},
          {
            status:
              Date.now() - Date.parse(e.created_at) < 10 * 60000 ? 503 : 200,
          },
        );
      if (!m.kind || m.kind === "test") return Response.json({});
      const [state, detail] = outcomes[e.type](e.data);
      if (rank[state] <= rank[m.state]) return Response.json({});
      await c.query("update jobs set state=$2,detail=$3 where id=$1", [
        m.id,
        state,
        String(detail).slice(0, 500),
      ]);
      const w =
        ["bounced", "complained"].includes(state) &&
        (await one(
          c,
          "select " + brief + " from spaces s where s.id=$1 for update of s",
          m.space,
        ));
      if (state === "bounced") {
        const known = await ensureContact(c, m.space, m.recipient);
        await c.query(
          "update contacts set bounced=coalesce(bounced,now()),note=$3 where space=$1 and email=$2",
          [m.space, known.email, String(detail).slice(0, 500)],
        );
        // Someone on the list alone is no reason to interrupt anyone. Nor is each wrong
        // address of an announcement, which its page lists, unless a booking is under way.
        const matters =
          m.booking != null ||
          (m.customer != null &&
            (m.kind !== "news" ||
              (await one(
                c,
                `select o.id from customers p join orders o on o.space=p.space and o.customer=p.id
                   where p.space=$1 and lower(p.f_email)=lower($2) and o.f_status in ('Requested','Reserved','Out') limit 1`,
                m.space,
                m.recipient,
              ))));
        if (!known.bounced && matters)
          await notifyOwners(
            c,
            w,
            "Email to " + m.recipient + " does not arrive",
            "“" +
              m.subject +
              "” could not be delivered to " +
              m.recipient +
              (m.booking != null ? " (booking #" + m.booking + ")" : "") +
              ".\n\n" +
              detail +
              `\n\nRelay will not email this address again. Call the ${words(w.data.settings).person}, then correct the address on their page in Relay. If the address is right, choose Try this address again there.`,
          );
      }
      if (state === "complained") {
        await leave(c, m.space, m.recipient, SPAM);
        const seen = await one(
          c,
          "select count(*) filter(where state='complained')::int as reports,count(*)::int as offers from jobs where space=$1 and offer and sent>now()-interval '30 days'",
          m.space,
        );
        if (
          m.offer &&
          !w.emails.paused &&
          seen.reports >= REPORTS &&
          seen.reports > seen.offers * SHARE
        ) {
          await c.query(
            "update spaces set emails=jsonb_set(emails,'{paused}',to_jsonb(now())) where id=$1",
            [m.space],
          );
          const what =
            seen.reports +
            " of the " +
            seen.offers +
            " offers sent in the last 30 days were marked as spam.";
          await notifyOwners(
            c,
            w,
            "Your offers are paused",
            what +
              " Relay paused this store's offers so that your booking emails keep arriving. Booking emails and reminders go on as normal. Reply to Relay support from Business to talk about turning offers back on.",
          );
          alarm.push("Offers paused for " + w.slug + ": " + what);
        }
      }
      return Response.json({});
    });
    if (alarm.length && process.env.RELAY_ALERT_EMAIL && delivery())
      await deliver({
        code: "paused-" + e.id,
        email: process.env.RELAY_ALERT_EMAIL,
        subject: "Relay operational alert",
        body: alarm.join("\n"),
      }).catch(() => console.error("Relay alert email could not be sent"));
    return response;
  } catch (e) {
    return failure(e);
  }
}
