import { hash, local } from "../../server/db.mjs";
import { noLinks } from "../emails";
import { accountText, defaultsFor, ownText } from "../templates";
import { words } from "../words";
import { site, delivery } from "./delivery";
import { book } from "./book";
import { cartHash, cleanCart } from "../cart";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { returnable, total } from "../lib";
import { requestText } from "../quotes";
const key = () => randomBytes(32).toString("hex");
const check = (ok, msg) => {
  if (!ok) throw Object.assign(Error(msg), { status: 400 });
};
const trim = (v, n = 150) =>
  String(v || "")
    .trim()
    .slice(0, n);
const same = (v) => trim(v).toLowerCase();
import { promisify } from "node:util";
const derive = promisify(scrypt);
const password = async (v, salt) => {
  check(
    typeof v === "string" && v.length >= 10 && v.length <= 128,
    "Enter a password of 10–128 characters.",
  );
  return (await derive(v, salt, 64)).toString("hex");
};
export const actions = [
  "register",
  "signin",
  "signout",
  "redeem",
  "forgot",
  "changeEmail",
  "profile",
  "password",
  "payPage",
];
// The customer a visitor of a store is signed in as, or null. Runs as the store page's role,
// which sees this store's logins alone.
export async function signedIn(c, req, slug) {
  const { rows } = await c.query(
    "select customer from clients join membership on login=clients.cid join visitors using(cid) where token=$1 and enabled=1 and visitors.expires>$2",
    [hash(req.cookies.get("relay_customer_" + slug)?.value || ""), Date.now()],
  );
  return rows[0]?.customer ?? null;
}
// The customer records that belong to a login: the one it was made for and, once somebody
// has shown that its email address is theirs, every other with that address, such as the one
// each guest checkout makes. A colleague who shares a company's record has an address of
// their own, so theirs count and not the company's.
export const ownRecords = (d, { user, login }) => [
  user.id,
  ...(login.proven && same(login.email)
    ? d.people
        .filter((p) => p !== user && same(p.email) === same(login.email))
        .map((p) => p.id)
    : []),
];
// Whether the store agreed on something with this customer: a discount, a tax rate or a deposit
// of their own.
const agreed = (p) =>
  p.discount > 0 ||
  p.customerTax != null ||
  !["Default", undefined].includes(p.depositPolicy);
// Whether the address of what a visitor sends in is theirs for sure. Whoever only typed it,
// or never opened a link we sent there, is told nothing that the store knows about it, and
// changes nothing that belongs to it.
export const isTheirs = (portal) =>
  !!portal?.user &&
  portal.login.proven &&
  same(portal.login.email) === same(portal.user.email);
// The same from the tables, for a request that does not load the whole store.
export async function signedRecords(c, req, slug, space) {
  const customer = await signedIn(c, req, slug);
  if (customer == null) return null;
  const { rows } = await c.query(
    `select p.id from visitors v join clients l using(cid) join spaces s on s.id=$2 join customers p on p.space=s.id
       where v.token=$1 and lower(p.f_email)=lower(l.email)
         and coalesce(l.proven,(s.data->'settings'->>'verify')::boolean,false)`,
    [hash(req.cookies.get("relay_customer_" + slug)?.value || ""), space],
  );
  return [...new Set([customer, ...rows.map((v) => v.id)])];
}
export async function accounts(db, d, req, slug) {
  const run = (sql, ...args) => {
    let i = 0;
    return db.query(
      sql.replaceAll("?", () => "$" + ++i),
      args,
    );
  };
  const get = async (...args) => (await run(...args)).rows[0];
  const token = hash(req.cookies.get("relay_customer_" + slug)?.value || ""),
    now = Date.now();
  await run("DELETE FROM visitors WHERE expires<=?", now);
  await run("DELETE FROM messages WHERE expires<=?", now);
  await run(
    "DELETE FROM maildetail WHERE code NOT IN (SELECT code FROM messages)",
  );
  await run(
    "INSERT INTO membership(login,customer) SELECT cid,cid FROM clients ON CONFLICT DO NOTHING",
  );
  const member = await get(
    "SELECT clients.*,customer,label FROM clients JOIN membership ON login=clients.cid JOIN visitors USING(cid) WHERE token=? AND enabled=1",
    token,
  );
  // Older logins count as proven where the store checks new ones now.
  if (member) member.proven ??= !!d.settings.verify;
  const s = d.settings,
    our = words(s),
    active = s.accounts && s.accounts !== "Off",
    person = (id) => d.people.find((p) => p.id === id);
  const user = active && member ? person(member.customer) : null;
  let queued, guessed;
  // Asked before anything is looked up about an address: the answer is the same for all.
  const emails = () =>
    check(local() || delivery(), "Email delivery is unavailable.");
  async function queue(
    cid,
    email,
    kind,
    label = member?.label || person(cid)?.name || email,
    cart,
  ) {
    if (delivery() && ["Registration", "Password reset"].includes(kind)) {
      const last = await get(
        "SELECT expires FROM messages WHERE email=? AND kind=?",
        email,
        kind,
      );
      if (last && last.expires > now + 3540000) return;
    }
    emails();
    const code = key(),
      stored = local() ? code : hash(code),
      link =
        (delivery() ? new URL(process.env.RELAY_ORIGIN).origin : "") +
        "/?store=" +
        slug +
        "#" +
        new URLSearchParams({ code, email, kind, name: label }) +
        (cart ? "&" + cartHash(cart).slice(1) : "");
    const vars = {
      store: s.name,
      name: label === email ? label : noLinks(label),
      link: link + "\nExpires in one hour.",
    };
    const [subject, body] = accountText(d.mail, kind, our).map((v) =>
      v.replace(/\{(store|link|name)\}/g, (_, k) => vars[k]),
    );
    await run("DELETE FROM messages WHERE email=? AND kind=?", email, kind);
    await run(
      "INSERT INTO messages VALUES(?,?,?,?,?)",
      stored,
      cid,
      email,
      kind,
      now + 3600000,
    );
    await run(
      "INSERT INTO maildetail VALUES(?,?,?,?)",
      stored,
      label,
      subject,
      local() ? body : "",
    );
    queued = { code, email, subject, body };
  }
  async function admin(b) {
    if (b.op === "settings") {
      if (!b.accounts || b.accounts === "Off")
        await run("DELETE FROM visitors;DELETE FROM messages");
      check(!b.captcha || site(), "Configure both reCAPTCHA keys first.");
      if (b.subject0 !== undefined)
        d.mail = Object.fromEntries(
          Object.entries(defaultsFor(our))
            .map(([k, v], i) => {
              const subject = trim(b["subject" + i], 180) || v[0],
                body = trim(b["body" + i], 5000) || v[1];
              check(
                !/[\r\n]/.test(subject) &&
                  !subject.includes("{link}") &&
                  (!v[1].includes("{link}") || body.includes("{link}")),
                k + " needs a single-line subject and a {link} in its message.",
              );
              return [k, [subject, body]];
            })
            // A text nobody changed is not kept, so it goes on following the store's words.
            .filter(([k, text]) => ownText(k, text, our)),
        );
    }
    if (b.op === "customer" && b.id) {
      check(
        !b.remove ||
          !(await get("SELECT login FROM membership WHERE customer=?", b.id)),
        `${our.People} with linked logins must retain their record.`,
      );
      if (b.remove || trim(b.email).toLowerCase() !== person(b.id)?.email)
        await run(
          "DELETE FROM messages WHERE cid=? AND kind='Invitation'",
          b.id,
        );
    }
    if (!["invite", "cancelInvite", "access"].includes(b.op)) return false;
    const p = person(b.id);
    check(active && p, `Enable accounts and save the ${our.person} first.`);
    const email = trim(b.email || p.email).toLowerCase();
    if (b.op === "access") {
      const login = b.login ?? p.id;
      check(
        await get(
          "SELECT login FROM membership WHERE login=? AND customer=?",
          login,
          p.id,
        ),
        "Unknown account.",
      );
      await run(
        "UPDATE clients SET enabled=? WHERE cid=?",
        b.enabled ? 1 : 0,
        login,
      );
      await run("DELETE FROM visitors WHERE cid=?", login);
      await run(
        "DELETE FROM messages WHERE cid=? AND kind!='Invitation'",
        login,
      );
    } else if (b.op === "cancelInvite")
      await run(
        "DELETE FROM messages WHERE cid=? AND email=? AND kind='Invitation'",
        p.id,
        email,
      );
    else {
      check(
        /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email) &&
          trim(b.label || p.name),
        "Enter a name and valid email.",
      );
      check(
        !(await get("SELECT cid FROM clients WHERE email=?", email)) &&
          !(await get(
            "SELECT cid FROM messages WHERE email=? AND (kind='Email address updated' OR (kind='Invitation' AND cid!=?))",
            email,
            p.id,
          )),
        "Account or invitation already exists.",
      );
      await run("DELETE FROM messages WHERE email=?", email);
      await queue(p.id, email, "Invitation", trim(b.label || p.name));
    }
    return true;
  }
  async function publicAction(b) {
    const email = trim(b.email).toLowerCase(),
      account = await get("SELECT * FROM clients WHERE email=?", email);
    const ok = (message, cookie) => ({ message, cookie });
    const loginName = async ({ cid }) =>
      (await get("SELECT label FROM membership WHERE login=?", cid)).label ||
      email;
    const login = async (cid) => {
      const t = key();
      await run("DELETE FROM visitors WHERE token=?", token);
      await run(
        "INSERT INTO visitors VALUES(?,?,?)",
        hash(t),
        cid,
        now + 604800000,
      );
      return ok(
        "Signed in",
        "relay_customer_" +
          slug +
          "=" +
          t +
          "; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800",
      );
    };
    const create = async (customer, mail, pw, label, proven) => {
      const id = (await get("SELECT cid FROM clients WHERE cid=?", customer))
        ? (await get("SELECT LEAST(0,MIN(cid))-1 id FROM clients")).id
        : customer;
      await run(
        "INSERT INTO membership VALUES(?,?,?,?,?)",
        id,
        customer,
        label,
        now,
        s.terms || "",
      );

      const salt = key();
      await run(
        "INSERT INTO clients(cid,email,salt,digest,enabled,proven) VALUES(?,?,?,?,1,?)",
        id,
        mail,
        salt,
        await password(pw, salt),
        proven,
      );
      await run("DELETE FROM messages WHERE email=?", mail);
      return id;
    };
    if (b.op === "signout") {
      await run("DELETE FROM visitors WHERE token=?", token);
      return ok(
        "Signed out",
        "relay_customer_" +
          slug +
          "=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0",
      );
    }
    check(active, "Accounts are disabled.");
    if (b.op === "signin") {
      const digest = await password(b.password, account?.salt || "missing");
      check(
        account?.enabled &&
          timingSafeEqual(Buffer.from(digest), Buffer.from(account.digest)),
        "Check the email and password or contact the store.",
      );
      return await login(account.cid);
    }
    if (b.op === "changeEmail") {
      check(
        user && (await password(b.current, member.salt)) === member.digest,
        "Incorrect current password.",
      );
      check(
        email !== member.email &&
          /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email),
        "Enter an unused email.",
      );
      emails();
      // One that somebody else uses reads the same here, and gets no link.
      if (
        !account &&
        !(await get("SELECT code FROM messages WHERE email=?", email))
      ) {
        await run(
          "DELETE FROM messages WHERE cid=? AND kind='Email address updated'",
          member.cid,
        );
        await queue(member.cid, email, "Email address updated");
      }
      return ok("Confirm the new address using the link or code.");
    }
    if (b.op === "forgot") {
      emails();
      if (account?.enabled)
        await queue(
          account.cid,
          email,
          "Password reset",
          await loginName(account),
        );
      return ok(
        delivery()
          ? "If eligible, check your email."
          : "If eligible, a reset code is in the store’s local outbox.",
      );
    }
    if (b.op === "register") {
      check(!s.terms || b.consent === "on", `Accept the ${our.booking} terms.`);
      check(
        !s.captcha || b.checkedCaptcha,
        "Registration verification failed.",
      );
      check(s.registration, "Registration is by invitation only.");
      const name = trim(b.name);
      check(
        name && /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email),
        "Enter your name and email.",
      );
      const invited = await get(
        "SELECT cid FROM messages WHERE email=? AND kind IN ('Invitation','Email address updated')",
        email,
      );
      check(
        s.verify || (!account && !invited),
        "Use your invitation or sign in.",
      );
      if (s.verify) {
        emails();
        // Whether the address has an account is told in its mailbox, not here.
        if (account?.enabled)
          await queue(
            account.cid,
            email,
            "Password reset",
            await loginName(account),
          );
        else if (!account && !invited)
          // With the items and dates in their cart, never what they typed.
          await queue(
            null,
            email,
            "Registration",
            name,
            cleanCart(b.cart, d.products),
          );
        return ok(
          delivery()
            ? "Check your email to confirm your account."
            : "Use the registration code from the store’s local outbox.",
        );
      }
      const id = 1 + Math.max(0, ...d.people.map((p) => p.id));
      await create(id, email, b.password, name, false);
      d.people.push({
        id,
        email,
        name,
        phone: "",
        address: "",
        discount: 0,
        tags: "",
      });
      return await login(id);
    }
    if (b.op === "redeem") {
      const m = await get(
        "SELECT * FROM messages LEFT JOIN maildetail USING(code) WHERE code=? AND email=?",
        local() ? trim(b.code) : hash(trim(b.code)),
        email,
      );
      check(
        m,
        "This link or code does not work any more. Sign in, or ask for a new one.",
      );
      if (m.kind === "Email address updated") {
        const old = await get(
          "SELECT * FROM clients WHERE cid=? AND enabled=1",
          m.cid,
        );
        check(old && !account, "Invalid email change.");
        guessed = !(old.proven ?? s.verify);
        await run("UPDATE clients SET email=? WHERE cid=?", email, m.cid);
        const company = person(
          (await get("SELECT customer FROM membership WHERE login=?", m.cid))
            .customer,
        );
        if (company.email === old.email) company.email = email;
      }
      if (["Password reset", "Email address updated"].includes(m.kind)) {
        check(
          m.kind === "Email address updated" ||
            (account?.enabled && m.cid === account.cid),
          "Access disabled.",
        );
        const salt = key();
        await run(
          "UPDATE clients SET salt=?,digest=?,proven=true,offers=null WHERE cid=?",
          salt,
          await password(b.password, salt),
          m.cid,
        );
        await run("DELETE FROM visitors WHERE cid=?", m.cid);
        await run(
          "DELETE FROM messages WHERE cid=? AND kind!='Invitation'",
          m.cid,
        );
        await queue(m.cid, email, "Password updated", m.label);
        return await login(m.cid);
      }
      check(
        m.kind === "Registration" || // who accepted them to get this
          (m.kind === "Invitation" && (!s.terms || b.consent === "on")),
        `Accept the ${our.booking} terms.`,
      );
      let id = m.cid;
      const name = trim(b.name) || m.label;
      if (m.kind === "Registration") {
        check(s.registration, "Registration is by invitation only.");
        // The code shows that the address is theirs. So what the store agreed with them counts
        // for the account too: it opens the record that says so, as an invitation does. A
        // second record would leave them without it, and the store with two to look after.
        const known = d.people
          .filter((p) => same(p.email) === email && agreed(p))
          .map((p) => p.id);
        if (known.length) id = Math.max(...known);
        else {
          id = 1 + Math.max(0, ...d.people.map((p) => p.id));
          d.people.push({
            id,
            email,
            name,
            phone: "",
            address: "",
            discount: 0,
            tags: "",
          });
        }
      }
      check(
        !account && person(id),
        "Account details changed. Request another invitation.",
      );
      return await login(
        await create(
          id,
          email,
          b.password,
          m.kind === "Invitation" ? m.label || person(id).name : name,
          true,
        ),
      );
    }
    check(user, "Sign in first.");
    if (b.op === "password") {
      check(
        timingSafeEqual(
          Buffer.from(await password(b.current, member.salt)),
          Buffer.from(member.digest),
        ),
        "Incorrect current password.",
      );
      const salt = key();
      await run(
        "UPDATE clients SET salt=?,digest=? WHERE cid=?",
        salt,
        await password(b.password, salt),
        member.cid,
      );
      await run("DELETE FROM visitors WHERE cid=?", member.cid);
      await run(
        "DELETE FROM messages WHERE cid=? AND kind!='Invitation'",
        member.cid,
      );
      await queue(member.cid, member.email, "Password updated");
      return await login(member.cid);
    }
    check(trim(b.name), "Enter your name.");
    Object.assign(user, {
      ...book(b),
      name: trim(b.name),
      phone: trim(b.phone, 40),
      address: trim(b.address, 400),
    });
    return ok("Profile saved");
  }
  const profile = () => {
    const mine = user && new Set(ownRecords(d, { user, login: member }));
    return user
      ? {
          id: user.id,
          name: user.name,
          email: member.email,
          loginName: member.label,
          phone: user.phone,
          address: user.address,
          discount: user.discount,
          addresses: user.addresses,
          customerTax: user.customerTax,
          customerType: user.customerType,
          country: user.country,
          first: user.first,
          last: user.last,
          depositPolicy: user.depositPolicy,
          customerAmount: user.customerAmount,
          orders: d.orders
            // A draft is the store's own, unless the customer asked for it.
            .filter((o) => mine.has(o.c) && (o.status !== "Draft" || o.asked))
            .map((o) => ({
              id: o.id,
              start: o.start,
              end: o.end,
              fromTime: o.fromTime,
              toTime: o.toTime,
              status: o.status,
              asking: requestText(o, d.today),
              // Without a price until the store sent one, and while it changes that.
              total:
                o.status !== "Draft"
                  ? total(o)
                  : (o.quote || o.agreement)?.outdated
                    ? null
                    : (o.quote?.total ?? (o.agreement ? total(o) : null)),
              paid: o.paid,
              // Nothing to bring back: finished, not "returned".
              done: o.status === "Returned" && !returnable(o),
              lines: o.lines.map(({ id, name, qty, unit }) => ({
                id,
                name,
                qty,
                unit,
              })),
            })),
        }
      : null;
  };
  return {
    user,
    login: member,
    // An address that nobody had proven was replaced: what is known about it is not theirs.
    guessed: () => guessed,
    admin,
    publicAction,
    profile,
    queued: () => queued,
    staff: async () => ({
      delivery: delivery(),
      configuredCaptcha: !!site(),
      outbox: (
        await run(
          "SELECT * FROM messages LEFT JOIN maildetail USING(code) ORDER BY expires DESC",
        )
      ).rows
        .map((m) => ({ ...m, expires: Number(m.expires) }))
        .map((m, i) =>
          !local() || delivery()
            ? {
                cid: m.cid,
                email: m.email,
                label: m.label,
                kind: m.kind,
                expires: m.expires,
                subject: m.subject,
                code: "message-" + i,
              }
            : m,
        ),
      clients: (
        await run(
          "SELECT customer cid,login,email,enabled,label,accepted,COALESCE(proven,?) proven FROM clients JOIN membership ON login=clients.cid",
          !!d.settings.verify,
        )
      ).rows,
    }),
  };
}
