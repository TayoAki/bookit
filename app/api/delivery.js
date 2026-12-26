import { local } from "../../server/db.mjs";
export const site = () =>
  (process.env.RELAY_CAPTCHA_SECRET && process.env.RELAY_CAPTCHA_SITE) || "";
export const delivery = () =>
  !!(
    process.env.RESEND_API_KEY &&
    process.env.RELAY_FROM &&
    /^https:\/\//.test(process.env.RELAY_ORIGIN || "")
  );
// Whether an email that is written goes out. A page may only promise one where it does. On a
// computer of your own none leaves, and the pages are as they are with one.
export const writes = () => local() || delivery();
export async function verify(token, host) {
  if (!site() || !token) return false;
  let response, v;
  try {
    response = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      body: new URLSearchParams({
        secret: process.env.RELAY_CAPTCHA_SECRET,
        response: token,
      }),
      signal: AbortSignal.timeout(8000),
    });
    v = await response.json();
  } catch (e) {
    console.error("reCAPTCHA did not answer", e.cause?.code || e.name);
    throw Object.assign(
      Error("The check for robots is not answering. Try again in a minute."),
      { status: 503 },
    );
  }
  return (
    response.ok &&
    v.success === true &&
    v.action === "register" &&
    v.hostname === host &&
    typeof v.score === "number" &&
    v.score >= 0.5
  );
}
// Resend refused the API key (401) or the sender (403: e.g. domain not verified), as
// opposed to a problem with one message or a temporary outage.
export const senderRejected = (e) => [401, 403].includes(e?.resendStatus);
// Resend's own words for the account being out of emails for the day or month, as opposed to
// too many at once.
export const quotaReached = (e) => /quota/.test(e?.resendName || "");
// Who an email to a store's customer comes from: the store's name, at the store's own
// address (`own`) or the one Relay may send from. Offers can have an address of their own
// (RELAY_FROM_OFFERS), so that a spam report about one never holds up a booking email.
export function sender(name, offer, own) {
  const from =
      own || (offer && process.env.RELAY_FROM_OFFERS) || process.env.RELAY_FROM,
    address = from.match(/<([^<>]+)>\s*$/)?.[1] || from.trim(),
    shown = String(name || "")
      .replace(/[\p{Cc}"\\<>]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 70);
  return shown ? `"${shown}" <${address}>` : from;
}
// Sends one email and returns Resend's id for it. Throws an Error carrying Resend's
// HTTP status as resendStatus (0 when Resend could not be reached) and its error name. Not `status`: that would be shown to a browser by failure().
export async function deliver(m) {
  if (!m || !delivery()) return;
  let status = 0,
    name = "";
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": encodeURIComponent(m.code),
      },
      body: JSON.stringify({
        from: m.from || process.env.RELAY_FROM,
        to: [m.email],
        subject: m.subject,
        text: m.body,
        ...(m.html ? { html: m.html } : {}),
        ...(m.reply ? { reply_to: m.reply } : {}),
        ...(m.headers ? { headers: m.headers } : {}),
      }),
      signal: AbortSignal.timeout(9000),
    });
    status = r.status;
    const said = await r.json().catch(() => ({}));
    if (r.ok && said.id) return said.id;
    name = String(said.name || "");
    throw Error();
  } catch {
    throw Object.assign(
      Error(
        "Email delivery failed. Check delivery settings and request a new link.",
      ),
      { resendStatus: status, resendName: name },
    );
  }
}
