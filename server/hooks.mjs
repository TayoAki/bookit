// What a webhook of another service could not do, for the operator's page and alarm.
import { hash, pool } from "./db.mjs";
// Anybody can call these addresses, so a wrong signature is one row a day for each service
// and only a daily alert (worker.mjs): it hides nothing that really failed.
export const STRANGE = ", wrong signature";
export const wrongSignature = () =>
  new Response("Invalid signature", { status: 400 });
export const watched = (kind, receive) => async (req) => {
  const r = await receive(req);
  if (r.ok) return r;
  const strange = (await r.clone().text()) === "Invalid signature";
  await pool.query(
    "insert into failed_hooks values(coalesce($1,gen_random_uuid()::text),$2,now()) on conflict(id) do update set at=now()",
    strange
      ? [hash(kind + new Date().toISOString().slice(0, 10)), kind + STRANGE]
      : [null, kind],
  );
  return r;
};
