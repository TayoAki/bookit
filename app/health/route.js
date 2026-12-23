import { one, pool, beats } from "../../server/db.mjs";
import { lacks, mailStuck, missing, OUTDATED } from "../../server/checks.mjs";
import { delivery } from "../api/delivery.js";
export const dynamic = "force-dynamic";
let told;
// Unhealthy (503) when the worker has stopped, when the database lacks tables of this
// version ("tables" is "outdated"), so that no page opens, or when email is broken, so an
// uptime monitor on /health also catches those. "email" is:
// - "not configured": an https site with no email delivery set up;
// - "rejected": Resend's latest verdict refused the API key or sender (401/403);
// - "failing": an email was given up on in the last day and none was accepted since a
//   day ago, which also catches errors Resend reports per message (400/422), such as a
//   malformed RELAY_FROM, without one bad customer address raising an alarm; or Resend has
//   taken nothing for half an hour while emails wait;
// - "ok" otherwise.
export async function GET() {
  try {
    const names = await missing();
    if (names.length) {
      if (!told) console.error(OUTDATED + ". " + lacks(names));
      told = true;
      return Response.json(
        { database: true, tables: "outdated" },
        { status: 503 },
      );
    }
    told = false;
    const result = await one(
      pool,
      `select exists(select 1 from heartbeat where id=$1 and at>now()-interval '2 minutes') as worker,
        (select count(*)::int from jobs where sent is null and tries>=6 and coalesce(state,'queued')='queued') as failed,
        exists(select 1 from heartbeat where id=$3 and at>coalesce((select at from heartbeat where id=$2),'-infinity')) as rejected,
        exists(select 1 from jobs where sent is null and tries>=6 and coalesce(state,'queued')='queued' and due>now()-interval '1 day')
          and not exists(select 1 from heartbeat where id=$2 and at>now()-interval '1 day') or ${mailStuck} as failing`,
      beats.worker,
      beats.mailAccepted,
      beats.mailRejected,
    );
    const hosted = /^https:\/\//.test(process.env.RELAY_ORIGIN || "");
    const email =
      hosted && !delivery()
        ? "not configured"
        : result.rejected
          ? "rejected"
          : result.failing
            ? "failing"
            : "ok";
    return Response.json(
      {
        database: true,
        tables: "ok",
        worker: result.worker,
        email,
        deliveryFailures: result.failed,
      },
      { status: result.worker && email === "ok" ? 200 : 503 },
    );
  } catch {
    return Response.json({ database: false }, { status: 503 });
  }
}
