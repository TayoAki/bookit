// The card for texts on the Connections page: connecting the store's Twilio account, trying
// it out, and the store's own words.
import { brief, hits, local, need, one, pool, token } from "./db.mjs";
import { valid } from "./commercial.mjs";
import { seal } from "./secrets.mjs";
import { few, put, row } from "./connections.mjs";
import { home, own, storeLink } from "./letters.mjs";
import {
  consentOf,
  countryOf,
  enqueue,
  numberOf,
  STOPPED,
  textHours,
} from "./texts.mjs";
import {
  account,
  faulty,
  hookUrl,
  learn,
  locked,
  proven,
  readAll,
  standing,
  waits,
} from "./text-account.mjs";
import { LOST, sendOne, unlinked } from "./text-send.mjs";
import {
  answerAt,
  problemOf,
  readAccount,
  readNumber,
  readNumbers,
  textProblem,
} from "./twilio.mjs";
import { clockText } from "../app/lib.js";
import { phoneText, startsOf, tollFree } from "../app/phone.js";
import {
  cleanText,
  fillText,
  ownKinds,
  textSample,
  textSetup,
} from "../app/texts.js";
import { words } from "../app/words.js";
const ours = (url, space) => url === hookUrl(space);
const hourText = (h) =>
  clockText(String(h).padStart(2, "0") + ":00").replace(":00", "");
const sampleOf = (w, r) =>
  textSample({
    store: w.data.settings.name,
    phone: r?.data.call || "",
    currency: w.data.settings.currency || "USD",
    link:
      process.env.RELAY_ORIGIN +
      "/balance?store=" +
      w.slug +
      "#1024.a1b2c3d4e5f6",
    our: words(w.data.settings),
  });
// A time in the store's own zone.
export const timeText = (w, at) =>
  new Date(at)
    .toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: w.prefs.zone || "America/New_York",
    })
    .replace(/\s/g, " ");
const lastTest = (c, space) =>
  one(
    c,
    "select ref,phone,state,detail,sent,created from texts where space=$1 and kind='test' and created>now()-interval '1 day' order by created desc limit 1",
    space,
  );
async function view(c, w, r) {
  const name = w.data.settings.name,
    our = words(w.data.settings),
    { why } = standing(r?.data),
    policies = home(w) + (own(w) ? "/policies" : "/policies?store=" + w.slug),
    // What Twilio's own form asks before it approves a number.
    form = {
      "Use case": "Account notifications",
      "What you send":
        name +
        ` texts its ${our.people} about their own booking: confirmation, a reminder the day before, on our way, a late return, and a balance due. No marketing.`,
      "How people agree":
        `${our.People} tick a box that is not ticked beforehand on our booking page ` +
        storeLink(w) +
        ", or tell our staff, who record when and how.",
      "Sample text 1": sample(w, r, "confirmed"),
      "Sample text 2": sample(w, r, "tomorrow"),
      "Privacy and terms": policies,
    };
  if (!r || r.state === "off")
    return {
      state: "off",
      line: "Send short reminders by text from your own Twilio account.",
      form,
      again: !!r?.data.own || !!r?.data.call,
    };
  const { from, to } = textHours(w),
    number = phoneText(r.data.number),
    hours = hourText(from) + " and " + hourText(to),
    test = await lastTest(c, w.id);
  return {
    state: r.state,
    line:
      r.state === "on"
        ? valid(w)
          ? "Texts go out from " + number + " between " + hours + "."
          : "Texts wait because your store is offline. Open Business to bring it back."
        : r.state === "paused"
          ? `Texts are paused. Nothing goes out, and ${our.people} are not asked about texts.`
          : r.state === "waiting"
            ? waits[why]
            : r.problem,
    why,
    number,
    sid: r.data.sid,
    // What the owner has to give Relay again.
    needs: { token: "token", key: "token", number: "number" }[r.data.fault],
    form,
    hours,
    call: r.data.call || "",
    // Only owners of a store in a country Relay cannot place see this.
    country: startsOf(countryOf(w))
      ? ""
      : `Relay does not know how phone numbers in your country begin, so ${our.people} are not asked about texts. Write your country in English under Business, Business profile.`,
    // Twilio cannot reach a Relay that runs on the owner's own computer.
    local: local(),
    sample: sampleOf(w, r),
    kinds: Object.fromEntries(
      ownKinds.map((k) => [k, textSetup(r.data, k, our)]),
    ),
    test: test && {
      ref: test.ref,
      phone: phoneText(test.phone),
      state: test.state,
      why: test.detail,
      at: timeText(w, test.sent || test.created),
    },
  };
}
const sample = (w, r, kind) => {
  const our = words(w.data.settings);
  return fillText(
    kind,
    textSetup(r?.data, kind, our).text,
    { ...sampleOf(w, r), first_name: "[Name]" },
    our,
  );
};

const SID = /^AC[0-9a-f]{32}$/i;
// What the owner is told when Twilio refuses or does not answer while they wait.
const asked = async (promise) => {
  try {
    return await promise;
  } catch (e) {
    if (!e.twilio) throw e;
    need(
      e.http && e.http < 500,
      "Twilio does not answer. Try again in a minute.",
      502,
    );
    need(
      ![401, 403, 404, 20003, 20404].includes(e.code),
      "Twilio does not know this Account SID and Auth Token. Copy both again from the first page of the Twilio Console.",
      400,
    );
    need(false, textProblem(e.code).words, 400);
  }
};
const typed = (b) => {
  const a = {
    sid: String(b.sid || "").trim(),
    token: String(b.token || "").trim(),
  };
  need(
    SID.test(a.sid),
    "The Account SID starts with AC and has 34 characters.",
    400,
  );
  need(
    /^[0-9a-f]{32}$/i.test(a.token),
    "The Auth Token has 32 letters and digits. Press Show beside it in the Twilio Console to copy it.",
    400,
  );
  return a;
};
const alive = (v) =>
  need(!v.status || v.status === "active", problemOf("account"), 400);
// Nothing is set up or sent for a store that has ended or is suspended.
const running = async (space) =>
  need(
    valid(await one(pool, `select ${brief} from spaces s where id=$1`, space)),
    "Subscription expired. Open Business to restore access.",
    402,
  );
// The account kept for this store, for an op.
async function mine(space) {
  let v;
  try {
    v = await account(pool, space);
  } catch {
    await faulty(space, "key");
    need(
      false,
      "Relay can no longer read your Auth Token. Paste it again.",
      409,
    );
  }
  need(v.a && v.r.state !== "off", "Connect Twilio first.", 409);
  return v;
}
// Texts to a number Relay no longer uses are none of its business. Twilio may be gone.
const letGo = async (a, number, space, o) => {
  try {
    if (ours((await readNumber(a, number, o)).sms_url, space))
      await answerAt(a, number, "", o);
  } catch (e) {
    console.error("Texts: the number still answers here", e.code || e.name);
  }
};
const ops = {
  // The account's numbers. Keeps nothing.
  async look(b, s) {
    await running(s.space);
    await few(s.space, "texts");
    const a = b.token ? typed(b) : (await mine(s.space)).a,
      who = await asked(readAccount(a));
    alive(who);
    const list = await asked(readNumbers(a));
    need(
      list.length,
      "No number in this account can send texts. Buy one in Twilio first.",
      400,
    );
    return {
      numbers: list.map((v) => ({
        id: v.sid,
        text: phoneText(v.phone_number),
        kind: tollFree(v.phone_number) ? "Toll-free" : "Local",
        busy:
          !ours(v.sms_url, s.space) &&
          (!!v.sms_application_sid ||
            (!!v.sms_url &&
              !/^https?:\/\/demo\.twilio\.com\//.test(v.sms_url))),
      })),
    };
  },
  // Starts with an account and a number, or changes one of the two.
  async connect(b, s, lock) {
    await running(s.space);
    await few(s.space, "texts");
    const old = await account(pool, s.space).catch(async () => ({
        r: await row(pool, s.space, "texts"),
      })),
      was = old.r?.data || {},
      a = b.token
        ? typed({ sid: b.sid || was.sid, token: b.token })
        : (await mine(s.space)).a,
      number = String(b.number || was.numberSid || "");
    need(/^PN[0-9a-f]{32}$/i.test(number), "Choose a number.", 400);
    alive(await asked(readAccount(a)));
    const { change, n } = await asked(readAll(a, number));
    need(!change.fault, problemOf(change.fault || "number"), 400);
    await asked(answerAt(a, number, hookUrl(s.space)));
    const same = was.number === n.phone_number;
    await lock(async (c, w, r) => {
      // Another account cannot say what became of texts the first one was given.
      if (was.sid && was.sid !== a.sid)
        await c.query(
          `update texts set state='failed',detail='${LOST}',body=${unlinked} where space=$1 and state='sending'`,
          [w.id],
        );
      await learn(
        c,
        w,
        r,
        {
          ...change,
          sid: a.sid,
          number: n.phone_number,
          numberSid: number,
          proven: same && !!was.proven,
          held: same && !!was.held,
          paused: false,
          call: r?.data.call ?? phoneOf(w),
        },
        { quiet: true, secret: seal("texts:" + s.space, a.token) },
      );
    });
    if (old.a && was.numberSid && was.numberSid !== number)
      await letGo(old.a, was.numberSid, s.space);
    return { message: same ? "Connected again" : "Twilio is connected" };
  },
  async check(b, s, lock) {
    await few(s.space, "texts");
    const { a, r } = await mine(s.space),
      { change, n } = await asked(readAll(a, r.data.numberSid));
    // Someone may have pointed the number somewhere else: replies would not reach Relay.
    if (n && (!ours(n.sms_url, s.space) || n.sms_application_sid))
      await asked(answerAt(a, r.data.numberSid, hookUrl(s.space)));
    const now = await lock((c, w, r) =>
      learn(c, w, r, change, { quiet: true }),
    );
    return {
      message:
        now.state === "on"
          ? "Everything works"
          : "Checked with Twilio just now",
    };
  },
  async test(b, s, lock) {
    await running(s.space);
    need(
      (await hits("texts-test:" + s.space)) <= 5,
      "Try again in five minutes.",
      429,
    );
    await mine(s.space);
    const id = await lock(async (c, w, r) => {
      const phone = numberOf(w, b.phone);
      need(phone, "Check the phone number.", 400);
      need(!r.data.fault, r.problem, 409);
      const v = await consentOf(c, w.id, phone);
      need(
        v?.via !== STOPPED || !v.stopped,
        "This number replied STOP. Text START from it to " +
          phoneText(r.data.number) +
          " first.",
        409,
      );
      const id = token();
      await enqueue(c, w, r, "test", id, { phone });
      return id;
    });
    await sendOne(id);
    return {};
  },
  // Where Twilio's reports do not reach Relay, the owner's word counts.
  async arrived(b, s) {
    const t = await lastTest(pool, s.space);
    need(
      t && ["sending", "sent", "delivered"].includes(t.state),
      "Send a test text first.",
      409,
    );
    await proven(s.space, { quiet: true });
    return {};
  },
  async save(b, s, lock) {
    need(ownKinds.includes(b.kind), "Choose a text.", 400);
    await lock(async (c, w, r) => {
      need(r && r.state !== "off", "Connect Twilio first.", 409);
      const our = words(w.data.settings),
        before = textSetup(r.data, b.kind, our),
        text =
          b.text === undefined
            ? before.edited
              ? before.text
              : ""
            : cleanText(b.kind, b.text, sampleOf(w, r), our),
        on = b.on === undefined ? before.on : !!b.on;
      await put(c, w.id, "texts", {
        data: {
          own: { ...r.data.own, [b.kind]: { on, ...(text ? { text } : {}) } },
        },
      });
    });
    return { message: "Saved" };
  },
  async settings(b, s, lock) {
    const call = String(b.call || "").trim();
    await lock(async (c, w, r) => {
      need(r && r.state !== "off", "Connect Twilio first.", 409);
      need(
        !call || (call.length <= 40 && numberOf(w, call)),
        "Check the phone number.",
        400,
      );
      await put(c, w.id, "texts", { data: { call } });
    });
    return { message: "Saved" };
  },
  async pause(b, s) {
    need(
      await locked(s.space, (c, w, r) =>
        learn(c, w, r, { paused: !!b.on }, { quiet: true }),
      ),
      "Connect Twilio first.",
      409,
    );
    return {
      message: b.on ? "Texts are paused" : "Texts are not paused any more",
    };
  },
  // The words, the history and what people said about texts stay.
  async disconnect(b, s, lock) {
    const old = await account(pool, s.space).catch(() => ({}));
    await lock(async (c, w) => {
      await put(c, w.id, "texts", {
        state: "off",
        problem: null,
        secret: null,
        due: null,
        data: {
          sid: null,
          number: null,
          numberSid: null,
          trial: false,
          approval: null,
          proven: false,
          held: false,
          fault: null,
          paused: false,
        },
      });
      await c.query(
        `update texts set state='skipped',detail='Twilio was disconnected first.',body=${unlinked} where space=$1 and state='queued'`,
        [w.id],
      );
    });
    if (old.a) await letGo(old.a, old.r.data.numberSid, s.space);
    return { message: "Twilio is disconnected" };
  },
};
// For a business that is deleted: the call that takes Relay's address off its number, or
// nothing. Asked for before its rows are gone, made after.
export async function leaveTexts(c, space) {
  const { a, r } = await account(c, space).catch(() => ({}));
  if (a && r.data.numberSid)
    return (signal) => letGo(a, r.data.numberSid, space, { signal });
}
const phoneOf = (w) =>
  numberOf(w, w.config?.phone)
    ? String(w.config.phone).trim().slice(0, 40)
    : "";
export const texts = {
  name: "Texts",
  // Twilio has to be able to reach Relay.
  shown: () => local() || /^https:\/\//.test(process.env.RELAY_ORIGIN || ""),
  view,
  ops,
};
