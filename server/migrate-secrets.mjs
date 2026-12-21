import { pool, tx } from "./db.mjs";
import { seal, reveal } from "./secrets.mjs";
try {
  await tx(async (c) => {
    for (const u of (
      await c.query(
        "select id,otp,pending_otp from staff where otp is not null or pending_otp is not null for update",
      )
    ).rows)
      for (const field of ["otp", "pending_otp"]) {
        const v = u[field];
        if (!v) continue;
        if (v.startsWith("v1.")) reveal(u.id, v);
        else
          await c.query("update staff set " + field + "=$1 where id=$2", [
            seal(u.id, v),
            u.id,
          ]);
      }
  });
} finally {
  await pool.end();
}
