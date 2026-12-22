// SignuDoc (https://github.com/nyllon-software/signudoc, MIT) is the signing engine
// behind Relay's rental agreements. Relay talks to one SignuDoc install through its
// documented API (/api/v1) and receives its Standard Webhooks deliveries.
import { need } from "./db.mjs";
import { signedEvent } from "./signed.mjs";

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
// Emails the signer their link again. SignuDoc allows one a day and answers 429 sooner.
export const remindSigner = (envelopeId) =>
  json(`/api/v1/envelopes/${segment(envelopeId)}/remind`, "POST", {});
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

// The event in a delivery from SignuDoc, or null when it is not signed with our secret.
export const webhookEvent = (headers, raw) =>
  signing()
    ? signedEvent(headers, raw, process.env.SIGNUDOC_WEBHOOK_SECRET)
    : null;
