import { delivery } from "../api/delivery";
import { otp, checkUsage, valid } from "../../server/commercial.mjs";
import { crewsOf } from "../stops";
import {
  tx,
  one,
  brief,
  need,
  needStaff,
  password,
  session,
  staffCookie,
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
    .trim()
    .slice(0, 150);
async function handle(req) {
  try {
    const b = req.method === "POST" ? await req.json() : {},
      op = b.op,
      email = text(b.email).toLowerCase(),
      origin = process.env.RELAY_ORIGIN;
    const bucket = await guard(req, b);
    return await tx(async (c) => {
      const reply = (body = {}, key) =>
        Response.json(body, {
          headers: {
            "Cache-Control": "no-store",
            ...(key !== undefined
              ? {
                  "Set-Cookie": staffCookie(key),
                }
              : {}),
          },
        });
      if (["signup", "reset", "invite"].includes(op))
        need(
          local() || delivery(),
          "Email verification is not configured.",
          503,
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
        need(
          /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email),
          "Enter a valid email.",
          400,
        );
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
        await mail(
          c,
          space,
          email,
          from
            ? "Your invitation to " + from.store + " on Relay"
            : "Relay · " + purpose,
          (from
            ? `${from.by} invites you to work with them in ${from.store} on Relay, where they keep their bookings. Your role: ${role}.\n\nOpen this link within 7 days to choose a password and start. If you do not know them, ignore this email.\n`
            : "Open this link within one hour to continue.\n") +
            origin +
            "/#key=" +
            code,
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
        const slug = text(info.slug).toLowerCase(),
          name = text(info.name);
        need(
          /^[a-z0-9][a-z0-9-]{2,39}$/.test(slug) && name,
          "Enter a business and a 3–40 character store address.",
          400,
        );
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
        return reply({}, "");
      }
      if (op === "signup" || op === "reset") {
        if (op === "signup") {
          need(
            text(b.name) && /^[a-z0-9][a-z0-9-]{2,39}$/.test(text(b.slug)),
            "Choose a business name and lowercase store address.",
            400,
          );
          need(
            !(await one(
              c,
              "select id from spaces where slug=$1",
              text(b.slug),
            )),
            "Store address already taken.",
            409,
          );
        }
        const found = await one(
          c,
          "select id from staff where email=$1",
          email,
        );
        if (op === "signup" && !found)
          await ticket("signup", null, null, {
            name: text(b.name),
            slug: text(b.slug),
          });
        if (op === "reset" && found) await ticket("reset");
        return reply({
          message:
            "If eligible, your link is ready. " +
            (local()
              ? "Use npm run inbox on the local server."
              : "Check your email."),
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
        need(op === "login" || t, "Link expired or already used.", 400);
        const address = t?.email || email;
        let u = await one(
          c,
          "select * from staff where email=$1 for update",
          address,
        );
        if (u && t?.purpose !== "reset") await password(b.password, u.digest);
        if (!u && op === "login") {
          await password(b.password);
          need(false, "Check your credentials.", 401);
        }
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
          need(t && t.purpose !== "reset", "Check your credentials.", 401);
          u = await one(
            c,
            "insert into staff(email,digest) values($1,$2) returning id",
            address,
            await password(b.password),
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
