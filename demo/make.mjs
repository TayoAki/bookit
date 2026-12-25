// Makes a test business with half a year of work in it, to look at Relay with and to show it:
//   npm run demo -- "Sunny Day Party Rentals"
//   npm run demo -- "Sunny Day Party Rentals" --email you@example.com
// Everything goes through the running app, the way its screens send it, so nothing is in the
// store that Relay would not take from a person, also the date of each payment. Only the days
// that nobody can choose in Relay, such as that of a hand-over, are set in the database
// afterwards (days.mjs): the app takes today for them. And the links that wait in the local
// inbox are read there, as npm run inbox does. What the business holds is in business.mjs.
// Every day is counted from the store's today, and nothing is left to chance but the password,
// so the same name gives the same store.
import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { deliveryQuote } from "../app/areas.js";
import { date, firstDue, nowIn, total } from "../app/lib.js";
import { answerCharge, readAnswers } from "../app/questions.js";
import { local, one, pool, tx } from "../server/db.mjs";
import { saveStore } from "../server/lists.mjs";
import * as business from "./business.mjs";
import { asWritten } from "./days.mjs";

const origin = process.env.RELAY_ORIGIN;
class Stop extends Error {}
const stop = (text) => {
  throw new Stop(text);
};

// Somebody at a browser, who keeps cookies: the owner, a crew or a customer.
function browser() {
  const cookies = new Map();
  return async function send(path, body, headers = {}) {
    const file = body instanceof Uint8Array,
      r = await fetch(origin + path, {
        method: body ? "POST" : "GET",
        headers: {
          Origin: origin,
          Cookie: [...cookies].map((v) => v.join("=")).join("; "),
          ...(body && !file ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        ...(body ? { body: file ? body : JSON.stringify(body) } : {}),
      }).catch(() =>
        stop(
          `Relay does not answer at ${origin}. Start it with launch.command, then try again.`,
        ),
      );
    for (const line of r.headers.getSetCookie()) {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/);
      cookies.set(name, value);
    }
    const text = await r.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
    if (!r.ok)
      throw Object.assign(
        Error(data.error || "The app answered " + r.status + "."),
        { status: r.status },
      );
    return data;
  };
}

// The newest link that waits for this address in the local inbox.
async function link(email) {
  const { rows } = await pool.query(
    "select body from jobs where sent is null and recipient=$1 and body like '%#key=%' order by due desc limit 1",
    [email],
  );
  return rows[0]?.body.match(/#key=([\w-]+)/)[1];
}

// Four groups of four, without letters and digits that look alike.
const newPassword = () =>
  Array.from({ length: 4 }, () =>
    Array.from(
      { length: 4 },
      () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)],
    ).join(""),
  ).join("-");

const here = (name) => new URL("photos/" + name, import.meta.url);
function photos() {
  try {
    return new Map(
      JSON.parse(readFileSync(here("photos.json"), "utf8")).map((p) => [
        p.file.replace(/\.\w+$/, ""),
        p,
      ]),
    );
  } catch (e) {
    return stop("The photos in demo/photos cannot be read: " + e.message);
  }
}

// What is being done, for the message when it fails.
let doing = "";
const step = (name) => {
  doing = name;
  console.log("  " + name);
};

async function make(name, email, slug, password, known) {
  const files = photos(),
    owner = browser(),
    at = (path, body) => owner(path, body && { ...body, space }),
    keys = Object.keys;
  let space, store;
  // One change as the app's pages send it. The answer is the store as it is now.
  const change = async (op, body) =>
    (store = await owner("/api", {
      ...body,
      op,
      workspace: space,
      rev: store.rev,
    }));

  step("Business and sign-in");
  const before = await link(email);
  try {
    await owner("/team", { op: "signup", email, name, slug });
  } catch (e) {
    if (e.status !== 409) throw e;
    return stop(
      `The store address “${slug}” is taken, so nothing was changed. Use another name.`,
    );
  }
  const key = await link(email);
  if (!key || key === before)
    stop(
      `${email} already has a sign-in here, so nothing was made. Leave out --email or give another one.`,
    );
  await owner("/team", { op: "accept", key, password });
  // From here on there is something to sign in to, also when a later step fails.
  known.made = true;
  space = (await owner("/team")).space;
  // A request that nobody took lapses after this many hours, and the owner should find it.
  await at("/team", { op: "prefs", hours: 720, zone: business.profile.zone });
  await at("/business", { op: "business", name, ...business.profile });
  await at("/business", { op: "offline", enabled: true });
  // Without this the trial ends after 30 days, and then nothing can be saved. Here a plan is
  // only simulated, unless Relay itself was connected to Stripe.
  if ((await owner("/business")).demo)
    await at("/business", { op: "plan", plan: "Growth" });
  const emails = (notify) =>
    at("/emails", {
      op: "settings",
      from: 8,
      to: 20,
      notify,
      review: "",
      address: business.profile.address,
      country: business.profile.country,
    });
  await emails(false);

  store = await owner("/api");
  // The day it is at the store, wherever this computer is.
  const today = nowIn(business.profile.zone).slice(0, 10),
    weekday = (day) => new Date(day + "T12:00:00").getDay(),
    near = [-1, 0, 1].map((n) => weekday(date(n, today))),
    // Closed on one day of the week that has no work now, a Monday if it can be.
    quiet = [1, 2, 3, 4].find((n) => !near.includes(n)),
    saturdayFrom = (day) => date((6 - weekday(day) + 7) % 7, day),
    calendar = {
      // Counts the days the store is open, so that no two of them are the same.
      soon: (n) => {
        let day = date(Math.min(n, 0), today);
        for (; n > 0; n--)
          do day = date(1, day);
          while (weekday(day) === quiet);
        return day;
      },
      saturday: (weeks, days = 0) =>
        date(weeks * 7 + days, saturdayFrom(date(weeks < 0 ? -2 : 1, today))),
    };

  step("Settings, delivery areas and crews");
  const settings = business.settings(name, quiet);
  await change("settings", { ...settings, only: true, name, email });
  const crew = (called) =>
    store.settings.crews.find((c) => c.name === called)?.id;

  step("Items with their photos");
  const sent = new Map(),
    send = async (file, purpose, more = {}) =>
      (
        await owner("/files", readFileSync(here(file)), {
          workspace: space,
          purpose,
          name: encodeURIComponent(file),
          ...more,
        })
      ).id,
    upload = (photo, ...more) => send(files.get(photo).file, ...more),
    ids = {},
    item = {};
  for (const [k, v] of Object.entries(business.items)) {
    const pictures = [];
    for (const photo of v.photos.filter((p) => files.has(p))) {
      if (!sent.has(photo)) sent.set(photo, await upload(photo, "item"));
      pictures.push({ id: sent.get(photo), alt: files.get(photo).alt });
    }
    const { related, bundles, ...form } = v;
    item[k] = {
      ...form,
      photos: pictures,
      // Customers only see what they can look at.
      visible: pictures.length > 0,
    };
    await change("product", item[k]);
    ids[k] = store.products.at(-1).id;
  }
  const of = (list) => list.map((k) => ids[k]);
  for (const { name, holds } of business.bundles)
    await change("kits", {
      name,
      ids: of(keys(holds)),
      counts: Object.fromEntries(keys(holds).map((k) => [ids[k], holds[k]])),
    });
  // What goes well together. The items had to be there first.
  for (const [k, { related = [], bundles = [] }] of Object.entries(
    business.items,
  ))
    if (related.length || bundles.length)
      await change("product", {
        ...item[k],
        id: ids[k],
        related: of(related),
        relatedKits: store.kits
          .filter((v) => bundles.includes(v.name))
          .map((v) => v.id),
      });
  for (const { of: list, ...v } of business.collections)
    await change("groups", { ...v, ids: of(list) });
  for (const { of: list, ...v } of business.coupons)
    await change("coupons", {
      ...v,
      ids: store.groups.filter((g) => list?.includes(g.name)).map((g) => g.id),
    });
  await change("settings", {
    only: true,
    sections: JSON.stringify({ hide: false, order: business.headings }),
    questions: JSON.stringify(
      Object.values(business.questions).map((q) => ({
        when: q.items ? "Items" : "Always",
        ...q,
        items: of(q.items || []),
      })),
    ),
  });
  // How the bookings in business.mjs answer: by the name of a question, and in words.
  const answers = (given = {}) =>
    keys(business.questions).flatMap((k, i) => {
      if (given[k] == null) return [];
      const q = store.settings.questions[i],
        value = String(given[k]);
      return {
        q: q.id,
        value: q.options.find((c) => c.label === value)?.id || value,
      };
    });

  step("Customers");
  const people = {};
  for (const [k, { zip, ...p }] of Object.entries(business.people)) {
    await change("customer", {
      ...p,
      address: p.address + " " + zip,
      country: business.profile.country,
    });
    people[k] = store.people.find((v) => v.email === p.email).id;
  }

  // Everything that happens to one booking, in the order it does. `written` has what
  // business.mjs says of each, by its number.
  const written = new Map();
  const lines = (list) =>
      Object.entries(list).map(([k, qty]) => ({ id: ids[k], qty })),
    times = ({ start, end = start, from, to }) => ({
      start,
      end,
      timed: true,
      fromTime: from,
      toTime: to,
    }),
    order = (id) => store.orders.find((o) => o.id === id),
    // The first part comes with the booking. All of it comes on the day of the party in cash,
    // and a few days before it by check or bank transfer, unless that day is still to come.
    paidOn = (v, [method, part]) => {
      const day = method === "Cash" ? v.start : date(-4, v.start);
      return part === "all" && day > v.made && day < today ? day : v.made;
    };
  // `on` has the day of each payment. Without it, it is paid today.
  async function pay(id, list = [], on) {
    for (const entry of list) {
      const [method, part] = entry,
        o = order(id),
        amount =
          part === "all" ? total(o) - o.paid : firstDue(store.settings, o);
      if (amount > 0)
        await change("payment", { id, method, amount, date: on?.(entry) });
    }
  }
  async function book(v) {
    const { address, zip } = business.people[v.who],
      delivery = !v.pickup,
      where = delivery && { address: address + " " + zip, zip };
    let charge;
    if (delivery) {
      // The delivery price as the order form works it out.
      const { distance } = await owner("/api", {
        op: "distance",
        workspace: space,
        rev: store.rev,
        zip,
      });
      const { fee, area } = deliveryQuote(
        store.settings,
        zip,
        { lines: [] },
        distance,
      );
      charge = { fee, area, feeName: "Delivery" };
    }
    await change("order", {
      ...times(v),
      ...where,
      ...charge,
      c: people[v.who],
      delivery,
      lines: lines(v.items),
      answers: answers(v.answers),
      code: v.code,
      note: v.note,
      tags: v.tags,
      draft: v.state === "Draft",
    });
    const { id } = store.orders[0];
    written.set(id, v);
    if (v.crews)
      await change("assign", {
        jobs: ["out", "back"].map((leg, i) => ({
          id,
          leg,
          crew: crew(v.crews[i]),
        })),
      });
    if (v.credit)
      await change("credit", {
        id,
        from: store.orders.find((o) => o.raincheck && o.c === people[v.who]).id,
      });
    await pay(id, v.pay, (entry) => paidOn(v, entry));
    if (v.deposit)
      await change("deposit", {
        id,
        method: v.deposit,
        date: paidOn(v, v.pay.at(-1)),
      });
    if (v.photo && files.has(v.photo))
      await upload(v.photo, "order", { order: String(id), kind: "setup" });
    if (v.quote)
      await change("sendQuote", { id, message: v.quote, email: true });
    if (v.state === "Canceled")
      await change("status", { id, status: v.state, keep: v.money });
    if (["Out", "Returned", "Archived"].includes(v.state))
      await change("status", { id, status: "Out" });
    if (["Returned", "Archived"].includes(v.state)) {
      await change("status", {
        id,
        status: "Returned",
        missing: Object.entries(v.missing || {}).map(([k, qty]) => ({
          id: ids[k],
          qty,
          amount: business.items[k].replace,
        })),
      });
      if (v.charge)
        await change("charge", { id, name: v.charge[0], amount: v.charge[1] });
      // What came up only then is paid the same way as the rest, a few days later.
      if (v.missing || v.charge)
        await pay(id, v.pay.slice(-1), () => date(4, v.end || v.start));
    }
    if (v.invoice) {
      await change("issue", { id, kind: "Invoice" });
      await change("document", { id: store.documents[0].id });
    }
    if (v.state === "Archived") await change("status", { id, status: v.state });
  }
  // In the order in which they were booked, as the numbers of orders go up with the days.
  const all = business
    .bookings(calendar)
    .map((v, i) => ({
      ...v,
      made:
        v.state === "Draft"
          ? today
          : date(-(v.booked || 10 + ((i * 7) % 9)), v.start),
    }))
    .sort((a, b) => a.made.localeCompare(b.made));
  step("Half a year of bookings, and those of the next two months");
  let automatic = false,
    told = false;
  for (const v of all) {
    // What is still to do after the last ones. On all of them it would be a long list.
    if (v.state === "Returned" && !automatic) {
      automatic = true;
      for (const { of: list, ...rule } of business.automations)
        await change("rules", {
          ...rule,
          enabled: true,
          groups: list.map((k) => [
            { field: "Product", op: "contains", value: business.items[k].name },
          ]),
        });
    }
    // No customer gets an email about a booking from before.
    const current = v.start >= date(-1, today);
    if (current !== told) await emails((told = current));
    await book(v);
  }
  if (!told) await emails(true);
  const { item: broken, ...repair } = business.repair(calendar);
  await change("blocks", { ...repair, product: ids[broken] });

  step("Storefront");
  await at("/business", {
    op: "site",
    ...business.site(name),
    logo: await send(business.marks.logo, "brand"),
    icon: await send(business.marks.icon, "brand"),
    cover: files.has(business.cover)
      ? await upload(business.cover, "brand", { kind: "cover" })
      : "",
  });
  await change("trialOrder", {
    start: calendar.saturday(2),
    end: calendar.saturday(2, 1),
  });
  const { preflight, rev, version } = await at("/business", {
    op: "preflight",
  });
  if (preflight.length) stop("Still missing: " + preflight.join(", ") + ".");
  await at("/business", { op: "publish", confirm: slug, rev, version });
  await at("/emails", { op: "signup", ...business.signup });
  store = await owner("/api");

  step("Customers in the store");
  const shop = "/api?shop&store=" + slug,
    guests = {};
  for (const k of business.accounts) {
    const { name, email, phone, address, zip, first, last } =
        business.people[k] || business.visitors[k],
      visit = (guests[k] = browser()),
      given = { email, name, password, consent: "on" };
    // Whoever the store knows is invited, so that what they booked before is in their account.
    if (people[k]) {
      store = await owner("/api");
      await change("invite", { id: people[k], email, label: name });
    } else await visit(shop, { op: "register", ...given });
    // Their code waits in the store's own list, where the owner sees it.
    const { code } = (await owner("/api")).outbox.find(
      (m) =>
        m.email === email && ["Invitation", "Registration"].includes(m.kind),
    );
    await visit(shop, { op: "redeem", code, ...given });
    await visit(shop, {
      op: "profile",
      name,
      phone,
      first,
      last,
      address: address + " " + zip,
    });
  }
  for (const v of business.online(calendar)) {
    const visit = guests[v.who] || browser(),
      { name, email, phone, address, zip } =
        business.people[v.who] || business.visitors[v.who],
      d = await visit(shop),
      rental = {
        ...times(v),
        delivery: true,
        lines: lines(v.items).map((l) => ({
          ...d.products.find((p) => p.id === l.id),
          ...l,
        })),
      },
      given = answers(v.answers);
    if (rental.lines.some((l) => !l.name)) continue;
    const { receipt } = await visit(shop, {
      ...rental,
      op: "request",
      name,
      email,
      phone,
      address: address + " " + zip,
      zip,
      note: v.note,
      quote: v.quote,
      answers: given,
      charges: answerCharge(
        readAnswers(d.settings, rental, given, { need: true }),
        rental.lines,
      ),
      accepted: true,
    });
    store = await owner("/api");
    if (v.taken) {
      await change("status", { id: receipt, status: "Reserved" });
      await pay(receipt, v.pay);
    }
  }
  for (const k of business.listed) {
    const { name, email } = business.people[k] || business.visitors[k];
    await browser()("/list", {
      op: "signup",
      slug,
      email,
      name,
      source: "Popup",
    });
  }

  step("The days on which the rest was written down");
  await tx(async (c) => {
    const w = await one(
      c,
      "select * from spaces where id=$1 for update",
      space,
    );
    asWritten(w.data, written, business.profile.zone);
    w.data.rev++;
    await saveStore(c, w);
    // An invoice always goes out by email, here also that of a booking from before.
    const before = [...written].filter(([, v]) => v.start < date(-1, today));
    await c.query(
      "delete from jobs where space=$1 and kind='invoice' and booking=any($2)",
      [space, before.map(([id]) => id)],
    );
  });

  step("A sign-in for the crew");
  const driver = "crew@" + slug + ".example";
  await at("/team", {
    op: "invite",
    email: driver,
    role: "Crew",
    crew: crew("Blue van"),
  });
  await browser()("/team", {
    op: "accept",
    key: await link(driver),
    password,
  });
  known.crew = driver;
  known.customer = business.people[business.accounts[0]].email;
  store = await owner("/api");
  return store;
}

async function run() {
  const args = process.argv.slice(2),
    at = args.indexOf("--email"),
    given =
      at < 0
        ? ""
        : args.splice(at, 2)[1] || stop("Write the address after --email."),
    name = args.join(" ").trim().replace(/\s+/g, " ");
  if (!local())
    stop(
      "This makes up customers and bookings, so it only runs with Relay on this computer. Run “source local.sh” first.",
    );
  if (process.env.RESEND_API_KEY)
    stop(
      "Real email is switched on here (RESEND_API_KEY), and the addresses of a test business do not exist. Switch it off first.",
    );
  if (!name)
    stop('Give the business a name: npm run demo -- "Sunny Day Party Rentals"');
  const odd = args.find((v) => v.startsWith("--"));
  if (odd) stop(`There is no option ${odd}. Only --email goes with the name.`);
  if (name.length > 100) stop("Use a name with at most 100 letters.");
  // The store address from the name: “Café Olé” is at cafe-ole.
  const slug = name
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40)
      .replace(/-$/, ""),
    email = (given || "owner@" + slug + ".example").toLowerCase(),
    chosen = process.env.RELAY_DEMO_PASSWORD,
    password = chosen || newPassword(),
    known = {};
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug))
    stop("Use a name with at least three letters or digits, such as A to Z.");
  if (password.length < 12 || password.length > 128)
    stop("RELAY_DEMO_PASSWORD needs 12 to 128 characters.");
  const began = Date.now(),
    signIn = () =>
      [
        "  Sign in at     " + origin,
        "  Email          " + email,
        "  Password       " +
          (chosen ? "the one in RELAY_DEMO_PASSWORD" : password),
        "  Store          " + origin + "/store?shop=" + slug,
      ].join("\n");
  console.log("Making " + name);
  try {
    const { products, people, orders } = await make(
      name,
      email,
      slug,
      password,
      known,
    );
    console.log(
      `
${name} is ready: ${products.length} items, ${people.length} customers and ${orders.length} bookings, in ${Math.round((Date.now() - began) / 1000)} seconds.

${signIn()}

The same password works for
  the crew       ${known.crew}, at the same page
  a customer     ${known.customer}, under Sign in on the store

${chosen ? "" : "Write the password down: it is not shown again. "}The rental terms and policies on the store are an example, not legal advice.`,
    );
  } catch (e) {
    if (e instanceof Stop && !known.made) throw e;
    stop(
      `It stopped at “${doing}”. The app answered: ${e.message}` +
        (known.made
          ? `\nWhat was made until then is there. Look at it, or use another name:\n${signIn()}`
          : ""),
    );
  }
}
try {
  await run();
} catch (e) {
  // What a person can do something about is said without the place in the code.
  console.error(e instanceof Stop ? e.message : e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
