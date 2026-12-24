// A store's own contracts, written in the editor (app/ContractEditor.jsx). They are kept
// in spaces.contracts, apart from the workspace data every page loads and away from the
// public store: [{ id, name, uses, body, rev }]. `uses` lists the documents that print
// them (rental agreements, quotes); agreement-pdf.mjs does the printing.
//
// The owner writes them. Managers, who can send agreements, can preview and print.
import { randomUUID } from "node:crypto";
import { valid } from "./commercial.mjs";
import {
  need,
  needStaff,
  one,
  tx,
  session,
  guard,
  failure,
  audit,
} from "./db.mjs";
import {
  CONTRACT_LIMITS,
  blanks,
  cleanContract,
  contractUses,
  contractsFor,
  usesFor,
} from "../app/contract.js";
import { words } from "../app/words.js";
import { agreementPdf, fileName } from "./agreement-pdf.mjs";
import { quoteDays } from "./agreements.mjs";
import { clock } from "./letters.mjs";

const load = (c, id, lock = "") =>
  one(c, "select * from spaces where id=$1" + lock, id);
async function staff(c, req) {
  const s = await session(c, req);
  needStaff(s);
  need(
    ["Owner", "Manager"].includes(s.kind),
    "Only the owner or a manager can open contracts.",
  );
  return s;
}
// A made-up booking, to preview a contract before the store has one.
const sample = (w, items = 1, our = words(w.data.settings)) => ({
  w: {
    data: {
      settings: w.data.settings,
      people: [
        {
          id: 1,
          name: `Sample ${our.Person}`,
          email: "sample@example.com",
          phone: "555 0100",
          address: "1 Example Street",
        },
      ],
    },
  },
  o: {
    id: 1000,
    c: 1,
    created: "2030-01-02",
    start: "2030-01-10",
    end: "2030-01-12",
    lines: Array.from({ length: items }, (_, i) => ({
      id: i + 1,
      name: `Sample ${our.thing}`,
      qty: 2,
      rate: 4500,
      basis: "Daily",
    })),
    tax: w.data.settings.tax || 0,
    deposit: 10000,
    paid: 0,
  },
});
const print = (w, o, kind, contracts, from) =>
  agreementPdf(
    w,
    o,
    kind === "quote" ? { days: quoteDays, from } : undefined,
    contracts,
  );
// What the owner should know before relying on a contract.
const notes = (body, { missing = [], unprintable = [] }) => [
  ...(blanks(body).length
    ? ["Still to fill in: " + blanks(body).join(", ")]
    : []),
  ...missing.map(
    (v) => v + " is empty on this booking, so it prints as a line",
  ),
  ...(unprintable.length
    ? ["These characters print as “?”: " + unprintable.slice(0, 20).join(" ")]
    : []),
];

export async function contracts(req) {
  try {
    const raw = await req.text();
    need(raw.length < 3e6, "This contract is too long.", 413);
    let b;
    try {
      b = JSON.parse(raw);
    } catch {
      need(false, "This contract could not be read.", 400);
    }
    need(b && typeof b === "object", "This contract could not be read.", 400);
    await guard(req, b);
    const { s, w } = await tx(async (c) => {
      const s = await staff(c, req);
      need(s.space === b.space, "Workspace changed. Refresh first.", 409);
      const w = await load(c, s.space);
      need(
        valid(w),
        "Subscription expired. Open Business to restore access.",
        402,
      );
      return { s, w };
    });
    if (b.op === "preview") {
      const body = cleanContract(b.body);
      const real = w.data.orders.find((v) => v.id === b.order);
      need(!b.order || real, "Order unavailable.", 404);
      const { w: x, o } = real ? { w, o: real } : sample(w);
      const out = await print(x, o, b.kind, [{ body }]);
      return Response.json({
        pdf: Buffer.from(out.pdf).toString("base64"),
        notes: notes(body, out),
      });
    }
    need(s.kind === "Owner", "Only the owner can change contracts.");
    need(["save", "remove", "earlier"].includes(b.op));
    // Checked and printed once before anything is locked: a contract that cannot be
    // printed must not be saved, or customers would find out first.
    let next, warnings;
    if (b.op === "save") {
      const name = String(b.name ?? "")
        .replace(/\s+/g, " ")
        .trim();
      need(name, "Name this contract.", 400);
      need(
        name.length <= CONTRACT_LIMITS.name,
        "Keep the name under " + (CONTRACT_LIMITS.name + 1) + " characters.",
        400,
      );
      const body = cleanContract(b.body),
        { w: x, o } = sample(w);
      warnings = notes(body, {
        unprintable: (await print(x, o, "agreement", [{ body }])).unprintable,
      });
      next = {
        name,
        uses: Object.keys(contractUses).filter(
          (k) => Array.isArray(b.uses) && b.uses.includes(k),
        ),
        body,
      };
      // All the contracts a document prints have to fit in it together, with room for a
      // booking of many items.
      const kept = w.contracts.some((v) => v.id === b.id)
        ? w.contracts.map((v) => (v.id === b.id ? next : v))
        : [...w.contracts, next];
      const long = sample(w, 150);
      for (const kind of next.uses) {
        const together = contractsFor({ contracts: kept }, kind);
        await print(long.w, long.o, kind, together).catch((e) => {
          need(
            together.length < 2 || e.status !== 400,
            usesFor(words(w.data.settings))[kind] +
              " would be too long with the " +
              together.length +
              " contracts that print in them. Shorten one, or print fewer together.",
            400,
          );
          throw e;
        });
      }
    }
    const saved = await tx(async (c) => {
      const w = await load(c, s.space, " for update"),
        list = w.contracts,
        at = list.findIndex((v) => v.id === b.id);
      need(
        !b.id || (at >= 0 && list[at].rev === b.rev),
        "This contract was changed or removed somewhere else. Copy any text you want to keep, then close it and open it again.",
        409,
      );
      let entry;
      if (b.op !== "save") {
        need(at >= 0, "Contract unavailable.", 404);
        entry = list.splice(at, 1)[0];
        if (b.op === "earlier") list.splice(Math.max(0, at - 1), 0, entry);
      } else {
        need(
          at >= 0 || list.length < CONTRACT_LIMITS.contracts,
          "You can keep up to " + CONTRACT_LIMITS.contracts + " contracts.",
          409,
        );
        entry = {
          id: at >= 0 ? b.id : randomUUID(),
          rev: at >= 0 ? b.rev + 1 : 1,
          ...next,
        };
        list[at >= 0 ? at : list.length] = entry;
      }
      await c.query("update spaces set contracts=$1 where id=$2", [
        JSON.stringify(list),
        w.id,
      ]);
      await audit(
        c,
        w.id,
        s.email,
        "Contract " +
          { save: "saved", remove: "removed", earlier: "moved up" }[b.op] +
          ": " +
          entry.name,
      );
      return { entry, list };
    });
    return Response.json(
      b.op === "save"
        ? { contract: saved.entry, notes: warnings }
        : { contracts: saved.list },
    );
  } catch (e) {
    return failure(e);
  }
}

// Without an order: the store's contracts. With one: its rental agreement or quote as a
// PDF, to print and sign on paper.
export async function contractFile(req) {
  try {
    const id = req.nextUrl.searchParams.get("order");
    const w = await tx(async (c) => load(c, (await staff(c, req)).space));
    if (id === null)
      return Response.json(
        { contracts: w.contracts },
        { headers: { "Cache-Control": "no-store" } },
      );
    const o = w.data.orders.find((v) => String(v.id) === id);
    need(o, "Order unavailable.", 404);
    const kind =
      req.nextUrl.searchParams.get("kind") === "quote" ? "quote" : "agreement";
    const { pdf } = await print(w, o, kind, undefined, clock(w).today);
    return new Response(pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${fileName(w, kind, o.id)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
