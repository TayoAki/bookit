// Talks to QuickBooks Online: signing a company in (OAuth 2) and its accounting API. It
// keeps nothing; quickbooks.mjs decides what is sent and remembers it.
//   INTUIT_CLIENT_ID, INTUIT_CLIENT_SECRET   the keys of Relay's app at developer.intuit.com
//   INTUIT_ENV                               production, or sandbox for test companies
// Everything here ends well or throws an Error with a `kind`:
//   quiet    no answer, or none that says whether it was done: send the very same again
//   busy     too many requests: the same again in a minute
//   refused  a clear no, with their `code`, `text` and `tid` (their reference)
//   signedout  the access key is not accepted
//   grant    the refresh key is not accepted
import { local } from "./db.mjs";

export const ready = () =>
  !!(process.env.INTUIT_CLIENT_ID && process.env.INTUIT_CLIENT_SECRET);
function addresses() {
  const stand =
    local() &&
    process.env.INTUIT_CLIENT_ID === "relay_intuit_fixture" &&
    "http://127.0.0.1:3201";
  return {
    authorize: (stand || "https://appcenter.intuit.com") + "/connect/oauth2",
    token:
      (stand || "https://oauth.platform.intuit.com") +
      "/oauth2/v1/tokens/bearer",
    revoke:
      (stand || "https://developer.api.intuit.com") +
      "/v2/oauth2/tokens/revoke",
    api:
      stand ||
      (process.env.INTUIT_ENV === "sandbox"
        ? "https://sandbox-quickbooks.api.intuit.com"
        : "https://quickbooks.api.intuit.com"),
  };
}
// Never an error with the request in it: those hold keys and customers.
export const trouble = (kind, more) =>
  Object.assign(Error("QuickBooks: " + kind), { kind }, more);

async function http(url, options, signal) {
  const limit = AbortSignal.timeout(15000);
  try {
    const r = await fetch(url, {
        ...options,
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      }),
      text = await r.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {}
    return {
      status: r.status,
      body: body && typeof body === "object" ? body : null,
      tid: r.headers.get("intuit_tid")?.slice(0, 80) || null,
    };
  } catch {
    throw trouble("quiet");
  }
}
const basic = () =>
  "Basic " +
  Buffer.from(
    process.env.INTUIT_CLIENT_ID + ":" + process.env.INTUIT_CLIENT_SECRET,
  ).toString("base64");

// Where the owner is sent to allow Relay in. It has to be typed into Intuit's page for the
// app exactly like this.
export const returnTo = () => process.env.RELAY_ORIGIN + "/quickbooks/return";
export const signInUrl = (state) =>
  addresses().authorize +
  "?" +
  new URLSearchParams({
    client_id: process.env.INTUIT_CLIENT_ID,
    scope: "com.intuit.quickbooks.accounting",
    redirect_uri: returnTo(),
    response_type: "code",
    state,
  });
// A code, or a refresh key, for a new pair of keys: {access, refresh, until, end}.
export async function trade(params, signal) {
  const { status, body } = await http(
    addresses().token,
    {
      method: "POST",
      headers: {
        Authorization: basic(),
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(params).toString(),
    },
    signal,
  );
  if (status === 200 && body?.access_token && body.refresh_token)
    return {
      access: String(body.access_token),
      refresh: String(body.refresh_token),
      until: new Date(Date.now() + (Number(body.expires_in) || 3600) * 1000),
      end: new Date(
        Date.now() +
          (Number(body.x_refresh_token_expires_in) || 8640000) * 1000,
      ),
    };
  if (body?.error === "invalid_grant") throw trouble("grant");
  if (status === 429) throw trouble("busy");
  // Wrong keys in the settings of the server: only the operator can do something.
  if (status < 500)
    console.error("Intuit refused Relay's own keys or request", status);
  throw trouble("quiet");
}
export const revoke = (refresh, signal) =>
  http(
    addresses().revoke,
    {
      method: "POST",
      headers: {
        Authorization: basic(),
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: refresh }),
    },
    signal,
  );

// One request to a company's books. `id` is the request id: Intuit answers a second request
// with the same one from memory instead of doing it again.
export async function ask(access, realm, { path, query, body, id }, signal) {
  const {
      status,
      body: said,
      tid,
    } = await http(
      addresses().api +
        "/v3/company/" +
        encodeURIComponent(realm) +
        "/" +
        path +
        "?" +
        new URLSearchParams({
          ...query,
          minorversion: 75,
          ...(id ? { requestid: id } : {}),
        }),
      {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + access,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
      signal,
    ),
    // A fault can come with status 200, and from their front door in small letters.
    fault = said?.Fault || said?.fault,
    first = (fault?.Error || fault?.error)?.[0] || {},
    code = String(first.code || "");
  if (status === 401 || code === "3200") throw trouble("signedout", { tid });
  if (status === 429) throw trouble("busy", { tid });
  if (fault || status >= 400) {
    // 600: this request id is known there, but not what came of it.
    if (
      status >= 500 ||
      ["130", "150", "600", "10000"].includes(code) ||
      (!code && status !== 403 && status !== 400 && status !== 404)
    )
      throw trouble("quiet", { tid, code });
    throw trouble("refused", {
      code: code || (status === 403 ? "3100" : String(status)),
      text: String(
        first.Detail || first.detail || first.Message || first.message || "",
      ),
      tid,
    });
  }
  if (!said) throw trouble("quiet", { tid });
  return Object.assign(said, { tid });
}
