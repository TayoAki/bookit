import { tx, guard, need, failure } from "../../server/db.mjs";
import { recover } from "../../server/recovery.mjs";
export async function POST(req) {
  try {
    const b = await req.json();
    need(
      [
        "recover",
        "verifyRecovery",
        "cancelRecovery",
        "beginRecovery",
        "finishRecovery",
      ].includes(b.op),
    );
    await guard(req, {
      op: b.op,
      email: b.op === "recover" ? b.email : String(b.key || ""),
    });
    return await tx(async (c) =>
      Response.json(await recover(c, b), {
        headers: { "Cache-Control": "no-store" },
      }),
    );
  } catch (e) {
    return failure(e);
  }
}
