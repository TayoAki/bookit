import { randomBytes } from "node:crypto";
import { hash, token, need, one, mail, password, local } from "./db.mjs";
import { admin, otp, authenticator, replaceCodes } from "./commercial.mjs";
import { seal } from "./secrets.mjs";
import { delivery } from "../app/api/delivery.js";
import QRCode from "qrcode";
const fingerprint = (u) => hash(JSON.stringify([u.email, u.digest, u.otp]));
const link = (op, t) => process.env.RELAY_ORIGIN + "/recover#" + op + "=" + t;
const auditCase = (c, id, action) =>
  c.query(
    "insert into audit(space,actor,action) select r.space,'Relay security',$2 from roles r join recovery_cases k on k.who=r.who where k.id=$1",
    [id, "Recovery " + id + " · " + action],
  );
const close = (c, id, state) =>
  c.query(
    "update recovery_cases set stage=$2,link_hash=null,cancel_hash=null,handoff_hash=null,pending=null where id=$1",
    [id, state],
  );
export async function reviewCase(c, u, b) {
  need(admin(u.email) && u.otp);
  await password(b.password, u.digest);
  need(
    /^\d{6}$/.test(b.code),
    "Use a fresh six-digit authenticator code.",
    401,
  );
  await otp(c, u, b.code);
  const k = await one(
    c,
    "select k.*,f.email from recovery_cases k join staff f on f.id=k.who where k.id::text=$1 and k.stage in ('review','approved','setup') and k.expires>now() for update of k",
    b.caseId,
  );
  need(
    k && k.who !== u.id && !admin(k.email),
    "Case unavailable for review.",
    409,
  );
  const approve = b.op === "approveRecovery";
  const reference = String(b.reference || "").trim();
  need(
    /^[A-Za-z0-9_-]{6,64}$/.test(reference),
    "Enter a case reference of 6–64 letters, digits, underscores or hyphens.",
    400,
  );
  if (approve)
    need(
      k.stage === "review" &&
        b.verified === "on" &&
        [
          "Existing verified callback",
          "Verified business representative",
        ].includes(b.method),
      "Complete independent verification before approval.",
      409,
    );
  await c.query(
    "update recovery_cases set reviewer=$1,evidence=$2,method=$3,decided=now() where id=$4",
    [u.id, reference, approve ? b.method : "Denied", k.id],
  );
  await auditCase(
    c,
    k.id,
    (approve ? "approved" : "denied") + " by " + u.email + " · " + reference,
  );
  if (!approve) {
    await close(c, k.id, "denied");
    await mail(
      c,
      null,
      k.email,
      "Recovery denied",
      "Your request was closed. No sign-in details were changed. Contact support if you did not request recovery.",
    );
    return {};
  }
  const secret = token(),
    handoff = randomBytes(8).toString("hex"),
    cancel = token();
  await c.query(
    "update recovery_cases set stage='approved',link_hash=$1,handoff_hash=$2,cancel_hash=$3,expires=now()+interval '1 hour' where id=$4",
    [hash(secret), hash(handoff), hash(cancel), k.id],
  );
  await mail(
    c,
    null,
    k.email,
    "Finish account recovery",
    "Open this link within one hour. The second code comes through the verified callback only.\n" +
      link("finish", secret) +
      "\nIf this was not you, cancel now.\n" +
      link("cancel", cancel),
  );
  return { handoff, recipient: k.email };
}
export async function recover(c, b) {
  const email = String(b.email || "")
    .trim()
    .toLowerCase();
  if (b.op === "recover") {
    need(local() || delivery(), "Email verification is unavailable.", 503);
    need(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 150,
      "Enter your work email.",
      400,
    );
    const reply = {
      message:
        "If eligible, check your work email. A pending request stays active until it expires or is canceled.",
    };
    const u = await one(
      c,
      "select * from staff where email=$1 for update",
      email,
    );
    if (!u?.otp || admin(email)) return reply;
    await c.query(
      "update recovery_cases set stage='expired',link_hash=null,cancel_hash=null,handoff_hash=null,pending=null where who=$1 and expires<=now() and stage in ('email','review','approved','setup')",
      [u.id],
    );
    const key = token(),
      cancel = token();
    const k = await one(
      c,
      "insert into recovery_cases(who,stage,fingerprint,link_hash,cancel_hash,expires) values($1,'email',$2,$3,$4,now()+interval '30 minutes') on conflict do nothing returning id",
      u.id,
      fingerprint(u),
      hash(key),
      hash(cancel),
    );
    if (k) {
      await mail(
        c,
        null,
        email,
        "Verify recovery request",
        "Verify within 30 minutes. This does not reset your account.\n" +
          link("verify", key) +
          "\nCancel an unrecognized request.\n" +
          link("cancel", cancel),
      );
      await auditCase(c, k.id, "requested");
    }
    return reply;
  }
  const key = hash(String(b.key || ""));
  const predicate = b.op === "cancelRecovery" ? "cancel_hash" : "link_hash";
  const u = await one(
    c,
    "select f.* from staff f join recovery_cases k on k.who=f.id where k." +
      predicate +
      "=$1 for update of f",
    key,
  );
  const k =
    u &&
    (await one(
      c,
      "select * from recovery_cases where " +
        predicate +
        "=$1 and expires>now() for update",
      key,
    ));
  need(
    k &&
      k.who === u.id &&
      u.otp &&
      k.fingerprint === fingerprint(u) &&
      !admin(u.email),
    "This link is invalid, expired or already used.",
    400,
  );
  if (b.op === "cancelRecovery") {
    await close(c, k.id, "canceled");
    await auditCase(c, k.id, "canceled");
    await mail(
      c,
      null,
      u.email,
      "Recovery canceled",
      "The recovery request was canceled. Your sign-in details were unchanged.",
    );
    return {
      message: "Request canceled. Your sign-in details have not changed.",
    };
  }
  if (b.op === "verifyRecovery" && k.stage === "email") {
    await c.query(
      "update recovery_cases set stage='review',expires=now()+interval '48 hours',link_hash=null where id=$1",
      [k.id],
    );
    await auditCase(c, k.id, "mailbox verified");
    return {
      message:
        "Mailbox verified. Support has 48 hours to independently confirm your identity. Case " +
        k.id +
        ". Keep the cancellation link in your original email.",
    };
  }
  if (b.op === "beginRecovery" && k.stage === "approved") {
    if (
      hash(
        String(b.handoff || "")
          .trim()
          .toLowerCase(),
      ) !== k.handoff_hash
    ) {
      await c.query(
        "update recovery_cases set attempts=attempts+1 where id=$1",
        [k.id],
      );
      if (k.attempts >= 4) {
        await close(c, k.id, "denied");
        await auditCase(c, k.id, "locked after failed attempts");
        await mail(
          c,
          null,
          u.email,
          "Recovery closed",
          "Too many incorrect callback codes. Start a new request.",
        );
      }
      return {
        error:
          k.attempts >= 4
            ? "Request closed after five attempts."
            : "Incorrect callback code.",
      };
    }
    const gen = authenticator(u.email),
      next = token();
    await c.query(
      "update recovery_cases set stage='setup',pending=$1,link_hash=$2,handoff_hash=null,expires=now()+interval '10 minutes' where id=$3",
      [seal(u.id, gen.secret.base32), hash(next), k.id],
    );
    return {
      key: next,
      qr: await QRCode.toDataURL(gen.toString()),
      secret: gen.secret.base32,
    };
  }
  need(
    b.op === "finishRecovery" && k.stage === "setup" && k.pending,
    "Start recovery again.",
    400,
  );
  const digest = await password(b.password);
  await otp(c, { ...u, otp: null, last_otp: null }, b.code, k.pending);
  await close(c, k.id, "completed");
  await c.query(
    "update staff set digest=$1,otp=$2,pending_otp=null,pending_until=null where id=$3",
    [digest, k.pending, u.id],
  );
  await c.query("delete from sessions where who=$1", [u.id]);
  await c.query(
    "delete from tickets where email=$1 and purpose in ('signup','reset')",
    [u.email],
  );
  const codes = await replaceCodes(c, u.id);
  await auditCase(c, k.id, "completed and signed out all sessions");
  await mail(
    c,
    null,
    u.email,
    "Account recovered",
    "Your password and authenticator changed. All sessions and previous recovery codes were revoked. Contact support immediately if this was unexpected.",
  );
  return { codes };
}
