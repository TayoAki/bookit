// Test-only Node preload: send Twilio API calls to the stand-in and refuse any other fetch
// that leaves this computer, so a test run can never text anybody.
const original = globalThis.fetch,
  STAND_IN = process.env.TWILIO_STAND_IN || "http://127.0.0.1:3251";
globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  for (const [host, path] of [
    ["https://api.twilio.com/", "/api/"],
    ["https://messaging.twilio.com/", "/messaging/"],
  ])
    if (url.startsWith(host))
      return original(STAND_IN + path + url.slice(host.length), init);
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname))
    return Promise.reject(new Error("Blocked external fetch in test: " + url));
  return original(input, init);
};
