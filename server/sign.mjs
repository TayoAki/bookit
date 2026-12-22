// SignuDoc (https://github.com/nyllon-software/signudoc, MIT) is the signing engine
// behind Relay's rental agreements. Relay talks to one SignuDoc install through its
// documented API (/api/v1) and receives its Standard Webhooks deliveries.
import { createHmac, timingSafeEqual } from "node:crypto";
import { need } from "./db.mjs";

const base = () => (process.env.SIGNUDOC_URL || "").replace(/\/+$/, "");
export const signing = () =>
  !!(
    process.env.SIGNUDOC_URL &&
    process.env.SIGNUDOC_API_KEY &&
    process.env.SIGNUDOC_WEBHOOK_SECRET
  );

async function call(path, init = {}) {
  need(signing(), "Rental agreements are not set up on this server.", 503);
  let r;
  try {
    r = await fetch(base() + path, {
      ...init,
      headers: {
        Authorization: "Bearer " + process.env.SIGNUDOC_API_KEY,
        ...init.headers,
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    need(false, "The signing service could not be reached. Try again.", 503);
  }
  if (!r.ok) {
    // SignuDoc answers {"error": {"code", "message"}}. 409, 404, 422 and 429 are about
    // this request and keep their status; anything else (a revoked key, an outage) is
    // the server's problem, logged for the operator and shown as 502.
    const body = await r.json().catch(() => ({}));
    const error = body.error || {};
    console.error(
      "SignuDoc refused",
      r.status,
      error.code || "",
      path.split("?")[0],
    );
    need(
      false,
      "The signing service refused this" +
        (error.message ? ": " + error.message : "."),
      [404, 409, 422, 429].includes(r.status) ? r.status : 502,
    );
  }
  return r;
}
const json = (path, method, body) =>
  call(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.json());
const segment = (v) => encodeURIComponent(v);

// Creates and sends an envelope. `key` makes a retry return the same envelope.
export async function createEnvelope({
  pdf,
  filename,
  title,
  signer,
  copyRecipients = [],
  expiresInDays = 30,
  fields,
  metadata,
  delivery,
  key,
}) {
  const form = new FormData();
  form.append("file", new Blob([pdf], { type: "application/pdf" }), filename);
  form.append(
    "data",
    JSON.stringify({
      title,
      signers: [signer],
      copyRecipients,
      fields,
      metadata,
      send: { delivery, expiresInDays, permittedUseConfirmed: true },
    }),
  );
  return (
    await call("/api/v1/envelopes", {
      method: "POST",
      body: form,
      headers: { "Idempotency-Key": key },
    })
  ).json();
}
export const envelope = async (envelopeId) =>
  (await call("/api/v1/envelopes/" + segment(envelopeId))).json();
export const voidEnvelope = (envelopeId, reason) =>
  json(`/api/v1/envelopes/${segment(envelopeId)}/void`, "POST", { reason });
export const embedLink = async (envelopeId, signerId, origin) =>
  (
    await json(
      `/api/v1/envelopes/${segment(envelopeId)}/signers/${segment(signerId)}/embed-link`,
      "POST",
      { origin },
    )
  ).url;
// "signed" (the sealed PDF) or "certificate" (the certificate of completion).
export const file = (envelopeId, which) =>
  call(`/api/v1/envelopes/${segment(envelopeId)}/files/${which}`);

// Where an agreement stands, from the envelope SignuDoc returns or sends.
export function agreementStatus(env) {
  if (env.status === "completed") return "signed";
  if (["declined", "voided"].includes(env.status)) return env.status;
  if (env.expired) return "expired";
  return env.signers?.some((s) => s.viewedAt) ? "viewed" : "sent";
}

// Standard Webhooks check: base64 HMAC-SHA256 of "id.timestamp.body", keyed with the
// bytes after "whsec_", in a "v1,<signature>" list; deliveries older than 5 minutes
// are refused. Returns the parsed event, or null.
export function webhookEvent(headers, raw) {
  const msgId = headers.get("webhook-id"),
    stamp = headers.get("webhook-timestamp"),
    sigs = headers.get("webhook-signature");
  if (!msgId || !stamp || !sigs || !signing()) return null;
  if (!(Math.abs(Date.now() / 1000 - Number(stamp)) <= 300)) return null;
  const secret = Buffer.from(
    process.env.SIGNUDOC_WEBHOOK_SECRET.replace(/^whsec_/, ""),
    "base64",
  );
  const expected = createHmac("sha256", secret)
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
