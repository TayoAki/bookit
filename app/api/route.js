import { valid, scope, checkUsage, brand } from "../../server/commercial.mjs";
import {
  guard,
  hash,
  token,
  tx,
  one,
  pool,
  session,
  need,
  audit,
  failure,
  hits,
  mail,
  local,
  tries,
  visitorIp,
} from "../../server/db.mjs";
import {
  sweep,
  lapses,
  mailInvoices,
  notifyOwners,
  ownerEmails,
  waitingInvoices,
} from "../../server/jobs.mjs";
import { lend, saveStore } from "../../server/lists.mjs";
import { forAll, idOf, inTurn, look } from "../../server/shelf.mjs";
import {
  afterPaying,
  answerFacts,
  canAccept,
  clock,
  depositDue,
  facts,
  longDay,
  canSign,
  money,
  nextStep,
  owed,
  payButton,
  payLink,
  payTo,
  toHold,
  send,
  sheet,
} from "../../server/letters.mjs";
import { onRequested, onReserved } from "../../server/booking.mjs";
import { isAsked, isCart, noOffers, takeCarts } from "../../server/carts.mjs";
import { credit } from "../../server/results.mjs";
import { sameAudience } from "../../server/announcements.mjs";
import { attention, row } from "../../server/connections.mjs";
import { forgetCustomers, known } from "../../server/quickbooks.mjs";
import {
  accountOffers,
  answerOffers,
  forgetContacts,
  join,
  moveContact,
} from "../../server/contacts.mjs";
import { welcome } from "../../server/emails.mjs";
import { counting, counts } from "../../server/stats.mjs";
import {
  agreeByStaff,
  agreeOnline,
  consentOf,
  consentWords,
  forgetTexts,
  homeOf,
  numberOf,
  ownAnswer,
  tickedNumber,
  typedNumber,
  withdraw,
} from "../../server/texts.mjs";
import { onwayView } from "../../server/text-pages.mjs";
import {
  base,
  distance,
  landOf,
  milesProblem,
  placeOf,
  postalOf,
  routeFacts,
  samePlace,
  unitOf,
} from "../../server/places.mjs";
import { cartView, emailSetup, offersText, signupView } from "../emails";
import { cardsBy, cardsFor, cardsNow } from "../cards";

import { verify, site, delivery, writes } from "./delivery";
import {
  assignRules,
  sharedRules,
  cleanPlan,
  assignTemplate,
  library,
} from "../pricing";
import { book } from "./book";
import { signing } from "../../server/sign.mjs";
import { accounts, actions, isTheirs, ownRecords } from "./accounts";
import { isLate, lateFree, mayDo, restriction, stillOut } from "../lib";
import { asks, fullDay, markedLate, paidFor, settleBack } from "../lib";
import { stillQty, waive } from "../lib";
import { mostByHand, stillOwed, takeFromCard } from "../refunds";
import { clockText, duration, billDays } from "../lib";
import { deliveryOnlyText, onlyDelivered, terms } from "../lib";
import {
  ACCENT,
  BRIEF,
  categoryFor,
  cleanSections,
  respelled,
  tidy,
} from "../lib";
import {
  init,
  operate,
  moneyDay,
  putOn,
  codeNote,
  priceOrder,
  checkTimes,
  trigger,
  setStatus,
  shortages,
  askAnyway,
  clashes,
  cleanCrews,
} from "../ops";
import { crewMark, crewOrders, crewSees, crewView } from "./crew";
import {
  claim,
  crewKinds,
  customerFiles,
  expiring,
  fileCounts,
  itemPhotos,
} from "../../server/media.mjs";

import { randomBytes } from "node:crypto";
import {
  date,
  active,
  left,
  total,
  tax,
  dueNow,
  rainCheck,
  savable,
  upfrontModes,
  lineText,
  lineTotal,
  missingCharge,
  percent,
  asBooked,
  asksTimes,
} from "../lib";
import {
  byPlace,
  cash,
  cleanAreas,
  cleanMiles,
  deliveryQuote,
  noTrip,
  placeNote,
  postalIn,
  twoCodes,
} from "../areas";
import { personKey } from "../figures";
import {
  answerCharge,
  answerLines,
  answersOf,
  cleanQuestions,
  hiddenAnswer,
  questionsOf,
  readAnswers,
  sampleAnswers,
} from "../questions";
import {
  cleanLimit,
  dayText,
  limitFull,
  limitProblem,
  limitView,
  onlyClosed,
  placesOf,
  takeAnyway,
} from "../limit";
import { phoneText } from "../phone";
import { contractKinds } from "../contract";
import { cleanWords, words } from "../words";
import { wholeForm } from "./settings";
import { COPIES } from "../quotes";
import { sentOf } from "../sums";
import { standing } from "../../server/standing.mjs";
export const dynamic = "force-dynamic";
// More quote requests than this in a day, and the owners get one email about all the rest.
const MANY_QUOTES = 50;
// The name a page gives to a request, the same one each time it sends it.
const isOnce = (v) => typeof v === "string" && /^[\w-]{20,60}$/.test(v);
// Whether a request asks for what an order has: the days, the way and the items.
const sameJob = (b, o) => {
  const job = (r) => [
    ...[r.start, r.end, !!r.timed, !!r.delivery],
    ...(r.timed ? [r.fromTime, r.toTime] : []),
    str(r.address, 400),
    ...r.lines.map((l) => l.id + ":" + l.qty).sort(),
  ];
  return JSON.stringify(job(b)) === JSON.stringify(job(o));
};
// What a count found missing, to see whether another one found anything else.
const lacking = (o) =>
  (o.missing || [])
    .map((m) => [m.id, m.qty, m.amount].join("/"))
    .sort()
    .join();
// Why an order cannot change while the customer can pay by card for it.
const openLink = (crew) =>
  crew
    ? "The card page for this order is open, and this would change what it costs. Try again in half an hour, or ask the office."
    : "A card payment link is open on this order. It ends by itself. To change the order before that, the owner presses “Expire link” under Payment on the order.";
// `at` is the field of the checkout that the refusal is about (faultAt in steps.js).
const check = (v, msg, at) => {
  need(v, msg, 400, at && { at });
};
const str = (v, max = 150) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const number = (v, min = 0, max = 10000000, at) => {
  let n = Number(v);
  check(
    Number.isSafeInteger(n) && n >= min && n <= max,
    "Check quantity and amount.",
    at,
  );
  return n;
};
const next = (a) => Math.max(0, ...a.map((x) => x.id)) + 1;
// What the activity log says of a day that staff chose for money, as it can change the figures
// of a month that is over, and how much is not given back any more. `was` is the store before
// the change and `d` after it.
const dated = (was, d, b) => {
  if (!["payment", "deposit", "paidOn", "noRefund"].includes(b.op)) return "";
  const of = (v) => v.orders.find((o) => o.id === b.id),
    { payments, holding } = of(d),
    say = (cents) => cash(d.settings, cents);
  if (b.op === "noRefund")
    return `: ${say(stillOwed(of(was)) - stillOwed(of(d)))} is not given back any more`;
  if (b.op === "deposit")
    return holding && holding.date !== d.today
      ? `: ${say(holding.amount)} dated ${fullDay(holding.date)}`
      : "";
  const { amount, date } = payments.at(b.op === "paidOn" ? b.i : -1),
    what = (amount < 0 ? "refund" : "payment") + " of " + say(Math.abs(amount));
  return b.op === "paidOn"
    ? `: ${what} moved from ${fullDay(of(was).payments[b.i].date)} to ${fullDay(date)}`
    : date === d.today
      ? ""
      : `: ${what} dated ${fullDay(date)}`;
};
// The settings a store page gets. What only the store itself should know is left out here, as
// is the heading of items that visitors do not see.
const storeSettings = ({ start, crews, limit, ...s }, products = []) => ({
  ...s,
  sections:
    s.sections &&
    cleanSections(
      s.sections,
      products.filter((p) => p.visible),
    ),
});
const byId = (d) => new Map(d.products.map((p) => [p.id, p]));
// Why the store's limits on jobs do not let a customer book this, or "". What comes back is
// read from the items, not from what was sent.
const crowded = (d, b) => {
  const view = limitView(d, { today: d.today });
  return limitProblem(
    b.quote ? onlyClosed(view) : view,
    { ...b, lines: b.lines.map(({ id }) => ({ id })) },
    byId(d),
  );
};
// The checkout questions of a settings form. A page from before there could be several
// sends `question` and `required`, and knows only a single plain one: it may change that,
// but not take away what a newer page made.
function askedBy(b, s, products) {
  if (b.questions !== undefined)
    return cleanQuestions(JSON.parse(b.questions), products);
  const now = questionsOf(s),
    ask = str(b.question),
    plain = now.every((q) => q.kind === "Short text" && q.when === "Always");
  if (b.question === undefined || now.length > 1 || !plain) return now;
  if (!ask) return s.questions ? now : [];
  return cleanQuestions(
    [{ ...now[0], ask, kind: "Short text", required: !!b.required }],
    products,
  );
}
// A setup, travel or cleaning length: whole minutes, up to 30 days.
const minutes = (v) => number(v || 0, 0, 43200);
// How far a postal code is from where the store starts, in the unit its price is set in:
// null for one we do not know, false when the store has nothing to measure with since it
// moved to another country.
const farFrom = (land, s, zip) =>
  !s.miles
    ? null
    : s.miles.unit === unitOf(land) && placeOf(land, base(s))
      ? distance(land, base(s), zip)
      : false;
// The delivery charge for an order. `d.geo` is set by the caller and never saved.
const trip = (d, zip, r) =>
  deliveryQuote(
    d.settings,
    zip,
    r,
    d.settings.miles ? d.geo.far(zip) : undefined,
  );
// What a visitor sends of an item that is only delivered has to be a delivery. Their page may
// be older than that: `deliver` has it load the store again, with the cart as it is.
const mustDeliver = (d, b) => {
  const names = onlyDelivered(
      b.lines,
      d.products.filter((p) => p.visible),
    ),
    why = deliveryOnlyText(names);
  need(
    !names.length || d.settings.delivery,
    why + ", and this store does not deliver now.",
    400,
    { deliver: true, at: "items" },
  );
  need(
    !names.length || b.delivery,
    why + ". Choose delivery and enter an address.",
    400,
    { deliver: true, at: "delivery" },
  );
};
// Where the crews start and when. A field that was not sent keeps its value, for a page
// that was opened before Relay had it.
function startOf(b, old) {
  if (
    ["startAddress", "startZip", "startLeave", "stopTime"].every(
      (k) => b[k] === undefined,
    )
  )
    return old;
  const sent = (k, v, was) => (b[k] === undefined ? was : v());
  return {
    address: sent("startAddress", () => str(b.startAddress, 400), old?.address),
    zip: sent("startZip", () => str(b.startZip, 12), old?.zip),
    leave: sent(
      "startLeave",
      () => {
        check(
          /^([01]\d|2[0-3]):[0-5]\d$/.test(b.startLeave),
          "Choose when your first crew leaves.",
        );
        return b.startLeave;
      },
      old?.leave || "08:00",
    ),
    stop: sent(
      "stopTime",
      () => (b.stopTime === "" ? 15 : number(b.stopTime, 0, 240)),
      old?.stop ?? 15,
    ),
  };
}
// `now` is what restriction() goes by: customers cannot book hours that are over.
function mutate(
  d,
  b,
  publicOrder,
  portal,
  now = publicOrder ? d.now : d.today,
) {
  const { products, people, orders } = d,
    user = portal?.user,
    our = words(d.settings);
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
            row,
          { deliveryOnly, brief } = row;
        mutate(
          d,
          {
            op: b.kind,
            name,
            category,
            stock,
            rate,
            barcode,
            deliveryOnly,
            brief,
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
      name ? "email" : "name",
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
                : percent(b.customerTax),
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
    const { closed, reopen } = d.settings;
    check(
      (!b.closed && !b.reopen) ||
        // Left from before, when they only counted with a tick.
        (b.closed === closed && b.reopen === reopen) ||
        (b.closed < b.reopen &&
          [b.closed, b.reopen].every((v) => v && date(0, v) === v)),
      "Fill in both dates of the closure, the day you reopen after the first one, or leave both empty.",
    );
    // Nobody could book them any more, or customers would be told to fetch a tent.
    const stuck =
      d.settings.delivery && !b.delivery && !b.deliveryOnly
        ? onlyDelivered(products, products)
        : [];
    check(
      !stuck.length,
      deliveryOnlyText(stuck) +
        `. Turn that off for ${stuck.length > 1 ? "them" : "it"} first, or keep offering delivery.`,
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
      closed: str(b.closed),
      reopen: str(b.reopen),
      manual: !!b.manual,
      policy: str(b.policy),
      amount: number(b.amount, 0, b.policy === "Percentage" ? 10000 : 10000000),
      sort: str(b.sort),
      sections:
        b.sections === undefined
          ? d.settings.sections
          : cleanSections(JSON.parse(b.sections || "null"), products),
      headline: str(b.headline),
      message: str(b.message, 1000),
      brand: /^#[0-9a-f]{6}$/i.test(b.brand) ? b.brand : ACCENT,
      crossSell: !!b.crossSell,
      hideQty: !!b.hideQty,
      direct: !!b.direct,
      noCodes: !!b.noCodes,
      requirePhone: !!b.requirePhone,
      questions: askedBy(b, d.settings, products),
      quotes:
        b.quotes === undefined
          ? d.settings.quotes
          : ["Beside", "Instead"].includes(b.quotes)
            ? b.quotes
            : "Off",
      limit:
        b.limit === undefined
          ? d.settings.limit
          : cleanLimit(JSON.parse(b.limit || "null"), d.today),
      words:
        b.words === undefined
          ? d.settings.words
          : cleanWords(JSON.parse(b.words || "null")),
      pickup: str(b.pickup),
      delivery: !!b.delivery || !!b.deliveryOnly,
      deliveryOnly: !!b.deliveryOnly,
      deliveryFee: number(b.deliveryFee),
      areas: cleanAreas(JSON.parse(b.areas || "[]")),
      areasOnly: !!b.areasOnly,
      clock: !!b.clock,
      times: {
        setup: minutes(b.setupTime),
        travel: minutes(b.travelTime),
        clean: minutes(b.cleanTime),
      },
      upfront: upfrontModes.includes(b.upfront) ? b.upfront : "Full amount",
      upfrontAmount: number(
        b.upfrontAmount || 0,
        0,
        b.upfront === "Percentage" ? 10000 : 10000000,
      ),
      upfrontMinimum: number(b.upfrontMinimum || 0),
      crews:
        b.crews === undefined
          ? d.settings.crews
          : cleanCrews(JSON.parse(b.crews), d.settings.crews),
      start: startOf(b, d.settings.start),
      miles:
        b.miles === undefined
          ? d.settings.miles
          : cleanMiles(JSON.parse(b.miles || "null"), unitOf(d.geo.land)),
      balanceDays:
        b.balanceDays == null || b.balanceDays === ""
          ? null
          : number(b.balanceDays, 0, 90),
      autoReserve: !!b.autoReserve,
      rainMonths: number(b.rainMonths || 12, 1, 60),
      name: str(b.name),
      email: str(b.email),
      open: !!b.open,
      terms: str(b.terms, 2000),
      minimum: number(b.minimum || 1, 1, 365),
      lead: number(b.lead || 0, 0, 365),
      // `tax` is in hundredths of a percent, as pages opened before an update send it.
      tax:
        b.taxRate == null ? number(b.tax, 0, 10000) / 100 : percent(b.taxRate),
      taxDelivery:
        b.taxDelivery == null
          ? d.settings.taxDelivery !== false
          : b.taxDelivery !== "no",
    };
    // The price by distance has to work for a customer who asks for it today.
    const problem = d.geo.problem();
    check(!problem, problem);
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
        !stock
          ? "This record is linked to orders. Keep it for order history."
          : `${r?.name} is on orders, so it stays for your records. ` +
              (r?.visible
                ? "To stop offering it, turn off “Show in storefront” under Product settings."
                : "Your store does not show it."),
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
      if (stock) {
        const only = questionsOf(d.settings).find(
          (q) => q.items.length && q.items.every((id) => id === r.id),
        );
        check(
          !only,
          "The question “" +
            only?.ask +
            `” is only about this ${our.thing}. Change it in Settings first.`,
        );
        for (const q of d.settings.questions || [])
          q.items = q.items.filter((id) => id !== r.id);
        for (const p of products)
          p.related = p.related?.filter((id) => id !== r.id);
      }
      a.splice(a.indexOf(r), 1);
      return;
    }
    // An item from before there could be several photos has one in `photo`, until the worker
    // moves it (server/media.mjs). Who sends that one sends none of the new, and must not
    // remove them: their page may be older than the move.
    const photos = b.photo && !b.photos?.length ? undefined : b.photos;
    let item = stock
      ? {
          name: str(b.name),
          // The line under the name in the list. Who does not send it changes nothing.
          brief: b.brief === undefined ? r?.brief || "" : tidy(b.brief),
          category: categoryFor(products, str(b.category), r),
          service: !!b.service,
          // The customer keeps it (balloons, favors): never collected or returned.
          keep: !!b.keep,
          // Customers cannot pick it up themselves. Who does not send this knows nothing of
          // it, and changes nothing.
          deliveryOnly:
            b.deliveryOnly === undefined ? !!r?.deliveryOnly : !!b.deliveryOnly,
          // What the price and the amount are counted in, such as "foot".
          unit: str(b.unit, 20),
          // What one missing or broken piece costs the customer.
          replace: number(b.replace || 0),
          // What the customer should have ready for it, for the Get ready email.
          prep: str(b.prep, 500),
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
          times:
            b.times && (!b.service || b.keep)
              ? { setup: minutes(b.times.setup), clean: minutes(b.times.clean) }
              : null,
          deposit: number(b.deposit || 0),
          barcode: str(b.barcode),
          art: str(b.art),
          photos: photos || r?.photos || [],
          photo: photos || r?.photos?.length ? "" : str(b.photo, 500000),
        }
      : person();
    check(item.name, "A name is required.");
    check(
      !stock || item.brief.length <= BRIEF,
      `Short facts can have ${BRIEF} characters at most.`,
    );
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
        !item.deliveryOnly || r?.deliveryOnly || d.settings.delivery,
        `Your store does not deliver. Offer delivery in Settings first, then make this ${our.thing} delivery only.`,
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
      if (r && r.photo !== item.photo) delete r.photoStuck;
      check(
        !item.barcode ||
          !products.some((p) => p !== r && p.barcode === item.barcode),
        "Barcode already assigned.",
      );
      if (r && !item.service)
        askAnyway(
          d,
          { products: products.map((p) => (p === r ? { ...p, ...item } : p)) },
          { ...item, id: r.id },
          b,
        );
    }
    // A heading written another way is written that way on every item under it.
    if (stock && r && respelled(r.category, item.category))
      for (const p of products)
        if (respelled(p.category, item.category)) p.category = item.category;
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
    // A customer who asks for a quote: checked like a booking, saved as a draft.
    const asking = publicOrder && !!b.quote;
    if (publicOrder) {
      check(d.settings.open, "Bookings are paused.");
      // People do not see this field. A robot that fills in every field gives itself away.
      check(
        !str(b.website),
        "We could not send this. Refresh the page and try again" +
          (d.settings.email ? ", or email " + d.settings.email : "") +
          ".",
      );
      const quotes = d.settings.quotes || "Off";
      check(
        !asking || quotes !== "Off",
        "This store does not take quote requests.",
        "quote",
      );
      check(
        asking || quotes !== "Instead",
        `This store prices each ${our.booking} first. Ask for a quote.`,
        "quote",
      );
      check(
        !asksTimes(d) || b.timed,
        `Choose the start and end times of your ${our.booking}.`,
        "times",
      );
      need(
        !d.settings.deliveryOnly || b.delivery,
        "Every booking here is delivered. Enter a delivery address.",
        400,
        { deliver: true, at: "delivery" },
      );
      o = null;
    } else
      check(
        !b.id || (o && ["Reserved", "Requested", "Draft"].includes(o.status)),
        "Only upcoming orders can be edited.",
      );
    // A draft holds nothing, and its customer cannot pay. Nobody who paid ends up there.
    check(
      publicOrder ||
        b.draft !== true ||
        !o ||
        o.status === "Draft" ||
        !(o.paid > 0 || o.held),
      "Money was taken on this order, so it cannot be a draft again. Save it as it is, or cancel it.",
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
        (!publicOrder || start >= d.today),
      "Choose valid dates, 365 days at most.",
      "dates",
    );
    check(
      Array.isArray(b.lines) &&
        b.lines.length &&
        new Set(b.lines.map((l) => l.id)).size === b.lines.length,
      `Choose at least one ${our.thing} and combine repeated quantities.`,
      "items",
    );
    const problem = restriction(d.settings, start, end, b, now);
    check(!(publicOrder || d.settings.manual) || !problem, problem, "dates");
    if (publicOrder) {
      mustDeliver(d, b);
      const full = crowded(d, b);
      check(!full, full, "dates");
      check(
        !d.settings.requirePhone || str(b.phone),
        "Enter your phone number.",
        "phone",
      );
      check(
        !b.delivery || (d.settings.delivery && str(b.address)),
        "Enter a delivery address.",
        d.settings.delivery ? "address" : "delivery",
      );
      check(
        !d.settings.noCodes || !str(b.code),
        "Store coupons are disabled.",
        "coupon",
      );
      // A quote brings its terms with it.
      check(
        asking || !d.settings.terms || b.accepted,
        `Accept the ${our.booking} terms.`,
        "accepted",
      );
    }
    let status =
      asking || (!publicOrder && b.draft === true)
        ? "Draft"
        : publicOrder
          ? "Requested"
          : "Reserved";
    // A booking saved again without needing more time or stock keeps its place, even if
    // setup or cleaning times were lengthened after it was made.
    const settled =
      o &&
      active(o) &&
      o.start === start &&
      o.end === end &&
      !!o.timed === !!b.timed &&
      (!b.timed || (o.fromTime === b.fromTime && o.toTime === b.toTime)) &&
      !!o.delivery === !!b.delivery;
    const slot = { ...b, rush: !publicOrder && !!b.rush },
      // An order keeps the prices it was saved with, until staff ask for today's.
      was = b.today ? null : o;
    let lines = b.lines.map((l) => {
      let p = products.find((p) => p.id === l.id);
      check(
        p && (!publicOrder || p.visible),
        `${our.Thing} unavailable.`,
        "items",
      );
      if (publicOrder && !asking)
        check(
          JSON.stringify(terms(p)) === JSON.stringify(terms(l)),
          "Rates changed. Refresh to review before booking.",
          "items",
        );
      let qty = number(l.qty, 1, 9999, "items");
      const fits = (rush) =>
        qty <= left(d, p, start, end, o?.id, rush ? { ...slot, rush } : slot);
      const had = settled ? o.lines.find((v) => v.id === p.id)?.qty || 0 : 0,
        // It was booked before the store had fewer (askAnyway).
        kept = o?.status === "Reserved" && qty <= had;
      if (status !== "Draft" && !kept && !fits(qty <= had)) {
        const [late] =
          start < lateFree(d.today)
            ? stillOut(d, p).filter((v) => v !== o)
            : [];
        check(
          false,
          publicOrder || !fits(true)
            ? p.name + " is unavailable. Change dates or quantity."
            : late
              ? `${p.name} is still out on order #${late.id}, which was due back ${dayText(late.end)}${late.timed ? ", " + clockText(late.toTime) : ""}. Count it back in first, or tick “Allow less time between ${our.bookings}” if you have it.`
              : p.name +
                ` needs its setup, travel and cleaning time around another booking. Change the time, or tick “Allow less time between ${our.bookings}”.`,
          "items",
        );
      }
      const priced = asBooked(p, was);
      return { id: p.id, qty, ...terms(priced), name: priced.name };
    });
    checkTimes(d, { ...b, lines }, was);
    // What was answered, and from it the charges: made again on every save, never taken
    // from the request. `answer` is what a page from before several questions sends.
    const answers = readAnswers(
      d.settings,
      { lines, delivery: !!b.delivery },
      b.answers ??
        (b.answer && publicOrder
          ? [{ q: questionsOf(d.settings)[0]?.id, value: b.answer }]
          : undefined),
      publicOrder
        ? { need: true }
        : { staff: true, old: o ? answersOf(o, d.settings) : [], was: o },
    );
    check(
      !publicOrder ||
        asking ||
        answerCharge(answers, lines) === Number(b.charges || 0),
      "Rates changed. Refresh to review before booking.",
      "question",
    );
    let c = publicOrder ? user?.id : b.c;
    if ((publicOrder && !user) || c === -1) {
      let contact = { ...person(), discount: 0, tags: "" };
      c = next(people);
      people.push({ ...contact, id: c });
    }
    check(
      people.some((p) => p.id === c),
      `Select ${our.a("person")}.`,
    );
    const zip = str(b.zip, 12);
    const quote =
      publicOrder && b.delivery
        ? trip(d, zip, { ...b, start, end, lines })
        : null;
    let checkPlace;
    if (quote && byPlace(d.settings)) {
      check(!quote.missing, quote.problem, "zip");
      const { land } = d.geo,
        said = postalIn(b.address),
        // Five digits at the end can also be the number of an apartment.
        known = said && (!land || placeOf(land, said));
      check(!known || samePlace(land, said, zip), twoCodes(said, zip), "zip");
      checkPlace = !known || undefined;
    }
    // Where the store has no price for a delivery, it can still make a quote for one.
    const unpriced = asking && !!quote?.ask;
    check(
      !quote?.problem || unpriced,
      quote && noTrip(quote, onlyDelivered(lines, products)),
      "zip",
    );
    // The customer agreed to the price they saw. `feeSeen` is null when the page could not
    // work it out; pages from before the price by distance do not send it.
    if (
      quote &&
      !b.quote &&
      b.feeSeen !== undefined &&
      b.feeSeen !== quote.fee
    ) {
      const now = quote.fee ? cash(d.settings, quote.fee) : "free";
      throw Object.assign(
        Error(
          b.feeSeen === null && quote.far !== undefined
            ? "Delivery is " + now + ". Press again to accept."
            : "The delivery price changed to " +
                now +
                ". Refresh to review before booking.",
        ),
        // The distance is what a page needs to work the same price out itself.
        { status: 400, more: { distance: quote.far, at: "price" } },
      );
    }
    const far =
      b.delivery && d.settings.miles
        ? d.geo.far(zip || postalIn(b.address))
        : null;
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
      fee: publicOrder ? (unpriced ? 0 : quote?.fee || 0) : number(b.fee || 0),
      // Why the delivery has no price yet. Staff give it one by saving the order.
      askDelivery: unpriced ? quote.problem : undefined,
      ...(asking ? { asked: new Date().toISOString() } : {}),
      extras: [
        ...answerLines(answers, lines),
        ...(publicOrder ? [] : b.extras || [])
          .filter((l) => !l.answer)
          .map((l) => {
            const name = str(l.name);
            check(name, "Name every section and charge.");
            return {
              name,
              section: !!l.section,
              qty: l.section ? 0 : number(l.qty, 1, 9999),
              amount: l.section ? 0 : number(l.amount),
              // Still a charge that came later (addCharge in ops.js), which no discount and
              // no price that stayed goes by.
              ...(l.after &&
                o?.extras?.some(
                  (v) => v.after === l.after && v.had === l.had,
                ) && { after: l.after, ...(l.had && { had: l.had }) }),
            };
          }),
      ],
      feeName: publicOrder ? (b.delivery ? "Delivery" : "") : str(b.feeName),
      delivery: !!b.delivery,
      address: str(b.address, 400),
      zip,
      area: quote ? quote.area : str(b.area, 60),
      distance:
        typeof far === "number"
          ? { n: far, unit: d.settings.miles.unit }
          : undefined,
      checkPlace,
      rush: slot.rush,
      // The customer sent it in themselves, for Visitors.
      ...(publicOrder && { online: true }),
      answers,
      // Where an order from before several questions had its one answer.
      answer: "",
      question: "",
      payments: o?.payments || [],
      kept: o?.kept || 0,
      held: !!o?.held,
      paid: o?.paid || 0,
      // What was taken off for good after a refund, or left as it was at another end.
      adjust: o?.adjust,
      spared: o?.spared,
      idle: o?.idle,
      stay: o?.stay,
      created: o?.created || d.today,
    };
    check(!r.fee || r.feeName, "Give the custom line a name.");
    // The most jobs a day. An order keeps the place it has, also on a day that is full.
    if (!publicOrder && d.settings.limit) {
      const items = byId(d),
        about = { omit: o?.id, today: d.today },
        full =
          status !== "Draft" &&
          limitFull(d, r, items, { ...about, had: placesOf(d, o, items) });
      check(
        !full || b.over,
        full + " " + takeAnyway(full || "").replace(/^t/, "T"),
      );
      r.over = !!(b.over ?? o?.over) && !!limitFull(d, r, items, about);
    }
    // Somebody whose address is not surely theirs gets a code as if it had not been used
    // with it. The store reads where it was (codeNote), and decides.
    if (publicOrder && r.code && !isTheirs(portal)) r.codeBefore = true;
    priceOrder(d, r, publicOrder, was, o);
    const first = dueNow(d.settings, r);
    // The same for all of it. Tax or a rule can have changed since the page was opened, and
    // a coupon was typed but not applied. Pages from before this do not send `seen`.
    if (publicOrder && !asking && b.seen) {
      const { total: all, now, deposit } = b.seen,
        say = (cents) => cash(d.settings, cents);
      if (all !== total(r) || now !== first || deposit !== (r.deposit || 0))
        throw Object.assign(
          Error(
            "Your booking comes to " +
              say(total(r)) +
              (first && first < total(r)
                ? ", " + say(first) + " of it to pay first"
                : "") +
              (r.deposit
                ? ", plus a refundable deposit of " + say(r.deposit)
                : "") +
              ". Press again to accept.",
          ),
          // For the page to show it that way too.
          {
            status: 400,
            more: {
              price: { discount: r.discount, applied: r.code },
              at: "price",
            },
          },
        );
    }
    // Made larger or smaller, a booking asks for the part of its new price first.
    if (o?.upfront != null && total(o) !== total(r)) r.upfront = first;
    check(
      !o?.held || o.deposit === r.deposit,
      "Release the current deposit first.",
    );
    // The amount says what to do.
    const back = r.paid - total(r),
      amount = (cents) => cash(d.settings, cents);
    check(
      !o || paidFor(o, r),
      "This order now comes to " +
        amount(total(r)) +
        " and " +
        amount(r.paid) +
        " is paid. Refund " +
        amount(back) +
        " first, then change it.",
    );
    // Moved to a later date: the balance reminder is due again nearer that date.
    if (o && o.start !== start) r.balanceSent = null;
    const changed = o?.status !== r.status;
    // What an agreement or quote shows: if it changes, a sent one is out of date.
    const shown = (x) =>
        JSON.stringify([
          x.c,
          x.fields || [],
          (x.extras || []).map((l) => [l.name, l.qty, l.amount]),
          x.fee ? x.feeName : "",
          x.start,
          x.end,
          x.fromTime,
          x.toTime,
          x.delivery ? [x.address, x.zip].filter(Boolean).join(" ") : "",
          x.deposit,
          total(x),
          x.lines.map((l) => [l.id, l.qty]),
        ]),
      // A quote on Relay's own page shows the answers too.
      quoted = (x) =>
        shown(x) +
        JSON.stringify(answersOf(x, d.settings).map((a) => [a.ask, a.text]));
    if (o?.agreement && shown(o) !== shown(r)) o.agreement.outdated = true;
    // Also one that was accepted and could not be reserved: the customer's page then stops
    // showing the draft, which is the store's own again.
    if (
      (o?.quote?.status === "sent" ||
        (o?.quote?.status === "accepted" && o.status === "Draft")) &&
      quoted(o) !== quoted(r)
    )
      o.quote.outdated = true;
    // Taken back to a draft after it was reserved: what was accepted is over.
    if (
      o?.quote?.status === "accepted" &&
      status === "Draft" &&
      o.status !== "Draft"
    )
      o.quote.status = "withdrawn";
    if (o) Object.assign(o, r);
    else {
      // Its number can come again after a restored backup, its mark cannot: that is how its
      // entries in QuickBooks are told apart (server/books.mjs). Never changed, never shown to
      // a customer.
      r.mark = randomBytes(5).toString("hex");
      orders.unshift(r);
    }
    if (changed) trigger(d, r, r.status);
    return r.id;
  }
  check(o, "Order unavailable.");
  if (b.op === "payment") {
    let amount = number(b.amount, 1) * (b.refund ? -1 : 1);
    const due = Math.max(0, total(o) - o.paid),
      say = (cents) => cash(d.settings, cents),
      on = moneyDay(d, b.date);
    if (b.refund) {
      check(o.paid + amount >= 0, `Only ${say(o.paid)} is paid on this order.`);
      settleBack(o);
    } else {
      check(
        o.status !== "Canceled",
        "This order is canceled, so nothing is owed on it.",
      );
      check(
        amount <= due,
        due
          ? `This order owes ${say(due)}. Record that, and give ${say(amount - due)} back.`
          : "Nothing is left to pay on this order.",
      );
    }
    // Unless staff say that it is `apart` from a refund to the card that failed, it is for that.
    const card = b.refund && !b.apart ? takeFromCard(o, -amount) : 0;
    o.paid += amount;
    (o.payments ??= []).push({
      amount,
      date: d.today || date(),
      method: str(b.method),
      ...(card ? { card } : {}),
      ...(b.refund && b.apart ? { apart: true } : {}),
    });
    if (b.date) putOn(d, o, o.payments.at(-1), on);
    // Whether they have to pay again what they got back. Without an answer nobody knows.
    if (b.refund && b.owed === false) waive(o, o.payments.at(-1));
    if (b.refund && b.owed === true) o.payments.at(-1).owed = true;
    // Last, because an automation can make an invoice, which is a copy of the order.
    trigger(d, o, "Payment");
    return;
  }
  check(b.op === "status", "This transition is unavailable.");
  setStatus(
    d,
    o,
    b.status,
    b.keep,
    (b.missing || b.still) && {
      rows: b.missing || [],
      priced: !b.crew,
      still: b.still,
    },
  );
}

// Takes everything about its customer off an order. Dates, items and money stay.
function unnamed(o) {
  Object.assign(o, {
    // Past sales are still counted by the place they were delivered to.
    zip: o.zip || postalIn(o.address),
    address: "",
    answer: "",
    question: "",
    answers: [],
    asked: "",
    // The amounts stay, what was answered goes.
    extras: (o.extras || []).map((l) =>
      l.answer ? { ...l, name: hiddenAnswer } : l,
    ),
    fields: [],
    // Why a deposit was kept, in the store's words.
    payments: (o.payments || []).map(({ reason, ...p }) => p),
    note: "",
    tags: "",
    cardKey: null,
    tabKey: null,
    once: null,
    cartId: null,
    signKey: null,
    // Links they were sent stop working.
    payKeys: [],
  });
  for (const k of ["quote", "declined"])
    if (o[k]) {
      const { name, message, ...kept } = o[k];
      o[k] = kept;
    }
  if (o.quote?.status === "sent") o.quote.status = "withdrawn";
  if (o.agreement) {
    // Why they did not sign, in their words. One that is still out is voided soon.
    const { reason, ...kept } = o.agreement;
    o.agreement = { ...kept, withdrawn: true };
  }
  return o;
}
// The store page as the design will look, also while the store is offline: for its own staff,
// except crews, who never see prices.
const previews = async (c, req, space) => {
  if (!req.nextUrl.searchParams.has("preview")) return false;
  const s = await session(c, req);
  return s?.space === space && s.kind !== "Crew";
};

// How far a visitor's postal code is, for the delivery price at checkout. They ask while
// they type, so this does not wait for the store's row, and each visitor has a limit.
async function visitorDistance(req, zip) {
  const slug = req.nextUrl.searchParams.get("store") || "",
    ip = visitorIp(req);
  need(
    !ip || (await hits("distance:" + hash(slug + " " + ip))) <= 60,
    "Try again in five minutes.",
    429,
  );
  const w = await one(
    pool,
    "select id,plan,state,trial,grace,suspended,config,data->'settings' as settings from spaces where slug=$1",
    slug,
  );
  need(w, "Store unavailable", 404);
  const own = await previews(pool, req, w.id);
  need(own || (w.config.published !== false && valid(w)), "Store offline", 404);
  const s = w.settings;
  if (s.accounts === "Browse" && !own)
    need(await knownVisitor(req, slug, w.id), "Sign in to continue.", 400);
  return s.delivery ? farFrom(landOf({ ...w, data: w }), s, zip) : null;
}
// What visitors read of a store whose plan ended, and whoever booked there: who to ask.
const closed = ({ config, data: { settings: s } }) =>
  Object.assign(Error(s.name + " is not taking bookings right now."), {
    status: 404,
    more: {
      closed: { name: s.name, email: s.email, phone: config.phone || "" },
    },
  });
// Whether this visitor of a store is signed in there. Anybody can make up a cookie.
const knownVisitor = (req, slug, id) => {
  const cookie = req.cookies.get("relay_customer_" + slug)?.value;
  return (
    !!cookie &&
    tx(async (c) => {
      await scope(c, id);
      return one(
        c,
        "select cid from visitors join clients using(space,cid) where token=$1 and expires>$2 and enabled=1",
        hash(cookie),
        Date.now(),
      );
    })
  );
};
async function handle(req) {
  try {
    const post = req.method === "POST",
      b = post ? await req.json() : {},
      shop = post
        ? ["cartHold", "dropHold", "request", "estimate", ...actions].includes(
            b.op,
          ) ||
          (b.op === "distance" && !b.workspace)
        : req.nextUrl.searchParams.has("shop");
    const bucket = await guard(req, b, { shop });
    if (b.op === "logout")
      return Response.json(
        { error: "Sign out from workspace settings" },
        { status: 400 },
      );
    if (shop && b.op === "distance")
      return Response.json(
        { distance: await visitorDistance(req, b.zip) },
        { headers: { "Cache-Control": "no-store" } },
      );
    // Whoever only looks neither waits for others nor makes them wait.
    const slug = shop && req.nextUrl.searchParams.get("store"),
      looks = !post || ["estimate", "distance"].includes(b.op),
      wanted = shop
        ? await idOf(slug)
        : looks
          ? (await session(pool, req))?.space
          : b.workspace;
    // Google is asked before the store is locked: it can take seconds.
    b.checkedCaptcha =
      shop &&
      b.op === "register" &&
      !!(
        await one(
          pool,
          "select data->'settings'->'captcha'='true' as asks from spaces where id=$1",
          wanted,
        )
      )?.asks &&
      (await verify(
        b.captchaToken,
        new URL(req.headers.get("origin")).hostname,
      ));
    let seen;
    // A number nobody agreed to texts for before: what typedNumber() asks for.
    let typed;
    const answer = async (c) => {
      const staffUser = shop ? null : await session(c, req);
      need(shop || staffUser, "Staff access required", 401, {
        // A new account is confirmed by email.
        signups: writes(),
      });
      if (post && !shop) {
        need(
          staffUser.space === b.workspace,
          "Workspace changed. Refresh first.",
          409,
          { elsewhere: true },
        );
        need(
          mayDo(staffUser.kind, b.op) ||
            // A crew hands over, takes back and collects what is due, nothing else.
            (staffUser.kind === "Crew" &&
              ((b.op === "status" && ["Out", "Returned"].includes(b.status)) ||
                (b.op === "payment" && !b.refund))),
          "Your role cannot make this change.",
        );
        b.crew = staffUser.kind === "Crew";
      }
      const idForStore = shop ? wanted : staffUser.space;
      need(idForStore, "Store unavailable", 404);
      // One visitor can fill a store's day only so far. What the store refuses is undone
      // and does not count, so correcting a form uses nothing up.
      const visitor = shop && b.op === "request" && visitorIp(req);
      if (visitor) {
        const mine = hash("request/" + idForStore + "/" + visitor);
        need(
          (await tries(c, mine, 5)) <= 5,
          "You have sent several requests. Try again in five minutes.",
          429,
        );
        need(
          (await tries(c, mine + "/day", 1440)) <= 20,
          "You have sent many requests today. Contact the store for more.",
          429,
        );
      }
      const preview = shop && (await previews(c, req, idForStore));
      const owners =
        (shop && b.op === "request") || (b.crew && b.missing)
          ? await ownerEmails(c, idForStore)
          : [];
      // Owners and managers also see things the role below may not read.
      const connections =
          staffUser && (await attention(c, idForStore, staffUser.kind)),
        inBooks = staffUser?.kind === "Owner" && (await known(c, idForStore));
      await scope(c, idForStore);
      const w =
        seen?.id === idForStore
          ? seen
          : await one(
              c,
              "select * from spaces where id=$1 for update",
              idForStore,
            );
      need(
        w && !w.suspended,
        "Workspace suspended",
        403,
        // Only an owner gets here as staff, and can still stop what goes out.
        staffUser &&
          w && {
            halted: {
              ...staffUser,
              name: w.data.settings.name,
              standing: standing(w),
            },
          },
      );
      const our = words(w.data.settings),
        ending = standing(w);
      if (shop && !preview) {
        need(w.config.published !== false, "Store offline", 404);
        if (!valid(w)) throw closed(w);
      }
      if (post && !shop) {
        need(
          !ending?.over,
          `${ending?.title}. ${ending?.text} Owners do that under Business, Subscription.`,
          402,
        );
        if (b.op === "rules")
          need(w.plan !== "Starter", "Automations require Growth.", 402);
      }
      if (preview) need(!post, "Preview is read only.", 403);
      const siteDesign = brand(
        preview ? { ...w, config: { live: w.config.draft } } : w,
      );
      if (w !== seen) await sweep(c, w);
      // The store's own number for texts, if it has connected one.
      const texts = await row(c, w.id, "texts"),
        visits = shop && counting(w, await row(c, w.id, "visitors"));
      let card, sign, owes, mailed, quoteLink, mine;
      // What the tab a request was sent from goes on with: the key it asks with how the request
      // stands, and those to pay it and to sign the rental agreement. Only their hashes stay.
      function handOver(store, o) {
        mine = { key: token(), slug: w.slug, id: o.id };
        o.tabKey = hash(mine.key);
        // A request for a quote holds nothing and has nothing to pay or sign yet.
        if (o.status !== "Requested" || o.paid) return;
        const all = total(o),
          now = o.upfront || 0;
        owes = { now, all, until: o.until };
        if (cardsNow(w.prefs) && now >= 50) {
          o.cardKey = o.tabKey;
          card = {
            ...mine,
            amount: now,
            // Whether an email comes for sure after they paid.
            mails: emailSetup(store, "paid").on && writes(),
            ...cardsFor(w.prefs),
          };
          if (now < all) card.full = all;
        }
        if (
          w.prefs.agreements &&
          signing() &&
          o.agreement?.status !== "signed"
        ) {
          const key = token();
          o.signKey = hash(key);
          sign = { key, slug: w.slug, id: o.id };
        }
      }
      // What people said about getting offers, kept in contacts rather than on the customer.
      async function offers(d, portal) {
        const store = { ...w, data: d };
        if (b.op === "request" && b.offers && signupView(store, d.today))
          await welcome(
            c,
            store,
            await join(c, w.id, {
              email: b.email,
              name: b.name,
              source: "Checkout",
              wording: offersText(d.settings.name),
            }),
          );
        if (b.op === "profile" && portal.user)
          await answerOffers(c, store, portal, !!b.marketing);
        if (["customer", "redeem"].includes(b.op) && !portal.guessed()) {
          const was = new Map(w.data.people.map((p) => [p.id, p.email]));
          for (const p of d.people)
            await moveContact(c, w.id, was.get(p.id), p.email);
        }
      }
      // The number somebody agreed to texts for in what was sent, or "". Checked before
      // anything else happens: whoever ticks the box gets texts or hears why not.
      const agreedTo = !b.texts
        ? ""
        : shop
          ? ["request", "profile"].includes(b.op)
            ? tickedNumber(w, texts, b.phone)
            : ""
          : ["order", "customer"].includes(b.op) &&
              (b.op === "order" ? b.c === -1 : !b.id) &&
              texts &&
              texts.state !== "off"
            ? numberOf(w, b.phone)
            : "";
      check(
        agreedTo !== null,
        "Check the phone number, or untick texts.",
        "texts",
      );
      // What they said about texts, kept by number. Before the booking is confirmed, so that
      // the text about it finds the answer.
      async function texting(d, portal) {
        const store = { ...w, data: d },
          online = async (source, customers) => {
            if (
              await agreeOnline(c, store, {
                phone: agreedTo,
                source,
                customers,
              })
            )
              typed = [w.id, agreedTo, customers[0]];
          };
        if (b.op === "request" && agreedTo)
          await online(
            "Checkout",
            portal.user ? ownRecords(d, portal) : [d.orders[0].c],
          );
        else if (b.op === "profile" && portal.user) {
          if (agreedTo) await online("My bookings", ownRecords(d, portal));
          // The box was there and they left it empty.
          else if (b.texts === false) {
            const phone = numberOf(w, portal.user.phone);
            if (phone)
              await withdraw(
                c,
                w.id,
                phone,
                ownRecords(d, portal),
                "My bookings",
              );
          }
        } else if (agreedTo)
          await agreeByStaff(c, store, {
            phone: agreedTo,
            // Just added, also when an older booking is given to them.
            person: d.people.at(-1),
            wording: "Said yes when " + staffUser.email + " added them",
            by: staffUser.email,
          });
      }
      async function save(d, portal) {
        if (!post) return;
        await mailInvoices(
          c,
          w,
          d,
          new Set(
            (w.data.documents || []).filter((v) => v.final).map((v) => v.id),
          ),
        );
        const m = portal.queued();
        if (m && delivery())
          await mail(c, w.id, m.email, m.subject, m.body, undefined, "account");
        await offers(d, portal);
        await texting(d, portal);
        // A new booking goes on top: a customer's own, or one the store took by phone.
        const order =
          b.op === "request" || (b.op === "order" && !b.id)
            ? d.orders[0]
            : d.orders.find((o) => o.id === b.id);
        if (
          order &&
          [
            "request",
            "order",
            "status",
            "payment",
            "credit",
            "count",
            "charge",
            "extend",
            "waive",
            "sendQuote",
            "declineQuote",
          ].includes(b.op)
        ) {
          const books = b.op === "request" && !b.quote;
          if (b.op === "request" && isOnce(b.once)) order.once = hash(b.once);
          if (books) order.until = Date.now() + (w.prefs.hours || 24) * 3600000;
          // A request that was paid once does not run out by itself any more. One that is
          // canceled keeps it: nobody paid, and the store did not take it (isAsked).
          if (
            !["Requested", "Canceled"].includes(order.status) ||
            order.payments?.length
          )
            delete order.until;
          const store = { ...w, data: d },
            // Only an order that was there before can be found.
            before =
              b.id !== undefined
                ? w.data.orders.find((o) => o.id === order.id)
                : undefined,
            address = d.people.find((p) => p.id === order.c)?.email;
          // A new booking, or a draft that became one.
          const fresh =
            !before ||
            (before.status === "Draft" && order.status === "Reserved");
          if (fresh) await credit(c, w, d, order);
          if (b.op === "request") {
            // The cart it came from, also where the page's last save of it is still on its
            // way (unfinished in emails.mjs). Of somebody signed in whose address is theirs
            // for sure all with it: their own, also where they book for a company.
            if (isCart(b.cartId)) order.cartId = b.cartId;
            await takeCarts(
              c,
              w,
              order.cartId,
              portal.user && portal.login.proven && portal.login.email,
            );
          } else if (
            !isAsked(order) &&
            order.status !== "Canceled" &&
            (fresh || isAsked(before))
          )
            await noOffers(c, w, address);
          const lines = [];
          let button;
          const charge = missingCharge(order),
            // A charge the customer has not heard of yet: a count of the whole order that
            // changed nothing is no news.
            charged = charge !== missingCharge(before || {}),
            pieces = () => [
              charge
                ? "Missing or broken: " +
                  order.missing
                    .filter((m) => m.amount)
                    .map(lineText)
                    .join(", ") +
                  "\nCharge: " +
                  money(w, charge)
                : `The charge for missing or broken ${our.items} was removed.`,
              owed(store, order),
            ];
          if (charged) {
            lines.push(...pieces());
            button = payButton(store, order);
          }
          if (books) order.upfront = dueNow(d.settings, order);
          if (b.op === "request") handOver(store, order);
          let told = false; // whether an email about this goes out
          const tell = async (kind, update, more) => {
              const sent = await send(c, store, kind, {
                o: order,
                values: { update },
                lines,
                button,
                ...more,
              });
              told ||= sent;
              return sent;
            },
            // An email that says the opposite of `kind` is about to be written. If that one
            // has not left, neither has to: it goes, and this says so. `said` stands in it.
            unsaid = async (kind, said = "") =>
              (
                await c.query(
                  `delete from jobs where id=(select id from jobs where space=$1 and booking=$2 and kind=$3
                     and sent is null and tries=0 and state='queued' and position($4 in body)>0 order by created desc limit 1)
                     and sent is null and tries=0`,
                  [w.id, order.id, kind, said],
                )
              ).rowCount > 0,
            // With what did not come back, if that is news (`short`).
            returned = (short) =>
              tell("returned", order.delivery ? "Collected" : "Returned", {
                back: true,
                lines: short ? pieces() : [owed(store, order)],
                button: payButton(store, order),
              });
          // Of a refund that may be a gift only the store says anything.
          const left =
            owed(store, order) ||
            (total(order) <= order.paid && "Nothing is left to pay.");
          // Checkout took the code without a word (codeNote), so they hear why the price rose.
          const off =
            before?.c === order.c &&
            before.code !== order.code &&
            codeNote(w.data, before) &&
            `We took the code ${before.code} off, because it works once for each ${our.person}.`;
          // Handing over an order with nothing to bring back finishes it right away, so go
          // by what was done rather than where the order ended up.
          const step = b.op === "status" ? b.status : order.status;
          if (b.op === "sendQuote") {
            const link = payTo(w, order, "See and accept your quote"),
              { quote } = order;
            if (b.email !== false) {
              const sent = await tell("quoted", "", {
                note: quote.message,
                lines: [
                  "Total: " + money(w, quote.total),
                  order.paid > 0 && "Already paid: " + money(w, order.paid),
                  quote.now > 0 &&
                    quote.now < quote.total &&
                    "To pay after you accept: " + money(w, quote.now),
                  quote.deposit > 0 &&
                    "Security deposit: " + money(w, quote.deposit),
                  "Good until " + longDay(quote.until),
                ],
                button: link,
              });
              need(sent, `This ${our.person} has no email address.`, 400);
            }
            // Only its hash is kept, so this is the one time the store can copy it.
            quoteLink = link.url;
          } else if (order.declined && !before?.declined) {
            if (b.email !== false)
              await tell("refused", "", { note: order.declined.message });
          } else if (b.op === "request") {
            // Anybody can type an address. So many of its quote requests a day are confirmed
            // there, and the page says that to everyone, whichever this one is.
            const theirs = new Set(
                d.people.filter((p) => p.email === address).map((p) => p.id),
              ),
              enough =
                !books &&
                emailSetup(store, "asked").on &&
                d.orders.filter(
                  (o) =>
                    theirs.has(o.c) &&
                    Date.now() - Date.parse(o.asked) < 86400000,
                ).length > COPIES;
            const sent =
              enough ||
              (await (books
                ? // The page they are on can pay, and then the email about that says it all.
                  // This one, with a link that lasts, is for whoever leaves the page.
                  tell("requested", "", {
                    ...toHold(store, order),
                    due: card && afterPaying(order, Date.now() + 10 * 60000),
                  })
                : tell("asked", "", {
                    lines: [
                      "Estimated total: " + money(w, total(order)),
                      order.askDelivery &&
                        "Delivery is not in it yet. We will price it for you.",
                    ],
                  })));
            // The page may only say so when an email really goes out.
            mailed = sent && writes() ? str(b.email) : "";
            await onRequested(c, w, d, order, { b, req });
          } else if (b.op === "credit")
            await tell("credit", "", {
              lines: [owed(store, order) || "This booking is paid in full."],
              button: payButton(store, order),
            });
          else if (b.op === "payment") {
            const { date: on } = order.payments.at(-1),
              what =
                (b.refund ? "Refund: " : "Payment received: ") +
                money(w, Number(b.amount)) +
                // Typed in later than it was paid, or paid back.
                (on === d.today ? "" : " on " + longDay(on));
            // A refund says what is left to pay where the store said that it is.
            const says = !b.refund || b.owed === true,
              { sign, button } = b.refund ? {} : nextStep(store, order),
              // It takes the place of the email about their request, and has what that had.
              first =
                !b.refund &&
                emailSetup(store, "paid").on &&
                (await unsaid("requested"));
            await tell(b.refund ? "refund" : "paid", what, {
              lines: [
                what,
                says && owed(store, order),
                first && depositDue(store, order),
                sign,
              ],
              button: b.refund
                ? says && payButton(store, order)
                : (sign || first) && button,
            });
          } else if (b.op === "charge") {
            const off = b.drop !== undefined,
              { name, amount } = off
                ? before.extras[b.drop]
                : order.extras.at(-1),
              what = name + ": " + money(w, amount);
            if (!(off && (await unsaid("charge", what + "\n"))))
              await tell("charge", off ? "Charge removed" : "Charge added", {
                lines: [what, "Total now: " + money(w, total(order)), left],
                button: payButton(store, order),
              });
          } else if (b.op === "waive") {
            // Whoever was not asked for it hears nothing.
            if (asks(before))
              await tell("charge", "Price lowered", {
                lines: [
                  "Taken off: " + money(w, total(before) - total(order)),
                  "Total now: " + money(w, total(order)),
                  left,
                ],
                button: payButton(store, order),
              });
          } else if (b.op === "extend")
            await tell(
              "extended",
              order.delivery ? "New collection" : "New return",
              {
                lines: [
                  total(before) !== total(order) &&
                    "Total now: " + money(w, total(order)),
                  owed(store, order),
                ],
                button: payButton(store, order),
              },
            );
          // Never handed over after all. Whoever was told that it was reads that now.
          else if (
            step === "Reserved" &&
            ["Out", "Returned"].includes(before?.status)
          ) {
            if (!(await unsaid("out"))) {
              const { rowCount } = await c.query(
                "select 1 from jobs where space=$1 and booking=$2 and kind='out' and (sent is not null or tries>0) limit 1",
                [w.id, order.id],
              );
              if (rowCount) await tell("undone");
            }
          } else if (b.op === "count") {
            // A count that is put right before the email about it left: they hear once, what
            // is true now, or nothing when that is what they knew (`heard`).
            if (charged) {
              const again = await unsaid("returned"),
                knew =
                  again || (await unsaid("missing"))
                    ? order.heard || 0
                    : missingCharge(before);
              order.heard = knew;
              if (again) await returned(charge !== knew);
              else if (charge !== knew) await tell("missing");
            }
          } else if (step === "Reserved") {
            // Saving a booking again without changing it is no news.
            const shown = (o) => sheet(store, o) + o.paid,
              { sign, button } = nextStep(store, order);
            if (before?.status !== "Reserved" || shown(before) !== shown(order))
              await tell(
                "reserved",
                before?.status === "Reserved"
                  ? "Booking updated"
                  : "Booking confirmed",
                {
                  lines: [
                    off,
                    order.paid > 0 && "Already paid: " + money(w, order.paid),
                    owed(store, order),
                    depositDue(store, order),
                    sign,
                  ],
                  button,
                  more: await waitingInvoices(c, store, order),
                },
              );
            await onReserved(c, w, d, order, { before });
          } else if (step === "Out") {
            // Not when somebody only marks it after the order is over.
            if (!markedLate(order) && !(await unsaid("undone")))
              await tell("out", order.delivery ? "Delivered" : "Picked up");
          } else if (step === "Returned" && order.status === "Out") {
            // Part of it is still with them: only a charge is news.
            if (charged) {
              order.heard = missingCharge(before);
              await tell("missing");
            }
          }
          // Filing a finished order away, or taking it out again, is no news either.
          else if (step === "Returned" && before?.status !== "Archived") {
            if (charged || charge || order.heard)
              order.heard = missingCharge(before);
            await returned(charged);
          }
          // Nobody hears that a draft they never knew of is off.
          else if (
            step === "Canceled" &&
            (before?.status !== "Draft" || before.quote || before.agreement)
          )
            await tell("canceled", "", {
              lines: order.paid
                ? [
                    order.raincheck
                      ? "Your " +
                        money(w, savable(order)) +
                        " is saved as a rain check, good until " +
                        longDay(order.raincheck) +
                        ". Contact us to choose a new date."
                      : money(w, order.paid) +
                        " you already paid will not be refunded.",
                  ]
                : [],
            });
          // While the email about their request waits, it goes by what the store changes. One
          // about this change takes its place (stale in emails.mjs), if the store sends that.
          // So does an earlier one, and then it is not written again.
          if (!told && ["Requested", "Reserved"].includes(order.status)) {
            const {
              rows: [was],
            } = await c.query(
              `select due,body from jobs j where space=$1 and booking=$2 and kind='requested' and sent is null and state='queued'
                 and not exists(select from jobs n where n.space=j.space and n.booking=j.booking and n.kind in ('reserved','paid','credit','link')
                   and n.created>j.created and n.state in ('queued','sent','delivered')) limit 1`,
              [w.id, order.id],
            );
            if (was) {
              const more = await waitingInvoices(c, store, order);
              await unsaid("requested");
              const { lines, button } = toHold(store, order),
                // An earlier change can have taken the code off.
                [said] = was.body.match(/^We took the code .+ off, .+$/m) || [];
              await tell("requested", "", {
                lines: [
                  off || (before?.c === order.c && !order.code && said),
                  ...lines,
                ],
                button,
                more,
                due: was.due,
              });
            }
          }
          // The same pieces again, with a charge the office decided on, are no news.
          if (
            b.crew &&
            order.missing?.length &&
            b.op === "status" &&
            lacking(order) !== lacking(before)
          ) {
            const short = shortages(
              d,
              order.missing.map((m) => m.id),
            );
            await notifyOwners(
              c,
              { ...w, data: d },
              `Missing or broken ${our.items} · order #` + order.id,
              [
                staffUser.email +
                  " counted order #" +
                  order.id +
                  " back in. Missing or broken: " +
                  order.missing.map(lineText).join(", ") +
                  ".",
                order.missing.some((m) => m.amount == null)
                  ? `The ${our.person} has not been charged` +
                    (charge ? " for all of it" : "") +
                    ". Open the order to set a charge."
                  : charge
                    ? `The ${our.person} is charged ${money(w, charge)} for it, at the price you set before.`
                    : `The ${our.person} is not charged for it, as you decided before.`,
                ...(short.length
                  ? [
                      "",
                      "These pieces are out of your stock, and upcoming orders need them:",
                      ...short.map(
                        ({ o, line, have }) =>
                          "Order #" +
                          o.id +
                          " on " +
                          fullDay(o.start) +
                          " needs " +
                          lineText(line) +
                          "; you have " +
                          have +
                          ".",
                      ),
                    ]
                  : []),
                "",
                "Open it in Relay: " + process.env.RELAY_ORIGIN + "/#Orders",
              ].join("\n"),
              owners,
            );
          }
          if (b.op === "request") {
            const { today } = clock(w),
              // The quote requests of today, with this one.
              many = books
                ? 0
                : d.orders.filter(
                    (o) =>
                      o.asked &&
                      Date.now() - Date.parse(o.asked) < 90000000 &&
                      clock(w, Date.parse(o.asked)).today === today,
                  ).length,
              buyer = d.people.find((p) => p.id === order.c) || {};
            if (many === MANY_QUOTES + 1)
              await notifyOwners(
                c,
                store,
                "More than " + MANY_QUOTES + " quote requests today",
                "Relay does not email you about each quote request any more today. They are all in Relay, on the Orders page under Quote requests: " +
                  process.env.RELAY_ORIGIN +
                  "/#Orders",
                owners,
              );
            if (many <= MANY_QUOTES)
              await notifyOwners(
                c,
                { ...w, data: d },
                (books ? "New booking request #" : "New quote request #") +
                  order.id,
                [
                  facts({ ...w, data: d }, order),
                  "",
                  [buyer.name, buyer.phone, buyer.email]
                    .filter(Boolean)
                    .join(" · "),
                  (books ? "Total " : "Estimated total ") +
                    money(w, total(order)),
                  codeNote(d, order) || null,
                  order.askDelivery &&
                    "Delivery is not priced yet: " + order.askDelivery,
                  placeNote(order),
                  ...answerFacts(w, order),
                  order.note && "Note: " + order.note,
                  "",
                  "Open it in Relay: " + process.env.RELAY_ORIGIN + "/#Orders",
                ]
                  .filter((v) => typeof v === "string")
                  .join("\n"),
                owners,
              );
          }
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
        await saveStore(c, w, d);
        if (b.op === "product" && b.id && !b.remove) {
          const of = (v) => v.products.find((p) => p.id === b.id).category;
          if (respelled(of(w.data), of(d))) {
            // The role of this page may not read announcements (boundary.mjs).
            await c.query("RESET ROLE");
            await sameAudience(c, w.id, w.data.products, of(d));
            await scope(c, w.id);
          }
        }
        if (resetTest)
          await c.query("update spaces set config=config-'test' where id=$1", [
            w.id,
          ]);
        await audit(
          c,
          w.id,
          staffUser?.email || "Store",
          b.op +
            (b.id
              ? " #" + b.id + dated(w.data, d, b)
              : b.op === "assign"
                ? " #" + [...new Set(b.jobs.map((v) => v.id))].join(", #")
                : b.op === "sequence"
                  ? " " + b.day
                  : ""),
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
      if (
        b.id &&
        [
          "payment",
          "status",
          "order",
          "deposit",
          "credit",
          "count",
          "charge",
          "extend",
          "waive",
          "paidOn",
        ].includes(b.op)
      ) {
        const o = w.data.orders.find((o) => o.id === b.id);
        need(
          !b.crew || crewOrders(w.data, staffUser).includes(o),
          "Order unavailable.",
        );
        need(
          !b.crew ||
            b.op !== "status" ||
            crewSees(
              w.data,
              staffUser,
              o,
              b.status === "Out" ? "out" : "back",
            ) ||
            // Nobody marked the delivery, and they stand there to collect it.
            (b.status === "Out" &&
              o.end <= clock(w).today &&
              crewSees(w.data, staffUser, o, "back")),
          "Another crew has this job.",
        );
        // Their own tap got through although the answer never reached them, or a colleague
        // was first.
        need(
          !b.crew ||
            b.op !== "status" ||
            !(b.status === "Out" ? ["Out", "Returned"] : ["Returned"]).includes(
              o.status,
            ),
          "Order #" +
            b.id +
            " is already marked " +
            (b.status === "Out" ? "delivered" : "collected") +
            ".",
          409,
        );
        need(
          !b.crew || b.seen === undefined || b.seen === crewMark(o),
          "The office changed this order. Look at it again.",
          409,
        );
        need(
          !o?.awaiting,
          `Relay is waiting for ${cardsBy(o?.awaiting?.pi)}'s answer about this order. Try again in a few minutes.`,
          409,
        );
        // Things come and go while the customer has a card page open, and a crew cannot close
        // that page. The office closes one for a deposit before an order is over.
        const passes =
          b.op === "status" &&
          (b.status === "Out" ||
            (b.status === "Returned" && (b.crew || !o?.checkout?.hold)));
        need(
          (!o?.checkout || passes) &&
            (!o?.authorization ||
              (b.status !== "Canceled" &&
                b.op !== "deposit" &&
                b.op !== "order")),
          o?.checkout
            ? openLink(b.crew)
            : `A deposit is held on the ${our.whose("person")} card. Release or capture it under Security deposit first.`,
          409,
        );
        if (b.refund)
          need(
            !o?.cardPaid || b.amount <= mostByHand(o, b.apart),
            "What came by card goes back to the card. The owner does that under Payment on the order.",
            409,
          );
      }
      let d = lend(w);
      if (w.plan === "Starter")
        Object.defineProperty(d, "automationsDisabled", { value: true });
      Object.defineProperty(d, "ownContracts", { value: contractKinds(w) });
      // The store's own date and time, which are not always the server's.
      const { today, now } = clock(w);
      Object.defineProperties(d, {
        today: { value: today },
        now: { value: now },
        // A crew is not told who the customers of others are.
        nameless: { value: !!b.crew },
      });
      // The country of its postal codes, and how far one is from where the crews start.
      const land = landOf(w);
      Object.defineProperty(d, "geo", {
        value: {
          land,
          far: (zip) => farFrom(land, d.settings, zip),
          problem: () => milesProblem({ config: w.config, data: d }),
        },
      });
      init(d);
      const portal = await accounts(c, d, req, w.slug);
      // The same request once more, because the answer to it got lost on its way (Cart.jsx).
      // It stays one, and they get that answer now. `asks` only wants to know.
      const again =
        shop &&
        b.op === "request" &&
        isOnce(b.once) &&
        d.orders.find((o) => o.once === hash(b.once));
      need(again || !b.asks, "We do not have this request.", 404);
      if (again) {
        const store = { ...w, data: d };
        handOver(store, again);
        if (
          writes() &&
          emailSetup(store, again.asked ? "asked" : "requested").on
        )
          mailed = d.people.find((p) => p.id === again.c)?.email || "";
      }
      if (shop && actions.includes(b.op)) {
        // From the list of their bookings to the page where they accept, sign and pay.
        if (b.op === "payPage") {
          const o =
            portal.user &&
            d.orders.find(
              (v) => v.id === b.id && ownRecords(d, portal).includes(v.c),
            );
          need(
            o &&
              // A quote that was sent to them is read and accepted there too.
              (o.status === "Draft"
                ? canAccept({ ...w, data: d }, o)
                : o.status !== "Canceled"),
            "This booking is not open any more.",
            404,
          );
          const url = payLink(w, o);
          await saveStore(c, w, d);
          return reply({ url });
        }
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
      if (shop && post && !again) {
        check(
          !blocked &&
            !(
              b.op === "request" &&
              d.settings.accounts === "Checkout" &&
              !portal.user
            ),
          "Sign in to continue.",
          "account",
        );
        if (portal.user) {
          b.email = portal.user.email;
          b.name = portal.user.name;
        }
      }
      if (
        shop &&
        post &&
        !again &&
        portal.user &&
        ["cartHold", "dropHold", "request"].includes(b.op)
      ) {
        d.holds = (d.holds || []).filter((h) => h.c !== portal.user.id);
      }
      if (["cartHold", "dropHold"].includes(b.op)) {
        need(portal.user, `Sign in to hold ${our.items}.`);
        if (b.op === "cartHold") {
          const { start, end, timed, fromTime, toTime } = b;
          need(
            d.settings.quotes !== "Instead",
            `This store prices each ${our.booking} first. Ask for a quote.`,
            400,
          );
          need(
            d.settings.open &&
              /^\d{4}-\d\d-\d\d$/.test(start) &&
              /^\d{4}-\d\d-\d\d$/.test(end) &&
              start >= d.today &&
              duration(b) > 0 &&
              billDays(b) <= 365,
            "Choose valid dates, 365 days at most.",
            400,
          );
          const shut = restriction(d.settings, start, end, b, d.now);
          need(!shut, shut, 400);
          need(
            Array.isArray(b.lines) &&
              b.lines.length &&
              new Set(b.lines.map((l) => l.id)).size === b.lines.length,
            `Select ${our.things}.`,
            400,
          );
          mustDeliver(d, b);
          const full = crowded(d, { ...b, quote: false });
          need(!full, full, 400);
          const lines = b.lines.map((l) => {
            const p = d.products.find((p) => p.id === l.id && p.visible),
              qty = number(l.qty, 1, 9999);
            need(
              p &&
                left(d, p, start, end, null, {
                  timed,
                  fromTime,
                  toTime,
                  delivery: !!b.delivery,
                }) >= qty,
              `${our.Thing} unavailable.`,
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
            delivery: !!b.delivery,
            // What they chose before an item made it a delivery (app/cart.js).
            ...(b.delivery && b.chose === false && { chose: false }),
            lines,
            until: Date.now() + 600000,
          });
        }
        d.rev++;

        await save(d, portal);
        return reply({});
      }
      let id = again?.id,
        clash;
      if (b.op === "estimate") {
        check(!d.settings.noCodes, "Store coupons are disabled.");
        const r = {
          ...b,
          extras: [],
          c: portal.user?.id || null,
          codeBefore: !isTheirs(portal),
          id: null,
          fee: 0,
          feeName: "Delivery",
          code: str(b.code).toUpperCase(),
          lines: b.lines.map((l) => {
            const p = d.products.find((p) => p.visible && p.id === l.id);
            check(p, `${our.Thing} missing.`);
            return { id: p.id, ...terms(p), qty: number(l.qty, 1, 9999) };
          }),
        };
        mustDeliver(d, b);
        check(duration(r) > 0, "Choose valid dates.");
        r.extras = answerLines(
          readAnswers(d.settings, r, b.answers, {}),
          r.lines,
        );
        if (b.delivery) r.fee = trip(d, b.zip, r).fee || 0;
        priceOrder(d, r, true);

        return reply({ discount: r.discount });
      }
      // Staff ask while they type an order, and the owner also about a start that is not
      // saved yet.
      if (b.op === "distance")
        return reply({
          distance:
            staffUser.kind === "Owner" && b.from !== undefined
              ? distance(land, b.from, b.zip)
              : d.geo.far(b.zip),
        });
      if (again) {
        d.rev++;
        await saveStore(c, w, d);
      } else if (post) {
        // These say what a job is, whatever else changed meanwhile, so that two crews and
        // the office can work at the same time. A crew sends what it saw of the order.
        const alone =
          ["assign", "sequence"].includes(b.op) ||
          (b.crew && b.op === "status" && b.seen !== undefined);
        if (!shop && !alone && b.rev !== d.rev)
          return reply(
            {
              error: "Orders or settings changed. Refresh before saving.",
              // The page looks whether that matters to what it sends (app/same.js).
              changed: true,
            },
            409,
          );
        if (b.op === "settings") Object.assign(b, wholeForm(d, b));
        if (b.op === "trialOrder" && !shop) {
          need(staffUser.kind === "Owner");
          const p = d.products.find((p) => p.visible);
          need(p, "Add a visible product.", 400);
          d.settings.open = true;
          // Delivery areas have order minimums the sample item may not reach.
          d.settings.areas = [];
          d.settings.miles = null;
          // What a day has left, and whether the store prices each rental itself, say
          // nothing about whether its checkout works.
          d.settings.limit = null;
          d.settings.quotes = "Off";
          // There is no photo to send with a test booking.
          d.settings.questions = questionsOf(d.settings).filter(
            (q) => q.kind !== "Photo",
          );
          const { opens, closes } = d.settings,
            delivery = d.settings.deliveryOnly || p.deliveryOnly,
            lines = [{ ...p, qty: 1 }],
            answers = sampleAnswers(d.settings, { lines, delivery });
          const testId = mutate(
            d,
            {
              op: "request",
              name: "Test booking",
              email: "test@example.com",
              phone: "5550100",
              start: b.start,
              end: b.end,
              ...(asksTimes(d)
                ? {
                    timed: true,
                    fromTime: opens || "10:00",
                    toTime: closes || "16:00",
                  }
                : {}),
              ...(delivery ? { delivery: true, address: "Test address" } : {}),
              lines,
              accepted: true,
              answers,
              charges: answerCharge(
                readAnswers(d.settings, { lines, delivery }, answers),
                lines,
              ),
            },
            true,
            null,
            // It can be for today at any hour.
            d.today,
          );
          const order = d.orders.find((o) => o.id === testId);
          const test = {
            item: p.name,
            at: new Date(),
            rate: total(order),
            // What the price is made of: sample answers and tax add to it.
            parts: [
              ...order.lines.map((l) => [lineText(l), lineTotal(l, order)]),
              ...(order.extras || []).map((l) => [l.name, l.qty * l.amount]),
              [order.feeName || "Delivery", order.fee || 0],
              ["Discount", -(order.discount || 0)],
              ["Tax", tax(order)],
            ].filter(([, amount], i) => !i || amount),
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
          const p = d.people.find((v) => v.id === b.id),
            address = (v) => str(v, 300).toLowerCase(),
            // A guest who booked three times is on the list three times. The same rule as
            // on the customer's page, so the question there names who goes.
            theirs = d.people.filter((v) => p && personKey(v) === personKey(p)),
            ids = theirs.map((v) => v.id),
            logins = (
              await c.query(
                "select cid,email from clients join membership on login=cid where customer=any($1::int[])",
                [ids],
              )
            ).rows,
            values = (list) => [...new Set(list.filter(Boolean))],
            // Everything this person is known by. Whatever else is kept about customers
            // is deleted by these.
            gone = {
              ids,
              orders: d.orders.filter((o) => ids.includes(o.c)),
              emails: values(
                [...theirs, ...logins].map((v) => address(v.email)),
              ),
              phones: values(theirs.map((v) => v.phone)),
            };
          const waits = gone.orders.find(stillOwed);
          need(
            !waits,
            `A card refund on order #${waits?.id} failed, and they still wait for the money. Settle that on the order first.`,
            409,
          );
          need(
            p &&
              !d.holds?.some((h) => gone.ids.includes(h.c)) &&
              !gone.orders.some(
                (o) =>
                  active(o) ||
                  o.checkout ||
                  o.awaiting ||
                  o.held ||
                  (o.status === "Canceled"
                    ? rainCheck(o, d.today) > 0
                    : o.paid > 0 &&
                      !["Returned", "Archived"].includes(o.status)),
              ),
            "Resolve open bookings and balances first.",
            409,
          );
          const cids = logins.map((v) => v.cid);
          await c.query(
            "delete from messages where cid=any($1::int[]) or lower(email)=any($2::text[])",
            [[...cids, ...gone.ids], gone.emails],
          );
          for (const table of ["visitors", "clients"])
            await c.query(
              "delete from " + table + " where cid=any($1::int[])",
              [cids],
            );
          await c.query(
            "delete from membership where customer=any($1::int[])",
            [gone.ids],
          );
          await c.query(
            "delete from maildetail where code not in(select code from messages)",
          );
          // Also what went to an address they had before.
          await c.query(
            "delete from jobs where space=$1 and (lower(recipient)=any($2::text[]) or customer=any($3::int[])) and subject not like 'Relay · %'",
            [w.id, gone.emails, gone.ids],
          );
          // And what the owners were told about these orders, once they have it.
          await c.query(
            "delete from jobs where space=$1 and kind is null and sent is not null and substring(subject from '#([0-9]{1,9})$')::int=any($2::int[])",
            [w.id, gone.orders.map((o) => o.id)],
          );
          await forgetContacts(c, w.id, gone.emails);
          await forgetTexts(c, w, gone);
          await c.query(
            "delete from carts where space=$1 and email=any($2::text[])",
            [w.id, gone.emails],
          );
          await c.query("RESET ROLE");
          await forgetCustomers(c, w.id, gone.ids);
          await scope(c, w.id);
          await c.query(
            "delete from media where space=$1 and booking=any($2::int[])",
            [w.id, gone.orders.map((o) => o.id)],
          );
          d.people = d.people.map((v) =>
            gone.ids.includes(v.id)
              ? {
                  id: v.id,
                  name: "Removed customer " + v.id,
                  email: "",
                  phone: "",
                  discount: 0,
                  // One person still, for the reports. The lowest number: a new customer
                  // never gets it while another of these records is there.
                  ...(ids.length > 1 ? { same: Math.min(...ids) } : {}),
                }
              : v,
          );
          gone.orders.forEach(unnamed);
          // What is final keeps what it prints. The rest of the order it was made from goes.
          d.documents = d.documents.filter(
            (v) => !gone.ids.includes(v.order.c) || v.final,
          );
          for (const { kind, order } of d.documents) {
            if (!gone.ids.includes(order.c)) continue;
            const { extras, fields = [] } = order;
            Object.assign(unnamed(order), {
              extras,
              fields: fields.filter((f) => f.show.includes(kind)),
            });
          }
        } else if (shop || !(await portal.admin(b))) {
          if (!shop && b.op === "product" && !b.remove)
            b.photos = await itemPhotos(c, w.id, b.photos);
          id = mutate(d, b, shop, portal);
          // Nobody pays more by card than the order comes to by now.
          const link = !shop && w.data.orders.find((o) => o.id === b.id),
            now = link?.checkout && d.orders.find((o) => o.id === b.id);
          need(
            !now ||
              b.op !== "status" ||
              now.checkout.hold ||
              total(now) >= total(link) ||
              total(now) - now.paid >= now.checkout.amount,
            openLink(b.crew),
            409,
          );
          // The bookings this got in the way of, for whoever saved it.
          if (!shop && ["settings", "product"].includes(b.op) && !b.remove) {
            const list = clashes(w.data, d);
            if (list.length) clash = list;
          }
          // The photos of the answers go with the booking. One that is not theirs to use
          // undoes the booking too.
          if (shop)
            for (const a of d.orders[0].answers)
              await claim(c, w.id, a.files, id, a.ask);
          // What somebody signed in typed at checkout is their number from now on. The store
          // calls it, and texts go to it.
          if (shop && portal.user && str(b.phone))
            portal.user.phone = str(b.phone, 40);
        }
        if (d.products.length > w.data.products.length)
          checkUsage(w, d.products.length);
        d.rev++;
      }
      const profile = shop ? portal.profile() : null;
      if (profile)
        profile.marketing = await accountOffers(c, { ...w, data: d }, portal);
      if (profile) {
        const files = await customerFiles(c, w.id, ownRecords(d, portal));
        for (const o of profile.orders) {
          const order = d.orders.find((v) => v.id === o.id);
          o.files = files[o.id] || [];
          // What they still have to do for it, on the page of a pay link.
          o.sign = canSign({ ...w, data: d }, order);
          o.pay = !!payButton({ ...w, data: d }, order);
          o.accept = canAccept({ ...w, data: d }, order);
        }
      }
      const staff = shop
        ? null
        : {
            ...(staffUser.kind === "Owner"
              ? await portal.staff()
              : { clients: [], outbox: [] }),
            workspace: {
              ...staffUser,
              // The Connections page, for those who have it: what needs attention there.
              connections,
              // Its own day is what a payment is dated by, wherever staff are.
              zone: w.prefs.zone || "America/New_York",
              // How texts are doing: null for a store that never connected a number.
              texts: texts && texts.state !== "off" ? texts.state : null,
              // Customers' names went to QuickBooks: said before one is anonymized.
              ...(inBooks ? { quickbooks: true } : {}),
              slug: w.slug,
              connected: !!cardsNow(w.prefs),
              ...cardsFor(w.prefs),
              // The owner collects payments without cards.
              ...(staffUser.kind === "Owner" && {
                offline: !!w.config.offline,
              }),
              signing: signing(),
              agreements: !!w.prefs.agreements,
              // Which of these emails go out, for the questions before they do.
              tells: ["out", "returned"].filter(
                (kind) => emailSetup({ ...w, data: d }, kind).on,
              ),
              // Documents that print the store's own contracts (owner and managers).
              contracts: ["Owner", "Manager"].includes(staffUser.kind)
                ? contractKinds(w)
                : [],
              privateStore: w.config.published === false,
              // The Emails page; its own route checks this too (server/email-pages.mjs).
              emails: ["Owner", "Manager"].includes(staffUser.kind),
              // The Visitors page (server/stats.mjs).
              visitors:
                ["Owner", "Manager"].includes(staffUser.kind) && counts(w),
              plan: w.plan,
              // What stands on the store's papers.
              contact: { address: w.config.address, phone: w.config.phone },
              // Owners read it all along, the others when nothing can be saved any more.
              standing: (staffUser.kind === "Owner" || ending?.over) && ending,
              postal: postalOf(w),
              country: homeOf(w),
              // Customers get no delivery price: for those who can do something about it.
              priceless:
                ["Owner", "Manager"].includes(staffUser.kind) &&
                d.geo.problem(),
            },
          };

      if (!again) await save(d, portal);
      // After saving: what they just ticked counts.
      if (profile) {
        const phone = texts && numberOf(w, profile.phone),
          { on, stopped } = ownAnswer(
            phone && (await consentOf(c, w.id, phone)),
            ownRecords(d, portal),
          ),
          number = phoneText(texts?.data.number);
        profile.texts = {
          on,
          // Only they can undo that, from their phone.
          stopped: stopped ? number : "",
          ...(on && number ? { start: number } : {}),
        };
      }
      if (blocked)
        return reply({
          settings: {
            ...storeSettings(d.settings),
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
                ...storeSettings(d.settings, d.products),
                siteDesign,
                siteKey: d.settings.captcha ? site() : "",
              },
              // Where the store is: the page works out what is left of its day.
              zone: w.prefs.zone || "America/New_York",
              signup: signupView({ ...w, data: d }, d.today),
              remember: cartView({ ...w, data: d }),
              texts: consentWords(w, texts),
              country: homeOf(w),
              visits,
              profile,
              kits: d.settings.crossSell
                ? d.kits
                    .filter((k) =>
                      k.ids.every((id) =>
                        d.products.some((p) => p.visible && p.id === id),
                      ),
                    )
                    .map(({ id, name, ids, counts }) => ({
                      id,
                      name,
                      ids,
                      counts,
                    }))
                : [],
              products: d.products
                .filter((p) => p.visible)
                .map(
                  ({
                    barcode,
                    internal,
                    replace,
                    prep,
                    related,
                    relatedKits,
                    lots,
                    photoStuck,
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
              blocks: d.blocks.map(({ start, end, whole, lines }) => ({
                start,
                end,
                whole,
                lines,
              })),
              limit: limitView(
                {
                  ...d,
                  // Their own hold does not take their own place.
                  holds: (d.holds || []).filter((h) => h.c !== portal.user?.id),
                },
                { today: d.today },
              ),
              // How a request here goes on, for what the page says before and after it.
              requests: {
                hours: w.prefs.hours || 24,
                cards: !!cardsNow(w.prefs),
                ...cardsFor(w.prefs),
                sign: !!w.prefs.agreements && signing(),
              },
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
                  delivery: !!o.delivery,
                  // Only what is late is away for longer than it was booked.
                  ...(isLate(o, d.now)
                    ? { status: "Out", late: true }
                    : { status: "Reserved" }),
                  lines: o.lines
                    .filter(
                      (l) =>
                        !l.gone &&
                        stillQty(l) &&
                        d.products.some((p) => p.visible && p.id === l.id),
                    )
                    .map((l) => ({ id: l.id, qty: stillQty(l) })),
                })),
              receipt: id,
              // What the page may show of it, in the figures it was saved with (sums.js).
              sent:
                post && b.op === "request"
                  ? sentOf(again || d.orders[0])
                  : undefined,
              // Whether they changed something since they sent it the first time.
              older: (again && !b.asks && !sameJob(b, again)) || undefined,
              // A request for a quote, and the address its email went to.
              asked:
                (post && !!(again || b)[again ? "asked" : "quote"]) ||
                undefined,
              mailed,
              mine,
              card,
              owes,
              sign,
            }
          : staffUser.kind === "Crew"
            ? crewView(d, {
                workspace: staff.workspace,
                staff: staffUser,
                logo: siteDesign.logo || undefined,
                route: routeFacts(w, d, crewOrders(d, staffUser)),
                files: await fileCounts(c, w.id, crewKinds),
                texts: await onwayView(
                  c,
                  { ...w, data: d },
                  crewOrders(d, staffUser),
                ),
              })
            : {
                ...d,
                ...staff,
                quoteLink,
                clash,
                route: routeFacts(w, d, d.orders),
                files: await fileCounts(c, w.id),
                // Who can be told that somebody is on the way, and who was.
                onway: await onwayView(c, { ...w, data: d }, d.orders),
                expiring: await expiring(c, w.id, d),
              },
      );
    };
    const view = async () => {
      seen = wanted && (await look(wanted));
      return tx(answer);
    };
    // Strangers all see the same.
    if (
      shop &&
      !post &&
      !req.nextUrl.searchParams.has("preview") &&
      !(wanted && (await knownVisitor(req, slug, wanted)))
    )
      return new Response(
        await forAll(wanted, async () => ({
          body: await (await view()).text(),
          until: lapses(seen.data),
        })),
        {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        },
      );
    const response = looks
      ? await view()
      : await inTurn(wanted, () => tx(answer), req.signal);
    // The booking stands, whatever becomes of this.
    if (typed && response.status < 400)
      await typedNumber(req, ...typed).catch((e) =>
        console.error("Texts: a number was not counted", e.code || e.name),
      );
    return response;
  } catch (e) {
    return failure(e);
  }
}
export { handle as GET, handle as POST };
