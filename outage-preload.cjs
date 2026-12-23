// Test-only Node preload: Google's check for robots goes to outage-stand-in.py. Everything else
// is as in resend-preload.cjs, which this needs before it.
const next = globalThis.fetch;
globalThis.fetch = (input, init) =>
  String(input).startsWith("https://www.google.com/recaptcha/")
    ? next("http://127.0.0.1:3259/", init)
    : next(input, init);
