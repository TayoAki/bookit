export const site = () =>
  (process.env.RELAY_CAPTCHA_SECRET && process.env.RELAY_CAPTCHA_SITE) || "";
export const delivery = () =>
  !!(
    process.env.RESEND_API_KEY &&
    process.env.RELAY_FROM &&
    /^https:\/\//.test(process.env.RELAY_ORIGIN || "")
  );
export async function verify(token, host) {
  if (!site() || !token) return false;
  const response = await fetch(
    "https://www.google.com/recaptcha/api/siteverify",
    {
      method: "POST",
      body: new URLSearchParams({
        secret: process.env.RELAY_CAPTCHA_SECRET,
        response: token,
      }),
      signal: AbortSignal.timeout(8000),
    },
  );
  const v = await response.json();
  return (
    response.ok &&
    v.success === true &&
    v.action === "register" &&
    v.hostname === host &&
    typeof v.score === "number" &&
    v.score >= 0.5
  );
}
export async function deliver(m) {
  if (!m || !delivery()) return;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": encodeURIComponent(m.code),
      },
      body: JSON.stringify({
        from: process.env.RELAY_FROM,
        to: [m.email],
        subject: m.subject,
        text: m.body,
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (!r.ok || !(await r.json()).id) throw Error();
  } catch {
    throw Error(
      "Email delivery failed. Check delivery settings and request a new link.",
    );
  }
}
