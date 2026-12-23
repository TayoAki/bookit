import { uploadFile } from "./object.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
// One dump a day in the folder, and each of them once in the bucket, if there is one. Both can
// take hours. An empty file with this ending stands beside a dump that is not in the bucket
// yet: the dump itself is good, and is not made again because the bucket did not answer.
const UNSENT = ".unsent",
  HOURS = 3600000;
export async function backup() {
  if (!process.env.RELAY_BACKUPS) return;
  await dump(process.env.RELAY_BACKUPS);
  if (process.env.RELAY_BACKUP_BUCKET)
    await copy(process.env.RELAY_BACKUPS, process.env.RELAY_BACKUP_BUCKET);
}
async function copy(dir, bucket) {
  for (const mark of (await fs.readdir(dir)).sort()) {
    if (!mark.endsWith(UNSENT)) continue;
    const name = mark.slice(0, -UNSENT.length);
    await uploadFile(bucket, name, path.join(dir, name)).catch((e) => {
      // Somebody deleted that dump.
      if (e.code === "ENOENT") return;
      throw Error(
        name +
          " is in the folder, but could not be copied to the bucket: " +
          (e.message || e.name),
      );
    });
    await fs.rm(path.join(dir, mark), { force: true });
  }
}
async function dump(dir) {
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
      timeout: 6 * HOURS,
    });
    await fs.chmod(tmp, 0o600);
    if (process.env.RELAY_BACKUP_BUCKET)
      await fs.writeFile(name + UNSENT, "", { mode: 0o600 });
    await fs.rename(tmp, name);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
