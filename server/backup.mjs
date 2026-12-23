import { upload } from "./object.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
export async function backup() {
  const dir = process.env.RELAY_BACKUPS;
  if (!dir) return;
  const name = path.join(
    dir,
    "relay-" + new Date().toISOString().slice(0, 10) + ".dump",
  );
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await fs.access(name);
    return;
  } catch {}
  const tmp = name + "." + process.pid;
  const env = { ...process.env };
  if (env.DATABASE_URL) {
    const u = new URL(env.DATABASE_URL),
      ask = (name) => u.searchParams.get(name),
      mode = ask("sslmode") || "verify-full";
    Object.assign(env, {
      PGHOST: u.hostname,
      PGPORT: u.port || "5432",
      PGDATABASE: u.pathname.slice(1),
      PGUSER: decodeURIComponent(u.username),
      PGPASSWORD: decodeURIComponent(u.password),
      // "no-verify" is only known to the library that the rest of Relay uses.
      PGSSLMODE: mode === "no-verify" ? "require" : mode,
    });
    for (const name of ["sslrootcert", "sslcert", "sslkey"])
      if (ask(name)) env["PG" + name.toUpperCase()] = ask(name);
  }
  try {
    await promisify(execFile)("pg_dump", ["--no-owner", "-Fc", "-f", tmp], {
      env,
    });
    await fs.chmod(tmp, 0o600);
    if (process.env.RELAY_BACKUP_BUCKET)
      await upload(
        process.env.RELAY_BACKUP_BUCKET,
        path.basename(name),
        await fs.readFile(tmp),
        "application/octet-stream",
        600000, // a whole database takes longer than a picture
      );
    await fs.rename(tmp, name);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
