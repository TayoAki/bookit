// What Relay knows about a store's Twilio account: the row "texts" in connections. Its `data`
// keeps sid, number, numberSid, trial, approval ({status, reason} of a toll-free number),
// proven (a text arrived), held (the phone companies turned one down), fault ("token",
// "number", "account" or "key"), paused, call and own (the store's words). The state follows
// from those, never the other way round.
import { brief, one, pool, tx } from "./db.mjs";
import { reveal } from "./secrets.mjs";
import { put, row, secretOf, trouble } from "./connections.mjs";
import { notifyOwners } from "./jobs.mjs";
import {
  problemOf,
  readAccount,
  readApproval,
  readNumber,
  textProblem,
} from "./twilio.mjs";
import { phoneText, tollFree } from "../app/phone.js";
import { words } from "../app/words.js";
const HOUR = 3600000;
// The row and what opens the account. Throws when the key it was sealed with has changed.
export const account = async (c, space) => {
  const r = await row(c, space, "texts"),
    secret = await secretOf(c, space, "texts");
  return {
    r,
    a: secret && { sid: r.data.sid, token: reveal("texts:" + space, secret) },
  };
};
// Where Twilio reports about a text (`ref`) and hands over what people text back.
export const hookUrl = (space, ref) =>
  process.env.RELAY_ORIGIN + "/text-hook?s=" + space + (ref ? "&t=" + ref : "");

export const waits = {
  trial:
    "Your Twilio account is still a trial, so texts only reach numbers you verified there. Upgrade it in Twilio, then press Check again.",
  asked:
    "Twilio is checking your number. We look every few hours and email you when it is approved.",
  unasked:
    "Twilio has not been asked to approve this number yet. Fill in its form. We look every few hours and email you when it is approved.",
  held: "Twilio has not approved this number for texts yet. When it has, send yourself a test text.",
  test: "Send yourself a test text to see that it arrives.",
};
export function standing(data = {}) {
  const status = data.approval?.status,
    asks =
      tollFree(data.number) && status !== undefined && status !== "UNKNOWN";
  if (!data.number) return { state: "off" };
  if (data.fault)
    return {
      state: "problem",
      problem:
        data.fault === "key"
          ? "Relay can no longer read your Auth Token. Paste it again."
          : problemOf(data.fault),
    };
  if (asks && status === "TWILIO_REJECTED")
    return {
      state: "problem",
      problem:
        "Twilio did not approve this number: " +
        (data.approval.reason || "it gave no reason").replace(/\.$/, "") +
        ". Correct the form in Twilio.",
    };
  if (data.paused) return { state: "paused" };
  const why = data.trial
    ? "trial"
    : asks && status !== "TWILIO_APPROVED"
      ? status
        ? "asked"
        : "unasked"
      : data.held
        ? "held"
        : (asks && status === "TWILIO_APPROVED") || data.proven
          ? ""
          : "test";
  return why ? { state: "waiting", why } : { state: "on" };
}
// Keeps what is new and what follows from it. Owners hear of a problem once and, unless one
// of them is looking, that texts are on.
export async function learn(c, w, r, change, { quiet, ...more } = {}) {
  const data = { ...r?.data, ...change },
    now = standing(data);
  if (now.state === "problem") await trouble(c, w, "texts", now.problem);
  const kept = await put(c, w.id, "texts", {
    state: now.state,
    problem: now.problem ?? null,
    data: change,
    checked: new Date(),
    // Only what can change at Twilio by itself is asked for again.
    due:
      data.trial ||
      data.fault === "account" ||
      (data.approval && data.approval.status !== "TWILIO_APPROVED")
        ? new Date(Date.now() + 6 * HOUR)
        : null,
    ...more,
  });
  // Nothing is wrong with the card then, so nobody would notice that nothing goes out.
  if (now.state === "waiting" && r?.state === "on" && !quiet)
    await notifyOwners(
      c,
      w,
      "Texts have stopped for now",
      waits[now.why] +
        "\n\nOpen Connections in Relay: " +
        process.env.RELAY_ORIGIN +
        "/#Connections",
    );
  if (now.state === "on" && r?.state !== "on" && !quiet)
    await notifyOwners(
      c,
      w,
      "Texts are on",
      `Texts to your ${words(w.data.settings).people} go out from ` +
        phoneText(data.number) +
        " from now on. You can change the words in Connections: " +
        process.env.RELAY_ORIGIN +
        "/#Connections",
    );
  return kept;
}
export const locked = (space, fn) =>
  tx(async (c) => {
    const w = await one(
        c,
        `select ${brief} from spaces s where id=$1 for update of s`,
        space,
      ),
      r = w && (await row(c, space, "texts"));
    return r && r.state !== "off" ? fn(c, w, r) : undefined;
  });
export const faulty = (space, fault) =>
  locked(space, (c, w, r) => learn(c, w, r, { fault }));
export const unready = (space, whose) =>
  locked(space, (c, w, r) =>
    learn(
      c,
      w,
      r,
      whose === "trial" ? { trial: true } : { held: true, proven: false },
    ),
  );
export const proven = (space, options) =>
  locked(
    space,
    (c, w, r) =>
      (r.data.held || !r.data.proven) &&
      learn(c, w, r, { held: false, proven: true }, options),
  );
// What Twilio says now about the account and the number, as changes to `data`.
export async function readAll(a, number, o) {
  try {
    const { type, status } = await readAccount(a, o);
    if (status && status !== "active") return { change: { fault: "account" } };
    const n = await readNumber(a, number, o);
    if (!n.capabilities?.sms) return { change: { fault: "number" } };
    return {
      n,
      change: {
        fault: null,
        trial: type === "Trial",
        approval: tollFree(n.phone_number)
          ? await readApproval(a, number, o).catch((e) => {
              if (!e.sure) throw e;
              return { status: "UNKNOWN" };
            })
          : null,
      },
    };
  } catch (e) {
    const { whose } = textProblem(e.code);
    if (e.sure && ["token", "number", "account"].includes(whose))
      return { change: { fault: whose } };
    throw e;
  }
}
export async function checkAgain(signal) {
  const { rows } = await pool.query(
    "update connections set due=now()+interval '30 minutes' where kind='texts' and due<=now() and state<>'off' returning space",
  );
  for (const { space } of rows)
    try {
      const { a, r } = await account(pool, space);
      if (!a) continue;
      const { change } = await readAll(a, r.data.numberSid, { signal });
      await locked(space, (c, w, r) => learn(c, w, r, change));
    } catch (e) {
      console.error("Texts: not checked", space, e.code || e.name);
    }
}
