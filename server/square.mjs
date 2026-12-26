// Asks Square, for square-account.mjs and square-pay.mjs. It keeps nothing and knows no order. `at`
// is {key, test}: the store's own key, and whether it is one to try things with, without real money.
//
// An error of it says "Square: " and its `kind`, never the request, the key or Square's own words.
// `code` is Square's code, and `statusCode` says what stripe.mjs explains:
//   quiet    no answer, or none that says whether it was done
//   busy     too many requests at once
//   key      the key is not accepted, so nothing was done (`unsent`)
//   out      Square does not allow this to the key
//   gone     Square does not know this
//   account  the business cannot take this payment, whatever the card
//   card     a clear no about the card
//   refused  any other clear no; with `later` it only has to wait
//   off      the store is not connected to that business (use() in square-account.mjs)
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { local } from "./db.mjs";

export const VERSION = "2026-11-18";
const says = {
  quiet: {},
  busy: { statusCode: 429 },
  key: { statusCode: 403, unsent: true },
  off: { statusCode: 403, unsent: true },
  out: { statusCode: 403 },
  gone: { statusCode: 404 },
  account: { statusCode: 400 },
  card: { statusCode: 402 },
  refused: { statusCode: 400 },
};
export const fault = (kind, more) =>
  Object.assign(
    Error("Square: " + kind),
    { square: true, kind, code: null },
    says[kind],
    more,
  );

const host = ({ key, test }) =>
    local() && key.startsWith("relay_square_fixture")
      ? "http://127.0.0.1:3203" + (test ? "/sandbox" : "")
      : `https://connect.squareup${test ? "sandbox" : ""}.com`,
  // These say nothing about whether something was done, whatever number comes with them.
  unclear = [
    "TEMPORARY_ERROR",
    "IDEMPOTENCY_KEY_REUSED",
    // Somebody changed the payment meanwhile.
    "VERSION_MISMATCH",
  ],
  theirs = [
    "CARD_PROCESSING_NOT_ENABLED",
    "INVALID_LOCATION",
    "PAYMENT_SOURCE_NOT_ENABLED_FOR_TARGET",
    "MANUALLY_ENTERED_PAYMENT_NOT_SUPPORTED",
    "PAYMENT_LIMIT_EXCEEDED",
    "INSUFFICIENT_PERMISSIONS",
    "BAD_REQUEST",
  ];
// The name of the one thing that an answer has to have in it, or nothing: a list can be empty,
// and then Square leaves it out.
function wanted(method, path) {
  if (method === "DELETE" || /\/payments\/cancel$|\/signature-key$/.test(path))
    return;
  const [, kind, id] =
    /^\/v2\/(?:webhooks\/)?(payment|refund|subscription)s(\/)?/.exec(path) ||
    [];
  return (id || method !== "GET") && kind;
}
// What Square's answer means, as an error, or nothing if it is a good one.
export function meaning(method, path, status, body) {
  const { category, code = null } = body?.errors?.[0] || {},
    paying = method === "POST" && path === "/v2/payments",
    ended = ["FAILED", "CANCELED"].includes(body?.payment?.status);
  if (status === 429) return fault("busy", { code });
  if (!body || status >= 500 || [408, 409].includes(status))
    return fault("quiet", { code });
  if (unclear.includes(code)) return fault("quiet", { code });
  // With an error beside it Square takes a payment back a moment later, and until then it looks
  // like a good one.
  if (paying && code && body.payment && !ended) return fault("quiet", { code });
  if (paying && ended && !theirs.includes(code)) return fault("card", { code });
  if (status < 400) {
    const name = wanted(method, path);
    return code || (name && !body[name]?.id) ? fault("quiet", { code }) : null;
  }
  if (status === 401) return fault("key", { code });
  if (paying && theirs.includes(code)) return fault("account", { code });
  if (category === "PAYMENT_METHOD_ERROR") return fault("card", { code });
  if (code === "REFUND_ALREADY_PENDING")
    return fault("refused", { code, later: true });
  // Square also uses these numbers when it means the refund and not the key.
  if (category !== "REFUND_ERROR") {
    if (status === 403) return fault("out", { code });
    if (status === 404) return fault("gone", { code });
  }
  return fault("refused", { code });
}
// One request, and what Square says. `limit` is for all of it, in ms. A question that had no answer
// is asked once more; whatever changes something is only ever sent again by whoever knows what
// that would do.
export async function call(
  at,
  method,
  path,
  body,
  { signal, limit = 8000 } = {},
) {
  const over = AbortSignal.timeout(Math.max(0, limit)),
    until = signal ? AbortSignal.any([signal, over]) : over;
  for (let left = method === "GET" ? 1 : 0; ; left--) {
    let status, said;
    try {
      const r = await fetch(host(at) + path, {
        method,
        headers: {
          Authorization: "Bearer " + at.key,
          "Square-Version": VERSION,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        ...(body && { body: JSON.stringify(body) }),
        redirect: "error",
        signal: until,
      });
      ({ status } = r);
      said = JSON.parse(await r.text());
    } catch {
      // No answer, or one that nobody can read: `said` stays empty.
    }
    const e = meaning(
      method,
      path,
      status || 0,
      said && typeof said === "object" ? said : null,
    );
    if (!e) return said;
    if (e.kind !== "quiet" || !left || until.aborted) throw e;
    await wait(300, null, { signal: until }).catch(() => {
      throw e;
    });
  }
}
// The whole of a list, or an error: one that breaks off must never look like one without the
// thing that is looked for.
export async function all(at, path, query, name, options) {
  const list = [];
  for (let cursor; ;) {
    const v = await call(
      at,
      "GET",
      path + "?" + new URLSearchParams({ ...query, ...(cursor && { cursor }) }),
      null,
      options,
    );
    list.push(...(v[name] || []));
    if (!v.cursor) return list;
    if (v.cursor === cursor) throw fault("quiet");
    ({ cursor } = v);
  }
}

// Whose key this is: {test, app, merchant, ends, scopes}. The key does not say whether it is a real
// one, so the real address is asked first, and the other only when that does not know it.
export async function identify(key, signal) {
  // Nothing else can be sent, and a page that somebody copied from can have added it.
  if (!/^[!-~]+$/.test(key)) throw fault("key");
  for (const test of [false, true])
    try {
      const v = await call(
        { key, test },
        "POST",
        "/oauth2/token/status",
        null,
        { signal },
      );
      if (!v.client_id || !v.merchant_id) throw fault("quiet");
      return {
        test,
        app: v.client_id,
        merchant: v.merchant_id,
        ends: v.expires_at || null,
        scopes: v.scopes || [],
      };
    } catch (e) {
      if (test || e.kind !== "key") throw e;
    }
}
const place = ({
  id,
  name,
  business_name,
  address,
  country,
  currency,
  status,
  capabilities,
}) => ({
  id,
  name: name || "",
  business: business_name || name || "",
  place: [address?.address_line_1, address?.locality]
    .filter(Boolean)
    .join(", "),
  country: country || "",
  currency: currency || "",
  active: status === "ACTIVE",
  cards: !!capabilities?.includes("CREDIT_CARD_PROCESSING"),
});
// The places of business: [{id, name, business, place, country, currency, active, cards}], where
// `cards` says whether Square lets them take cards.
export async function locations(at, signal) {
  const { locations } = await call(at, "GET", "/v2/locations", null, {
    signal,
  });
  // Every business has one, so without any this is no answer.
  if (!locations?.length) throw fault("quiet");
  return locations.map(place);
}
export async function mainLocation(at, signal) {
  const { location } = await call(at, "GET", "/v2/locations/main", null, {
    signal,
  });
  if (!location?.id) throw fault("quiet");
  return place(location);
}

// Square's news goes to `url` from now on. Gives {id, hook}, where `hook` is the key that Square signs
// it with. What is there for this address already is used again, as Square allows an
// application only three.
export async function subscribe(at, url, name, signal) {
  const path = "/v2/webhooks/subscriptions",
    one = (id) => path + "/" + encodeURIComponent(id),
    subscription = {
      name: name.slice(0, 64),
      enabled: true,
      event_types: [
        "payment.created",
        "payment.updated",
        "refund.created",
        "refund.updated",
      ],
      notification_url: url,
      api_version: VERSION,
    },
    [mine, ...rest] = (
      await all(at, path, { include_disabled: true }, "subscriptions", {
        signal,
      })
    ).filter((v) => v.notification_url === url);
  for (const { id } of rest)
    await call(at, "DELETE", one(id), null, { signal });
  if (mine) await call(at, "PUT", one(mine.id), { subscription }, { signal });
  const made = mine
    ? await call(at, "GET", one(mine.id), null, { signal })
    : await call(
        at,
        "POST",
        path,
        { idempotency_key: randomUUID(), subscription },
        { signal },
      );
  // Square only promises to show the key of one that it has just made.
  const hook =
    made.subscription.signature_key ||
    (
      await call(
        at,
        "POST",
        one(made.subscription.id) + "/signature-key",
        { idempotency_key: randomUUID() },
        { signal },
      )
    ).signature_key;
  if (!hook) throw fault("quiet");
  return { id: made.subscription.id, hook };
}
export async function unsubscribe(at, id, signal) {
  await call(
    at,
    "DELETE",
    "/v2/webhooks/subscriptions/" + encodeURIComponent(id),
    null,
    { signal },
  );
}
// Whether news came from Square. `raw` is its text as it came, `header` its signature, `url` the
// address letter by letter as it was given to Square, and `hooks` the keys it may be signed with.
export function genuine(raw, header, url, hooks) {
  const signed = Buffer.from(String(header || ""));
  return (hooks || []).some((key) => {
    const good = Buffer.from(
      createHmac("sha256", key)
        .update(url + raw)
        .digest("base64"),
    );
    return good.length === signed.length && timingSafeEqual(good, signed);
  });
}
// Where the script of the card field is, and where the owner sees their account.
export const browser = (test) =>
  `https://${test ? "sandbox." : ""}web.squarecdn.com/v1/square.js`;
export const dashboard = (test) =>
  test
    ? "https://app.squareupsandbox.com/dashboard/"
    : "https://app.squareup.com/dashboard/";
