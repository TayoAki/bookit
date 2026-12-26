// What Square tells by itself, and what the worker finds out without that. News is only a nudge:
// everything in it is asked for again, and without it the worker learns the same later.
import { askAgain } from "./cards.mjs";

// The answer to what Square sends to /square-hook/<store>.
export async function squareHook(req) {
  await req.text();
  return Response.json({});
}
// A part of each round of the worker. `list` has the orders that cards.mjs has an open question
// about. Returns a sentence for whoever runs Relay, or "".
export async function squareRound(list, signal) {
  await askAgain(list, signal);
  return "";
}
// For keepSquare(): refunds on their way, holds, and refunds given up without a trace.
export async function lookAtMoney(space, signal) {
  return void [space, signal];
}
