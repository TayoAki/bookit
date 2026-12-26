import { writes } from "../api/delivery";
import { otp, checkUsage, valid } from "../../server/commercial.mjs";
import { crewsOf } from "../stops";
import { isSlug, nextSlug, slugFor } from "../slug";
import {
  tx,
  one,
  brief,
  need,
  needStaff,
  password,
  session,
  staffCookie,
  tries,
  moveSession,
  forgetStaff,
  hash,
  token,
  mail,
  audit,
  guard,
  failure,
  local,
} from "../../server/db.mjs";
const text = (x) =>
  String(x || "")
    // What a database cannot keep. Something else stands there then, and it is not just gone:
    // guard() counts the tries for what was sent, so two that differ there are never one here.
    .replaceAll("\0", "\ufffd")
    .trim()
    .slice(0, 150)
    .toWellFormed();
const DEAD = "Link expired or already used.",
  WRONG = "Wrong email or password.";
// Which browser asked for a new account. The password that was typed there counts only when the
// link in the email is opened there too. Otherwise somebody could sign up with the email of
// somebody else and a password of their own, and get into the business once its link is opened.
const newCookie = (key) =>
  "relay_new=" +
  key +
  "; HttpOnly; Path=/team; SameSite=Lax; Max-Age=3600" +
  (local() ? "" : "; Secure");
const sameBrowser = (req, t) =>
  !!t.details?.by &&
  t.details.by === hash(req.cookies.get("relay_new")?.value || "");
// The first address like this one that no store has. One asks at a time, so that two of one name
// do not get the same.
async function freeSlug(c, slug) {
  await c.query("select pg_advisory_xact_lock(hashtext('store addresses'))");
  const has = new Set(
    (
      await c.query("select slug from spaces where slug like $1 || '%'", [
        slug.slice(0, 30),
      ])
    ).rows.map((v) => v.slug),
  );
  for (let n = 1; ; n++)
    if (!has.has(nextSlug(slug, n))) return nextSlug(slug, n);
}
async function handle(req) {
  try {
    const b = req.method === "POST" ? await req.json() : {},
      op = b.op,
      email = text(b.email).toLowerCase(),
      origin = process.env.RELAY_ORIGIN;
    const bucket = await guard(req, b);
    return await tx(async (c) => {
      const reply = (
        body = {},
        key,
        cookie = key !== undefined && staffCookie(key),
      ) =>
        Response.json(body, {
          headers: {
            "Cache-Control": "no-store",
            ...(cookie && { "Set-Cookie": cookie }),
          },
        });
      if (["signup", "reset", "invite"].includes(op))
        need(writes(), "Email verification is not configured.", 503);
      const typed = () =>
        need(
          /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email),
          "Enter a valid email.",
          400,
        );
      // An invitation waits for somebody who does not expect it, so it says whose it is and
      // works for a week. Whoever signs up or forgot their password is there now: one hour.
      const ticket = async (
        purpose,
        space = null,
        role = null,
        details = null,
        from,
      ) => {
        typed();
        const code = token();
        await c.query(
          "delete from tickets where email=$1 and purpose=$2 and space is not distinct from $3",
          [email, purpose, space],
        );
        await c.query(
          "insert into tickets(token,email,purpose,space,role,details,expires) values($1,$2,$3,$4,$5,$6,now()+$7::interval)",
          [
            hash(code),
            email,
            purpose,
            space,
            role,
            details,
            from ? "7 days" : "1 hour",
          ],
        );
        const [subject, before] = from
          ? [
              "Your invitation to " + from.store + " on Relay",
              `${from.by} invites you to work with them in ${from.store} on Relay, where they keep their bookings. Your role: ${role}.\n\nOpen this link within 7 days to choose a password and start. If you do not know them, ignore this email.`,
            ]
          : purpose === "signup"
            ? [
                "Confirm your email to start with Relay",
                "Open this link within one hour, and your business is ready. If you did not ask for this, ignore this email: nothing is opened without it.",
              ]
            : [
                "Choose a new password for Relay",
                "Open this link within one hour to choose a new password. If you did not ask for this, ignore this email: your password stays as it is.",
              ];
        await mail(
          c,
          space,
          email,
          subject,
          before + "\n" + origin + "/#key=" + code,
        );
      };
      const start = async (who, space, onboard = false) => {
        if (op === "login")
          await c.query("delete from limits where bucket=$1", [bucket]);
        const key = token(),
          old = hash(req.cookies.get("relay")?.value || "");
        // Going to another store is no new sign-in.
        if (["switch", "create"].includes(op))
          await moveSession(c, old, hash(key), space);
        else {
          await c.query("delete from sessions where token=$1", [old]);
          await c.query(
            "insert into sessions(token,who,space) values($1,$2,$3)",
            [hash(key), who, space],
          );
        }
        await audit(c, space, who, "Signed in");
        return reply({ onboard }, key);
      };
      const create = async (who, email, info) => {
        const name = text(info.name);
        let slug = text(info.slug).toLowerCase();
        need(
          isSlug(slug) && name,
          "Enter a business and a 3–40 character store address.",
          400,
        );
        // Another store can have it already, or got it since the link was sent.
        if (op === "accept") slug = await freeSlug(c, slug);
        const data = {
          products: [],
          people: [],
          orders: [],
          settings: {
            name,
            email,
            tax: 0,
            open: false,
            accounts: "Off",
            minimum: 1,
            lead: 0,
          },
          rev: 1,
        };
        const { id } = await one(
          c,
          "insert into spaces(slug,data,config) values($1,$2,jsonb_build_object('published',false)) returning id",
          slug,
          data,
        );
        await c.query("insert into roles values($1,$2,'Owner')", [id, who]);
        await audit(c, id, email, "Created business");
        return start(who, id, true);
      };
      if (op === "logout") {
        await c.query("delete from sessions where token=$1", [
          hash(req.cookies.get("relay")?.value || ""),
        ]);
        // What the 401 of /api says, for the page that comes next.
        return reply({ signups: writes() }, "");
      }
      if (op === "signup" || op === "reset") {
        const name = text(b.name),
          // Whoever typed no address of their own gets one like the name of the business.
          slug = text(b.slug) || slugFor(name);
        // Everybody gets the cookie, also who has an account: it says nothing of that.
        const by = token();
        let digest;
        if (op === "signup") {
          typed();
          need(
            name && isSlug(slug),
            "Choose a business name and lowercase store address.",
            400,
          );
          need(
            !text(b.slug) ||
              !(await one(c, "select id from spaces where slug=$1", slug)),
            "Store address already taken.",
            409,
          );
          // With one, the link in the email is all that is left to do. It is worked out for
          // every email alike: how long this takes does not say who has an account.
          if (b.password != null) digest = await password(b.password);
        }
        const found = await one(
          c,
          "select id from staff where email=$1",
          email,
        );
        if (op === "signup" && !found)
          await ticket("signup", null, null, {
            name,
            slug,
            ...(digest && { digest, by: hash(by) }),
          });
        // The page says the same to everybody, and the email says how it is. One an hour.
        if (
          op === "signup" &&
          found &&
          (await tries(c, hash(JSON.stringify(["have", email])), 60)) === 1
        )
          await mail(
            c,
            null,
            email,
            "You already have a Relay account",
            `Somebody, most likely you, wanted to open a new business on Relay with this email. It has an account already, so nothing was changed.\n\nSign in, or choose a new password if you forgot yours: ${origin}\n\nTo add another business, sign in and open Settings, Workspace and staff, "Add a business". If this was not you, ignore this email.`,
          );
        if (op === "reset" && found) await ticket("reset");
        return reply(
          {
            message:
              (op === "signup"
                ? `We sent an email to ${email}. Open the link in it within one hour.`
                : `If ${email} has an account, a link to choose a new password is on its way. It works for one hour.`) +
              (local() ? " Use npm run inbox on the local server." : ""),
          },
          undefined,
          op === "signup" && newCookie(by),
        );
      }
      // What a link from an email is for, so that the page can say it. It stays good.
      if (op === "link") {
        const t = await one(
          c,
          "select t.purpose,t.email,t.role,t.details,s.data->'settings'->>'name' as store,exists(select 1 from staff where email=t.email) as known from tickets t left join spaces s on s.id=t.space where t.token=$1 and t.expires>now()",
          hash(text(b.key)),
        );
        need(t, DEAD, 400, { dead: true });
        const { purpose, role, known } = t;
        return reply({
          ...{ purpose, role, known },
          email: t.email,
          name: t.store || t.details?.name || "",
          // They chose their password before the link was sent, here or in another browser.
          ready: !known && sameBrowser(req, t),
          chosen: !known && !!t.details?.digest,
        });
      }
      if (op === "login" || op === "accept") {
        const t =
          op === "accept"
            ? await one(
                c,
                "delete from tickets where token=$1 and expires>now() returning *",
                hash(text(b.key)),
              )
            : null;
        need(op === "login" || t, DEAD, 400, { dead: true });
        const address = t?.email || email;
        let u = await one(
          c,
          "select * from staff where email=$1 for update",
          address,
        );
        if (u && t?.purpose !== "reset")
          await password(b.password, u.digest).catch((e) => {
            need(e.status !== 401, WRONG, 401);
            throw e;
          });
        if (!u && op === "login") {
          await password(b.password);
          need(false, WRONG, 401);
        }
        // The page asks for it only now: most people have none.
        need(
          !u?.otp || text(b.code),
          "Enter the code from your authenticator app.",
          401,
          { code: true },
        );
        if (u && (await otp(c, u, b.code))) {
          await c.query("delete from sessions where who=$1", [u.id]);
          await c.query(
            "insert into audit(space,actor,action) select space,$2,'Used recovery code' from roles where who=$1",
            [u.id, u.email],
          );
        }
        if (t?.purpose === "reset") {
          need(u);
          await c.query(
            "update staff set pending_otp=null,digest=$1 where id=$2",
            [await password(b.password), u.id],
          );
          await c.query("delete from sessions where who=$1", [u.id]);
        } else if (!u) {
          need(t && t.purpose !== "reset", WRONG, 401);
          u = await one(
            c,
            "insert into staff(email,digest) values($1,$2) returning id",
            address,
            (sameBrowser(req, t) && t.details.digest) ||
              (await password(b.password)),
          );
        }
        if (t?.purpose === "signup") return create(u.id, address, t.details);
        if (t?.purpose === "invite") {
          const w = await one(
            c,
            "select * from spaces where id=$1 for update",
            t.space,
          );
          need(valid(w));
          checkUsage(
            w,
            0,
            1 +
              Number(
                (
                  await one(
                    c,
                    "select count(*) from roles where space=$1",
                    w.id,
                  )
                ).count,
              ),
          );

          await c.query(
            "insert into roles(space,who,kind,crew) values($1,$2,$3,$4) on conflict do nothing",
            [t.space, u.id, t.role, t.details?.crew || null],
          );
          await audit(c, t.space, address, "Accepted invitation");
        }
        // Of several stores not one that Relay suspended: there is no way on from it.
        const r = await one(
          c,
          "select space from roles r join spaces w on w.id=r.space where who=$1 order by w.suspended,space limit 1",
          u.id,
        );
        need(r, "No active membership.");
        return start(u.id, t?.space || r.space);
      }
      const s = await session(c, req);
      needStaff(s);
      const { space, who, kind } = s;
      if (op === "create") return create(who, s.email, b);
      if (op === "switch") {
        need(
          await one(
            c,
            "select 1 from roles where who=$1 and space=$2",
            who,
            b.space,
          ),
        );
        return start(who, b.space);
      }
      // Whoever only looks locks nothing and needs little.
      const w = await one(
        c,
        op
          ? "select * from spaces where id=$1 for update"
          : `select ${brief} from spaces s where s.id=$1`,
        space,
      );
      const rows = async (sql, ...a) => (await c.query(sql, a)).rows,
        crews = crewsOf(w.data.settings);
      let tied;
      // The one crew whose jobs a Crew sign-in sees, or null for every crew's.
      const tie = () => {
        if (b.role !== "Crew" || !b.crew) return null;
        tied = crews.find((v) => v.id === b.crew);
        need(tied, "Choose one of your crews.", 400);
        return tied.id;
      };
      if (op) {
        need(space === b.space && kind === "Owner");
        if (["role", "prefs"].includes(op))
          need(valid(w), "Restore subscription first.", 402);
        if (op === "export") {
          await audit(c, space, s.email, "Exported records");
          return reply({ business: w.slug, data: w.data });
        }
        if (op === "invite") {
          need(
            ["Manager", "Clerk", "Crew", "Viewer"].includes(b.role) &&
              !(await one(
                c,
                "select 1 from roles join staff on who=id where space=$1 and email=$2",
                space,
                email,
              )),
            "Choose a new team member.",
            400,
          );
          need(valid(w));
          checkUsage(
            w,
            0,
            1 +
              Number(
                (
                  await one(
                    c,
                    "select (select count(*) from roles where space=$1)+(select count(*) from tickets where space=$1 and expires>now() and email<>$2) as n",
                    space,
                    email,
                  )
                ).n,
              ),
          );
          const crew = tie();
          await ticket("invite", space, b.role, crew && { crew }, {
            by: s.email,
            store: text(w.data.settings?.name || w.slug).replace(/\s+/g, " "),
          });
        } else if (op === "cancel")
          await c.query("delete from tickets where space=$1 and email=$2", [
            space,
            email,
          ]);
        else if (op === "remove" || op === "role") {
          need(
            ["Manager", "Clerk", "Crew", "Viewer"].includes(b.role) &&
              who !== b.who,
          );
          const before = await one(
            c,
            "select kind from roles where space=$1 and who=$2 and kind!='Owner' for update",
            space,
            b.who,
          );
          need(before);
          if (op === "remove")
            await c.query("delete from roles where space=$1 and who=$2", [
              space,
              b.who,
            ]);
          else
            await c.query(
              "update roles set kind=$3,crew=$4 where space=$1 and who=$2",
              [space, b.who, b.role, tie()],
            );
          if (op === "remove") await forgetStaff(c, [b.who]);
          // Another crew counts from the next page they open: no need to sign in again.
          if (op === "remove" || before.kind !== b.role)
            await c.query("delete from sessions where space=$1 and who=$2", [
              space,
              b.who,
            ]);
        } else if (op === "prefs") {
          need(
            Number.isInteger(b.hours) &&
              b.hours >= 1 &&
              b.hours <= 720 &&
              Intl.supportedValuesOf("timeZone").includes(b.zone),
            "Check time zone and hold duration.",
            400,
          );
          w.prefs = {
            ...w.prefs,
            hours: b.hours,
            zone: b.zone,
          };
          await c.query("update spaces set prefs=$2 where id=$1", [
            space,
            w.prefs,
          ]);
        } else need(false);
        await audit(
          c,
          space,
          s.email,
          [op, email || b.who || "", b.role || "", tied?.name]
            .filter((v) => v !== undefined)
            .join(" "),
        );
      }
      return reply({
        ...s,
        slug: w.slug,
        prefs: kind === "Owner" ? w.prefs : { zone: w.prefs.zone },
        spaces: await rows(
          "select space,slug,data->'settings'->>'name' as name from roles join spaces on id=space where who=$1",
          who,
        ),
        ...(kind === "Owner"
          ? {
              crews,
              team: await rows(
                "select who,email,kind,crew from roles join staff on who=id where space=$1 order by kind<>'Owner',email",
                space,
              ),
              pending: await rows(
                "select email,role,details->>'crew' as crew,expires from tickets where space=$1 and expires>now() order by expires",
                space,
              ),
              activity: await rows(
                "select actor,action,at from audit where space=$1 order by id desc limit 50",
                space,
              ),
              jobs: await rows(
                "select subject,tries,sent from jobs where space=$1 order by due desc limit 20",
                space,
              ),
            }
          : {}),
      });
    });
  } catch (e) {
    return failure(e);
  }
}
export { handle as GET, handle as POST };
