// Talks to Twilio, with the store's own account. An Account SID and its Auth Token open it;
// Twilio signs what it sends to Relay with the same token.
import { createHmac, timingSafeEqual } from "node:crypto";
const API = "https://api.twilio.com/2010-04-01/Accounts/";

// What went wrong: `code` is Twilio's error number, `status` the HTTP one, or 0 when there
// was no answer. `sure` says that nothing was done: Twilio refused, or was never reached.
const fault = (message, more) =>
  Object.assign(Error(message), { twilio: true }, more);
const unreached = [
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
];
async function call(account, url, { form, signal, ms = 8000 } = {}) {
  const { sid, token } = account,
    limit = AbortSignal.timeout(ms);
  let r, body;
  try {
    r = await fetch(url, {
      method: form ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " + Buffer.from(sid + ":" + token).toString("base64"),
      },
      ...(form ? { body: new URLSearchParams(form) } : {}),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    body = await r.json().catch(() => undefined);
  } catch (e) {
    throw fault("Twilio did not answer.", {
      http: 0,
      sure: unreached.includes(e.cause?.code || e.code),
    });
  }
  // An answer nobody can read says as little as none: the text may have gone, and a list is not
  // empty because of it.
  if (r.ok && !(body && typeof body === "object"))
    throw fault("Twilio did not answer.", { http: 0, sure: false });
  if (!r.ok)
    throw fault("Twilio refused.", {
      http: r.status,
      code: Number(body?.code) || r.status,
      // A fault on their side says nothing about whether the text went.
      sure: r.status < 500,
    });
  return body;
}
const at = (account, path) => API + account.sid + path;

export const readAccount = (a, o) => call(a, at(a, ".json"), o);
// The numbers of the account that can send texts.
export async function readNumbers(a, o) {
  const { incoming_phone_numbers: list = [] } = await call(
    a,
    at(a, "/IncomingPhoneNumbers.json?PageSize=100"),
    o,
  );
  return list.filter((v) => v.capabilities?.sms);
}
export const readNumber = (a, number, o) =>
  call(a, at(a, "/IncomingPhoneNumbers/" + number + ".json"), o);
export const answerAt = (a, number, url, o) =>
  call(a, at(a, "/IncomingPhoneNumbers/" + number + ".json"), {
    ...o,
    form: { SmsUrl: url, SmsMethod: "POST", SmsApplicationSid: "" },
  });
// Whether the phone companies let a toll-free number send texts: {status, reason}, status
// "" when nobody has asked them yet.
export async function readApproval(a, number, o) {
  const { verifications: list = [] } = await call(
      a,
      "https://messaging.twilio.com/v1/Tollfree/Verifications?TollfreePhoneNumberSid=" +
        number,
      o,
    ),
    last =
      list.find((v) => v.status === "TWILIO_APPROVED") ||
      list.toSorted((x, y) =>
        String(y.date_created).localeCompare(String(x.date_created)),
      )[0];
  return { status: last?.status || "", reason: last?.rejection_reason || "" };
}
export const sendMessage = (a, form, o) =>
  call(a, at(a, "/Messages.json"), { ms: 10000, ...o, form });
// Every message to or from a number, the latest first.
export async function sentTo(a, to, o) {
  const { messages } = await call(
    a,
    at(a, "/Messages.json?") + new URLSearchParams({ To: to, PageSize: "50" }),
    o,
  );
  if (!Array.isArray(messages))
    throw fault("Twilio did not answer.", { http: 0, sure: false });
  return messages;
}

// What Twilio puts in X-Twilio-Signature: the address it called with every field and its
// value behind it, sorted by name, signed with the Auth Token.
export const signature = (token, url, fields) =>
  createHmac("sha1", token)
    .update(
      Object.keys(fields)
        .sort()
        .reduce((text, k) => text + k + fields[k], url),
    )
    .digest("base64");
export function signed(token, url, fields, given) {
  const a = Buffer.from(signature(token, url, fields)),
    b = Buffer.from(String(given || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---- What an error means. `whose` is "text" when it is about this one. With "token",
// "number" and "account" no text can go until the owner does something, and with "approval"
// and "trial" Twilio still has to let the store send.
const problems = [
  [
    [401, 403, 20003],
    "token",
    "Twilio no longer accepts your Auth Token. Paste the new one.",
  ],
  [
    [404, 20404, 21606, 21659, 21660],
    "number",
    "This number is not in your Twilio account any more. Choose another.",
  ],
  [
    [20005, 30002, 90010],
    "account",
    "Twilio has suspended your account. Sign in to Twilio to see why.",
  ],
  [
    [30032, 30034],
    "approval",
    "Twilio has not approved this number for texts yet.",
  ],
  [
    [21608],
    "trial",
    "Your Twilio account is still a trial, so texts only reach numbers you verified there.",
  ],
  [[30023, 63038], "text", "Your number reached Twilio's daily limit."],
  [
    [21211, 21614, 30006],
    "text",
    "This number cannot get texts. It may be a landline.",
  ],
  [[30003, 30005], "text", "The phone was off or the number is not in use."],
  [
    [21408],
    "text",
    "Texts to this country are switched off in your Twilio account.",
  ],
  [[21610], "text", "They replied STOP."],
  [[30007], "text", "The phone company blocked it as spam. Change the words."],
];
export const problemOf = (whose) => problems.find(([, v]) => v === whose)[2];
export function textProblem(code) {
  const [, whose, words] = problems.find(([codes]) => codes.includes(code)) || [
    [],
    "text",
    "Twilio could not send it (error " + (code || "unknown") + ").",
  ];
  return { whose, words };
}
