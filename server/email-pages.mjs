// Behind the Emails page and the history on orders and customers (/emails), and the
// public ends of the same thing (/list): the sign-up form in a store and the unsubscribe
// page every offer links to.
import {
  hash,
  need,
  needStaff,
  one,
  pool,
  tx,
  session,
  guard,
  failure,
  audit,
  brief,
  hits,
} from "./db.mjs";
import { valid, scope } from "./commercial.mjs";
import { contact, ensureContact, join, leave, people } from "./contacts.mjs";
import {
  clock,
  emailValues,
  eventDay,
  hoursOf,
  leftToPay,
  letter,
  longDay,
  money,
  opening,
  partDue,
  takesCards,
} from "./letters.mjs";
import { welcome } from "./emails.mjs";
import { dropCart, keepCart } from "./carts.mjs";
import { newsGet, newsOps, newsParts, newsPost } from "./announcements.mjs";
import { results } from "./results.mjs";
import {
  card as domainCard,
  domainView,
  offered as ownDomains,
  ops as domainOps,
  ownSender,
} from "./sending.mjs";
import { delivery } from "../app/api/delivery.js";
import { date, lineText, spanText, total } from "../app/lib.js";
import {
  SIGNUP,
  cleanEmail,
  consentText,
  countryName,
  couponText,
  emailKinds,
  emailSetup,
  kindsFor,
  offerRule,
  signupView,
  storeStop,
  validEmail,
} from "../app/emails.js";
import { words } from "../app/words.js";
const text = (v, max) =>
  String(v ?? "")
    .replace(/[\p{Cc}]+/gu, " ")
    .trim()
    .slice(0, max);
const load = (c, id, lock = "") =>
  one(c, "select * from spaces where id=$1" + lock, id);
// Its settings only: the bookings of a big store take most of a second to read.
const loadBrief = (c, id) =>
  one(c, `select ${brief} from spaces s where id=$1`, id);
const staff = async (c, req, kinds) => {
  const s = await session(c, req);
  needStaff(s);
  need(kinds.includes(s.kind), "Your role cannot open this.");
  return s;
};
const desk = ["Owner", "Manager"];
// A new store has no list of them until its first save.
const coupons = (w) => w.data.coupons || [];

// ---- What the Emails page shows
async function overview(c, w, s) {
  const { signup, review, paused } = w.emails;
  const month = await one(
    c,
    `select count(*) filter(where sent is not null)::int as sent,
       count(*) filter(where state in ('bounced','failed','blocked') or (state='queued' and tries>=6))::int as problems
     from jobs where space=$1 and kind is not null and kind not in ('account','test','news') and created>now()-interval '30 days'`,
    w.id,
  );
  return {
    results: (await results(c, w)).kinds,
    kinds: Object.fromEntries(
      Object.keys(emailKinds)
        .filter((k) => !emailKinds[k].hidden)
        .map((k) => [k, emailSetup(w, k)]),
    ),
    notify: w.prefs.notify !== false,
    hours: hoursOf(w),
    // When they next begin, or null while it is within them.
    opens: opening(w),
    address: w.config.address || "",
    country: countryName(w.config.country),
    rule: offerRule(w.config.country),
    // Why no offer can go out from this store at all, if so.
    stop: storeStop(w),
    review: review || "",
    paused: !!paused,
    signup: { popup: false, footer: false, coupon: "", ...SIGNUP, ...signup },
    coupons: coupons(w)
      .map((v) => ({
        name: v.name,
        text: couponText(w.data, v.name, clock(w).today),
      }))
      .filter((v) => v.text),
    noCodes: !!w.data.settings.noCodes,
    zone: w.prefs.zone || "America/New_York",
    // The store's own address, when its emails leave from there.
    from: ownSender(w),
    plan: w.plan,
    balanceDays: w.data.settings.balanceDays ?? null,
    owner: s.kind === "Owner",
    delivery: delivery(),
    tracked: !!process.env.RESEND_WEBHOOK_SECRET,
    month,
  };
}
// Links in an email are the customer's own: to pay, to sign, to unsubscribe.
const rows = (list, w) => {
  const known = kindsFor(words(w.data.settings));
  return list.map((v) => ({
    ...v,
    body: v.body?.replace(/https?:\/\/\S+/g, "[link]"),
    name: known[v.kind]?.name || (v.kind === "test" ? "Test" : "Account"),
  }));
};
const shown =
  "id,kind,recipient,subject,body,state,case when state<>'queued' then detail end as detail,tries,due,customer,booking,offer,created,sent from jobs where space=$1 and kind is not null and kind not in ('account','test')";
// An announcement can be thousands of emails: they have their own tab.
const single = " and kind<>'news'";
const troubled =
  "(state in ('bounced','failed','blocked','complained') or (state='queued' and tries>0))";

const groups = {
  offers: (v) => v.gets,
  joined: (v) => v.status === "Signed up",
  out: (v) => ["Unsubscribed", "Bounces"].includes(v.status),
  all: () => true,
};
// A spreadsheet must not run what someone typed as their name.
const cell = (v) =>
  '"' +
  String(v ?? "")
    .replace(/^[=+\-@\t]/, "'$&")
    .replaceAll('"', '""') +
  '"';

export async function emailsGet(req) {
  try {
    const q = req.nextUrl.searchParams;
    return await tx(async (c) => {
      const about = q.has("order") || q.has("customer"),
        s = await staff(c, req, about ? [...desk, "Clerk", "Viewer"] : desk),
        reply = (body) =>
          Response.json(body, { headers: { "Cache-Control": "no-store" } });
      if (q.has("order"))
        return reply({
          list: rows(
            (
              await c.query(
                "select " +
                  shown +
                  " and booking=$2 order by created desc limit 100",
                [s.space, Number(q.get("order")) || 0],
              )
            ).rows,
            await loadBrief(c, s.space),
          ),
        });
      if (q.has("domain"))
        return reply({
          space: s.space,
          ...domainView(await loadBrief(c, s.space), s.kind === "Owner"),
        });
      const w = await load(c, s.space);
      if (q.has("customer")) {
        const p = w.data.people.find((v) => v.id === Number(q.get("customer")));
        need(p, `${words(w.data.settings).Person} unavailable.`, 404);
        const v = p.email && (await contact(c, w.id, p.email));
        return reply({
          space: w.id, // which store the buttons beside this act for
          email: p.email,
          ...(p.email
            ? (await people(c, w)).find(
                (x) => x.email === p.email.toLowerCase(),
              )
            : {}),
          spam: v?.via || "",
          edit: s.kind !== "Viewer",
          list: rows(
            (
              await c.query(
                "select " +
                  shown +
                  " and (customer=$2 or lower(recipient)=lower($3)) order by created desc limit 100",
                [w.id, p.id, p.email || "-"],
              )
            ).rows,
            w,
          ),
        });
      }
      if (q.has("sent"))
        return reply({
          list: rows(
            (
              await c.query(
                "select " +
                  shown +
                  single +
                  (q.get("sent") === "problems" ? " and " + troubled : "") +
                  " and created<$2::timestamptz order by created desc,id limit 50",
                [w.id, q.get("before") || new Date(Date.now() + 60000)],
              )
            ).rows,
            w,
          ),
        });
      if (q.has("list")) {
        const all = await people(c, w),
          find = (q.get("q") || "").trim().toLowerCase(),
          group = groups[q.get("list")] || groups.offers,
          list = all
            .filter(group)
            .filter(
              (v) =>
                !find ||
                v.email.includes(find) ||
                (v.name || "").toLowerCase().includes(find),
            )
            .sort((a, b) =>
              (a.name || a.email).localeCompare(b.name || b.email),
            );
        if (q.has("export")) {
          await audit(c, w.id, s.email, "Exported the email list");
          const { Person } = words(w.data.settings);
          const lines = list.map((v) => [
            v.email,
            v.name,
            v.status === "Customer" ? Person : v.status,
            v.gets ? "Yes" : "No",
            v.since ? new Date(v.since).toISOString().slice(0, 10) : "",
            v.source,
            v.wording,
          ]);
          return new Response(
            "\ufeff" +
              [
                [
                  "Email",
                  "Name",
                  "Status",
                  "Gets offers",
                  "Since",
                  "Where",
                  "What they agreed to",
                ],
                ...lines,
              ]
                .map((v) => v.map(cell).join(","))
                .join("\r\n"),
            {
              headers: {
                "Content-Type": "text/csv; charset=utf-8",
                "Content-Disposition": 'attachment; filename="email-list.csv"',
                "Cache-Control": "no-store",
              },
            },
          );
        }
        return reply({
          list: list.slice(0, 200),
          found: list.length,
          counts: Object.fromEntries(
            Object.entries(groups).map(([k, v]) => [k, all.filter(v).length]),
          ),
        });
      }
      if (q.has("news")) return reply(await newsGet(c, w, q));
      return reply(await overview(c, w, s));
    });
  } catch (e) {
    return failure(e);
  }
}

// ---- Previews: a real booking of the store's, or a made-up one before it has any.
const sampleBooking = (w) => ({
  id: 1024,
  c: -1,
  start: date(9),
  end: date(9),
  timed: true,
  fromTime: "10:00",
  toTime: "16:00",
  delivery: true,
  address: "12 Example Street",
  lines: [
    { id: -1, qty: 1, name: "Bounce house", rate: 24000, basis: "Fixed" },
    { id: -2, qty: 40, name: "White chair", rate: 250, basis: "Fixed" },
  ],
  tax: w.data.settings.tax || 0,
  paid: 10000,
});
function example(w, kind, o, b) {
  const update = {
      finish: "Pay to keep your booking",
      reserved: "Booking confirmed",
      paid: "Payment received: " + money(w, 10000),
      balance: "Balance due",
      tomorrow: o.delivery ? "Delivery tomorrow" : "Pickup tomorrow",
      out: o.delivery ? "Delivered" : "Picked up",
      back: o.delivery ? "Collection tomorrow" : "Return tomorrow",
      returned: o.delivery ? "Collected" : "Returned",
      refund: "Refund: " + money(w, 10000),
    }[kind],
    link = (label) => ({ label, url: process.env.RELAY_ORIGIN + "/#preview" }),
    { balance } = emailValues(w, o),
    our = words(w.data.settings),
    code = w.emails.signup?.coupon,
    offer = couponText(w.data, code, clock(w).today),
    left = "Left to pay: " + balance;
  return {
    values: {
      update,
      quote_until: longDay(date(5)),
      rain_amount: money(w, 7500),
      rain_until: longDay(date(30)),
      last_event: eventDay(o.start),
      next_event: eventDay(date(364, o.start)),
      ...(kind === "cart"
        ? {
            event_day: eventDay(o.start),
            items: o.lines.map(lineText).join(", "),
          }
        : {}),
    },
    lines: {
      news: kind === "news" ? newsParts(w, b).lines : [],
      welcome: [offer && "Your code: " + code + " (" + offer + ")"],
      asked: ["Estimated total: " + emailValues(w, o).total],
      quote: ["Quote total: " + emailValues(w, o).total],
      finish: [partDue(w, 5000, total(o))],
      // One that a payment confirmed says what was paid.
      reserved:
        takesCards(w) && w.data.settings.autoReserve && o.paid > 0
          ? ["Payment received: " + money(w, o.paid), leftToPay(w, o)]
          : [left],
      paid: [update, left],
      balance: ["Balance due: " + balance],
      ready: [left],
      tomorrow: [left],
      refund: [update],
      missing: [
        "Missing or broken: 2 × White chair\nCharge: " + money(w, 3000),
      ],
      canceled: [
        "Your " +
          money(w, 10000) +
          " is saved as a rain check, good until " +
          longDay(date(365)) +
          ". Contact us to choose a new date.",
      ],
    }[kind],
    list:
      kind !== "ready"
        ? undefined
        : {
            title: "What to get ready",
            rows: o.lines
              .map((l) => [l, w.data.products.find((p) => p.id === l.id)?.prep])
              .filter(([l, prep]) => prep || l.id < 0)
              .map(
                ([l, prep]) =>
                  l.name +
                  ": " +
                  (prep ||
                    `a sample. Write yours on the ${our.thing}, under What the ${our.person} should have ready.`),
              ),
          },
    button: {
      welcome: link(`See our ${our.things}`),
      quote: link("See and accept your quote"),
      finish: link("Pay by card to keep it"),
      reserved: takesCards(w) && link("Pay by card"),
      balance: link("Pay by card"),
      ready: link("Pay by card"),
      review: link("Leave a review"),
      rain: link("See open dates"),
      cart: link(
        w.data.settings.quotes === "Instead"
          ? "Go back to your cart"
          : "Finish your booking",
      ),
      again: link("Book it again"),
      news:
        kind === "news" &&
        newsParts(w, b).button &&
        link(newsParts(w, b).button.label),
    }[kind],
    after:
      kind === "again"
        ? `Prices may have changed. You can change the date and the ${our.items} before you book.`
        : undefined,
    details: {
      rain: [
        "Rain check from booking #" + o.id,
        "Left to use: " + money(w, 7500),
        "Good until " + longDay(date(30)),
      ].join("\n"),
      cart: ["Your cart", spanText(o), ...o.lines.map(lineText)].join("\n"),
      again: ["What you had last year", ...o.lines.map(lineText)].join("\n"),
    }[kind],
    back: ["back", "overdue", "returned"].includes(kind),
    leave: process.env.RELAY_ORIGIN + "/#preview",
  };
}
function preview(w, b) {
  const real = b.order && w.data.orders.find((v) => v.id === b.order);
  need(!b.order || real, "Order unavailable.", 404);
  const o = real || sampleBooking(w),
    person = real
      ? w.data.people.find((p) => p.id === real.c)
      : { name: "Jamie Sample" };
  return letter(w, b.kind, {
    // These are about no booking.
    o: ["welcome", "cart", "news"].includes(b.kind) ? undefined : o,
    person,
    ...example(w, b.kind, o, b),
    wording: b.body
      ? cleanEmail(
          b.kind,
          b,
          coupons(w).map((v) => v.name),
        )
      : undefined,
  });
}

const whole = (v, { min, max }, name) => {
  need(
    Number.isInteger(v) && v >= min && v <= max,
    name + ": choose a number from " + min + " to " + max + ".",
    400,
  );
  return v;
};
export async function emailsPost(req) {
  try {
    const raw = await req.text();
    need(raw.length < 300000, "This email is too long.", 413);
    const b = JSON.parse(raw);
    await guard(req, b);
    if (newsOps.includes(b.op))
      return await newsPost(b, async (c, who) => {
        const s = await staff(c, req, who === "desk" ? desk : ["Owner"]);
        need(s.space === b.space, "Workspace changed. Refresh first.", 409);
        return s;
      });
    // These call Resend, so nothing may be locked meanwhile.
    if (Object.hasOwn(domainOps, b.op)) return await domainPost(req, b);
    return await tx(async (c) => {
      const person = ["join", "leave", "again"].includes(b.op),
        look = ["preview", "test"].includes(b.op),
        s = await staff(
          c,
          req,
          person ? [...desk, "Clerk"] : look ? desk : ["Owner"],
        );
      need(s.space === b.space, "Workspace changed. Refresh first.", 409);
      const w = await load(c, s.space, look ? "" : " for update");
      need(
        valid(w),
        "Subscription expired. Open Business to restore access.",
        402,
      );
      if (person) {
        need(validEmail(b.email), "Enter a valid email.", 400);
        if (b.op === "join") {
          const how = text(b.how, 300);
          need(how, "Write down how they agreed.", 400);
          const v = await ensureContact(c, w.id, b.email);
          // Only they can undo that, from the unsubscribe page.
          need(
            !v.unsubscribed,
            "They unsubscribed. They can join again from your sign-up form or the link in an earlier email.",
            409,
          );
          await join(c, w.id, {
            email: b.email,
            name: text(b.name, 150),
            source: "Added by " + s.email,
            wording: how,
          });
        } else if (b.op === "leave")
          await leave(c, w.id, b.email, "Removed by " + s.email);
        else
          await c.query(
            "update contacts set bounced=null,note=null where space=$1 and email=lower($2)",
            [w.id, b.email],
          );
        await audit(
          c,
          w.id,
          s.email,
          {
            join: "Added to offers",
            leave: "Removed from offers",
            again: "Email address tried again",
          }[b.op],
        );
        return Response.json({});
      }
      if (["preview", "test", "save", "set", "reset"].includes(b.op))
        need(
          Object.hasOwn(emailKinds, b.kind) &&
            (!emailKinds[b.kind].hidden || (look && b.kind === "news")),
          "Choose an email.",
          400,
        );
      if (look) {
        const v = preview(w, b);
        if (b.op === "preview") return Response.json(v);
        await c.query(
          "insert into jobs(id,space,recipient,subject,body,html,kind,state) values(gen_random_uuid()::text,$1,$2,$3,$4,$5,'test','queued')",
          [w.id, s.email, "Test: " + v.subject, v.text, v.html],
        );
        return Response.json({
          message: delivery()
            ? "Test on its way to " + s.email + "."
            : "Email delivery is not set up on this server, so the test stays in its local outbox.",
        });
      }
      const e = w.emails,
        kinds = (e.kinds ??= {});
      const timing = (own) => {
        if (!b.timing) return;
        const known = emailKinds[b.kind];
        own.timing = {};
        for (const [k, v] of Object.entries(known.timing || {}))
          own.timing[k] = whole(b.timing[k] ?? v.value, v, known.name);
      };
      if (b.op === "save") {
        const own = (kinds[b.kind] ??= {});
        Object.assign(
          own,
          cleanEmail(
            b.kind,
            b,
            coupons(w).map((v) => v.name),
          ),
        );
        timing(own);
        if (emailKinds[b.kind].skip && b.skip !== undefined)
          own.skip = text(b.skip, 300);
      } else if (b.op === "reset") {
        delete kinds[b.kind]?.subject;
        delete kinds[b.kind]?.body;
      } else if (b.op === "set") {
        const known = emailKinds[b.kind],
          own = (kinds[b.kind] ??= {});
        timing(own);
        if (typeof b.on === "boolean") {
          if (b.on && known.offer) {
            const stop = storeStop(w);
            need(!stop, stop, 409);
            need(
              b.kind !== "review" || e.review,
              "Add the link to your review page first.",
              409,
            );
          }
          need(
            b.on || b.kind !== "welcome" || !promised(w),
            "Your sign-up form promises a coupon, and the Welcome email delivers it. Take the coupon off the form first.",
            409,
          );
          own.on = b.on;
        }
      } else if (b.op === "settings") {
        const from = whole(b.from, { min: 0, max: 23 }, "Sending hours"),
          to = whole(b.to, { min: 1, max: 24 }, "Sending hours");
        need(from < to, "Sending hours must end after they start.", 400);
        e.hours = { from, to };
        w.prefs.notify = !!b.notify;
        const review = text(b.review, 500);
        need(
          !review || /^https:\/\/[^\s/]+\.[^\s]+$/.test(review),
          "Paste the full link to your review page. It starts with https://",
          400,
        );
        e.review = review;
        w.config.address = text(b.address, 300);
        w.config.country = text(b.country, 100);
      } else if (b.op === "signup") {
        const coupon = text(b.coupon, 60),
          on = !!b.popup || !!b.footer;
        if (on) {
          const stop = storeStop(w);
          need(!stop, stop, 409);
        }
        need(
          !coupon || couponText(w.data, coupon, clock(w).today),
          "That coupon cannot be used now. Choose another.",
          409,
        );
        e.signup = {
          popup: !!b.popup,
          footer: !!b.footer,
          coupon,
          title: text(b.title, 80) || SIGNUP.title,
          text: text(b.text, 300) || SIGNUP.text,
          button: text(b.button, 30) || SIGNUP.button,
          delay: whole(b.delay, { min: 3, max: 120 }, "Seconds to wait"),
        };
        if (promised(w)) (kinds.welcome ??= {}).on = true;
      } else need(false);
      await c.query(
        "update spaces set emails=$2,prefs=$3,config=$4 where id=$1",
        [w.id, e, w.prefs, w.config],
      );
      await audit(
        c,
        w.id,
        s.email,
        "Emails: " + b.op + (b.kind ? " " + emailKinds[b.kind].name : ""),
      );
      return Response.json(await overview(c, w, s));
    });
  } catch (e) {
    return failure(e);
  }
}
async function domainPost(req, b) {
  const [s, w] = await tx(async (c) => {
    const s = await staff(c, req, ["Owner"]);
    need(s.space === b.space, "Workspace changed. Refresh first.", 409);
    return [s, await loadBrief(c, s.space)];
  });
  need(ownDomains(), "This is not available here.", 404);
  const done = await domainOps[b.op](w, b);
  return tx(async (c) => {
    await audit(
      c,
      w.id,
      s.email,
      {
        domainSet: "Set up an email domain",
        domainLocal: "Changed the address emails come from",
        domainCheck: "Looked for the records of the email domain",
        domainDrop: "Removed the email domain",
      }[b.op],
    );
    const now = await loadBrief(c, s.space);
    return Response.json({
      ...done,
      view: { space: w.id, ...domainView(now, true) },
      card: { name: domainCard.name, ...(await domainCard.state(c, now)) },
    });
  });
}
const promised = (w) => {
  const s = w.emails.signup;
  return !!(s?.coupon && (s.popup || s.footer));
};

// ---- The public ends
export async function list(req) {
  try {
    const key = req.nextUrl.searchParams.get("k");
    // The unsubscribe button a mail app shows (RFC 8058): a plain form post from the mail
    // provider's servers, with no page of ours behind it.
    if (
      key &&
      !req.headers.get("content-type")?.startsWith("application/json")
    ) {
      need((await hits(hash("leave/" + key))) <= 60, "Try again later.", 429);
      const v = await one(
        pool,
        "select space,email from contacts where key=$1",
        key,
      );
      if (v) await tx((c) => leave(c, v.space, v.email, "Mail app"));
      return new Response(null, { status: 200 });
    }
    const b = await req.json();
    await guard(req, b, { shop: true });
    if (b.op === "signup") return await signup(b);
    if (b.op === "cart") return await keepCart(req, b);
    if (b.op === "cartDrop") return await dropCart(req, b);
    return await tx(async (c) => {
      const v = await one(
        c,
        `select c.space,c.email,c.unsubscribed,s.slug,s.data->'settings'->>'name' as store,
         s.config->'live'->>'theme' as theme,s.config->'live'->>'accent' as accent
         from contacts c join spaces s on s.id=c.space where key=$1`,
        String(b.k || ""),
      );
      need(
        v,
        "This link does not work any more. Reply to the email instead.",
        404,
      );
      if (b.op === "leave")
        await leave(c, v.space, v.email, "Unsubscribe link");
      else if (b.op === "back")
        await join(c, v.space, {
          email: v.email,
          source: "Unsubscribe page",
          wording: consentText(v.store),
          own: true,
        });
      else need(b.op === "about");
      return Response.json({
        store: v.store,
        slug: v.slug,
        // The page is in the colors of the store.
        look: { theme: v.theme, accent: v.accent },
        email: v.email,
        out: b.op === "about" ? !!v.unsubscribed : b.op === "leave",
      });
    });
  } catch (e) {
    return failure(e);
  }
}
const sources = ["Sign-up popup", "Sign-up form"];
async function signup(b) {
  const email = text(b.email, 200).toLowerCase();
  need(validEmail(email), "Enter a valid email address.", 400);
  return tx(async (c) => {
    const found = await one(c, "select id from spaces where slug=$1", b.slug);
    need(found, "Store unavailable", 404);
    // Someone typing in strangers' addresses gets a few minutes' worth, not a list's.
    need(
      (await hits(hash("signup/" + found.id))) <= 60,
      "Try again in five minutes.",
      429,
    );
    await scope(c, found.id);
    const w = await load(c, found.id),
      form =
        !w.suspended &&
        valid(w) &&
        w.config.published !== false &&
        signupView(w, clock(w).today);
    need(form, "This store is not taking sign-ups right now.", 409);
    // People do not see this field, so whoever filled it in is a robot.
    if (!b.website)
      await welcome(
        c,
        w,
        await join(c, w.id, {
          email,
          name: text(b.name, 80),
          source: sources.includes(b.source) ? b.source : sources[1],
          wording: form.consent,
        }),
      );
    // The same answer whether or not we knew the address, so nobody can test for one.
    return Response.json({
      message: form.offer
        ? "Thank you. If this is your first time signing up, your code is on its way to " +
          email +
          "."
        : "Thank you. You are on the list.",
    });
  });
}
