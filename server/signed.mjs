// Checks a webhook signed the Standard Webhooks way, which SignuDoc ("webhook-" headers)
// and Resend ("svix-" headers) both use: base64 HMAC-SHA256 of "id.timestamp.body", keyed
// with the bytes after "whsec_", in a "v1,<signature>" list; deliveries older than 5
// minutes are refused. Returns the parsed event, or null.
import { createHmac, timingSafeEqual } from "node:crypto";
export function signedEvent(headers, raw, secret, prefix = "webhook") {
  const msgId = headers.get(prefix + "-id"),
    stamp = headers.get(prefix + "-timestamp"),
    sigs = headers.get(prefix + "-signature");
  if (!msgId || !stamp || !sigs || !secret) return null;
  if (!(Math.abs(Date.now() / 1000 - Number(stamp)) <= 300)) return null;
  const expected = createHmac(
    "sha256",
    Buffer.from(secret.replace(/^whsec_/, ""), "base64"),
  )
    .update(`${msgId}.${stamp}.${raw}`)
    .digest();
  const ok = sigs.split(" ").some((part) => {
    const [version, value] = part.split(",");
    const given = Buffer.from(value || "", "base64");
    return (
      version === "v1" &&
      given.length === expected.length &&
      timingSafeEqual(given, expected)
    );
  });
  if (!ok) return null;
  try {
    return { ...JSON.parse(raw), id: msgId };
  } catch {
    return null;
  }
}
