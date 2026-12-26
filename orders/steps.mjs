// A random store and what can happen to its orders, for orders-test.mjs: every step that the
// staff, the owner, a customer, Stripe, Square or the calendar takes, offered when the page offers its
// button and sent as the page sends it.
import {
  applies,
  answerCharge,
  questionsOf,
  readAnswers,
} from "../app/questions.js";
import {
  asks,
  comesBack,
  date,
  missingCharge,
  missingDue,
  mostOff,
  paidFor,
  returnable,
  savable,
  terms,
  total,
  typed,
} from "../app/lib.js";
import { cardsNow, setCards } from "../app/cards.js";
import { withEnd, withoutCharge } from "../app/ops.js";
import {
  failedRefunds,
  mostByHand,
  stillOwed,
  toLook,
} from "../app/refunds.js";
import * as company from "./company.mjs";
import {
  asksAgain,
  clock,
  data,
  db,
  money,
  open,
  staff,
  visitor,
} from "./store.mjs";

const today = () =>
    new Date().toLocaleDateString("sv-SE", { timeZone: process.env.TZ }),
  due = (o) => total(o) - o.paid,
  cash = (n) => "$" + (n / 100).toFixed(2),
  square = company.bySquare;
// ---- The store
const items = [
    { name: "Chair", basis: "Daily", rate: 1000 },
    { name: "Tent", basis: "Fixed", rate: 25000 },
    { name: "Lights", basis: "Daily", rate: 333, unit: "foot" },
    { name: "Balloons", basis: "Fixed", rate: 1999, keep: true },
    { name: "Setup crew", basis: "Fixed", rate: 12000, service: true },
  ],
  coupons = [
    { name: "PCT", kind: "Percentage", value: 1500 },
    { name: "FIX", kind: "Fixed", value: 1500 },
    {
      name: "SEATS",
      kind: "Percentage",
      value: 1000,
      scope: "Specific collections",
      ids: [1],
    },
    { name: "MIN", kind: "Percentage", value: 1000, minimum: 30000 },
  ],
  yes = { kind: "Yes or no", when: "Always", items: [], options: [] },
  stairs = {
    ...yes,
    id: "stairs",
    ask: "Stairs?",
    charge: { amount: 4500, each: false },
  },
  sashes = {
    ...yes,
    id: "sash",
    ask: "Sashes?",
    when: "Items",
    items: [1],
    charge: { amount: 150, each: true },
  },
  traits = ({ chance, pick }) => ({
    exempt: chance() < 0.25,
    noDiscount: chance() < 0.2,
    deposit: pick([0, 1500, 20000]),
    replace: pick([0, 2000, 4550]),
  }),
  policy = ({ pick }) => {
    const [policy, amount] = pick([
        ["No deposit", 0],
        ["Fixed amount", 5000],
        ["Percentage", 2500],
        ["Product deposits", 0],
      ]),
      [upfront, upfrontAmount] = pick([
        ["Full amount", 0],
        ["Percentage", 2500],
        ["Nothing", 0],
      ]);
    return { policy, amount, upfront, upfrontAmount };
  };
// Stripe takes the cards of the store that begins, or Square, or the owner has both (`by`).
export function begin(d, more, by = "Stripe") {
  open({
    settings: {
      name: "Shop",
      email: "s@example.com",
      open: true,
      currency: "USD",
      delivery: true,
      deliveryFee: 2500,
      taxDelivery: d.chance() < 0.6,
      tax: d.pick([10, 0, 8.875, 7.25]),
      autoReserve: d.chance() < 0.5,
      questions: d.pick([[], [stairs], [sashes]]),
      ...policy(d),
    },
    products: items.map((p, i) => ({
      id: i + 1,
      stock: 900,
      visible: true,
      ...p,
      ...traits(d),
      ...(p.service && { stock: 0, deposit: 0, replace: 0 }),
    })),
    people: ["Ava", "Ben", "Cleo"].map((name, i) => ({
      id: i + 1,
      name,
      email: name.toLowerCase() + "@example.com",
      discount: i === 1 ? d.pick([0, 1000]) : 0,
      ...(i === 2 && { depositPolicy: "Percentage", customerAmount: 5000 }),
      tags: "",
    })),
    groups: [{ id: 1, name: "Seats", ids: [1, 4] }],
    coupons: coupons.map((v, i) => ({
      id: i + 1,
      scope: "All products",
      ids: [],
      stack: true,
      minimum: 0,
      start: "",
      end: "",
      once: false,
      limit: 0,
      enabled: true,
      ...v,
    })),
    ...more,
  });
  const { prefs } = db.w;
  if (by === "Square") {
    delete prefs.account;
    prefs.ready = false;
  }
  if (by !== "Stripe") setCards(prefs, { choice: "square", square: true });
}
// ---- The order form
const linesOf = ({ int, pick }) =>
    [...new Set([pick(items), pick(items)].slice(0, int(1, 2)))].map((p) => ({
      id: items.indexOf(p) + 1,
      qty: pick([1, 3, 10]),
    })),
  delivered = ({ pick }) => ({
    delivery: true,
    address: "1 Elm St",
    zip: "10001",
    fee: pick([2500, 7999]),
    feeName: pick(["Delivery", "Cleaning"]),
  }),
  answersTo = ({ pick }, r) =>
    questionsOf(data().settings)
      .filter((q) => applies(q, r))
      .map((q) => ({ q: q.id, value: pick(["Yes", "Yes", "No"]) }));
function fresh(d) {
  const from = d.pick([0, 0, 1, 2]),
    start = date(from, today());
  return {
    start,
    end: date(d.int(1, 5), start),
    timed: false,
    fee: 0,
    feeName: "",
    delivery: false,
    address: "",
    zip: "",
    extras: [],
    note: "",
    lines: linesOf(d),
    ...(d.chance() < 0.35 && delivered(d)),
  };
}
// An order as Edit order sends it.
export const form = (o, more) => ({
  ...o,
  op: "order",
  draft: o.status === "Draft",
  extras: (o.extras || []).filter((l) => !l.answer),
  answers: [],
  ...more,
});
// What somebody changes there, and whether that takes something new at today's price.
const changes = {
  "the note": ({ int }) => ({ note: "Call first " + int(1, 9) }),
  "how many": ({ int, pick }, o) => {
    const at = int(0, o.lines.length - 1),
      { qty } = o.lines[at],
      more = pick([qty + 1, Math.max(1, qty - 1), 5]);
    return {
      lines: o.lines.map((l, i) => (i === at ? { ...l, qty: more } : l)),
    };
  },
  "a later charge": ({ pick }, o) => {
    const gone = pick([null, ...(o.extras || []).filter((l) => l.after)]);
    return gone && { extras: o.extras.filter((l) => l !== gone && !l.answer) };
  },
  "one item less": (d, o) => o.lines[1] && { lines: o.lines.slice(1) },
  "the end": ({ int }, o) => ({ end: date(int(1, 6), o.start) }),
  "the discount": ({ pick }) =>
    pick([
      { fixedMode: false, pct: 1000 },
      { fixedMode: true, fixed: 2000 },
      { fixedMode: false, pct: 0 },
    ]),
  "a new item": (d, o) => {
    const [l] = linesOf(d);
    return (
      !o.lines.some((v) => v.id === l.id) && {
        lines: [...o.lines, l],
        renewed: true,
      }
    );
  },
  "the delivery": (d) => ({ ...delivered(d), renewed: true }),
  "the coupon": ({ pick }) => ({
    code: pick(["", ...coupons.map((v) => v.name)]),
    renewed: true,
  }),
  "today's prices": () => ({ today: true, renewed: true }),
};

// ---- The steps: [how often, which orders have it (none for a step of the store itself), what
// it does]. That is {say, send, …}, where `same` says that the price stays, `may` is a
// refusal that says what to do first, and the rest is for rules.mjs.
const free = (o) => !o.checkout && !o.awaiting,
  editable = (o) =>
    ["Requested", "Draft", "Reserved"].includes(o.status) &&
    free(o) &&
    !o.authorization,
  gone = (o) => ["Out", "Returned"].includes(o.status) && free(o),
  live = (o) => free(o) && !["Canceled", "Draft"].includes(o.status),
  // Whether they still have to pay what goes back. Pages from before did not ask.
  said = ({ pick }) => pick([true, false, undefined]),
  says = (owed) =>
    owed === undefined ? "no word on it" : owed ? "still owed" : "not owed",
  part = ({ chance, int }, most) => (chance() < 0.5 ? int(1, most) : most),
  // The day staff choose for money that changed hands, and mostly they leave it alone.
  dayOf = ({ chance, int }) =>
    chance() < 0.3 ? date(-int(0, 9), today()) : "",
  on = (day) => (day ? " on " + day : ""),
  tooEarly = /cannot have gone back then|would have been there by then/,
  prices =
    /is paid\. Refund|needs at least|is for dates|cannot be combined|No eligible items|not active|Release the current deposit|Prices, tax or discounts changed/,
  countOf = ({ chance, int, pick }, o) =>
    o.lines.filter(comesBack).flatMap((l) => {
      const was = o.missing?.find((m) => m.id === l.id),
        qty = chance() < 0.5 ? int(0, Math.min(l.qty, 3)) : was?.qty || 0,
        amount = pick([was?.amount ?? 2000, 0, 2000, 777]);
      return qty ? [{ id: l.id, qty, amount }] : [];
    }),
  lost = (list) =>
    list.map((m) => `${m.qty} at ${cash(m.amount)}`).join(", ") || "nothing",
  settings = (say, more) => ({
    say: "Settings: " + say,
    change: () => Object.assign(data().settings, more),
  });
export const steps = {
  book: [
    2,
    null,
    (d) => {
      const r = fresh(d),
        code = d.chance() < 0.4 ? d.pick(coupons).name : "",
        c = d.int(1, 3),
        cut = d.pick([{}, {}, { pct: 1000 }, { fixedMode: true, fixed: 1234 }]);
      return {
        say: `book ${JSON.stringify(r.lines)} from ${r.start} to ${r.end} for customer ${c}, ${code || "no coupon"}, ${JSON.stringify(cut)}`,
        may: prices,
        send: () =>
          staff({
            op: "order",
            c,
            code,
            draft: d.chance() < 0.15,
            answers: answersTo(d, r),
            ...cut,
            ...r,
          }),
      };
    },
  ],
  request: [
    0.7,
    null,
    (d) => {
      const r = { ...fresh(d), fee: 0, feeName: "" },
        lines = r.lines.map((l) => ({
          ...terms(data().products[l.id - 1]),
          ...l,
        })),
        answers = answersTo(d, r),
        read = readAnswers(data().settings, { ...r, lines }, answers);
      return {
        say: `a visitor books ${JSON.stringify(r.lines)} from ${r.start} to ${r.end}`,
        send: () =>
          visitor({
            op: "request",
            name: "Guest",
            email: "guest@example.com",
            accepted: true,
            ...r,
            lines,
            answers,
            charges: answerCharge(read, lines),
          }),
      };
    },
  ],
  edit: [
    5,
    editable,
    (d, o) => {
      const what = d.pick(Object.keys(changes)),
        made = changes[what](d, o);
      if (!made) return null;
      const { renewed, ...more } = made,
        b = form(o, more);
      return {
        say: `Edit order, ${what} ${JSON.stringify(more).slice(0, 90)}`,
        may: prices,
        renewed,
        more:
          what === "a new item" ||
          (what === "how many" &&
            more.lines.every((l, i) => l.qty >= o.lines[i].qty)),
        b,
        send: () => staff(b),
      };
    },
  ],
  reserve: [
    3,
    (o) => ["Requested", "Draft"].includes(o.status) && free(o),
    (d, o) => ({
      say: "Confirm reservation",
      same: true,
      renewed: true,
      may: prices,
      send: () => staff({ op: "status", id: o.id, status: "Reserved" }),
    }),
  ],
  out: [
    6,
    (o) => o.status === "Reserved" && date(-1, o.start) <= today(),
    (d, o) => ({
      say: "Check out",
      same: true,
      send: () => staff({ op: "status", id: o.id, status: "Out" }),
    }),
  ],
  notOut: [
    2,
    (o) => o.status === "Out" && free(o) && !o.missing?.length && returnable(o),
    (d, o) => ({
      say: "Not handed over after all",
      same: true,
      send: () => staff({ op: "status", id: o.id, status: "Reserved" }),
    }),
  ],
  back: [
    6,
    (o) => o.status === "Out" && free(o),
    (d, o) => {
      const missing = countOf(d, o);
      return {
        say: "Return, missing " + lost(missing),
        counts: true,
        send: () =>
          staff({ op: "status", id: o.id, status: "Returned", missing }),
      };
    },
  ],
  count: [
    4,
    (o) => o.status === "Returned" && returnable(o) && free(o),
    (d, o) => {
      const missing = countOf(d, o);
      return {
        say: "Change the count, missing " + lost(missing),
        counts: true,
        may: /already paid for these pieces/,
        send: () => staff({ op: "count", id: o.id, missing }),
      };
    },
  ],
  extend: [
    5,
    (o) => o.status === "Out" && free(o) && returnable(o),
    (d, o) => {
      const end = date(d.int(1, 7), o.start),
        keep =
          total(withEnd(data(), o, end, "")) !== total(o) && d.chance() < 0.4;
      return {
        say: `Change the return to ${end}${keep ? ", the price stays" : ""}`,
        same: keep,
        may: /is paid\. Refund|That is when it ends/,
        send: () => staff({ op: "extend", id: o.id, end, toTime: "", keep }),
      };
    },
  ],
  charge: [
    2,
    gone,
    (d, o) => {
      const amount = d.pick([5000, 1234, 1]);
      return {
        say: "Add a charge of " + cash(amount),
        charge: amount,
        send: () => staff({ op: "charge", id: o.id, name: "Cleaning", amount }),
      };
    },
  ],
  uncharge: [
    6,
    (o) =>
      gone(o) &&
      o.extras.some((l, i) => l.after && paidFor(o, withoutCharge(o, i))),
    (d, o) => {
      const at = o.extras.findIndex(
        (l, i) => l.after && paidFor(o, withoutCharge(o, i)),
      );
      return {
        say: "Take back the charge of " + cash(o.extras[at].amount),
        send: () => staff({ op: "charge", id: o.id, drop: at }),
      };
    },
  ],
  lower: [
    2,
    (o) => gone(o) && mostOff(o) > 0 && asks(o),
    (d, o) => {
      const amount = part(d, mostOff(o));
      return {
        say: "They do not owe all of that, " + cash(amount),
        less: amount,
        send: () => staff({ op: "waive", id: o.id, amount }),
      };
    },
  ],
  notOwed: [
    8,
    (o) => live(o) && due(o) > 0 && !asks(o),
    (d, o) => ({
      say: "They do not owe that any more",
      less: due(o),
      send: () => staff({ op: "waive", id: o.id }),
    }),
  ],
  cancel: [
    0.7,
    (o) => editable(o) && !o.held,
    (d, o) => ({
      say: "Cancel order",
      send: () =>
        staff({
          op: "status",
          id: o.id,
          status: "Canceled",
          ...(o.paid && { keep: savable(o) ? "Rain check" : "Keep" }),
        }),
    }),
  ],
  pay: [
    4,
    (o) => free(o) && o.status !== "Canceled" && due(o) > 0,
    (d, o) => {
      const amount = part(d, due(o)),
        day = dayOf(d);
      return {
        say: `Add payment ${cash(amount)} cash${on(day)}`,
        same: true,
        paid: amount,
        send: () =>
          staff({
            op: "payment",
            id: o.id,
            amount,
            method: "Cash",
            refund: false,
            ...(day && { date: day }),
          }),
      };
    },
  ],
  redate: [
    2,
    (o) => free(o) && o.payments.some(typed),
    (d, o) => {
      const i = d.pick(o.payments.flatMap((p, i) => (typed(p) ? [i] : []))),
        { amount, date: was } = o.payments[i],
        day = date(-d.int(0, 9), today());
      return {
        say: `Change date of ${cash(amount)} from ${was} to ${day}`,
        same: true,
        may: day === was ? /has that date already/ : tooEarly,
        send: () => staff({ op: "paidOn", id: o.id, i, date: day }),
      };
    },
  ],
  refund: [
    3,
    (o) => free(o) && mostByHand(o) > 0 && o.status !== "Canceled",
    (d, o) => {
      // What came by card can only go back by hand for a card refund that failed.
      const apart =
          stillOwed(o) > 0 && mostByHand(o, true) > 0 && d.chance() < 0.3,
        amount = part(d, mostByHand(o, apart)),
        owed = said(d),
        day = dayOf(d);
      return {
        say: `Refund ${cash(amount)} cash${on(day)}, ${says(owed)}${apart ? ", for something else" : ""}`,
        refund: amount,
        owed,
        may: tooEarly,
        send: () =>
          staff({
            op: "payment",
            id: o.id,
            amount,
            method: "Cash",
            refund: true,
            owed,
            ...(apart && { apart }),
            ...(day && { date: day }),
          }),
      };
    },
  ],
  card: [
    4,
    (o) => live(o) && due(o) >= 50 && cardsNow(db.w.prefs),
    (d, o) => {
      const amount = Math.max(50, part(d, due(o)));
      return {
        say: "Take a card payment of " + cash(amount),
        same: true,
        send: () => money({ op: "charge", id: o.id, amount }),
      };
    },
  ],
  hold: [
    3,
    (o) =>
      live(o) && o.deposit >= 50 && !o.held && !o.kept && cardsNow(db.w.prefs),
    (d, o) => ({
      say: "Authorize deposit " + cash(o.deposit),
      same: true,
      send: () => money({ op: "hold", id: o.id, amount: o.deposit }),
    }),
  ],
  finish: [
    20,
    (o) => o.checkout,
    (d, o) => ({
      say: `The customer goes on with ${company.named(o.checkout.id)}`,
      same: true,
      send: () => company.finish(o),
    }),
  ],
  expire: [
    1,
    (o) => o.checkout,
    (d, o) => ({
      say: "The payment link runs out",
      same: true,
      send: () => company.expire(o),
    }),
  ],
  keep: [
    4,
    (o) => o.authorization && live(o),
    (d, o) => {
      const open = missingCharge(o) && missingDue(o),
        amount =
          d.chance() < 0.4
            ? d.int(1, o.deposit)
            : Math.min(o.deposit, open || o.deposit);
      return {
        say: `Keep ${cash(amount)} of the deposit`,
        keeps: amount,
        send: () =>
          money({ op: "capture", id: o.id, amount, reason: "Damage" }),
      };
    },
  ],
  cardBack: [
    5,
    (o) => live(o) && o.payments.some((p) => p.remaining > 0),
    (d, o) => {
      const p = d.pick(o.payments.filter((p) => p.remaining > 0)),
        amount = part(d, p.remaining),
        owed = p.deposit ? undefined : said(d);
      return {
        say: `Refund ${cash(amount)} ${p.deposit ? "of the deposit" : "to the card, " + says(owed)}`,
        refund: amount,
        owed,
        send: () => money({ op: "refund", id: o.id, amount, pi: p.pi, owed }),
      };
    },
  ],
  failed: [
    4,
    (o) => o.payments.some((p) => p.refund && !p.reversed),
    (d, o) => {
      const p = o.payments.find((p) => p.refund && !p.reversed);
      return {
        say: `${company.named(p.pi)} could not refund ${cash(-p.amount)} after all`,
        send: () => company.failRefund(o.id, p.refund),
      };
    },
  ],
  declined: [
    2,
    (o) => live(o) && o.payments.some((p) => p.remaining > 0),
    (d, o) => {
      const p = d.pick(o.payments.filter((p) => p.remaining > 0)),
        amount = part(d, p.remaining);
      return {
        say: `${company.named(p.pi)} declines a refund of ${cash(amount)}`,
        may: /^Refund declined/,
        send: () => {
          company.next(p.pi, "failed");
          return money({ op: "refund", id: o.id, amount, pi: p.pi });
        },
      };
    },
  ],
  forget: [
    2,
    (o) => stillOwed(o) > 0 && !o.awaiting,
    (d, o) => {
      const { pi, left } = d.pick(failedRefunds(o).filter((v) => v.left));
      return {
        say: `Nothing to give back any more of ${cash(left)}`,
        same: true,
        send: () => staff({ op: "noRefund", id: o.id, pi }),
      };
    },
  ],
  // ---- Only with Square: its answers get lost, its refunds take days, and its pages are Relay's own
  silent: [
    14,
    (o) => live(o) && o.payments.some((p) => p.remaining > 0 && square(p.pi)),
    (d, o) => {
      const p = d.pick(
          o.payments.filter((p) => p.remaining > 0 && square(p.pi)),
        ),
        amount = part(d, p.remaining),
        owed = p.deposit ? undefined : said(d),
        next = d.pick(["lost", "never", "never", "later", "no"]);
      return {
        say: `Refund ${cash(amount)}, ${says(owed)}: ${next}`,
        may: /^Square did not answer\.|^Try again later|^Square refused this/,
        send: () => {
          company.next(p.pi, next);
          return money({ op: "refund", id: o.id, amount, pi: p.pi, owed });
        },
      };
    },
  ],
  silentHold: [
    9,
    (o) => live(o) && o.authorization && square(o.authorization),
    (d, o) => {
      const op = d.pick(["capture", "release"]),
        amount = d.int(1, o.deposit),
        next = d.pick(["lost", "never", "no"]);
      return {
        say: `${op} ${cash(amount)} of the deposit: ${next}`,
        may: /^Square did not answer\.|^Square refused this/,
        send: () => {
          company.next(o.authorization, next);
          return money({ op, id: o.id, amount, reason: "Damage" });
        },
      };
    },
  ],
  again: [
    30,
    (o) => o.awaiting,
    (d, o) => {
      const { op, amount, pi, reason, waive, owed } = o.awaiting;
      return {
        say: `Pressed again: ${op} ${amount ? cash(amount) : ""}`,
        ...(op === "refund" && {
          refund: amount,
          owed: waive ? false : owed,
        }),
        send: () =>
          money({
            op,
            id: o.id,
            amount,
            pi,
            reason,
            owed: waive ? false : owed,
          }),
      };
    },
  ],
  worker: [
    45,
    (o) => o.awaiting,
    (d, o) => {
      const { op, amount, waive, owed } = o.awaiting,
        n = o.payments.length,
        made = {
          say: "Nobody presses again, and the worker finds out",
          async send() {
            clock.add(20 / 1440);
            const r = await asksAgain(o.id),
              now = data().orders.find((v) => v.id === o.id);
            if (op === "refund" && now.payments.length > n)
              Object.assign(made, {
                refund: amount,
                owed: waive ? false : owed,
              });
            return r;
          },
        };
      return made;
    },
  ],
  light: [
    45,
    (o) => company.dark(o) && !o.awaiting,
    (d, o) => {
      const v = company.dark(o);
      return {
        say: `Square made the refund of ${cash(v.amount)} after all`,
        refund: v.amount,
        send: () => company.comesToLight(o.id, v),
      };
    },
  ],
  slow: [
    6,
    (o) => live(o) && o.payments.some((p) => p.remaining > 0 && square(p.pi)),
    (d, o) => {
      const p = d.pick(
          o.payments.filter((p) => p.remaining > 0 && square(p.pi)),
        ),
        amount = part(d, p.remaining),
        owed = p.deposit ? undefined : said(d);
      return {
        say: `Refund ${cash(amount)}, ${says(owed)}, and Square takes its time`,
        refund: amount,
        owed,
        send: () => {
          company.next(p.pi, "pending");
          return money({ op: "refund", id: o.id, amount, pi: p.pi, owed });
        },
      };
    },
  ],
  arrives: [
    12,
    (o) => o.payments.some((p) => p.pending && square(p.pi)),
    (d, o) => {
      const p = o.payments.find((p) => p.pending && square(p.pi));
      return {
        say: `The refund of ${cash(-p.amount)} went through`,
        same: true,
        send: () => company.arrives(o.id, p.refund),
      };
    },
  ],
  lapse: [
    3,
    (o) => o.authorization && square(o.authorization),
    (d, o) => ({
      say: "Square lets go of the hold after seven days",
      same: true,
      send: () => company.lapses(o.id, o.authorization),
    }),
  ],
  unclear: [
    6,
    (o) => o.checkout && square(o.checkout.id),
    (d, o) => {
      const paid = d.chance() < 0.7;
      return {
        say: `Nobody can tell how the page ended, and later it was ${paid ? "" : "not "}paid`,
        same: true,
        async send() {
          await company.lost(o);
          return paid ? company.late(o) : { status: 200 };
        },
      };
    },
  ],
  looked: [
    20,
    (o) => toLook(o).length && !o.awaiting,
    (d, o) => ({
      say: "I looked at it",
      same: true,
      send: () => staff({ op: "looked", id: o.id, pi: toLook(o)[0].pi }),
    }),
  ],
  // ---- The store changes meanwhile
  tax: [
    0.5,
    null,
    ({ pick }) => {
      const tax = pick([8, 0]);
      return settings(`tax ${tax}%`, { tax });
    },
  ],
  deposit: [
    0.5,
    null,
    (d) => {
      const more = policy(d);
      return settings(JSON.stringify(more), more);
    },
  ],
  asks: [
    0.6,
    null,
    ({ pick }) => {
      const now = data().settings.questions,
        questions = pick([
          [],
          [stairs],
          now.map((q) => ({ ...q, when: "Delivery" })),
          now.map((q) => ({ ...q, when: "Items", items: [3] })),
        ]);
      return settings("asks " + questions.map((q) => q.ask + " " + q.when), {
        questions,
      });
    },
  ],
  item: [
    0.6,
    null,
    (d) => {
      const p = d.pick(data().products),
        more = { rate: p.rate * 2, ...traits(d) };
      return {
        say: p.name + " " + JSON.stringify(more),
        change: () => Object.assign(data().products[p.id - 1], more),
      };
    },
  ],
  coupon: [
    0.6,
    null,
    ({ pick }) => {
      const v = pick(data().coupons),
        more = pick([
          { value: 5000 },
          { enabled: false },
          { minimum: 90000 },
          { end: date(1, today()) },
        ]);
      return {
        say: `Coupon ${v.name} ${JSON.stringify(more)}`,
        send: () => staff({ ...v, ...more, op: "coupons" }),
      };
    },
  ],
  collection: [
    0.6,
    null,
    ({ pick }) => {
      const ids = pick([[2], [1, 2, 3], [4]]);
      return {
        say: "The collection now has items " + ids,
        send: () => staff({ ...data().groups[0], ids, op: "groups" }),
      };
    },
  ],
  cards: [
    1,
    null,
    ({ pick }) => {
      const choice = pick(["stripe", "square", "stripe", "square", "none"]);
      return {
        say: "The cards of this store go to " + choice,
        change: () => setCards(db.w.prefs, { choice }),
      };
    },
  ],
  later: [
    1.2,
    null,
    ({ int }) => {
      const days = int(1, 2);
      return {
        say: `${days} days later`,
        change: () => {
          clock.add(days);
          db.jobs = db.jobs.map((j) => ({ ...j, sent: true }));
        },
      };
    },
  ],
};
// The orders that a step is offered on now. Who takes the cards only changes in a store that has both.
export const offered = (name) => {
  const [, of] = steps[name];
  if (name === "cards" && !(db.w.prefs.account && db.w.prefs.square?.well))
    return [];
  return of ? data().orders.filter(of) : [null];
};
