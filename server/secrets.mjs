import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { local } from "./db.mjs";
// Logs print the code of an error, so it says which setting is meant.
const fault = (code, message) => Object.assign(Error(message), { code });
function key() {
  let value = process.env.RELAY_MFA_KEY;
  if (!value && local()) {
    const path =
      process.env.HOME + "/Library/Application Support/Relay/mfa.key";
    try {
      writeFileSync(path, randomBytes(32).toString("hex"), {
        flag: "wx",
        mode: 0o600,
      });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    value = readFileSync(path, "utf8").trim();
  }
  if (!/^[0-9a-f]{64}$/i.test(value || ""))
    throw fault("NO_RELAY_MFA_KEY", "Missing RELAY_MFA_KEY");
  return Buffer.from(value, "hex");
}
// Whether anything can be locked here at all.
export function canSeal() {
  try {
    return !!key();
  } catch {
    return false;
  }
}
export function seal(id, value) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(id));
  const body = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return "v1." + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function reveal(id, value) {
  if (!value.startsWith("v1."))
    throw fault("RUN_MIGRATE_SECRETS", "Run MFA migration");
  const b = Buffer.from(value.slice(3), "base64"),
    c = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  c.setAAD(Buffer.from(id));
  c.setAuthTag(b.subarray(12, 28));
  try {
    return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString();
  } catch {
    throw fault("OTHER_RELAY_MFA_KEY", "Locked with another RELAY_MFA_KEY");
  }
}
// The same mark for the same value, to find it again without keeping it.
export const imprint = (value) =>
  createHmac("sha256", key()).update(value).digest("hex");
