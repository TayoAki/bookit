// The carts visitors ticked a box for at checkout, to be sent a link if they do not book
// (app/KeepCart.jsx). A cart holds the address, items, amounts, dates and times, and is gone
// as soon as they book, untick the box or have been written to (unfinished, emails.mjs).
import { randomUUID } from "node:crypto";
import { brief, hash, hits, need, one, tx, visitorIp } from "./db.mjs";
import { scope, valid } from "./commercial.mjs";
import { ensureContact } from "./contacts.mjs";
import { cleanCart } from "../app/cart.js";
import { billDays, duration } from "../app/lib.js";
import { clock } from "./letters.mjs";
import { cartText, cartView, validEmail } from "../app/emails.js";
import { words } from "../app/words.js";
const uuid = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const EACH = 40; // new carts an hour in one store

export async function keepCart(req, b) {
  const email = String(b.email || "")
    .trim()
    .toLowerCase()
    .slice(0, 150);
  need(validEmail(email), "Enter a valid email address.", 400);
  const visitor = visitorIp(req);
  return tx(async (c) => {
    const found = await one(c, "select id from spaces where slug=$1", b.slug);
    need(found, "Store unavailable", 404);
    need(
      (await hits(hash("cart/" + found.id))) <= 300 &&
        (!visitor ||
          (await hits(hash("cart/" + found.id + "/" + visitor))) <= 60),
      "Try again in five minutes.",
      429,
    );
    await scope(c, found.id);
    // The store first, as everywhere: a booking that is being saved holds it and then takes
    // the cart away.
    const w = await one(
      c,
      "select " + brief + " from spaces s where s.id=$1 for key share of s",
      found.id,
    );
    need(
      !w.suspended &&
        valid(w) &&
        w.config.published !== false &&
        w.data.settings.open &&
        // Only people who signed in may see what this store has, and they have no such box.
        w.data.settings.accounts !== "Browse" &&
        cartView(w),
      "This store does not keep carts.",
      409,
    );
    const { rows } = await c.query(
        "select id,f_visible as visible from products where space=$1",
        [w.id],
      ),
      { gone, ...cart } = cleanCart(b, rows) || {};
    need(
      cart.lines &&
        cart.start >= clock(w).today &&
        cart.end &&
        duration(cart) > 0 &&
        billDays(cart) <= 365,
      `Choose ${words(w.data.settings).items} and dates first.`,
      400,
    );
    const id = uuid(b.id) ? b.id : randomUUID();
    // People do not see this field, so whoever filled it in is a robot.
    if (b.website) return Response.json({ id });
    // Two tabs, one address: the later one wins.
    await c.query("select pg_advisory_xact_lock(hashtext($1))", [
      "cart/" + w.id,
    ]);
    const had = await one(
      c,
      "select id from carts where space=$1 and id=$2",
      w.id,
      id,
    );
    if (!had) {
      const { n } = await one(
        c,
        "select count(*)::int as n from carts where space=$1 and created>now()-interval '1 hour'",
        w.id,
      );
      // Said to nobody: a person can still book, and a robot learns nothing.
      if (n >= EACH) return Response.json({ id });
    }
    await c.query("delete from carts where space=$1 and email=$2 and id<>$3", [
      w.id,
      email,
      id,
    ]);
    await c.query(
      `insert into carts(space,id,email,cart) values($1,$2,$3,$4)
         on conflict(space,id) do update set email=excluded.email,cart=excluded.cart,changed=now()`,
      [w.id, id, email, cart],
    );
    await ensureContact(c, w.id, email);
    // Where Relay has this address from. It is no yes to offers, so consent stays empty.
    await c.query(
      "update contacts set source=$3,wording=$4 where space=$1 and email=$2 and consent is null and source is null",
      [w.id, email, "Asked at checkout for a link to their cart", cartText],
    );
    // The same answer whether or not we knew the address, so nobody can test for one.
    return Response.json({ id });
  });
}
export async function dropCart(req, b) {
  if (uuid(b.id))
    await tx(async (c) => {
      const found = await one(c, "select id from spaces where slug=$1", b.slug);
      if (found)
        await c.query("delete from carts where space=$1 and id=$2", [
          found.id,
          b.id,
        ]);
    });
  return Response.json({});
}
// Someone booked, so no email that asks them to: neither the cart they were filling, on
// this device or another, nor what waits in the queue. One that is on its way out right now
// is left alone, or a slow email service would hold up the booking.
export async function booked(c, w, email, cartId) {
  email = String(email || "")
    .trim()
    .toLowerCase();
  await c.query("delete from carts where space=$1 and (email=$2 or id=$3)", [
    w.id,
    email || null,
    uuid(cartId) ? cartId : null,
  ]);
  if (email)
    await c.query(
      `delete from jobs where id in(select id from jobs where space=$1 and lower(recipient)=$2 and offer
         and kind in ('cart','again') and sent is null and state='queued' for update skip locked)`,
      [w.id, email],
    );
}
