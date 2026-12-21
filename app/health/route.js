import { one, pool } from "../../server/db.mjs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const result = await one(
      pool,
      "select exists(select 1 from heartbeat where at>now()-interval '2 minutes') as worker, count(*)::int as failed from jobs where sent is null and tries>=6",
    );
    return Response.json(
      {
        database: true,
        worker: result.worker,
        deliveryFailures: result.failed,
      },
      { status: result.worker ? 200 : 503 },
    );
  } catch {
    return Response.json({ database: false }, { status: 503 });
  }
}
