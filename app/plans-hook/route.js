import { one, tx, need, failure, pool } from "../../server/db.mjs";
import { inTurn } from "../../server/shelf.mjs";
import { letter, watched, wrongSignature } from "../../server/hooks.mjs";
import { plans, billing } from "../../server/commercial.mjs";
export const POST = watched("Subscription", receive);
async function receive(req) {
  let e;
  try {
    e = billing().webhooks.constructEvent(
      await letter(req),
      req.headers.get("stripe-signature"),
      process.env.RELAY_BILLING_WEBHOOK,
    );
  } catch {
    return wrongSignature();
  }
  const v = e.data.object,
    isPlan = e.type.startsWith("customer.subscription."),
    isInvoice = ["invoice.paid", "invoice.payment_failed"].includes(e.type);
  // Stripe is asked before the business is locked, and about one customer once at a time: its
  // last answer is the one that stays.
  const apply = async () => {
    if (!(await one(pool, "select from spaces where stripe=$1", v.customer)))
      return Response.json({});
    const sub = isPlan && (await billing().subscriptions.retrieve(v.id)),
      inv = isInvoice && (await billing().invoices.retrieve(v.id));
    return tx(async (c) => {
      if (
        !(await one(
          c,
          "insert into events(id) values($1) on conflict do nothing returning id",
          e.id,
        ))
      )
        return Response.json({});
      const w = await one(
        c,
        "select * from spaces where stripe=$1 for update",
        v.customer,
      );
      if (!w) return Response.json({});
      if (sub) {
        if (w.subscription && w.subscription !== v.id && w.state !== "canceled")
          return Response.json({});
        const plan = Object.keys(plans).find(
          (k) =>
            process.env["RELAY_PRICE_" + k.toUpperCase()] ===
            sub.items.data[0].price.id,
        );
        need(plan);
        await c.query(
          "update spaces set plan=$1,state=$2,subscription=$3,grace=case when $2='past_due' then coalesce(grace,now()+interval '7 days') end,trial=coalesce(to_timestamp($4),trial) where id=$5",
          [plan, sub.status, v.id, sub.trial_end, w.id],
        );
        // Canceled ahead of time it goes on until the end of what is paid.
        const ends =
          sub.ended_at ||
          sub.cancel_at ||
          (sub.cancel_at_period_end &&
            (sub.items.data[0].current_period_end || sub.current_period_end));
        await c.query(
          "update spaces set config=config-'planEnds'||$1::jsonb where id=$2",
          [ends ? { planEnds: new Date(ends * 1000) } : {}, w.id],
        );
      } else if (inv) {
        await c.query(
          "insert into invoices(id,space,amount,status,url) values($1,$2,$3,$4,$5) on conflict(id) do update set amount=excluded.amount,status=excluded.status,url=excluded.url",
          [inv.id, w.id, inv.amount_paid, inv.status, inv.hosted_invoice_url],
        );
      }
      return Response.json({});
    });
  };
  try {
    return await inTurn("plan/" + v.customer, apply);
  } catch (err) {
    return failure(err);
  }
}
