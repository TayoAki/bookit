// Asks Square, for square-account.mjs and square-pay.mjs. `at` is {key, test}: the store's own key,
// and whether it is one to try things with, without real money.
//
// An error of it has `square: true`, `kind`, `code` and a `statusCode` as stripe.mjs explains, and
// never the request, the key or Square's own words.
import { need } from "./db.mjs";

export const VERSION = "2026-11-18";
const notYet = () => need(false, "Square is not set up on this server.", 503);
// {test, app, merchant, ends, scopes} of a key.
export async function identify(key, signal) {
  notYet(key, signal);
}
// [{id, name, business, place, country, currency, active, cards}]
export async function locations(at, signal) {
  notYet(at, signal);
}
export async function mainLocation(at, signal) {
  notYet(at, signal);
}
export async function call(at, method, path, body, { signal, limit } = {}) {
  notYet(at, method, path, body, signal, limit);
}
// {id, hook}: `hook` is the key that Square signs its news with.
export async function subscribe(at, url, name, signal) {
  notYet(at, url, name, signal);
}
export async function unsubscribe(at, id, signal) {
  notYet(at, id, signal);
}
// Whether news came from Square: `header` is its signature, and `hooks` the keys it may be made with.
export const genuine = (raw, header, url, hooks) =>
  !!(raw && header && url && hooks) && false;
// Where the script of the card field is, and where the owner sees their account.
export const browser = (test) =>
  `https://${test ? "sandbox." : ""}web.squarecdn.com/v1/square.js`;
export const dashboard = (test) =>
  test
    ? "https://app.squareupsandbox.com/dashboard/"
    : "https://app.squareup.com/dashboard/";
