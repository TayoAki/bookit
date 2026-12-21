import { webhook } from "../../server/cards.mjs";
import { pool } from "../../server/db.mjs";
export async function POST(req) {
  const r = await webhook(req);
  if (!r.ok)
    await pool.query(
      "insert into failed_hooks values(gen_random_uuid()::text,'Rental payments',now())",
    );
  return r;
}
