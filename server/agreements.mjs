// Rental agreements: the order's agreement PDF, signed through SignuDoc (server/sign.mjs).
// Owners and managers send it by email; a guest who just booked signs it inside the
// store page, or by email when the store is shown inside another site. Status comes
// from SignuDoc's webhooks, "Check status" asks SignuDoc directly, and the worker
// re-checks open agreements and voids the ones on canceled bookings.
//
// Calls to SignuDoc never run while the business row is locked: an operation reads the
// order, talks to SignuDoc, then locks the row and applies the result only if the
// agreement is still the one it started from.
import { valid } from "./commercial.mjs";
import { active } from "../app/lib.js";
import {
  need,
  one,
  tx,
  pool,
  session,
  guard,
  failure,
  audit,
  hash,
} from "./db.mjs";
import { notifyOwners } from "./jobs.mjs";
import { agreementPdf } from "./agreement-pdf.mjs";
import {
  signing,
  createEnvelope,
  envelope,
  voidEnvelope,
  embedLink,
  file,
  agreementStatus,
  webhookEvent,
} from "./sign.mjs";

const today = () => new Date().toISOString().slice(0, 10);
const staffKinds = ["Owner", "Manager"];
// Out for signature: SignuDoc may still record a signature (an expired one too, if
// its deadline is extended there).
const open = (a) => ["sent", "viewed", "expired"].includes(a?.status);
// Signed, declined and voided are final; expired can still turn into a signature.
const rank = (s) => ({ sent: 0, viewed: 1, expired: 2 })[s] ?? 3;
const same = (a, b) => a?.envelope === b?.envelope && a?.round === b?.round;

async function save(c, w, o, action, actor) {
  w.data.rev++;
  await c.query("update spaces set data=$1,prefs=$2 where id=$3", [
    w.data,
    w.prefs,
    w.id,
  ]);
  await audit(c, w.id, actor, action + (o ? " #" + o.id : ""));
}

// Creates the next round's envelope. The PDF is built the same way every time for a
// round and the round is the idempotency key, so a retry gets the same envelope back.
async function create(w, o, delivery) {
  const customer = w.data.people.find((p) => p.id === o.c);
  need(customer?.email, "Add the customer's email address first.", 409);
  const round = (o.agreement?.round || 0) + 1;
  const { pdf, signature } = await agreementPdf(w, o);
  const shop = (w.data.settings.email || "").toLowerCase();
  const name = (customer.name || customer.email).trim().slice(0, 120);
  const env = await createEnvelope({
    pdf,
    filename: "rental-agreement-" + o.id + ".pdf",
    // SignuDoc takes titles up to 160 characters and names up to 120.
    title: (
      "Booking #" +
      o.id +
      " rental agreement · " +
      (w.data.settings.name || "")
    ).slice(0, 160),
    signer: { ref: "customer", name, email: customer.email },
    copyRecipients:
      shop && shop !== customer.email.toLowerCase()
        ? [{ name: w.data.settings.name, email: shop }]
        : [],
    fields: [{ signer: "customer", type: "signature", ...signature }],
    metadata: { business: w.id, order: String(o.id), round },
    delivery,
    key: ["relay-agreement", w.id, o.id, round].join("-"),
  });
  return {
    envelope: env.id,
    signer: env.signers[0].id,
    delivery,
    status: "sent",
    sentAt: today(),
    checkedAt: Date.now(),
    round,
  };
}

// Applies SignuDoc's view of the envelope; returns whether anything changed.
async function apply(c, w, o, env) {
  const a = o.agreement;
  if (a?.envelope !== env.id) return false;
  a.checkedAt = Date.now();
  const next = agreementStatus(env);
  if (rank(next) <= rank(a.status)) return false;
  a.status = next;
  if (next === "signed")
    a.signedAt = (env.completedAt || "").slice(0, 10) || today();
  if (next === "declined")
    a.reason = env.signers?.find((s) => s.declineReason)?.declineReason || "";
  if (["signed", "declined", "expired"].includes(next))
    await notifyOwners(
      c,
      w,
      "Rental agreement " + next + " · booking #" + o.id,
      "The rental agreement for booking #" +
        o.id +
        " (" +
        o.start +
        " – " +
        o.end +
        ") was " +
        next +
        (a.reason ? ": " + a.reason : "") +
        ". Open the order in Relay for details.",
    );
  return true;
}

// Locks the business, finds the order again and runs `change` only if its agreement is
// still the one the operation read (`before`); a concurrent change wins otherwise.
async function commit(id, oid, before, change, action, actor) {
  return tx(async (c) => {
    const w = await one(c, "select * from spaces where id=$1 for update", id);
    const o = w?.data.orders.find((v) => v.id === oid);
    need(o, "Order unavailable.", 404);
    need(
      same(o.agreement, before),
      "This agreement just changed. Refresh and try again.",
      409,
    );
    const changed = await change(c, w, o);
    if (changed !== false) await save(c, w, o, action, actor);
    return o.agreement;
  });
}

export async function agreement(req) {
  try {
    const b = await req.json();
    await guard(req, b);
    const guest = ["embed", "email", "signed"].includes(b.op);
    // 1. Read: who is asking, and the order as it stands. No lock is held.
    const { w, s } = await tx(async (c) => {
      const s = guest ? null : await session(c, req);
      need(guest || (s && s.space === b.space && staffKinds.includes(s.kind)));
      const w = guest
        ? await one(c, "select * from spaces where slug=$1", b.slug)
        : await one(c, "select * from spaces where id=$1", s.space);
      need(
        w &&
          !w.suspended &&
          (valid(w) || (!guest && ["sync", "void"].includes(b.op))),
      );
      return { w, s };
    });
    if (guest) need(w.config.published !== false, "Store offline", 404);
    need(signing(), "Rental agreements are not set up on this server.", 503);
    const actor = guest ? "Store" : s.email;
    if (b.op === "switch") {
      need(s.kind === "Owner", "Only the owner can change this.");
      await tx(async (c) => {
        const x = await one(
          c,
          "select * from spaces where id=$1 for update",
          w.id,
        );
        x.prefs.agreements = !!b.enabled;
        await save(
          c,
          x,
          null,
          "Rental agreements " + (b.enabled ? "on" : "off"),
          actor,
        );
      });
      return Response.json({});
    }
    const o = w.data.orders.find((v) => v.id === b.id);
    need(o && o.status !== "Draft", "Order unavailable.", 404);
    if (guest) {
      need(o.signKey && o.signKey === hash(String(b.key)), "Access denied");
      need(
        b.op === "signed" || (w.prefs.agreements && active(o)),
        "This store is not taking agreements for this booking.",
        409,
      );
    } else {
      need(
        o.status !== "Canceled" || ["sync", "void"].includes(b.op),
        "This booking was canceled.",
        409,
      );
      if (["send", "void"].includes(b.op))
        need(w.data.rev === b.rev, "Refresh this order.", 409);
    }
    const before = o.agreement ? { ...o.agreement } : null;
    let a = o.agreement;

    // 2. Talk to SignuDoc, holding no lock, then apply what it says.
    if (["sync", "signed", "embed", "void"].includes(b.op) && open(a)) {
      const env = await envelope(a.envelope);
      a = await commit(
        w.id,
        o.id,
        before,
        (c, x, y) => apply(c, x, y, env),
        "Agreement checked",
        actor,
      );
    }
    if (["sync", "signed"].includes(b.op)) {
      need(a, "No agreement has been sent.", 409);
      return Response.json({ status: a.status });
    }
    if (b.op === "void") {
      need(
        open(a),
        "Only an agreement that is out for signature can be canceled.",
        409,
      );
      await finish(a, "Canceled in Relay by " + s.email);
      a = await commit(
        w.id,
        o.id,
        before,
        (c, x, y) => {
          y.agreement.status = "voided";
        },
        "Agreement canceled",
        actor,
      );
      return Response.json({ status: a.status });
    }
    if (guest) {
      // A guest can start the first agreement, or come back to their open in-store one.
      // Anything else (emailed, signed, declined, canceled, expired) is the store's.
      if (a?.status === "signed")
        return Response.json({
          message: "The agreement is already signed. Thank you.",
        });
      if (open(a) && a.delivery === "email")
        return Response.json({
          message: "We emailed you the agreement. Sign it from that email.",
        });
      if (a && !(open(a) && a.status !== "expired"))
        return Response.json({
          message: "Please contact the store about your rental agreement.",
        });
      if (b.op === "email" && a)
        return Response.json({
          message: "Please contact the store about your rental agreement.",
        });
      if (!a) {
        const next = await create(
          w,
          o,
          b.op === "email" ? "email" : "embedded",
        );
        a = await commit(
          w.id,
          o.id,
          before,
          (c, x, y) => {
            y.agreement = next;
          },
          "Agreement sent",
          actor,
        );
      }
      if (b.op === "email")
        return Response.json({
          message: "We emailed you the agreement to sign.",
        });
      return Response.json({
        url: await embedLink(
          a.envelope,
          a.signer,
          new URL(process.env.RELAY_ORIGIN).origin,
        ),
      });
    }
    if (b.op === "send") {
      // Staff send the first agreement, or replace one that is only open in the store,
      // has expired or ended unsigned, or is out of date after the booking changed.
      need(
        !a ||
          ["declined", "voided", "expired"].includes(a.status) ||
          (open(a) && a.delivery === "embedded") ||
          a.outdated,
        "An agreement is already out or signed.",
        409,
      );
      if (open(a)) await finish(a, "Replaced by a new agreement");
      const next = await create(w, o, "email");
      await commit(
        w.id,
        o.id,
        before,
        (c, x, y) => {
          y.agreement = next;
        },
        "Agreement sent",
        actor,
      );
      return Response.json({
        message: "Agreement sent to the customer by email.",
      });
    }
    need(false);
  } catch (e) {
    return failure(e);
  }
}
// Voids an envelope at SignuDoc; one it already finished (409) is left as it is.
async function finish(a, reason) {
  await voidEnvelope(a.envelope, reason).catch((e) => {
    if (e.status !== 409) throw e;
  });
}

// The signed PDF or its certificate, for staff, straight from SignuDoc.
export async function download(req) {
  try {
    const q = req.nextUrl.searchParams,
      which = q.get("file");
    need(["signed", "certificate"].includes(which), "Choose a file.", 400);
    const a = await tx(async (c) => {
      const s = await session(c, req);
      need(s && staffKinds.includes(s.kind), "Staff access required", 401);
      const w = await one(c, "select * from spaces where id=$1", s.space);
      const o = w.data.orders.find((v) => String(v.id) === q.get("id"));
      need(o?.agreement?.status === "signed", "No signed agreement yet.", 404);
      return { ...o.agreement, order: o.id };
    });
    const r = await file(a.envelope, which);
    return new Response(r.body, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="agreement-${a.order}${which === "certificate" ? "-certificate" : ""}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return failure(e);
  }
}

const events = [
  "signer.viewed",
  "signer.signed",
  "envelope.completed",
  "envelope.declined",
  "envelope.voided",
  "envelope.expired",
];
export async function hook(req) {
  const e = webhookEvent(req.headers, await req.text());
  if (!e) return new Response("Invalid signature", { status: 400 });
  const env = e.data?.envelope,
    meta = env?.metadata;
  if (!events.includes(e.type) || !meta?.business || !meta?.order)
    return Response.json({});
  try {
    return await tx(async (c) => {
      if (
        !(await one(
          c,
          "insert into events(id) values($1) on conflict do nothing returning id",
          "signudoc:" + e.id,
        ))
      )
        return Response.json({});
      const w = await one(
        c,
        "select * from spaces where id::text=$1 for update",
        meta.business,
      );
      const o = w?.data.orders.find((v) => String(v.id) === meta.order);
      if (o && (await apply(c, w, o, env)))
        await save(c, w, o, "Agreement " + o.agreement.status, "SignuDoc");
      return Response.json({});
    });
  } catch (err) {
    return failure(err);
  }
}

// Worker pass: voids agreements on canceled bookings, and asks SignuDoc about open ones
// not heard of for an hour, so a missed webhook resolves on its own. At most `limit`
// SignuDoc calls per pass.
export async function sweepAgreements(limit = 20) {
  if (!signing()) return;
  const due = [];
  for (const {
    id,
    data,
  } of // Orders live in their own tables; core_load assembles them, as one() does.
  (
    await pool.query(
      "select id, core_load(id, data) as data from spaces where not suspended",
    )
  ).rows)
    for (const o of data.orders || [])
      if (
        open(o.agreement) &&
        (o.status === "Canceled" ||
          Date.now() - (o.agreement.checkedAt || 0) > 3600000)
      )
        due.push({ id, o });
  for (const { id, o } of due.slice(0, limit)) {
    const a = o.agreement;
    try {
      if (o.status === "Canceled") await finish(a, "The booking was canceled");
      const env = await envelope(a.envelope);
      await commit(
        id,
        o.id,
        a,
        async (c, w, y) => {
          await apply(c, w, y, env);
          if (y.status === "Canceled" && open(y.agreement))
            y.agreement.status = "voided";
          y.agreement.checkedAt = Date.now(); // saved, so the next check waits an hour
        },
        "Agreement checked",
        "Relay",
      );
    } catch {
      console.error("Agreement check failed", id, o.id);
    }
  }
}
