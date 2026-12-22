import { valid, scope, checkUsage, brand } from "../../server/commercial.mjs";
import {
  guard,
  hash,
  token,
  tx,
  one,
  session,
  need,
  audit,
  failure,
  mail,
  local,
} from "../../server/db.mjs";
import { sweep, notice } from "../../server/jobs.mjs";

import { verify, site, delivery } from "./delivery";
import {
  assignRules,
  sharedRules,
  cleanPlan,
  assignTemplate,
  library,
} from "../pricing";
import { inStock } from "../lib";
import { book } from "./book";
import { signing } from "../../server/sign.mjs";
import { accounts, actions } from "./accounts";
import { restriction } from "../lib";
import { duration, billDays } from "../lib";
import { terms } from "../lib";
import { init, operate, priceOrder, trigger } from "../ops";

import fs from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { date, days, active, left, total } from "../lib";
export const dynamic = "force-dynamic";
const check = (v, msg) => {
  need(v, msg, 400);
};
const str = (v, max = 150) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const number = (v, min = 0, max = 10000000) => {
  let n = Number(v);
  check(
    Number.isSafeInteger(n) && n >= min && n <= max,
    "Check quantity and amount.",
  );
  return n;
};
const next = (a) => Math.max(0, ...a.map((x) => x.id)) + 1;
function mutate(d, b, publicOrder, user) {
  const { products, people, orders } = d;
  let o = orders.find((x) => x.id === b.id);
  if (!publicOrder && b.op === "import") {
    check(
      ["product", "customer"].includes(b.kind) &&
        Array.isArray(b.rows) &&
        b.rows.length > 0 &&
        b.rows.length <= 500,
      "Invalid import.",
    );
    for (const [index, row] of b.rows.entries()) {
      try {
        const { name, category, stock, rate, barcode, email, phone, tags } =
          row;
        mutate(
          d,
          {
            op: b.kind,
            name,
            category,
            stock,
            rate,
            barcode,
            email,
            phone,
            tags,
          },
          false,
        );
      } catch (err) {
        check(false, "Row " + (index + 2) + " · " + err.message);
      }
    }
    return;
  }
  if (!publicOrder && operate(d, b)) return;
  const person = () => {
    let name = str(b.name),
      email = str(b.email).toLowerCase();
    check(
      name &&
        (!email || /^\S+@\S+\.\S+$/.test(email)) &&
        (!publicOrder || email),
      "Enter a name and a valid email.",
    );
    return {
      name,
      email,
      phone: str(b.phone, 40),
      tags: publicOrder ? "" : str(b.tags),
      address: str(b.address, 400),
      ...(!publicOrder
        ? {
            ...book(b),
            customerType:
              b.customerType === "Company" ? "Company" : "Individual",
            customerTax:
              b.customerTax == null || b.customerTax === ""
                ? null
                : number(Math.round(Number(b.customerTax) * 100), 0, 10000) /
                  100,
            depositPolicy: [
              "Fixed amount",
              "Percentage",
              "No deposit",
              "Product deposits",
            ].includes(b.depositPolicy)
              ? b.depositPolicy
              : "Default",
            customerAmount: number(
              Math.round(Number(b.customerAmount ?? 0) * 100),
              0,
              b.depositPolicy === "Fixed amount" ? 10000000 : 10000,
            ),
          }
        : {}),
      discount: publicOrder ? 0 : number(b.discount || 0, 0, 10000),
    };
  };
  if (b.op === "settings") {
    check(str(b.name), "Enter a shop name.");
    const week = Array.from({ length: 7 }, (_, i) => i).filter(
      (i) => b["day" + i],
    );
    check(week.length, "Choose at least one operating day.");
    check(
      !b.away ||
        (b.closed &&
          b.reopen &&
          b.closed < b.reopen &&
          date(0, b.closed) === b.closed &&
          date(0, b.reopen) === b.reopen),
      "Set valid closure dates.",
    );
    if (b.templates) {
      d.templates = library(JSON.parse(b.templates));
    }
    if (b.rulesets) d.rulesets = sharedRules(JSON.parse(b.rulesets));
    for (const p of products) {
      assignTemplate(p, d.templates || []);
      assignRules(p, d.rulesets || []);
    }
    d.settings = {
      currency: d.settings.currency,
      opens: d.settings.opens,
      closes: d.settings.closes,
      accounts: ["Optional", "Checkout", "Browse"].includes(b.accounts)
        ? b.accounts
        : "Off",
      registration: !!b.registration,
      verify: !!b.verify,
      captcha: !!b.captcha,
      week,
      away: !!b.away,
      closed: str(b.closed),
      reopen: str(b.reopen),
      manual: !!b.manual,
      policy: str(b.policy),
      amount: number(b.amount, 0, b.policy === "Percentage" ? 10000 : 10000000),
      sort: str(b.sort),
      headline: str(b.headline),
      message: str(b.message, 1000),
      brand: /^#[0-9a-f]{6}$/i.test(b.brand) ? b.brand : "#285ae1",
      crossSell: !!b.crossSell,
      hideQty: !!b.hideQty,
      direct: !!b.direct,
      noCodes: !!b.noCodes,
      requirePhone: !!b.requirePhone,
      question: str(b.question),
      required: !!b.required,
      pickup: str(b.pickup),
      delivery: !!b.delivery,
      deliveryFee: number(b.deliveryFee),
      name: str(b.name),
      email: str(b.email),
      open: !!b.open,
      terms: str(b.terms, 2000),
      minimum: number(b.minimum || 1, 1, 365),
      lead: number(b.lead || 0, 0, 365),
      tax: number(b.tax, 0, 10000) / 100,
    };
    return;
  }
  if (["product", "customer"].includes(b.op)) {
    let stock = b.op === "product",
      a = stock ? products : people,
      r = a.find((x) => x.id === b.id);
    check(!b.id || r, "Record unavailable.");
    if (b.remove) {
      check(
        r &&
          !orders.some((x) =>
            stock ? x.lines.some((l) => l.id === r.id) : x.c === r.id,
          ),
        "This record is linked to orders. Keep it for order history.",
      );
      if (stock)
        check(
          ![
            ...d.kits,
            ...d.groups,
            ...d.coupons.filter((c) => c.scope === "Specific products"),
          ].some((k) => k.ids.includes(r.id)) &&
            !d.blocks.some((v) => v.lines[0].id === r.id) &&
            !d.holds?.some((h) => h.lines.some((l) => l.id === r.id)),
          "Remove linked bundles, collections, coupons or downtime first.",
        );
      if (stock)
        for (const p of products)
          p.related = p.related?.filter((id) => id !== r.id);
      a.splice(a.indexOf(r), 1);
      return;
    }
    let item = stock
      ? {
          name: str(b.name),
          category: str(b.category) || "Equipment",
          service: !!b.service,
          stock: b.service ? 0 : number(b.stock, 0, 9999),
          lots: b.service
            ? []
            : (b.lots || []).map((l) => {
                const stamp = (v) =>
                  !v ||
                  (/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(v) &&
                    date(0, v.slice(0, 10)) === v.slice(0, 10));
                check(
                  stamp(l.start) &&
                    (!l.temporary ||
                      (l.start && l.end && stamp(l.end) && l.end > l.start)),
                  "Check stock availability dates.",
                );
                return {
                  qty: number(l.qty, 1, 9999),
                  start: l.start || "",
                  temporary: !!l.temporary,
                  end: l.temporary ? l.end : "",
                  cost: l.cost == null ? null : number(l.cost),
                  purchase: str(l.purchase, 10),
                  created: l.created || new Date().toISOString(),
                };
              }),
          basis: ["Tiered", "Hourly", "Weekly", "Fixed", "Free"].includes(
            b.basis,
          )
            ? b.basis
            : "Daily",
          exempt: !!b.exempt,
          noDiscount: !!b.noDiscount,
          related: products
            .filter((p) => p !== r && b.related?.includes(p.id))
            .map((p) => p.id),
          relatedKits: d.kits
            .filter((k) => b.relatedKits?.includes(k.id))
            .map((k) => k.id),
          sku: str(b.sku),
          weight: number(b.weight || 0),
          description: str(b.description, 1500),
          internal: str(b.internal, 1500),
          template: str(b.template) || null,
          ruleset: str(b.ruleset) || null,
          plan: b.template ? null : cleanPlan(b.plan || {}, b.basis),
          rate:
            !b.template && b.basis === "Tiered"
              ? number(b.plan?.tiers?.[0]?.amount)
              : b.basis === "Free"
                ? 0
                : number(b.rate),
          visible: !!b.visible,
          deposit: number(b.deposit || 0),
          barcode: str(b.barcode),
          art: str(b.art),
          photo: str(b.photo, 500000),
        }
      : person();
    check(item.name, "A name is required.");
    if (stock) {
      assignTemplate(item, d.templates || []);
      assignRules(item, d.rulesets || []);
      if (r?.family) {
        const option = str(b.option);
        check(
          option &&
            !products.some(
              (v) =>
                v !== r &&
                v.family === r.family &&
                v.option.toLowerCase() === option.toLowerCase(),
            ),
          "Use a unique variation label.",
        );
        item.option = option;
        if (r.option !== option && item.name === r.name)
          item.name = r.familyName + " · " + option;
      }
    }
    if (stock) {
      check(
        !r || !!r.service === item.service,
        "Tracking cannot change after creation.",
      );
      check(
        !item.sku || !products.some((p) => p !== r && p.sku === item.sku),
        "SKU already assigned.",
      );
      check(
        !item.photo ||
          /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(
            item.photo,
          ),
        "Use a PNG, WebP or JPEG photo.",
      );
      check(
        !item.barcode ||
          !products.some((p) => p !== r && p.barcode === item.barcode),
        "Barcode already assigned.",
      );
      if (r)
        check(
          left(d, { ...item, id: r.id }, "0001-01-01", "9999-12-31") >= 0,
          "Stock is already allocated to reservations.",
        );
    }
    if (stock && b.variants?.length) {
      check(
        !item.service && Array.isArray(b.variants) && b.variants.length <= 60,
        "Check the variation count.",
      );
      const family = r?.family || randomBytes(12).toString("hex"),
        familyName = r?.familyName || item.name;
      const labels = new Set(
        products
          .filter((v) => v.family === family)
          .map((v) => (v === r ? item.option : v.option).toLowerCase()),
      );
      if (r && !r.family) {
        const option = str(b.currentOption);
        check(option, "Name the current option first.");
        Object.assign(item, {
          family,
          familyName,
          option,
          name: familyName + " · " + option,
        });
        labels.add(option.toLowerCase());
      }
      if (r) Object.assign(r, item);
      for (const v of b.variants) {
        const option = str(v.label);
        check(
          option && !labels.has(option.toLowerCase()),
          "Variation labels must be unique.",
        );
        labels.add(option.toLowerCase());
        const name = familyName + " · " + option;
        check(name.length <= 150, "Shorten the variation name.");
        mutate(
          d,
          {
            ...item,
            op: "product",
            name,
            stock: v.stock,
            lots: [],
            sku: v.sku,
            barcode: v.barcode,
            rate:
              v.price !== "" && v.price != null
                ? Math.round(+v.price * 100)
                : item.rate,
          },
          false,
        );
        Object.assign(products.at(-1), { family, familyName, option });
      }
      return;
    }
    if (r) Object.assign(r, item);
    else a.push({ ...item, id: next(a) });
    return;
  }
  if (b.op === "order" || publicOrder) {
    if (publicOrder) {
      check(d.settings.open, "Bookings are paused.");
      o = null;
    } else
      check(
        !b.id || (o && ["Reserved", "Requested", "Draft"].includes(o.status)),
        "Only upcoming orders can be edited.",
      );
    let { start, end } = b;
    check(
      [start, end].every(
        (v) =>
          typeof v === "string" &&
          /^\d{4}-\d\d-\d\d$/.test(v) &&
          date(0, v) === v,
      ) &&
        duration(b) > 0 &&
        billDays(b) <= 365 &&
        (!publicOrder || start >= date()),
      "Choose a positive rental period up to 365 days.",
    );
    check(
      Array.isArray(b.lines) &&
        b.lines.length &&
        new Set(b.lines.map((l) => l.id)).size === b.lines.length,
      "Choose at least one item and combine repeated quantities.",
    );
    const problem = restriction(d.settings, start, end, b);
    check(!(publicOrder || d.settings.manual) || !problem, problem);
    if (publicOrder) {
      check(
        !d.settings.requirePhone || str(b.phone),
        "Enter your phone number.",
      );
      check(
        !b.delivery || (d.settings.delivery && str(b.address)),
        "Enter a delivery address.",
      );
      check(
        !d.settings.question || !d.settings.required || str(b.answer),
        "Answer the checkout question.",
      );
      check(!d.settings.noCodes || !str(b.code), "Store coupons are disabled.");
      check(
        billDays(b) >= (d.settings.minimum || 1) &&
          start >= date(d.settings.lead || 0),
        "Check the minimum rental period and advance booking window.",
      );
      check(!d.settings.terms || b.accepted, "Accept the rental terms.");
    }
    let status = publicOrder ? "Requested" : b.draft ? "Draft" : "Reserved";
    let lines = b.lines.map((l) => {
      let p = products.find((p) => p.id === l.id);
      check(p && (!publicOrder || p.visible), "Item unavailable.");
      if (publicOrder)
        check(
          JSON.stringify(terms(p)) === JSON.stringify(terms(l)),
          "Rates changed. Refresh to review before booking.",
        );
      let qty = number(l.qty, 1, 9999);
      if (status !== "Draft")
        check(
          qty <= left(d, p, start, end, o?.id, b),
          p.name + " is unavailable. Change dates or quantity.",
        );
      return { id: p.id, qty, ...terms(p), name: p.name };
    });
    let c = publicOrder ? user?.id : b.c;
    if ((publicOrder && !user) || c === -1) {
      let contact = { ...person(), discount: 0, tags: "" };
      c = next(people);
      people.push({ ...contact, id: c });
    }
    check(
      people.some((p) => p.id === c),
      "Select a customer.",
    );
    let r = {
      id: o?.id || next(orders),
      c,
      start,
      end,
      timed: !!b.timed,
      fromTime: b.timed ? b.fromTime : "",
      toTime: b.timed ? b.toTime : "",
      lines,
      status,
      note: str(b.note, 1500),
      code: str(b.code).toUpperCase(),
      fixedMode: !publicOrder && !!b.fixedMode,
      fixed: publicOrder ? 0 : number(b.fixed || 0),
      fields: publicOrder
        ? []
        : (b.fields || []).map((f) => {
            const label = str(f.label);
            check(label, "Name each custom field.");
            check(
              [
                "Short text",
                "Long text",
                "Date",
                "Address",
                "Phone number",
              ].includes(f.type),
              "Invalid field type.",
            );
            return {
              label,
              type: f.type,
              value: str(f.value, 1500),
              show: ["Invoice", "Contract", "Quote", "Packing slip"].filter(
                (k) => f.show?.includes(k),
              ),
            };
          }),
      pct: publicOrder ? 0 : number(b.pct || 0, 0, 10000),
      tags: publicOrder ? "" : str(b.tags),
      fee: publicOrder
        ? b.delivery
          ? d.settings.deliveryFee
          : 0
        : number(b.fee || 0),
      extras: publicOrder
        ? []
        : (b.extras || []).map((l) => {
            const name = str(l.name);
            check(name, "Name every section and charge.");
            return {
              name,
              section: !!l.section,
              qty: l.section ? 0 : number(l.qty, 1, 9999),
              amount: l.section ? 0 : number(l.amount),
            };
          }),
      feeName: publicOrder ? (b.delivery ? "Delivery" : "") : str(b.feeName),
      delivery: !!b.delivery,
      address: str(b.address, 400),
      answer: str(b.answer, 500),
      question: d.settings.question,
      payments: o?.payments || [],
      kept: o?.kept || 0,
      held: !!o?.held,
      paid: o?.paid || 0,
      tax: d.settings.tax,
      created: o?.created || date(),
    };
    check(!r.fee || r.feeName, "Give the custom line a name.");
    priceOrder(d, r, b.email, publicOrder);
    check(
      !o?.held || o.deposit === r.deposit,
      "Release the current deposit first.",
    );
    check(
      total(r) >= r.paid,
      "Refund the difference before changing this order.",
    );
    const changed = o?.status !== r.status;
    // What a rental agreement shows: if it changes, a sent agreement is out of date.
    const shown = (x) =>
      JSON.stringify([
        x.start,
        x.end,
        x.fromTime,
        x.toTime,
        x.deposit,
        total(x),
        x.lines.map((l) => [l.id, l.qty]),
      ]);
    if (o?.agreement && shown(o) !== shown(r)) o.agreement.outdated = true;
    if (o) Object.assign(o, r);
    else orders.unshift(r);
    if (changed) trigger(d, r, r.status);
    return r.id;
  }
  check(o, "Order unavailable.");
  if (b.op === "payment") {
    let amount = number(b.amount, 1) * (b.refund ? -1 : 1);
    check(
      o.paid + amount >= 0 &&
        o.paid + amount <= total(o) &&
        o.status !== "Canceled",
      "Check outstanding balance.",
    );
    o.paid += amount;
    trigger(d, o, "Payment");
    (o.payments ??= []).push({ amount, date: date(), method: str(b.method) });
    return;
  }
  check(
    b.op === "status" &&
      (
        {
          Draft: ["Reserved", "Canceled"],
          Requested: ["Reserved", "Canceled"],
          Reserved: ["Out", "Canceled"],
          Out: ["Returned"],
          Returned: ["Archived"],
          Archived: ["Returned"],
        }[o.status] || []
      ).includes(b.status),
    "This transition is unavailable.",
  );
  if (["Canceled", "Archived"].includes(b.status))
    check(!o.held, "Release the security deposit first.");
  if (o.status === "Draft" && b.status === "Reserved") {
    if (d.settings.manual)
      check(
        !restriction(d.settings, o.start, o.end, o),
        restriction(d.settings, o.start, o.end, o),
      );
    priceOrder(d, o);
    check(total(o) >= o.paid, "Check paid amount.");
  }
  if (b.status === "Canceled")
    check(!o.paid, "Record a refund before cancellation.");
  if (b.status === "Reserved")
    for (let l of o.lines)
      check(
        left(
          d,
          products.find((p) => p.id === l.id),
          o.start,
          o.end,
          o.id,
          o,
        ) >= l.qty,
        "Insufficient availability.",
      );
  if (b.status === "Out") {
    check(
      o.start <= date() && o.end >= date(),
      "Pickup must be within the rental dates.",
    );
    for (let l of o.lines.filter((l) => !l.service))
      check(
        orders
          .filter((x) => x.status === "Out")
          .flatMap((x) => x.lines)
          .filter((x) => x.id === l.id)
          .reduce((s, x) => s + x.qty, l.qty) <=
          inStock(products.find((p) => p.id === l.id)),
        "Return outstanding equipment first.",
      );
  }
  if (["Out", "Returned"].includes(b.status)) {
    o.handoffs ??= [];
    o.handoffs.push({ at: new Date().toISOString(), status: b.status });
  }
  o.status = b.status;
  trigger(d, o, b.status);
}

async function handle(req) {
  try {
    const post = req.method === "POST",
      b = post ? await req.json() : {},
      shop = post
        ? ["cartHold", "dropHold", "request", "estimate", ...actions].includes(
            b.op,
          )
        : req.nextUrl.searchParams.has("shop");
    const bucket = await guard(req, b);
    if (b.op === "logout")
      return Response.json(
        { error: "Sign out from workspace settings" },
        { status: 400 },
      );
    const response = await tx(async (c) => {
      const staffUser = shop ? null : await session(c, req);
      need(shop || staffUser, "Staff access required", 401);
      if (post && !shop) {
        need(
          staffUser.space === b.workspace,
          "Workspace changed. Refresh first.",
          409,
        );
        need(
          staffUser.kind === "Owner" ||
            (staffUser.kind === "Manager" &&
              !["settings", "access", "invite", "cancelInvite"].includes(
                b.op,
              )) ||
            (staffUser.kind === "Clerk" &&
              ["order", "customer", "status", "payment"].includes(b.op)),
          "Your role cannot make this change.",
        );
      }
      const idForStore = shop
        ? (
            await one(
              c,
              "select id from spaces where slug=$1",
              req.nextUrl.searchParams.get("store"),
            )
          )?.id
        : staffUser.space;
      need(idForStore, "Store unavailable", 404);
      const preview =
        shop &&
        req.nextUrl.searchParams.has("preview") &&
        (await session(c, req))?.space === idForStore;
      await scope(c, idForStore);
      const w = await one(
        c,
        "select * from spaces where id=$1 for update",
        idForStore,
      );
      need(w && !w.suspended, "Workspace suspended", 403);
      if (shop && !preview)
        need(w.config.published !== false && valid(w), "Store offline", 404);
      if (post && !shop) {
        need(
          valid(w),
          "Subscription expired. Open Business to restore access.",
          402,
        );
        if (b.op === "rules")
          need(w.plan !== "Starter", "Automations require Growth.", 402);
      }
      if (preview) need(!post, "Preview is read only.", 403);
      const siteDesign = brand(
        preview ? { ...w, config: { live: w.config.draft } } : w,
      );
      await sweep(c, w);
      let card, sign;
      async function save(d, portal) {
        if (!post) return;
        for (const doc of d.documents.filter(
          (v) =>
            v.final &&
            !w.data.documents?.some((old) => old.id === v.id && old.final),
        )) {
          if (doc?.kind === "Invoice" && doc.final) {
            const email = d.people.find((p) => p.id === doc.order.c)?.email;
            await mail(
              c,
              w.id,
              email,
              "Invoice #" + doc.id + " · " + d.settings.name,
              [
                doc.name,
                ...doc.order.lines.map((l) => l.qty + " × " + l.name),
                "Total " +
                  (d.settings.currency || "USD") +
                  " " +
                  (total(doc.order) / 100).toFixed(2),
                "Paid " +
                  (d.settings.currency || "USD") +
                  " " +
                  (doc.order.paid / 100).toFixed(2),
                d.settings.email,
              ].join("\n"),
            );
          }
        }
        const m = portal.queued();
        if (m && delivery()) await mail(c, w.id, m.email, m.subject, m.body);
        const order = d.orders.find(
          (o) => o.id === (b.op === "request" ? d.orders[0]?.id : b.id),
        );
        if (order && ["request", "order", "status", "payment"].includes(b.op)) {
          if (b.op === "request")
            order.until = Date.now() + (w.prefs.hours || 24) * 3600000;
          if (order.status !== "Requested") delete order.until;
          if (b.op === "request" && w.prefs.ready && total(order) >= 50) {
            const key = token();
            order.cardKey = hash(key);
            card = { key, slug: w.slug, id: order.id, amount: total(order) };
          }
          // The guest signs the rental agreement in the store with this one-time key.
          if (b.op === "request" && w.prefs.agreements && signing()) {
            const key = token();
            order.signKey = hash(key);
            sign = { key, slug: w.slug, id: order.id };
          }
          await notice(
            c,
            { ...w, data: d },
            order,
            b.op === "payment"
              ? b.refund
                ? "Refund recorded"
                : "Payment received"
              : order.status,
          );
        }
        const resetTest =
          !shop &&
          [
            "settings",
            "product",
            "import",
            "ruleset",
            "template",
            "stock",
            "downtime",
          ].includes(b.op);
        await c.query(
          "update spaces set data=$1,config=case when $3 then config-'test' else config end where id=$2",
          [d, w.id, resetTest],
        );
        await audit(
          c,
          w.id,
          staffUser?.email || "Store",
          b.op + (b.id ? " #" + b.id : ""),
        );
      }
      const reply = (data, status = 200, cookie) =>
        Response.json(data, {
          status,
          headers: {
            "Cache-Control": "no-store",
            ...(cookie
              ? { "Set-Cookie": cookie + (local() ? "" : "; Secure") }
              : {}),
          },
        });
      if (b.id && ["payment", "status", "order", "deposit"].includes(b.op)) {
        const o = w.data.orders.find((o) => o.id === b.id);
        need(
          !o?.checkout &&
            (!o?.authorization ||
              (b.status !== "Canceled" &&
                b.op !== "deposit" &&
                b.op !== "order")),
          "Resolve the card transaction first.",
          409,
        );
        if (b.refund)
          need(
            b.amount <= o.paid - (o.cardPaid || 0),
            "Refund card payments through Stripe.",
            409,
          );
      }
      b.checkedCaptcha = false;
      if (b.op === "register" && structuredClone(w.data).settings.captcha)
        b.checkedCaptcha = await verify(
          b.captchaToken,
          new URL(req.headers.get("origin")).hostname,
        );

      let d = structuredClone(w.data);
      if (w.plan === "Starter")
        Object.defineProperty(d, "automationsDisabled", { value: true });
      init(d);
      const portal = await accounts(c, d, req, w.slug);
      if (shop && actions.includes(b.op)) {
        const result = await portal.publicAction(b);
        if (b.op === "signin") await c.query("RESET ROLE");
        if (b.op === "signin") {
          await c.query("delete from limits where bucket=$1", [bucket]);
          await scope(c, w.id);
        }
        if (!["signin", "signout"].includes(b.op)) {
          d.rev++;
        }

        await save(d, portal);
        return reply({ message: result.message }, 200, result.cookie);
      }
      const blocked = shop && d.settings.accounts === "Browse" && !portal.user;
      if (shop && post) {
        check(
          !blocked &&
            !(
              b.op === "request" &&
              d.settings.accounts === "Checkout" &&
              !portal.user
            ),
          "Sign in to continue.",
        );
        if (portal.user) {
          b.email = portal.user.email;
          b.name = portal.user.name;
        }
      }
      if (
        shop &&
        post &&
        portal.user &&
        ["cartHold", "dropHold", "request"].includes(b.op)
      ) {
        d.holds = (d.holds || []).filter((h) => h.c !== portal.user.id);
      }
      if (["cartHold", "dropHold"].includes(b.op)) {
        need(portal.user, "Sign in to hold items.");
        if (b.op === "cartHold") {
          const { start, end, timed, fromTime, toTime } = b;
          need(
            d.settings.open &&
              /^\d{4}-\d\d-\d\d$/.test(start) &&
              /^\d{4}-\d\d-\d\d$/.test(end) &&
              start >= date() &&
              duration(b) > 0 &&
              billDays(b) <= 365 &&
              !restriction(d.settings, start, end, b),
            "Check dates and operating days.",
            400,
          );
          need(
            Array.isArray(b.lines) &&
              b.lines.length &&
              new Set(b.lines.map((l) => l.id)).size === b.lines.length,
            "Select equipment.",
            400,
          );
          const lines = b.lines.map((l) => {
            const p = d.products.find((p) => p.id === l.id && p.visible),
              qty = number(l.qty, 1, 9999);
            need(
              p && left(d, p, start, end, null, b) >= qty,
              "Item unavailable.",
              409,
            );
            return { id: l.id, qty };
          });
          d.holds.push({
            status: "Reserved",
            c: portal.user.id,
            start,
            end,
            timed: !!timed,
            fromTime: timed ? fromTime : "",
            toTime: timed ? toTime : "",
            lines,
            until: Date.now() + 600000,
          });
        }
        d.rev++;

        await save(d, portal);
        return reply({});
      }
      let id;
      if (b.op === "estimate") {
        check(!d.settings.noCodes, "Store coupons are disabled.");
        const r = {
          ...b,
          extras: [],
          c: portal.user?.id || null,
          id: null,
          fee: b.delivery && d.settings.delivery ? d.settings.deliveryFee : 0,
          code: str(b.code).toUpperCase(),
          lines: b.lines.map((l) => {
            const p = d.products.find((p) => p.visible && p.id === l.id);
            check(p, "Item missing.");
            return { id: p.id, ...terms(p), qty: number(l.qty, 1, 9999) };
          }),
        };
        check(duration(r) > 0, "Choose valid dates.");
        priceOrder(d, r, b.email, true);

        return reply({ discount: r.discount });
      }
      if (post) {
        if (!shop && b.rev !== d.rev) {
          return reply(
            { error: "Orders or settings changed. Refresh before saving." },
            409,
          );
        }
        if (b.op === "trialOrder" && !shop) {
          need(staffUser.kind === "Owner");
          const p = d.products.find((p) => p.visible);
          need(p, "Add a visible product.", 400);
          d.settings.open = true;
          const testId = mutate(
            d,
            {
              op: "request",
              name: "Test rental",
              email: "test@example.com",
              phone: "5550100",
              start: b.start,
              end: b.end,
              lines: [{ ...p, qty: 1 }],
              accepted: true,
              answer: "Test",
            },
            true,
            null,
          );
          const order = d.orders.find((o) => o.id === testId);
          const test = {
            item: p.name,
            at: new Date(),
            rate: total(order),
            start: b.start,
            end: b.end,
          };
          await c.query(
            "update spaces set config=jsonb_set(config,'{test}',$1::jsonb) where id=$2",
            [test, w.id],
          );
          await audit(c, w.id, staffUser.email, "Tested checkout");
          return reply({ test });
        }
        if (b.op === "erase" && !shop) {
          need(staffUser.kind === "Owner");
          const p = d.people.find((v) => v.id === b.id);
          need(
            p &&
              !d.holds?.some((h) => h.c === b.id) &&
              !d.orders.some(
                (o) =>
                  o.c === b.id &&
                  (active(o) ||
                    o.checkout ||
                    o.held ||
                    (o.paid > 0 && o.status !== "Returned")),
              ),
            "Resolve open bookings and balances first.",
            409,
          );
          const emails = (
            await c.query(
              "select email from clients join membership on login=cid where customer=$1",
              [b.id],
            )
          ).rows.map((m) => m.email);
          if (p.email) emails.push(p.email);
          for (const table of ["messages", "visitors", "clients"])
            await c.query(
              "delete from " +
                table +
                " where cid in(select login from membership where customer=$1)",
              [b.id],
            );
          await c.query("delete from messages where cid=$1", [b.id]);
          await c.query("delete from membership where customer=$1", [b.id]);
          await c.query(
            "delete from maildetail where code not in(select code from messages)",
          );
          await c.query(
            "delete from jobs where space=$1 and recipient=any($2::text[]) and subject not like 'Relay · %'",
            [w.id, emails],
          );
          d.people = d.people.map((v) =>
            v.id === b.id
              ? {
                  id: b.id,
                  name: "Removed customer " + b.id,
                  email: "",
                  phone: "",
                  discount: 0,
                }
              : v,
          );
          for (const o of d.orders.filter((o) => o.c === b.id))
            Object.assign(o, {
              address: "",
              answer: "",
              fields: [],
              note: "",
              tags: "",
              cardKey: null,
            });
          d.documents = d.documents.filter(
            (v) => v.order.c !== b.id || v.final,
          );
        } else if (shop || !(await portal.admin(b)))
          id = mutate(d, b, shop, portal.user);
        if (d.products.length > w.data.products.length)
          checkUsage(w, d.products.length);
        d.rev++;
      }
      const profile = shop ? portal.profile() : null;
      const staff = shop
        ? null
        : {
            ...(staffUser.kind === "Owner"
              ? await portal.staff()
              : { clients: [], outbox: [] }),
            workspace: {
              ...staffUser,
              slug: w.slug,
              connected: !!w.prefs.ready,
              signing: signing(),
              agreements: !!w.prefs.agreements,
              privateStore: w.config.published === false,
              plan: w.plan,
            },
          };

      await save(d, portal);
      if (blocked)
        return reply({
          settings: {
            ...d.settings,
            siteDesign,
            siteKey: d.settings.captcha ? site() : "",
          },
          products: [],
          orders: [],
          blocks: [],
          kits: [],
          profile: null,
        });
      return reply(
        shop
          ? {
              settings: {
                ...d.settings,
                siteDesign,
                siteKey: d.settings.captcha ? site() : "",
              },
              profile,
              kits: d.settings.crossSell
                ? d.kits
                    .filter((k) =>
                      k.ids.every((id) =>
                        d.products.some((p) => p.visible && p.id === id),
                      ),
                    )
                    .map(({ id, name, ids }) => ({ id, name, ids }))
                : [],
              products: d.products
                .filter((p) => p.visible)
                .map(
                  ({
                    barcode,
                    internal,
                    related,
                    relatedKits,
                    lots,
                    ...p
                  }) => ({
                    lots: lots?.map(({ qty, start, end }) => ({
                      qty,
                      start,
                      end,
                    })),
                    ...p,
                    related: d.settings.crossSell
                      ? related?.filter((id) =>
                          d.products.some((q) => q.visible && q.id === id),
                        )
                      : [],
                    relatedKits: d.settings.crossSell ? relatedKits : [],
                  }),
                ),
              blocks: d.blocks.map(({ start, end, lines }) => ({
                start,
                end,
                lines,
              })),
              hold: portal.user
                ? (d.holds || []).find((h) => h.c === portal.user.id)
                : null,
              orders: [
                ...d.orders,
                ...(d.holds || []).filter((h) => h.c !== portal.user?.id),
              ]
                .filter(active)
                .map((o) => ({
                  start: o.start,
                  end: o.end,
                  timed: o.timed,
                  fromTime: o.fromTime,
                  toTime: o.toTime,
                  status: "Reserved",
                  lines: o.lines
                    .filter((l) =>
                      d.products.some((p) => p.visible && p.id === l.id),
                    )
                    .map(({ id, qty }) => ({ id, qty })),
                })),
              receipt: id,
              card,
              sign,
            }
          : { ...d, ...staff },
      );
    });
    return response;
  } catch (e) {
    return failure(e);
  }
}
export { handle as GET, handle as POST };
