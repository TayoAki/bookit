import { reviewCase } from "../../server/recovery.mjs";
import { seal } from "../../server/secrets.mjs";
import { discard, storage } from "../../server/media.mjs";
import { cardsFor, cardsNow } from "../cards.js";
import { percent } from "../lib.js";
import { currencies } from "../currencies.js";
import { endless } from "../pricing.js";
import { EYEBROW, fonts, themes } from "../look.js";
import {
  one,
  tx,
  pool,
  session,
  staffCookie,
  moveSession,
  forgetStaff,
  need,
  needStaff,
  failure,
  guard,
  audit,
  password,
  hash,
  token,
  mail,
} from "../../server/db.mjs";
import {
  plans,
  subscribe,
  admin,
  demo,
  valid,
  otp,
  authenticator,
  replaceCodes,
} from "../../server/commercial.mjs";
import { standing } from "../../server/standing.mjs";
import { saveStore } from "../../server/lists.mjs";
import { look } from "../../server/shelf.mjs";
import { offered, rowOf } from "../../server/domains.mjs";
import { forget, letGo } from "../../server/sending.mjs";
import { forgetVisits } from "../../server/stats.mjs";
import { leave } from "../../server/quickbooks.mjs";
import { leaveTexts } from "../../server/text-card.mjs";
import { leaveSquare } from "../../server/square-account.mjs";
import { stripeReady } from "../../server/stripe.mjs";
import QRCode from "qrcode";
const clean = (v, n = 300) =>
  String(v || "")
    .trim()
    .slice(0, n);
// Runs what an operation left for after its commit, all at once: calls to other services,
// which would hold the business locked. Nobody waits longer than nine seconds for them, and
// a failure is only logged, as the operation itself is done.
const finish = (after) =>
  Promise.all(
    after.map((fn) => {
      const signal = AbortSignal.timeout(9000);
      return Promise.race([
        fn(signal),
        new Promise((_, no) =>
          signal.addEventListener("abort", () => no(signal.reason)),
        ),
      ]).catch((e) =>
        console.error("Not finished after saving", e.code || e.name),
      );
    }),
  );
async function handle(req) {
  try {
    const b = req.method === "POST" ? await req.json() : {},
      op = b.op,
      // async (signal) => …, pushed by an operation. See finish().
      after = [];
    await guard(req, b);
    // Whoever only looks locks nothing.
    const seen = !op && (await look((await session(pool, req))?.space));
    // What Stripe is asked for once this is saved: the address of its page.
    let pages;
    const response = await tx(async (c) => {
      const s = await session(c, req);
      needStaff(s);
      const rows = async (q, ...args) => (await c.query(q, args)).rows;
      const w =
        seen?.id === s.space
          ? seen
          : await one(
              c,
              "select * from spaces where id=$1 for update",
              s.space,
            );
      const u = await one(
        c,
        "select * from staff where id=$1" + (op ? " for update" : ""),
        s.who,
      );
      const owner = s.kind === "Owner",
        platform = admin(s.email) && !!u.otp;
      const config = w.config;
      let extra = {},
        rotated;
      if (op) {
        need(s.space === b.space, "Refresh after switching businesses.", 409);
        if (
          [
            "prepare",
            "enable",
            "disable",
            "password",
            "regenerate",
            "revokeOthers",
          ].includes(op)
        ) {
          await password(b.password, u.digest);
          if (op === "prepare") {
            need(!u.otp);
            const t = authenticator(u.email);
            await c.query(
              "update staff set pending_otp=$1,pending_until=now()+interval '10 minutes' where id=$2",
              [seal(u.id, t.secret.base32), u.id],
            );
            extra = {
              qr: await QRCode.toDataURL(t.toString()),
              secret: t.secret.base32,
            };
          } else {
            if (op === "enable")
              need(
                u.pending_otp && !u.otp && u.pending_until > new Date(),
                "Setup expired. Reload and set up your authenticator again.",
                409,
              );
            if (["disable", "regenerate"].includes(op))
              need(u.otp, "Enable an authenticator first.", 409);
            await otp(c, u, b.code, op === "enable" ? u.pending_otp : u.otp);
            if (op === "regenerate") extra.codes = await replaceCodes(c, u.id);
            else if (op === "password")
              await c.query(
                "update staff set pending_otp=null,digest=$1 where id=$2",
                [await password(b.next), u.id],
              );
            else if (op !== "revokeOthers") {
              if (op === "enable") extra.codes = await replaceCodes(c, u.id);
              else
                await c.query("delete from recovery_codes where who=$1", [
                  u.id,
                ]);
              u.otp = op === "enable" ? u.pending_otp : null;
              await c.query(
                "update staff set otp=$1,pending_otp=null,pending_until=null where id=$2",
                [u.otp, u.id],
              );
            }
            await c.query(
              "delete from tickets where email=$1 and purpose='reset'",
              [u.email],
            );
            await c.query("delete from sessions where who=$1 and token<>$2", [
              u.id,
              hash(req.cookies.get("relay").value),
            ]);
            rotated = token();
            const updated = await moveSession(
              c,
              hash(req.cookies.get("relay").value),
              hash(rotated),
            );
            need(updated.rowCount === 1, "Sign in again.", 401);
          }
        } else if (["approveRecovery", "denyRecovery"].includes(op)) {
          need(platform);
          extra = await reviewCase(c, u, b);
        } else if (op === "help") {
          need(clean(b.topic), "Describe the issue.", 400);
          await c.query(
            "insert into support(space,author,topic) values($1,$2,$3)",
            [w.id, s.email, clean(b.topic, 2000)],
          );
        } else if (
          [
            "suspend",
            "restore",
            "flag",
            "answer",
            "inspect",
            "retry",
            "resumeOffers",
          ].includes(op)
        ) {
          need(platform);
          const target = await one(
            c,
            "select * from spaces where id=$1",
            b.target,
          );
          need(target);
          if (op === "answer") {
            need(clean(b.reply), "Enter a response.", 400);
            const t = await one(
              c,
              "update support set reply=$1 where id=$2 and space=$3 returning author",
              clean(b.reply, 2000),
              b.id,
              target.id,
            );
            need(t);
            await mail(
              c,
              target.id,
              t.author,
              "Relay support",
              clean(b.reply, 2000),
            );
          } else if (op === "inspect") {
            need(clean(b.reason), "Enter a support reason.", 400);
            extra = {
              report: {
                slug: target.slug,
                settings: target.data.settings.name,
                // By kind: the subject can have a customer's name in it.
                errors: await rows(
                  "select coalesce(kind,'to staff') as kind,tries from jobs where space=$1 and tries>0 and sent is null and coalesce(state,'queued')='queued'",
                  target.id,
                ),
                activity: await rows(
                  "select action,at from audit where space=$1 order by id desc limit 15",
                  target.id,
                ),
              },
            };
          } else if (op === "flag")
            await c.query(
              "update spaces set config=jsonb_set(config,'{previewFeatures}',$1) where id=$2",
              [JSON.stringify(!!b.value), target.id],
            );
          else if (op === "retry")
            await c.query(
              "update jobs set tries=0,due=now() where space=$1 and tries>=6 and sent is null",
              [target.id],
            );
          else if (op === "resumeOffers")
            await c.query(
              "update spaces set emails=emails-'paused' where id=$1",
              [target.id],
            );
          else {
            need(target.id !== w.id);
            await c.query("update spaces set suspended=$1 where id=$2", [
              op === "suspend",
              target.id,
            ]);
          }
          await audit(c, target.id, s.email, op + " " + clean(b.reason));
        } else {
          need(owner);
          if (["plan", "portal", "cancelPlan", "failPlan"].includes(op))
            need(!w.suspended);
          if (["business", "site", "offline"].includes(op))
            need(valid(w), "Restore subscription first.", 402);
          if (["plan", "portal", "cancelPlan", "failPlan"].includes(op)) {
            need(demo() || ["plan", "portal"].includes(op));
            if (op === "failPlan")
              need(
                ["active", "trialing"].includes(w.state),
                "Payment failure requires a current subscription.",
                409,
              );
            pages = await subscribe(c, w, s, b);
          } else if (op === "offline") {
            need(
              !cardsNow(w.prefs),
              "Cards are on. Turn them off under Connections first.",
              409,
            );
            config.offline = b.enabled === true;
          } else if (op === "business") {
            const industry = clean(b.industry),
              zone = clean(b.zone),
              tax = percent(b.tax);
            need(
              clean(b.name) &&
                industry &&
                Intl.supportedValuesOf("timeZone").includes(zone),
              "Check business details.",
              400,
            );
            Object.assign(config, {
              industry,
              address: clean(b.address),
              phone: clean(b.phone),
              country: clean(b.country),
              setup: true,
            });
            const currency =
              b.currency || s.currency || w.data.settings.currency || "USD";
            need(
              currencies.includes(currency) &&
                ((!w.data.products.length && !w.data.orders.length) ||
                  (w.data.settings.currency || "USD") === currency),
              w.data.orders.length
                ? "The currency cannot change any more, because you have orders in it."
                : "The currency cannot change while you have items, because their prices are in it. Delete the items first.",
              409,
            );
            need(
              (!b.opens && !b.closes) ||
                (/^\d\d:\d\d$/.test(b.opens) &&
                  /^\d\d:\d\d$/.test(b.closes) &&
                  b.opens < b.closes),
              "Check opening and closing times.",
              400,
            );
            Object.assign(w.data.settings, {
              currency,
              opens: b.opens || "",
              closes: b.closes || "",
            });
            delete config.test;
            w.prefs.zone = zone;
            Object.assign(w.data.settings, {
              name: clean(b.name),
              tax,
              email: s.email,
            });
            w.data.rev++;
            await saveStore(c, w);
            await c.query("update spaces set prefs=$1 where id=$2", [
              w.prefs,
              w.id,
            ]);
          } else if (op === "site") {
            const draft = {};
            for (const k of [
              "title",
              "description",
              "hero",
              "heading",
              "eyebrow",
              "about",
              "contact",
              "links",
              "footer",
              "privacy",
              "conditions",
              "refund",
              "cookies",
              "theme",
              "font",
              "layout",
              "accent",
              "logo",
              "icon",
              "cover",
            ])
              draft[k] = clean(b[k], 4000);
            need(
              draft.eyebrow.length <= EYEBROW,
              `The small line above the headline takes ${EYEBROW} characters at most.`,
              400,
            );
            for (const k of ["logo", "icon", "cover"])
              need(
                !draft[k] ||
                  // Only a home screen photo has the copy that a phone loads.
                  (await one(
                    c,
                    "select id from media where space=$1 and id::text=$2 and purpose='brand' and (kind='cover') is not distinct from $3",
                    w.id,
                    draft[k],
                    k === "cover" || null,
                  )),
                "Invalid image.",
                400,
              );
            // These two become names of classes on the store page.
            for (const [k, known] of [
              ["theme", themes],
              ["font", fonts],
            ])
              if (!known.includes(draft[k])) draft[k] = known[0];
            need(/^#[0-9a-f]{6}$/i.test(draft.accent), "Choose a color.", 400);
            config.draft = draft;
          } else if (op === "preflight" || op === "publish") {
            const missing = [];
            if (!config.setup) missing.push("Business profile");
            if (!w.data.settings.week?.length) missing.push("Operating days");
            if (!w.data.products.some((p) => p.visible))
              missing.push("Listed product");
            if (!cardsNow(w.prefs) && !config.offline)
              missing.push("Payment method");
            if (!config.draft) missing.push("Storefront draft");
            if (!config.test) missing.push("Test booking");
            if (!valid(w)) missing.push("Active plan or trial");
            if (op === "preflight")
              Object.assign(extra, {
                preflight: missing,
                // Not in the way of publishing, and it costs the owner money.
                endless: w.data.products
                  .filter((p) => p.visible && endless(p))
                  .map((p) => p.name),
              });
            else {
              need(
                !missing.length,
                "Complete setup first · " + missing.join(", "),
                409,
              );
              need(
                b.confirm === w.slug &&
                  b.rev === w.data.rev &&
                  b.version ===
                    hash(
                      JSON.stringify(
                        config.draft,
                        Object.keys(config.draft).sort(),
                      ),
                    ),
                "Refresh and confirm the current store address and design.",
                409,
              );
              config.live = config.draft;
              config.published = true;
              config.publishedAt = new Date().toISOString();
              if (config.live.conditions)
                w.data.settings.terms = config.live.conditions;
              w.data.settings.open = true;
              w.data.rev++;
              await saveStore(c, w);
            }
          } else if (op === "unpublish") {
            config.published = false;
            w.data.settings.open = false;
            w.data.rev++;
            await saveStore(c, w);
          } else if (op === "delete") {
            need(
              b.confirm === w.slug &&
                (!w.subscription || w.state === "canceled") &&
                !w.data.orders.some(
                  (o) =>
                    o.paid ||
                    o.checkout ||
                    o.awaiting ||
                    o.held ||
                    ["Reserved", "Requested", "Out"].includes(o.status),
                ),
              "Resolve subscriptions and open financial records before deleting.",
              409,
            );
            await password(b.password, u.digest);
            await otp(c, u, b.code);
            // Deleting the rows puts the keys in media_trash, in case S3 does not answer.
            const files = await rows(
              "select object_key as key,mime like 'image/%' and (purpose<>'brand' or kind='cover') as small from media where space=$1 and object_key is not null",
              w.id,
            );
            if (files.length) after.push((signal) => discard(files, signal));
            // The same for the domain its emails came from: the worker deletes it at Resend
            // if this does not.
            const sending = w.emails?.domain;
            if (sending?.id) {
              await letGo(c, sending);
              after.push((signal) => forget(sending.id, signal));
            }
            for (const goodbye of [
              await leave(c, w.id),
              await leaveTexts(c, w.id),
              await leaveSquare(c, w.id),
            ])
              if (goodbye) after.push(goodbye);
            const team = await rows(
              "select who from roles where space=$1",
              w.id,
            );
            for (const table of [
              "jobs",
              "sessions",
              "tickets",
              "roles",
              "audit",
            ])
              await c.query("delete from " + table + " where space=$1", [w.id]);
            await forgetVisits(c, w.id);
            await c.query("delete from spaces where id=$1", [w.id]);
            await forgetStaff(
              c,
              team.map((v) => v.who),
            );
            return Response.json({ deleted: true });
          } else need(false);
          await c.query("update spaces set config=$1 where id=$2", [
            config,
            w.id,
          ]);
        }
        await audit(c, w.id, s.email, op);
      }
      const fresh = await one(
        c,
        "select plan,state,trial,grace,suspended,domain from spaces where id=$1",
        w.id,
      );
      return Response.json(
        {
          ...fresh,
          rev: w.data.rev,
          ...extra,
          space: s.space,
          role: s.kind,
          slug: w.slug,
          version:
            owner && config.draft
              ? hash(
                  JSON.stringify(
                    config.draft,
                    Object.keys(config.draft).sort(),
                  ),
                )
              : null,
          config: owner ? config : {},
          // What the state of the store in the head of the page goes by (stateOf in Live.jsx)
          // is for everybody.
          privateStore: w.config.published === false,
          settings: owner
            ? w.data.settings
            : { name: w.data.settings.name, open: w.data.settings.open },
          zone: w.prefs.zone,
          connected: !!cardsNow(w.prefs),
          ...cardsFor(w.prefs),
          // Who can take a store's cards on this server. Square needs nothing set up here.
          offers: ["square", ...(stripeReady() ? ["stripe"] : [])],
          owner,
          platform: admin(s.email) && !!u.otp,
          mfa: !!u.otp,
          remaining: Number(
            (
              await one(
                c,
                "select count(*) from recovery_codes where who=$1",
                u.id,
              )
            ).count,
          ),
          sessionCount: Number(
            (
              await one(
                c,
                "select count(*) from sessions where who=$1 and expires>now()",
                u.id,
              )
            ).count,
          ),
          demo: demo(),
          valid: valid({ ...fresh, data: w.data }),
          standing: standing({ ...w, ...fresh }),
          plans,
          // How much business there is, for the owner's plan and launch pages.
          ...(owner
            ? {
                count: w.data.products.length,
                orders: w.data.orders.length,
                listed: w.data.products.filter((p) => p.visible).length,
                used: await storage(c, w.id),
              }
            : {}),
          history: owner
            ? await rows(
                "select * from invoices where space=$1 order by at desc",
                w.id,
              )
            : [],
          tickets: await rows(
            "select * from support where space=$1 and ($2 or author=$3) order by id desc",
            w.id,
            owner,
            u.email,
          ),
          ...(admin(s.email) && !!u.otp
            ? {
                recovery: await rows(
                  "select k.id,f.email,k.stage,k.created,k.expires from recovery_cases k join staff f on f.id=k.who where k.stage in ('review','approved','setup') and k.expires>now() and k.who<>$1 order by k.created",
                  u.id,
                ),
                hooks: await rows(
                  "select kind,at from failed_hooks order by at desc limit 30",
                ),
                businesses: await rows(
                  "select id,slug,plan,state,suspended,trial,config->'previewFeatures' as flag,pg_column_size(data)+coalesce((select sum(coalesce(bytes,octet_length(src))) from media where space=spaces.id),0) as bytes,(select count(*) from roles where space=spaces.id) as users,(select count(*) from jobs where space=spaces.id and tries>=6 and sent is null and coalesce(state,'queued')='queued') as failed,emails->>'paused' as paused from spaces order by slug",
                ),
                queue: await rows(
                  "select * from support order by id desc limit 100",
                ),
              }
            : {}),
          origin: process.env.RELAY_ORIGIN,
          // Whether the Connections page has a card for the store's own address.
          ownDomain: owner && (offered() || !!(await rowOf(c, w.id))),
        },
        {
          headers: {
            "Cache-Control": "no-store",
            ...(rotated
              ? {
                  "Set-Cookie": staffCookie(rotated),
                }
              : {}),
          },
        },
      );
    });
    if (response.ok) await finish(after);
    return pages
      ? Response.json(
          { ...(await response.json()), url: await pages() },
          { headers: { "Cache-Control": "no-store" } },
        )
      : response;
  } catch (e) {
    return failure(e);
  }
}
export { handle as GET, handle as POST };
