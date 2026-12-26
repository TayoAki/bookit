// Rental agreements and quotes: a PDF of the order, signed through SignuDoc
// (server/sign.mjs). Owners and managers send them by email; a guest who just booked signs
// the agreement inside the store page, or by email when the store is shown inside another
// site. A quote belongs to a draft booking: signing it books the rental. Status comes from
// SignuDoc's webhooks, "Check status" asks SignuDoc directly, and the worker re-checks
// open ones, voids those on canceled bookings and sends accepted quotes' payment links.
//
// Calls to SignuDoc, Stripe and Square never run while the business row is locked: an operation
// reads the order, makes the call, then locks the row and applies the result only if the
// agreement is still the one it started from.
import { valid } from "./commercial.mjs";
import { active, firstDue, spanText, total } from "../app/lib.js";
import { cardsBroken, cardsNow } from "../app/cards.js";
import { noLinks } from "../app/emails.js";
import { QUOTE_DAYS } from "../app/quotes.js";
import { words } from "../app/words.js";
import { offerLink, openPage } from "./cards.mjs";
import {
  need,
  needStaff,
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
import { saveStore } from "./lists.mjs";
import { letter, wrongSignature } from "./hooks.mjs";
import { clock, money, payLink, send } from "./letters.mjs";
import { followUp, followUpEmail, offerProblem } from "./emails.mjs";
import { bookQuoted, reprice } from "./booking.mjs";
import { agreementPdf, fileName } from "./agreement-pdf.mjs";
import {
  signing,
  createEnvelope,
  envelope,
  voidEnvelope,
  remindSigner,
  embedLink,
  file,
  agreementStatus,
  webhookEvent,
} from "./sign.mjs";

// The day of a SignuDoc time, or today, on the store's own calendar.
const dayOf = (w, at) => clock(w, at ? Date.parse(at) : Date.now()).today;
const staffKinds = ["Owner", "Manager"];
// Out for signature: SignuDoc may still record a signature (an expired one too, if
// its deadline is extended there).
const open = (a) => ["sent", "viewed", "expired"].includes(a?.status);
// Signed, declined and voided are final; expired can still turn into a signature.
const rank = (s) => ({ sent: 0, viewed: 1, expired: 2 })[s] ?? 3;
const same = (a, b) => a?.envelope === b?.envelope && a?.round === b?.round;
// What differs between the two documents. `days` is how long the customer has to sign.
const kinds = {
  agreement: { key: "relay-agreement", days: 30 },
  quote: { key: "relay-quote", days: QUOTE_DAYS },
};
export const quoteDays = kinds.quote.days;
// What a store calls them.
const called = (w, kind) =>
  kind === "quote" ? "quote" : `${words(w.data.settings).booking} agreement`;
// A payment link lives 23 hours (Stripe allows 24); minutes to wait after each failure.
const LINK_SECONDS = 23 * 3600,
  RETRY_MINUTES = [5, 15, 60, 180];

async function save(c, w, o, action, actor) {
  w.data.rev++;
  await saveStore(c, w);
  await c.query("update spaces set prefs=$1 where id=$2", [w.prefs, w.id]);
  await audit(c, w.id, actor, action + (o ? " #" + o.id : ""));
}

// Creates the next round's envelope. The PDF is built the same way every time for a
// round and the round is the idempotency key, so a retry gets the same envelope back.
async function create(w, o, delivery, kind = "agreement") {
  const { key, days } = kinds[kind],
    quote = kind === "quote",
    our = words(w.data.settings);
  const customer = w.data.people.find((p) => p.id === o.c);
  need(
    customer?.email,
    `Add the ${our.whose("person")} email address first.`,
    409,
  );
  const round = (o.agreement?.round || 0) + 1;
  if (quote) {
    // Price it as reserving it will, so the customer signs what they will be charged.
    const priced = reprice(w.data, o);
    need(!priced.problem, priced.problem, 409);
    need(
      total(priced) === total(o) && (priced.deposit || 0) === (o.deposit || 0),
      "Prices, tax or discounts changed since this draft was saved. Press “Edit order” and “Use today’s prices”, save the draft and send the quote.",
      409,
    );
  }
  const { pdf, signature } = await agreementPdf(
    w,
    o,
    quote ? { days } : undefined,
  );
  const shop = (w.data.settings.email || "").toLowerCase();
  const name = (noLinks(customer.name) || customer.email).trim().slice(0, 120);
  const env = await createEnvelope({
    pdf,
    filename: fileName(w, kind, o.id),
    // SignuDoc takes titles up to 160 characters and names up to 120.
    title: (
      "Booking #" +
      o.id +
      " " +
      called(w, kind) +
      " · " +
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
    expiresInDays: days,
    // The emailed quote it takes the place of is part of what it is: if the customer
    // accepts that one first, this envelope is voided and the next one must be another.
    key: [
      key,
      w.id,
      o.id,
      round,
      ...(quote && o.quote ? [o.quote.round, o.quote.status] : []),
    ].join("-"),
  });
  return {
    envelope: env.id,
    signer: env.signers[0].id,
    delivery,
    status: "sent",
    sentAt: dayOf(w),
    checkedAt: Date.now(),
    round,
    kind,
    ...(quote
      ? {
          validUntil: env.expiresAt ? dayOf(w, env.expiresAt) : "",
          quoted: { total: total(o), deposit: o.deposit || 0 },
        }
      : {}),
  };
}

// Puts a new round on the order. A signed document it replaces stays on record, so the
// store can still download what the customer signed.
function replace(o, next) {
  const a = o.agreement;
  if (a?.status === "signed")
    (o.signedDocs ??= []).push({
      envelope: a.envelope,
      round: a.round,
      kind: a.kind || "agreement",
      status: "signed",
      signedAt: a.signedAt,
    });
  o.agreement = next;
}

// What an accepted quote's payment link should ask for: the booking deposit the store
// takes to hold a date, or the balance once something is paid. 0 when none is due. While Square
// cannot take cards the link waits, as after a try that failed (quotePayment).
function payable(w, o) {
  const due = firstDue(w.data.settings, o);
  return valid(w) &&
    (cardsNow(w.prefs) || cardsBroken(w.prefs)) &&
    !o.checkout &&
    !o.awaiting &&
    !["Draft", "Canceled"].includes(o.status) &&
    due >= 50
    ? due
    : 0;
}

// Applies a signed quote. When the booking cannot be reserved, the draft is left as it
// was, the acceptance stays on record, the customer is told the store will confirm, and
// the owners are told why (in apply).
async function accept(c, w, o) {
  const a = o.agreement,
    our = words(w.data.settings);
  let problem;
  if (["Canceled", "Archived"].includes(o.status))
    problem = `The booking was canceled before the ${our.person} accepted.`;
  else if (o.status === "Draft") problem = await bookQuoted(c, w, o, a);
  else if (
    // The store reserved it by hand while the quote was out.
    a.outdated ||
    total(o) !== a.quoted.total ||
    (o.deposit || 0) !== a.quoted.deposit
  )
    a.problem =
      `The booking was reserved by hand and no longer matches the quote the ${our.person} accepted (` +
      money(w, a.quoted.total) +
      "; the booking is now " +
      money(w, total(o)) +
      `). Agree the terms with the ${our.person} before asking for payment.`;
  if (problem) {
    a.accepted = "unconfirmed";
    a.problem = problem;
    await send(c, w, "accepted", { o });
    return;
  }
  a.accepted = "reserved";
  a.payment = !a.problem && payable(w, o) ? "pending" : "none";
  if (a.payment === "pending") a.payAt = Date.now();
}

// Applies SignuDoc's view of the envelope; returns whether anything changed.
async function apply(c, w, o, env) {
  const a = o.agreement;
  if (a?.envelope !== env.id) return false;
  a.checkedAt = Date.now();
  const next = agreementStatus(env);
  if (rank(next) <= rank(a.status)) return false;
  a.status = next;
  if (next === "signed") a.signedAt = dayOf(w, env.completedAt);
  // The customer was anonymized since: nothing they did about it is kept or told.
  if (a.withdrawn) return true;
  if (next === "signed" && a.kind === "quote") await accept(c, w, o);
  if (next === "declined")
    a.reason = env.signers?.find((s) => s.declineReason)?.declineReason || "";
  const our = words(w.data.settings),
    what = a.kind === "quote" ? "Quote" : `${our.Booking} agreement`,
    word = a.kind === "quote" && next === "signed" ? "accepted" : next;
  if (["signed", "declined", "expired"].includes(next))
    await notifyOwners(
      c,
      w,
      what + " " + word + " · booking #" + o.id,
      "The " +
        called(w, a.kind) +
        " for booking #" +
        o.id +
        " (" +
        spanText(o) +
        ") was " +
        word +
        (a.reason ? ": " + a.reason : "") +
        "." +
        (a.accepted === "reserved"
          ? " The booking is now reserved." +
            (a.payment === "pending"
              ? ` Relay is emailing the ${our.person} a payment link.`
              : "")
          : "") +
        (a.accepted === "unconfirmed"
          ? " The booking could not be reserved: " + a.problem
          : "") +
        (a.accepted === "reserved" && a.problem ? " " + a.problem : "") +
        " Open the order in Relay for details.",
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
    const guest = ["embed", "email", "signed"].includes(b.op);
    await guard(req, b, { shop: guest });
    // SignuDoc shows its page only inside Relay's own address, so somebody on a store's own
    // domain gets it by email.
    if (
      b.op === "embed" &&
      req.headers.get("origin") !== process.env.RELAY_ORIGIN
    )
      b.op = "email";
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
    const our = words(w.data.settings);
    need(
      signing(),
      `${our.Booking} agreements are not set up on this server.`,
      503,
    );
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
    need(o, "Order unavailable.", 404);
    if (o.status === "Draft")
      need(
        !guest && ["quote", "sync", "void"].includes(b.op),
        "Order unavailable.",
        404,
      );
    else need(b.op !== "quote", "Quotes are for draft bookings.", 409);
    if (guest) {
      // The key from the store page after booking, or from a payment link's page.
      need(
        [o.signKey, ...(o.payKeys || [])].includes(hash(String(b.key))),
        "Access denied",
      );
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
      if (["send", "quote", "void"].includes(b.op))
        need(w.data.rev === b.rev, "Refresh this order.", 409, {
          changed: true,
        });
    }
    const before = o.agreement ? { ...o.agreement } : null;
    let a = o.agreement;

    // 2. Talk to SignuDoc, holding no lock, then apply what it says.
    // Everything that shows, replaces or cancels an open one looks first, so a signature
    // whose webhook was missed is recorded instead of overwritten.
    if (b.op !== "email" && open(a)) {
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
      await retire(a, "Canceled in Relay by " + s.email, our);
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
          message: `Please contact the store about your ${our.booking} agreement.`,
        });
      if (b.op === "email" && a)
        return Response.json({
          message: `Please contact the store about your ${our.booking} agreement.`,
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
            replace(y, next);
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
    if (b.op === "quote") {
      // Staff send a quote for a draft booking, or replace one that ended unsigned or is
      // out of date after the draft changed.
      need(
        !a ||
          ["declined", "voided", "expired"].includes(a.status) ||
          a.outdated ||
          a.accepted === "unconfirmed",
        "A quote is already out or accepted.",
        409,
      );
      need(!o.askDelivery, "Set the delivery price first.", 409);
      if (open(a)) await retire(a, "Replaced by a new quote", our);
      // Only one quote can be accepted. The emailed one closes before this one goes out,
      // and opens again if this one cannot be made.
      const asWas = (y) => {
        need(
          y.quote?.status !== "accepted" || o.quote?.status === "accepted",
          `The ${our.person} just accepted the emailed quote. Refresh this order.`,
          409,
        );
        need(
          y.status === "Draft" && y.quote?.round === o.quote?.round,
          "This order just changed. Refresh and try again.",
          409,
        );
      };
      const mark = (status, action) =>
        commit(
          w.id,
          o.id,
          before,
          (c, x, y) => {
            asWas(y);
            y.quote.status = status;
          },
          action,
          actor,
        );
      const emailed = o.quote?.status === "sent";
      if (emailed) await mark("withdrawn", "Emailed quote closed");
      let next;
      try {
        next = await create(w, o, "email", "quote");
      } catch (e) {
        if (emailed)
          await mark("sent", "Emailed quote open again").catch((e) =>
            console.error(
              "An emailed quote stayed closed",
              w.id,
              o.id,
              e.code || e.message,
            ),
          );
        throw e;
      }
      try {
        await commit(
          w.id,
          o.id,
          before,
          (c, x, y) => {
            asWas(y);
            if (y.quote) y.quote.status = "withdrawn";
            replace(y, next);
          },
          "Quote sent",
          actor,
        );
      } catch (e) {
        // Refused: nobody may sign it. After a fault the next try finds it again.
        if (e.status)
          await finish(next, "Not sent").catch((e) =>
            console.error(
              "A quote could not be taken back",
              w.id,
              o.id,
              e.code || e.message,
            ),
          );
        throw e;
      }
      return Response.json({
        message: `Quote sent to the ${our.person} by email.`,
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
      if (open(a)) await retire(a, "Replaced by a new agreement", our);
      const next = await create(w, o, "email");
      await commit(
        w.id,
        o.id,
        before,
        (c, x, y) => {
          replace(y, next);
        },
        "Agreement sent",
        actor,
      );
      return Response.json({
        message: `Agreement sent to the ${our.person} by email.`,
      });
    }
    need(false);
  } catch (e) {
    return failure(e);
  }
}
// Emails the customer of an accepted quote a payment link for what is due. Only the worker
// runs this, after the acceptance is saved, so a problem with it can neither lose the
// acceptance nor hold up SignuDoc's webhook. Each attempt (payAt) has its own idempotency
// key and expiry, so running one twice gives the same link and a retry is a fresh request.
export async function quotePayment(id, oid) {
  const load = async (c, lock = "") => {
    const w = await one(c, "select * from spaces where id=$1" + lock, id);
    return { w, o: w?.data.orders.find((v) => v.id === oid) };
  };
  const { w, o } = await tx((c) => load(c)),
    a = o?.agreement;
  // Money that nobody answered about yet comes first: until then nobody knows what is due.
  if (a?.payment !== "pending" || a.payAt > Date.now() || o.awaiting) return;
  const due = payable(w, o);
  let session;
  if (due)
    try {
      session = await openPage(w, o, {
        amount: due,
        hold: false,
        ends: Math.floor(a.payAt / 1000) + LINK_SECONDS,
        key: hash(
          ["quote-payment", w.id, o.id, a.envelope, due, a.payAt].join("/"),
        ),
        page: "/",
        base: process.env.RELAY_ORIGIN,
      });
    } catch (e) {
      console.error("Quote payment link failed", id, oid, e.code || e.message);
    }
  await tx(async (c) => {
    const { w, o } = await load(c, " for update"),
      b = o?.agreement,
      our = words(w?.data.settings);
    // Changed meanwhile: whoever changed it, or the worker's next pass, takes it from here.
    if (
      b?.payment !== "pending" ||
      b.envelope !== a.envelope ||
      b.payAt !== a.payAt ||
      o.awaiting ||
      payable(w, o) !== due
    )
      return;
    if (!due) b.payment = "none";
    else if (session) {
      await offerLink(c, w, o, session, due, false, {
        lines: [
          "Thank you for accepting the quote. Your booking is reserved.",
          due < total(o) - o.paid
            ? "Booking deposit due now: " +
              money(w, due) +
              " (the other " +
              money(w, total(o) - o.paid - due) +
              ` is due before the ${our.booking})`
            : "Balance due: " + money(w, due),
        ],
        after:
          "The button works for about 23 hours. After that, pay here: " +
          payLink(w, o),
      });
      b.payment = "sent";
    } else {
      b.payTries = (b.payTries || 0) + 1;
      const wait = RETRY_MINUTES[b.payTries - 1];
      if (wait) b.payAt = Date.now() + wait * 60000;
      else {
        b.payment = "failed";
        await notifyOwners(
          c,
          w,
          "Payment link not sent · booking #" + o.id,
          `The ${our.person} accepted the quote for booking #` +
            o.id +
            ", but Relay could not create a payment link. Create one under Payment on the order.",
        );
      }
    }
    await save(c, w, o, "Quote payment link " + b.payment, "Relay");
  });
}

// Voids an envelope at SignuDoc; one it already finished (409) is left as it is.
async function finish(a, reason) {
  await voidEnvelope(a.envelope, reason).catch((e) => {
    if (e.status !== 409) throw e;
  });
}
// The same for staff canceling or replacing it, who must not lose a signature that
// arrived in the meantime.
async function retire(a, reason, our) {
  await finish(a, reason);
  need(
    agreementStatus(await envelope(a.envelope)) !== "signed",
    `The ${our.person} has just signed it. Choose Check status to record it.`,
    409,
  );
}

// The signed PDF or its certificate, for staff, straight from SignuDoc.
export async function download(req) {
  try {
    const q = req.nextUrl.searchParams,
      which = q.get("file");
    need(["signed", "certificate"].includes(which), "Choose a file.", 400);
    const a = await tx(async (c) => {
      const s = await session(c, req);
      needStaff(s);
      need(staffKinds.includes(s.kind), "Staff access required", 401);
      const w = await one(c, "select * from spaces where id=$1", s.space);
      const o = w.data.orders.find((v) => String(v.id) === q.get("id"));
      // The current document, or an earlier signed one it replaced.
      const round = q.get("round");
      const a = [o?.agreement, ...(o?.signedDocs || [])].find(
        (v) => v?.status === "signed" && (!round || String(v.round) === round),
      );
      need(a, "No signed document yet.", 404);
      const more = which === "certificate" ? "-certificate" : "";
      return { ...a, name: fileName(w, a.kind, o.id, more) };
    });
    const r = await file(a.envelope, which);
    return new Response(r.body, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${a.name}"`,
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
  const e = webhookEvent(req.headers, await letter(req));
  if (!e) return wrongSignature();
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

// Reminds a customer about a quote or agreement they were emailed and have not signed.
// SignuDoc sends its own email with the link again first, so what ours says about it is
// true; if ours is then lost to a fault, SignuDoc's limit of one a day stops a repeat.
async function nudge(id, oid) {
  const w = await one(pool, "select * from spaces where id=$1", id),
    o = w?.data.orders.find((v) => v.id === oid),
    which = o && followUp(w, o),
    email = w?.data.people.find((p) => p.id === o?.c)?.email;
  if (!which || !email || !valid(w)) return;
  if (which !== "sign" && (await offerProblem(pool, w, email))) return;
  const a = o.agreement;
  let sent = true;
  try {
    await remindSigner(a.envelope);
  } catch (e) {
    // 429: they were reminded less than a day ago, so our email still makes sense.
    sent = e.status === 429;
  }
  await commit(
    id,
    oid,
    a,
    async (c, w, o) => {
      if (followUp(w, o) !== which) return false; // another worker was first
      if (sent) await followUpEmail(c, w, o, which);
      else o.agreement.nudgeAt = Date.now() + 3600000;
    },
    sent ? "Reminder sent" : "Reminder not sent",
    "Relay",
  );
}

// Nobody is to sign for this booking any more.
const ended = (o) => o.status === "Canceled" || o.agreement?.withdrawn;
// What could not be done just now, as [what, when to try again]: one that always fails must not
// use up the time of the others.
const resting = new Map();
// Worker pass: voids agreements on canceled bookings, reminds customers about unsigned
// ones, and asks SignuDoc about open ones not heard of for an hour, so a missed webhook
// resolves on its own. At most `limit` of each per pass, and nothing new after `signal`.
export async function sweepAgreements(signal, limit = 20) {
  if (!signing()) return;
  // Only the orders with something to follow up on: all orders of all stores are too many.
  const { rows } = await pool.query(
      `select s.id as space,s.prefs,s.emails,r.id,coalesce(r.f_status,r.record->>'status') as status,coalesce(r.f_start,r.record->>'start') as start,r.record->'agreement' as agreement
       from orders r join spaces s on s.id=r.space
       where not s.suspended and (r.record->'agreement'->>'status' in ('sent','viewed','expired') or r.record->'agreement'->>'payment'='pending')
       order by s.id,r.id`,
    ),
    each = async (what, list, fn) => {
      let n = 0;
      for (const v of list) {
        const key = [what, v.space, v.id].join("/");
        if (resting.get(key) > Date.now()) continue;
        if (signal?.aborted || n++ >= limit) return;
        try {
          await fn(v);
          resting.delete(key);
        } catch (e) {
          resting.set(key, Date.now() + 600000);
          console.error(what + " failed", v.space, v.id, e.code || e.message);
        }
      }
    };
  await each(
    "Quote payment link",
    rows.filter((o) => o.agreement.payment === "pending"),
    (o) => quotePayment(o.space, o.id),
  );
  await each(
    "Agreement reminder",
    rows.filter((o) => followUp(o, o)),
    (o) => nudge(o.space, o.id),
  );
  await each(
    "Agreement check",
    rows.filter(
      (o) =>
        open(o.agreement) &&
        (ended(o) || Date.now() - (o.agreement.checkedAt || 0) > 3600000),
    ),
    async (o) => {
      const a = o.agreement;
      if (ended(o)) await finish(a, "The booking was canceled");
      const env = await envelope(a.envelope);
      await commit(
        o.space,
        o.id,
        a,
        async (c, w, y) => {
          await apply(c, w, y, env);
          if (ended(y) && open(y.agreement)) y.agreement.status = "voided";
          y.agreement.checkedAt = Date.now(); // saved, so the next check waits an hour
        },
        "Agreement checked",
        "Relay",
      );
    },
  );
}
