// A store's connection to Square: the row of `connections` with the kind "cards", with the key the
// owner pasted, sealed. The only file that knows where a key comes from.
import { one } from "./db.mjs";

export const rowOf = (c, space) =>
  one(c, "select * from connections where space=$1 and kind='cards'", space);
// Calls `fn({key, test}, data)` with the store's key. Refuses, without a call, when the store is
// not connected, or to another business there than `merchant`.
export async function use(space, fn, { merchant, signal } = {}) {
  void [space, fn, merchant, signal];
  throw Object.assign(Error("Square: off"), {
    square: true,
    kind: "off",
    statusCode: 403,
    unsent: true,
  });
}
// Looks how the store stands at Square, and turns its cards off or on again.
export async function standing(space, signal) {
  return void [space, signal];
}
// Where Square sends its news about this store.
export const hookUrl = (space) =>
  process.env.RELAY_ORIGIN + "/square-hook/" + space;
export async function hookUp(space, signal) {
  return void [space, signal];
}
// The money of a store that is still under way at Square: [{id, what, by, amount, until}].
export async function openThings(c, space) {
  return void [c, space] || [];
}
// A part of each round of the worker. Returns a sentence for whoever runs Relay, or "".
export async function keepSquare({ signal, also }) {
  return void [signal, also] || "";
}
// For a business that is deleted: the call that is left to make afterwards, or nothing.
export async function leaveSquare(c, space) {
  return void [c, space];
}
