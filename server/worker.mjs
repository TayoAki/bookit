import { pathToFileURL } from "node:url";
import { backup } from "./backup.mjs";
import { pool, tx, one, local, beat, beats } from "./db.mjs";
import { sweep } from "./jobs.mjs";
import { sweepAgreements } from "./agreements.mjs";
import { deliver, delivery, senderRejected } from "../app/api/delivery.js";
async function alert(kind) {
  console.error("Relay needs attention", kind);
  if (!process.env.RELAY_ALERT_EMAIL || !delivery()) return;
  const id = kind + new Date().toISOString().slice(0, 13);
  if (
    await one(
      pool,
      "insert into alert_log(id) values($1) on conflict do nothing returning id",
      id,
    )
  )
    // An alert that cannot be sent must not stop the rest of this worker cycle.
    await deliver({
      code: id,
      email: process.env.RELAY_ALERT_EMAIL,
      subject: "Relay operational alert",
      body: kind,
    }).catch(async (e) => {
      console.error("Relay alert email could not be sent", kind);
      if (senderRejected(e)) await beat(pool, beats.mailRejected);
    });
}
export async function run() {
  if (
    (
      await one(
        pool,
        "select exists(select 1 from failed_hooks where at>now()-interval '5 minutes') or exists(select 1 from jobs where tries>=6 and sent is null) as bad",
      )
    ).bad
  )
    await alert("Check webhook or email failures");

  await beat(pool, beats.worker);
  if (!["relaytest", "relaycoretest"].includes(process.env.PGDATABASE))
    await backup().catch((e) => alert("PostgreSQL backup failed"));

  for (const { id } of (await pool.query("select id from spaces")).rows)
    await tx(async (c) => {
      const w = await one(
        c,
        "select * from spaces where id=$1 for update skip locked",
        id,
      );
      if (w) await sweep(c, w, true);
    });
  await sweepAgreements().catch(() =>
    console.error("Rental agreement checks failed"),
  );
  await pool.query(
    "delete from limits where expires<now();delete from sessions where expires<now();delete from tickets where expires<now();delete from jobs where sent<now()-interval '7 days' or (sent is null and due<now()-interval '7 days')",
  );
  if (delivery())
    for (let n = 0; n < 50; n++) {
      const did = await tx(async (c) => {
        const m = await one(
          c,
          "select * from jobs where sent is null and tries<6 and due<=now() order by due limit 1 for update skip locked",
        );
        if (!m) return false;
        try {
          await deliver({ ...m, email: m.recipient, code: m.id });
          await c.query("update jobs set sent=now(),body='' where id=$1", [
            m.id,
          ]);
          await beat(c, beats.mailAccepted);
        } catch (e) {
          if (senderRejected(e)) await beat(c, beats.mailRejected);
          await c.query(
            "update jobs set tries=tries+1,due=now()+interval '1 minute'*power(2,tries) where id=$1",
            [m.id],
          );
        }
        return true;
      });
      if (!did) break;
    }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--inbox")) {
    if (!local()) throw Error("Local only");
    console.table(
      (
        await pool.query(
          "select recipient,subject,body from jobs where sent is null order by due desc limit 10",
        )
      ).rows,
    );
  } else {
    // A rejection seen before this start may have been fixed by the restart's settings;
    // the next send records a fresh verdict either way.
    await pool.query("delete from heartbeat where id=$1", [beats.mailRejected]);
    do {
      try {
        await run();
      } catch (e) {
        console.error("Worker error", e.code);
        if (process.argv.includes("--once")) throw e;
      }
      if (process.argv.includes("--once")) break;
      await new Promise((r) => setTimeout(r, 30000));
    } while (true);
  }
  await pool.end();
}
