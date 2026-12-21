import { pool, one, tx, need, failure } from "../../server/db.mjs";
import { plans, billing } from "../../server/commercial.mjs";
export async function POST(req) {
  const r = await receive(req);
  if (!r.ok)
    await pool.query(
      "insert into failed_hooks values(gen_random_uuid()::text,'Subscription',now())",
    );
  return r;
}
async function receive(req) {
  let e;
  try {
    e = billing().webhooks.constructEvent(
      await req.text(),
      req.headers.get("stripe-signature"),
      process.env.RELAY_BILLING_WEBHOOK,
    );
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  try {
    return await tx(async (c) => {
      if (
        !(await one(
          c,
          "insert into events(id) values($1) on conflict do nothing returning id",
          e.id,
        ))
      )
        return Response.json({});
      const v = e.data.object;
      const w = await one(
        c,
        "select * from spaces where stripe=$1 for update",
        v.customer,
      );
      if (!w) return Response.json({});
      if (e.type.startsWith("customer.subscription.")) {
        const sub = await billing().subscriptions.retrieve(v.id);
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
      } else if (["invoice.paid", "invoice.payment_failed"].includes(e.type)) {
        const inv = await billing().invoices.retrieve(v.id);
        await c.query(
          "insert into invoices(id,space,amount,status,url) values($1,$2,$3,$4,$5) on conflict(id) do update set amount=excluded.amount,status=excluded.status,url=excluded.url",
          [inv.id, w.id, inv.amount_paid, inv.status, inv.hosted_invoice_url],
        );
      }
      return Response.json({});
    });
  } catch (err) {
    return failure(err);
  }
}
