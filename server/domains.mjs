import { pool } from "./db.mjs";
const url = new URL(process.env.RELAY_ORIGIN);
if (url.protocol !== "https:") throw Error("Use the hosted HTTPS origin");
console.log(url.hostname + " {\n reverse_proxy localhost:3177\n}");
for (const { domain } of (
  await pool.query(
    "select domain from spaces where domain is not null and not suspended and plan!='Starter'",
  )
).rows) {
  if (domain !== url.hostname && /^[a-z0-9.-]+$/.test(domain))
    console.log(
      domain +
        " {\n @home path /\n rewrite @home /store\n reverse_proxy localhost:3177\n}",
    );
}
await pool.end();
