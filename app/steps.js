// The way from the cart to a request, in three steps: "review" (what, when, what it costs),
// "details" (who, where to, the store's questions) and "confirm" (the terms, and sending it).
// What each step holds and says, what is still wrong in it, which step a refusal of the server
// belongs to, and the addresses. sums.js has the money, and what stands there afterwards.
// Nothing is drawn here. The server checks all of it again.
//
// `d` is what the store page gets, `cart` the cart of the page, as the server gets it (with
// `delivery` and `timed` settled), and `form` what is typed and ticked outside of it:
// {name, phone, address, note, accepted, offers, texts}. Email, postal code, answers and
// coupon are in the cart. `more` is {now, far, failed, checking}: the store's time
// (nowIn(d.zone)), what useDistance() knows, and whether a coupon is being asked about.
import {
  asksTimes,
  clockText,
  dayText,
  deliveryOnlyText,
  left,
  nowIn,
  onlyDelivered,
  restriction,
} from "./lib.js";
import { byPlace, noTrip, twoCodes, typedCode } from "./areas.js";
import { limitProblem, onlyClosed } from "./limit.js";
import { atHome, e164 } from "./phone.js";
import { applies, questionsOf, readAnswers } from "./questions.js";
import {
  asksQuote,
  holdText,
  listAmount,
  plainDay,
  priceOf,
  startsBefore,
  tripOf,
} from "./sums.js";
import { words } from "./words.js";

export const STEPS = ["review", "details", "confirm"];

// ---- Addresses
// The step stands in the address of the store page, so Back and a reload work by themselves:
// ?view=cart, ?view=details, ?view=confirm, and ?view=received for what comes afterwards.
const VIEWS = {
  review: "cart",
  details: "details",
  confirm: "confirm",
  received: "received",
};
export const stepIn = (search) => {
  const view = new URLSearchParams(search).get("view");
  return Object.keys(VIEWS).find((step) => VIEWS[step] === view) || "";
};
// The name a step has in the address.
export const viewOf = (step) => VIEWS[step] || "home";
// Without a step it is the address of the store. What else it says stays: which store this is.
export function stepUrl(href, step) {
  const url = new URL(href);
  for (const k of ["view", "category", "item"]) url.searchParams.delete(k);
  if (VIEWS[step]) url.searchParams.set("view", VIEWS[step]);
  return url.pathname + url.search;
}
// Where the arrow at the top leads: a step back, and from the first one ("") to the store.
export const stepBefore = (step) => STEPS[STEPS.indexOf(step) - 1] || "";
export const stepAfter = (step) => STEPS[STEPS.indexOf(step) + 1] || "";
// The step that can be shown for the one an address asks for. After a reload, or with a link
// from somewhere, a step before it can lack something: then that one is first. An empty cart
// has only the first step, and "received" only counts with a receipt.
export function openStep(d, cart, form, wanted, { receipt, ...more } = {}) {
  if (wanted === "received") return receipt ? "received" : "";
  if (!STEPS.includes(wanted)) return "";
  if (!cart.lines.length) return "review";
  return (
    STEPS.slice(0, STEPS.indexOf(wanted)).find((step) =>
      check(step, d, cart, form, more).some((v) => !v.wait),
    ) || wanted
  );
}
// What the tab may keep of `form` over a reload. Never a tick: whoever comes back has to agree
// again.
export const toKeep = ({ name, phone, address, note } = {}) => ({
  name,
  phone,
  address,
  note,
});

// ---- What is still wrong
// The name, email and phone that count: those of an account cannot be typed over.
const whoOf = (d, cart, form) => ({
  name: d.profile?.name || form.name || "",
  email: d.profile?.email || cart.email || "",
  phone: form.phone ?? d.profile?.phone ?? "",
  address: form.address ?? d.profile?.address ?? "",
});
const filled = (v) => !!String(v ?? "").trim();
// Why the number cannot get texts, in the words the server has for it (server/texts.mjs).
const textFault = (d, phone) => {
  const number = e164(phone, d.country);
  return !number
    ? "Check your phone number, or untick texts."
    : !atHome(number, d.country)
      ? "Check your phone number. We only text numbers of our own country, so untick texts if yours is from another one."
      : "";
};
const checks = {
  *review(d, cart, form, { now, checking }) {
    const s = d.settings,
      our = words(s),
      asking = asksQuote(s, cart),
      find = (id) => d.products.find((p) => p.id === id);
    if (!cart.lines.length) {
      yield { field: "items", text: "Your cart is empty." };
      return;
    }
    if (asksTimes(d) && !cart.timed)
      yield {
        field: "times",
        text: `Choose the start and end times of your ${our.booking}.`,
      };
    const unfit =
      restriction(s, cart.start, cart.end, cart, now) ||
      limitProblem(
        asking ? onlyClosed(d.limit) : d.limit,
        cart,
        new Map(d.products.map((p) => [p.id, p])),
      );
    if (unfit) yield { field: "dates", text: unfit };
    const brought = onlyDelivered(cart.lines, d.products);
    if (brought.length && !s.delivery)
      yield {
        field: "items",
        text:
          deliveryOnlyText(brought) + ", and this store does not deliver now.",
      };
    for (const l of cart.lines) {
      const p = find(l.id);
      if (!p)
        yield {
          field: "items",
          item: l.id,
          text: `${our.Thing} unavailable.`,
        };
      // A quote can ask for more than there is, and for days that are full.
      else if (
        !asking &&
        l.qty > left(d, p, cart.start, cart.end, null, cart, now)
      )
        yield {
          field: "items",
          item: l.id,
          text: p.name + " is unavailable. Change dates or quantity.",
        };
    }
    const code = (cart.code || "").trim().toUpperCase();
    if (checking)
      yield { field: "coupon", text: "Checking the code…", wait: true };
    else if (code && !s.noCodes && code !== cart.tried)
      yield { field: "coupon", text: "Apply your code, or take it out." };
    else if (code && !s.noCodes && cart.refused)
      yield { field: "coupon", text: cart.refused };
  },
  *details(d, cart, form, { far, failed }) {
    const s = d.settings,
      who = whoOf(d, cart, form),
      asking = asksQuote(s, cart);
    // Nothing else is asked until they have signed in.
    if (s.accounts === "Checkout" && !d.profile) {
      yield {
        field: "account",
        text: asking
          ? "Sign in to ask for a quote."
          : "Sign in to complete your booking.",
      };
      return;
    }
    if (!filled(who.name)) yield { field: "name", text: "Enter your name." };
    if (!/^\S+@\S+\.\S+$/.test(who.email.trim()))
      yield { field: "email", text: "Enter a valid email." };
    if (s.requirePhone && !filled(who.phone))
      yield { field: "phone", text: "Enter your phone number." };
    if (s.deliveryOnly && !cart.delivery)
      yield {
        field: "delivery",
        text: "Every booking here is delivered. Enter a delivery address.",
      };
    if (cart.delivery) {
      if (!s.delivery)
        yield { field: "delivery", text: "This store does not deliver." };
      else if (!filled(who.address))
        yield { field: "address", text: "Enter a delivery address." };
      const trip = tripOf(d, cart, far),
        said = byPlace(s) && typedCode(who.address);
      if (s.delivery && trip?.waiting && !failed)
        yield {
          field: "zip",
          text: "Checking the delivery price…",
          wait: true,
        };
      else if (s.delivery && trip?.problem && !(asking && trip.ask))
        yield {
          field: "zip",
          text: noTrip(trip, onlyDelivered(cart.lines, d.products)),
        };
      else if (said && filled(cart.zip) && !sameCode(said, cart.zip))
        yield { field: "zip", text: twoCodes(said, cart.zip) };
    }
    let photos = 0;
    for (const q of questionsOf(s)) {
      const value = cart.answers?.[q.id];
      try {
        const [a] = readAnswers(
          { questions: [q] },
          cart,
          [{ q: q.id, value }],
          { need: true },
        );
        photos += a?.files?.length || 0;
        if (a?.files?.length && photos > 10)
          throw Error("A booking can have 10 photos. Remove some.");
      } catch (e) {
        yield { field: "question", question: q.id, text: e.message };
      }
    }
  },
  *confirm(d, cart, form) {
    const s = d.settings;
    // A quote brings its terms with it.
    if (s.terms && !asksQuote(s, cart) && !form.accepted)
      yield {
        field: "accepted",
        text: `Accept the ${words(s).booking} terms.`,
      };
    const wrong =
      d.texts && form.texts && textFault(d, whoOf(d, cart, form).phone);
    if (wrong) yield { field: "texts", text: wrong };
  },
};
// The same postal code written another way: "30303-1234" is in 30303, "m5v 2t6" is M5V2T6.
const plainCode = (v) =>
  String(v)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const sameCode = (one, two) => {
  const [a, b] = [one, two].map(plainCode);
  return a.startsWith(b) || b.startsWith(a);
};
// What is wrong in a step, from its top to its bottom: [{step, field, text}], and nothing once
// one can go on. `question` is the id of a question and `item` that of an item. With `wait` it
// is no mistake of theirs: an answer is on its way, and the button waits for it.
export const check = (step, d, cart, form = {}, more = {}) =>
  [
    ...checks[step](d, cart, form, { ...more, now: more.now || nowIn(d.zone) }),
  ].map((v) => ({ step, ...v }));
// The same of all three, for the moment before it is sent.
export const checkAll = (d, cart, form, more) =>
  STEPS.flatMap((step) => check(step, d, cart, form, more));

// The other way of a store that has both, as its button says it, or "". The last step always
// has it. A step before it offers to ask where that does away with something that is wrong
// there: more than there is, full days, or a place that the store has no price for. `short` is
// whether somebody wanted more than there is, which the counter does not let into the cart.
export function otherWay(step, d, cart, form, { short, ...more } = {}) {
  if (d.settings.quotes !== "Beside" || !cart.lines.length) return "";
  if (cart.quote) return "Book instead";
  const wrong = (cart) =>
      check(step, d, cart, form, more)
        .filter((v) => !v.wait)
        .map((v) => [v.field, v.item, v.question, v.field === "zip" && v.text])
        .map(String),
    left = wrong({ ...cart, quote: true }),
    // Without days that the store takes nobody gets on, whichever way they go.
    dated = !left.some((v) => /^(dates|times),/.test(v));
  return step === "confirm" ||
    (dated && (short || wrong(cart).some((v) => !left.includes(v))))
    ? "Ask for a quote instead"
    : "";
}

// ---- What the server says no to
// The step each field stands in. The server names the field in `at`.
const stepOf = {
  items: "review",
  dates: "review",
  times: "review",
  coupon: "review",
  account: "details",
  name: "details",
  email: "details",
  phone: "details",
  delivery: "details",
  address: "details",
  zip: "details",
  question: "details",
  accepted: "confirm",
  texts: "confirm",
  price: "confirm",
  quote: "confirm",
};
// Where a refusal belongs: {step, field, text, question?, reload, again}. `answer` is all that
// the server sent with it. `step` is "" for what is about none of them (the store is offline,
// too many requests): the button they pressed is the place for that. With `reload` the page is
// older than the store, so it loads the store again and keeps the cart. With `again` only the
// price moved: pressing the button once more accepts it.
export function faultAt(answer, d, cart) {
  const { error: text = "", at, q, ask, distance, price, coupon } = answer,
    field = coupon
      ? "coupon"
      : price || distance !== undefined
        ? "price"
        : at || (answer.deliver ? "delivery" : ""),
    step = Object.hasOwn(stepOf, field) ? stepOf[field] : "";
  if (!step) return { step, field: "", text, reload: false, again: false };
  const asked =
    field === "question" &&
    questionsOf(d.settings).find((v) => v.id === q || (ask && v.ask === ask));
  return {
    step,
    field,
    text,
    ...(asked && applies(asked, cart) ? { question: asked.id } : {}),
    // What was typed wrong is not mended by loading.
    reload:
      !ask &&
      distance === undefined &&
      !["coupon", "zip", "texts", "name", "email"].includes(field),
    again: field === "price",
  };
}

// ---- What the steps are
// What a store says before somebody sends it something: {title, text}. `at` is the time in
// milliseconds.
export function promise(d, cart, { far, at = Date.now() } = {}) {
  const s = d.settings,
    our = words(s),
    { hours, cards } = d.requests || {},
    { now } = priceOf(d, cart, { far });
  if (asksQuote(s, cart))
    return {
      title: "Quote request, not a booking",
      text: `Nothing is booked or charged. ${s.name} checks your dates and sends you a price to accept.`,
    };
  const pays = cards && now >= 50,
    // Nobody can count on days that a rental has begun by then.
    first = hours && startsBefore(d.zone, cart, at + hours * 3600000),
    held = hours
      ? `Your ${our.items} are held ${first ? `until your ${our.booking} starts` : "for " + holdText(hours)}, unless confirmed or paid sooner.`
      : "";
  return pays && s.autoReserve
    ? {
        title: "Your card payment confirms the booking",
        text: ["You can pay right after you send this.", held]
          .filter(Boolean)
          .join(" "),
      }
    : { title: "Request, not a confirmed booking", text: held };
}
// The three steps as this store has them for this cart. Each is {id, number, name, label,
// state, head, title, text, button, under, holds}: `label` is "1. Review", `state` "done",
// "now" or "later" as seen from `at`, `head` stands in the bar at the top, `under` below the
// button. `holds` are its parts from top to bottom, {id, title, fields?, options?}, and a field
// is {name, label, required, fixed?, question?}, with the names that faults use.
export function stepsOf(d, cart, form = {}, { at = "review", far } = {}) {
  const s = d.settings,
    our = words(s),
    asking = asksQuote(s, cart),
    profile = d.profile,
    gate = s.accounts === "Checkout" && !profile,
    trip = tripOf(d, cart, far),
    brought = onlyDelivered(cart.lines, d.products),
    must = !!s.deliveryOnly || brought.length > 0,
    list = (v) => (v ? listAmount(v, s.currency || "USD") : "Free"),
    field = (name, label, required, more) => ({
      name,
      label,
      required: !!required,
      ...more,
    }),
    questions = questionsOf(s).filter((q) => applies(q, cart)),
    // What bringing it costs, as far as anybody can say yet.
    cost = trip
      ? trip.problem || trip.waiting
        ? "Get price"
        : list(trip.fee)
      : byPlace(s)
        ? "Get price"
        : list(s.deliveryFee),
    steps = [
      {
        name: "Review",
        head: "Cart",
        title: `Your ${our.booking}`,
        text: "Review items and dates before entering your details.",
        button: "Continue to details",
        under: asking
          ? "Nothing is booked or charged"
          : "No payment collected yet",
        holds: [
          { id: "dates", title: "Dates" },
          { id: "items", title: "Items" },
          s.crossSell && { id: "more", title: "Complete your setup" },
          { id: "sums", title: "Price" },
          !s.noCodes && {
            id: "coupon",
            title: "Coupon code",
            fields: [field("coupon", "Coupon code")],
          },
        ],
      },
      {
        name: "Details",
        head: "Checkout",
        title: asking ? "Your details" : "Booking details",
        text: profile
          ? `Signed in as ${profile.email}.`
          : gate
            ? asking
              ? "Sign in to ask for a quote."
              : "Sign in to complete your booking."
            : asking
              ? "You can ask for a quote without an account."
              : "You can request a booking without an account.",
        button: "Review & confirm",
        under: "",
        holds: gate
          ? [{ id: "account", title: "Open account" }]
          : [
              {
                id: "contact",
                title: "Contact",
                fields: [
                  field("name", "Full name", true, { fixed: !!profile }),
                  field("email", "Email", true, { fixed: !!profile }),
                  field("phone", "Phone", s.requirePhone),
                ],
              },
              (s.delivery || brought.length > 0) && {
                id: "way",
                title: must ? "Delivery" : "Pickup or delivery",
                options: [
                  !s.deliveryOnly && {
                    id: "pickup",
                    label: "Pickup",
                    cost: "Free",
                    chosen: !cart.delivery,
                    off: must,
                  },
                  s.delivery && {
                    id: "delivery",
                    label: "Delivery",
                    cost,
                    chosen: !!cart.delivery,
                    off: false,
                  },
                ].filter(Boolean),
                fields: cart.delivery
                  ? [
                      field("address", "Delivery address", true),
                      byPlace(s) && field("zip", "Postal code", true),
                    ].filter(Boolean)
                  : [],
              },
              {
                id: "questions",
                title: "Event details",
                fields: [
                  ...questions.map((q) =>
                    field("question", q.ask, q.required, { question: q.id }),
                  ),
                  field("note", `${our.Booking} notes`),
                ],
              },
            ],
      },
      {
        name: "Confirm",
        head: "Checkout",
        title: "Review & confirm",
        text: "Make sure everything is right before sending your request.",
        button: asking ? "Send quote request" : "Request booking",
        under: "No card required to send the request.",
        holds: [
          { id: "summary", title: `${our.Booking} summary` },
          { id: "sums", title: "Price" },
          { id: "promise", title: promise(d, cart, { far }).title },
          {
            id: "terms",
            title: "Terms & preferences",
            fields: [
              s.terms &&
                !asking &&
                field("accepted", `I accept the ${our.booking} terms.`, true),
              d.signup &&
                !profile?.marketing &&
                field("offers", "Send me offers by email (optional)."),
              d.texts &&
                filled(whoOf(d, cart, form).phone) &&
                field("texts", "Send me text updates (optional)."),
            ].filter(Boolean),
          },
        ],
      },
    ];
  return steps.map((v, i) => ({
    id: STEPS[i],
    number: i + 1,
    label: `${i + 1}. ${v.name}`,
    state:
      i < STEPS.indexOf(at) ? "done" : i > STEPS.indexOf(at) ? "later" : "now",
    ...v,
    holds: v.holds.filter(
      (h) => h && (!h.fields || h.fields.length || h.options),
    ),
  }));
}
// "Pickup at Sunny Rentals" and "Jan 9 · 10:00 AM", for the box below the choice.
export function handover(d, cart) {
  if (!cart.start) return null;
  return {
    title: (cart.delivery ? "Delivery from " : "Pickup at ") + d.settings.name,
    text:
      plainDay(cart.start) +
      (cart.timed && cart.fromTime ? " · " + clockText(cart.fromTime) : ""),
  };
}
