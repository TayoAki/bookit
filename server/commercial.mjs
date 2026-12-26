import { randomBytes } from "node:crypto";
import { reveal } from "./secrets.mjs";
import { need, one, local, hash, pool } from "./db.mjs";
import { TOTP, Secret } from "otpauth";
import Stripe from "stripe";
// Dollars a month, products, staff, and GB for photos and files.
export const plans = {
  Starter: [29, 100, 2, 1],
  Growth: [69, 1000, 5, 5],
  Pro: [149, Infinity, 15, 20],
};
export const admin = (email) =>
  !!process.env.RELAY_ADMIN && process.env.RELAY_ADMIN === email;
export const demo = () => local() && !process.env.RELAY_BILLING_KEY;
// `items` is there on a store read without them (`brief` in db.mjs).
const itemsOf = (w) => w.items ?? w.data?.products?.length;
export const valid = (w) =>
  !w.suspended &&
  (itemsOf(w) === undefined || itemsOf(w) <= plans[w.plan]?.[1]) &&
  (w.state === "internal" ||
    w.state === "active" ||
    (w.state === "trialing" && w.trial > new Date()) ||
    (w.state === "past_due" && w.grace > new Date()));
// The same in SQL for a store `s`, but for the number of its items.
export const validStore =
  "(not s.suspended and (s.state in ('internal','active') or s.state='trialing' and s.trial>now() or s.state='past_due' and s.grace>now()))";
export const brand = (w) =>
  Object.fromEntries(
    [
      "logo",
      "icon",
      "cover",
      "description",
      "title",
      "theme",
      "accent",
      "about",
      "contact",
      "hero",
      "links",
      "footer",
      "layout",
      "font",
      "heading",
      "eyebrow",
      "privacy",
      "conditions",
      "refund",
      "cookies",
    ].map((k) => [k, w.config.live?.[k]]),
  );
export function checkUsage(w, products, people = 0) {
  const p = plans[w.plan];
  need(p, "Choose a plan first.", 409);
  need(
    products <= p[1],
    `The ${w.plan} plan holds ${p[1]} items. Choose a larger plan under Business, or delete items you no longer offer.`,
    409,
  );
  need(
    people <= p[2],
    `The ${w.plan} plan has room for ${p[2]} people, counting invitations that are still open. Choose a larger plan under Business, remove somebody or cancel an invitation.`,
    409,
  );
}
export async function scope(c, id) {
  await one(c, "select set_config('relay.space',$1,true)", id);
  await c.query("SET LOCAL ROLE relay_scoped");
}
export const authenticator = (email, secret) =>
  new TOTP({
    issuer: "Relay",
    label: email,
    secret: secret || new Secret({ size: 20 }),
  });
export async function replaceCodes(c, id) {
  const codes = Array.from({ length: 8 }, () =>
    randomBytes(16).toString("hex").match(/.{8}/g).join("-"),
  );
  await c.query("delete from recovery_codes where who=$1", [id]);
  for (const value of codes)
    await c.query("insert into recovery_codes(who,digest) values($1,$2)", [
      id,
      hash(value),
    ]);
  return codes;
}
export async function otp(c, u, code, secret = u.otp) {
  if (!secret) return;
  const value = String(code || "")
    .trim()
    .toLowerCase();
  if (
    u.otp &&
    secret === u.otp &&
    /^[0-9a-f]{8}(-[0-9a-f]{8}){3}$/.test(value)
  ) {
    const used = await one(
      c,
      "delete from recovery_codes where who=$1 and digest=$2 returning who",
      u.id,
      hash(value),
    );
    need(used, "Recovery code invalid or already used.", 401);
    return true;
  }
  const t = authenticator(u.email, reveal(u.id, secret));
  const delta = t.validate({ token: String(code || ""), window: 1 });
  const slot = t.counter() + delta;
  need(
    delta !== null && slot > Number(u.last_otp || 0),
    "Enter a fresh authenticator code.",
    401,
  );
  await c.query("update staff set last_otp=$1 where id=$2", [slot, u.id]);
}
export const billing = () => {
  need(
    process.env.RELAY_BILLING_KEY && process.env.RELAY_BILLING_WEBHOOK,
    "Configure Stripe Billing first.",
    503,
  );
  return new Stripe(process.env.RELAY_BILLING_KEY, {
    ...(local() && process.env.RELAY_BILLING_KEY === "sk_test_billing_fixture"
      ? { host: "127.0.0.1", port: 3192, protocol: "http" }
      : {}),
    timeout: 6000,
    maxNetworkRetries: 1,
  });
};
// For what does nothing yet at Stripe or Square (an error of `call` in square.mjs), such as
// making a page to pay on: it can simply be tried again when there is no answer.
export const answered = (question) =>
  question.catch((e) => {
    if (!(e.square || e instanceof Stripe.errors.StripeError) || refused(e))
      throw e;
    const by = e.square ? "Square" : "Stripe";
    console.error(by + " did not answer", e.code || e.type || e.kind);
    need(false, by + " is not answering. Try again in a minute.", 503);
  });
// Whether they said no, so that nothing happened. After no answer, an error of its own or
// "too many at once" that is not known.
export const refused = (e) =>
  e.statusCode >= 400 &&
  e.statusCode < 500 &&
  ![409, 429].includes(e.statusCode);
// Changes the plan. What Stripe has to do with it is not asked while the business is locked:
// it comes back as a function that returns the address of Stripe's page.
export async function subscribe(c, w, s, b) {
  const plan = b.plan;
  if (b.op === "plan") {
    need(Object.hasOwn(plans, plan), "Invalid plan.", 400);
    checkUsage(
      { ...w, plan },
      w.data.products.length,
      Number(
        (
          await one(
            c,
            "select (select count(*) from roles where space=$1)+(select count(*) from tickets where space=$1 and purpose='invite' and expires>now()) as count",
            w.id,
          )
        ).count,
      ),
    );
  }
  if (demo()) {
    const state =
      b.op === "cancelPlan"
        ? "canceled"
        : b.op === "failPlan"
          ? "past_due"
          : "active";
    await c.query(
      "update spaces set state=$2,plan=coalesce($3,plan),grace=case when $2='past_due' then coalesce(grace,now()+interval '7 days') end where id=$1",
      [w.id, state, b.op === "plan" ? plan : null],
    );
    // Saved with the rest of the config (app/business/route.js).
    w.config.planEnds = state === "canceled" ? new Date() : undefined;
    if (state === "active")
      await c.query(
        "insert into invoices(id,space,amount,status) values(gen_random_uuid()::text,$1,$2,'Simulated')",
        [w.id, plans[b.op === "plan" ? plan : w.plan][0] * 100],
      );
    return;
  }
  const stripe = billing(),
    origin = process.env.RELAY_ORIGIN + "/console#Subscription",
    manage = b.op === "portal" || (w.subscription && w.state !== "canceled"),
    price = manage || process.env["RELAY_PRICE_" + plan.toUpperCase()];
  need(price, "Configure the selected Stripe price.", 503);
  return async () => {
    let customer = w.stripe;
    if (!customer) {
      ({ id: customer } = await answered(
        stripe.customers.create(
          { email: s.email, metadata: { workspace: w.id } },
          { idempotencyKey: "business-" + hash(w.id + "/" + s.email) },
        ),
      ));
      // Two owners at once: the first one's counts.
      await pool.query(
        "update spaces set stripe=$1 where id=$2 and stripe is null",
        [customer, w.id],
      );
      customer = (
        await one(pool, "select stripe from spaces where id=$1", w.id)
      ).stripe;
    }
    const page = manage
      ? stripe.billingPortal.sessions.create({ customer, return_url: origin })
      : stripe.checkout.sessions.create(
          {
            customer,
            mode: "subscription",
            allow_promotion_codes: true,
            line_items: [{ price, quantity: 1 }],
            success_url: origin,
            cancel_url: origin,
            subscription_data: {
              metadata: { workspace: w.id },
              ...(w.state === "trialing" && w.trial - Date.now() > 172800000
                ? { trial_end: Math.floor(+w.trial / 1000) }
                : {}),
            },
          },
          {
            idempotencyKey: hash(
              w.id +
                plan +
                (w.subscription || "") +
                Math.floor(Date.now() / 1800000),
            ),
          },
        );
    return (await answered(page)).url;
  };
}
