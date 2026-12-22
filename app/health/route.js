import { one, pool, beats } from "../../server/db.mjs";
import { delivery } from "../api/delivery.js";
export const dynamic = "force-dynamic";
// Unhealthy (503) when the worker has stopped or email is broken, so an uptime monitor on
// /health also catches email. "email" is:
// - "not configured": an https site with no email delivery set up;
// - "rejected": Resend's latest verdict refused the API key or sender (401/403);
// - "failing": an email was given up on in the last day and none was accepted since a
//   day ago, which also catches errors Resend reports per message (400/422), such as a
//   malformed RELAY_FROM, without one bad customer address raising an alarm;
// - "ok" otherwise.
export async function GET() {
  try {
    const result = await one(
      pool,
      `select exists(select 1 from heartbeat where id=$1 and at>now()-interval '2 minutes') as worker,
        (select count(*)::int from jobs where sent is null and tries>=6 and coalesce(state,'queued')='queued') as failed,
        exists(select 1 from heartbeat where id=$3 and at>coalesce((select at from heartbeat where id=$2),'-infinity')) as rejected,
        exists(select 1 from jobs where sent is null and tries>=6 and coalesce(state,'queued')='queued' and due>now()-interval '1 day')
          and not exists(select 1 from heartbeat where id=$2 and at>now()-interval '1 day') as failing`,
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
