import { hook } from "../../server/agreements.mjs";
import { pool } from "../../server/db.mjs";
export async function POST(req) {
  const r = await hook(req);
  if (!r.ok)
    await pool.query(
      "insert into failed_hooks values(gen_random_uuid()::text,'Agreements',now())",
    );
  return r;
}
