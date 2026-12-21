// Test-only Node preload: send Resend API calls to a local recorder and refuse any
// other non-loopback fetch, so a test run can never deliver real email.
const original = globalThis.fetch;
const RECORDER = process.env.RESEND_RECORDER || "http://127.0.0.1:3199";
globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith("https://api.resend.com/"))
    return original(url.replace("https://api.resend.com", RECORDER), init);
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost")
    return Promise.reject(new Error("Blocked external fetch in test: " + host));
  return original(input, init);
};
