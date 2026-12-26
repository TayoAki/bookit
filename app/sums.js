// What a cart comes to, the way the server works it out, and the rows of money that a customer
// reads: in the cart, before sending, on "Request received" and on the page of a quote. All of
// it is worked out here and nothing is drawn. steps.js has the steps these rows stand in.
import {
  billDays,
  clockText,
  currencyAmount,
  dayText,
  deposit,
  dueNow,
  duration,
  lapse,
  lineText,
  lineTotal,
  nowIn,
  subtotal,
  tax,
  total,
  untaxedFee,
} from "./lib.js";
import { deliveryQuote } from "./areas.js";
import { priceOrder } from "./ops.js";
import { answerLines, answerRows, readAnswers } from "./questions.js";
import { contacts, phoneIn } from "./shop.js";
import { COPIES } from "./quotes.js";
import { words } from "./words.js";

// An amount in a list has its cents ("$150.00"), so that the numbers stand below each other.
// In a sentence it is written as everywhere else ("$150").
const lists = {};
export const listAmount = (cents, currency = "USD") =>
  (lists[currency] ??= new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  })).format(cents / 100);
const moneyOf = (s) => (v) => currencyAmount(v, s.currency || "USD"),
  listOf = (s) => (v) => listAmount(v, s.currency || "USD"),
  // Below zero with a real minus, as the other lists have it.
  less = (list) => (v) => (v < 0 ? "\u2212" + list(-v) : list(v));

// ---- Days and times, as short as the screens have them
export const plainDay = (day) => dayText(day).replace(/^.*?, /, ""),
  hour = (time) => clockText(time).replace(":00", "");
// Of a cart or an order: {days, times, way, line, span}, like "Sat Jan 9 – Sun Jan 10",
// "10 AM – 4 PM", "Pickup", "10 AM – 4 PM · Pickup" and "Jan 9, 10 AM → Jan 10, 4 PM". `short`
// is "Jan 9 – 10". Without days that make sense all but `way` is "".
export function whenOf(o) {
  const way = o.delivery ? "Delivery" : "Pickup";
  if (!o.start || !o.end || !(duration(o) >= 0))
    return { days: "", short: "", times: "", way, line: way, span: "" };
  const one = o.start === o.end,
    [from, to] = [o.start, o.end].map((v) => dayText(v).replace(",", "")),
    [first, last] = [o.start, o.end].map(plainDay),
    timed = !!(o.timed && o.fromTime && o.toTime),
    times = timed ? hour(o.fromTime) + " – " + hour(o.toTime) : "",
    at = (day, time) => day + (timed ? ", " + hour(time) : "");
  return {
    days: one ? from : from + " – " + to,
    short: one
      ? first
      : first +
        " – " +
        (o.start.slice(0, 7) === o.end.slice(0, 7)
          ? last.replace(/^\D+/, "")
          : last),
    times,
    way,
    line: [times, way].filter(Boolean).join(" · "),
    span:
      at(first, o.fromTime) +
      (one
        ? timed
          ? " → " + hour(o.toTime)
          : ""
        : " → " + at(last, o.toTime)),
  };
}
// A moment at the store: "Jan 8 at 9:41 AM", wherever the customer is.
export function momentAt(zone, at) {
  const [day, time] = nowIn(zone, at).split("T");
  return plainDay(day) + " at " + clockText(time);
}
// Whether an order or a cart starts before that moment, by the clock of the store. Without times
// its first day has to be over.
export function startsBefore(zone, o, at) {
  if (!o.start) return false;
  const now = nowIn(zone, at);
  return o.timed && o.fromTime
    ? o.start + "T" + o.fromTime < now
    : o.start < now.slice(0, 10);
}
// Until when a request is held, {title, text}. A rental that starts before that is not there to
// be paid any more, so then its start is what counts. `pays` is whether a card can pay it.
export function holdSaid(zone, o, our, pays) {
  const first = startsBefore(zone, o, o.until);
  return {
    title:
      "Hold expires " +
      (!first
        ? momentAt(zone, o.until)
        : plainDay(o.start) +
          (o.timed && o.fromTime ? " at " + clockText(o.fromTime) : "")),
    text: pays
      ? `Pay before ${first ? `your ${our.booking} starts` : "then"} to keep your ${our.items}.`
      : `Contact the store before ${first ? `your ${our.booking} starts` : "expiration"}.`,
  };
}
// How long a request is held: "24 hours", "3 days".
export const holdText = (hours) =>
  hours > 24 && !(hours % 24)
    ? hours / 24 + " days"
    : hours + (hours === 1 ? " hour" : " hours");

// ---- A card, after a request was sent
// For "Request received" and for the page of a payment link (due.js).
export const NO_CARDS =
    "This store is not taking card payments online right now.",
  // They left the card page before anybody knew how their try to pay ended. `hold` is for a
  // security deposit.
  unsure = (hold) =>
    hold
      ? {
          title: "We do not know yet whether your deposit is held",
          text: "Please do not try again. This page looks again by itself. It takes about two minutes.",
        }
      : {
          title: "We do not know yet whether your payment worked",
          text: "Please do not pay again. This page looks again by itself. It takes about two minutes.",
        },
  // Not "you were not charged": Square never says that its list is complete.
  notFound = (hold) =>
    hold
      ? "We found no hold on your card. You can try again."
      : "We found no charge on your card. You can pay again.";

// ---- The price of a cart
// Whether it asks for a quote: a store can offer that beside booking, or only that.
export const asksQuote = (s, cart) =>
  s.quotes === "Instead" || (s.quotes === "Beside" && !!cart.quote);
// Where it goes and what that costs, as deliveryQuote() has it, or null for one that is picked
// up. `far` is what useDistance() knows of the postal code.
export const tripOf = (d, cart, far) =>
  cart.delivery && cart.lines.length
    ? deliveryQuote(d.settings, cart.zip, cart, far)
    : null;
// {r, all, now, open, asking, trip, unpriced}: the cart as an order with its charges, fee,
// discount and security deposit, its total, and what of it is due first. `open` is whether
// the total has no delivery in it yet, and `unpriced` whether only the store can price that.
// `all`, `now` and `r.deposit` are what a booking sends as `seen`. A coupon is the server's to
// judge, so what it takes off is in the cart (Coupon.jsx).
export function priceOf(d, cart, { far } = {}) {
  const s = d.settings,
    asking = asksQuote(s, cart),
    trip = tripOf(d, cart, far),
    r = {
      ...cart,
      extras: answerLines(
        readAnswers(s, cart, answerRows(cart.answers)),
        cart.lines,
      ),
      feeName: "Delivery",
      fee: (!trip?.problem && trip?.fee) || 0,
      area: trip?.area || "",
      tax: d.profile?.customerTax ?? s.tax,
    };
  r.feeExempt = untaxedFee(s, r);
  if (d.profile?.discount && !r.applied) {
    const own = { ...r, c: d.profile.id, code: "" };
    priceOrder({ ...d, people: [d.profile] }, own);
    r.discount = own.discount;
  }
  // Until the store has answered about the coupon of a cart that got smaller.
  r.discount = Math.min(r.discount || 0, subtotal(r));
  r.deposit = deposit(s, r, d.products, d.profile);
  return {
    r,
    all: total(r),
    now: dueNow(s, r),
    open: !!trip && (!!trip.waiting || !!trip.problem),
    asking,
    trip,
    unpriced: asking && !!trip?.ask,
  };
}

// ---- The rows
// What is due first, what is left after that and the security deposit, each {label, text,
// amount, note} or null. The booking deposit is a part of the total, and the security deposit
// never is. `percent` is what the store asks for, where that is what it comes to.
function parts(s, { all, now, deposit: secured = 0, percent }) {
  const our = words(s),
    list = listOf(s),
    money = moneyOf(s),
    row = (label, amount, note) => ({
      label,
      amount,
      text: list(amount),
      note,
    }),
    rest = all - now;
  return {
    first: !all
      ? null
      : !now
        ? {
            label: "Nothing to pay now",
            amount: 0,
            text: "",
            note: `The total is due before your ${our.booking}.`,
          }
        : rest
          ? row(
              "Booking deposit" + (percent ? ` (${percent}%)` : ""),
              now,
              `Counts toward total; ${money(rest)} due before ${our.booking}.`,
            )
          : row("Due to hold your date", all, "The whole total is due first."),
    rest:
      now && rest
        ? row("Remaining balance", rest, `Due before your ${our.booking}.`)
        : null,
    deposit: secured
      ? row(
          "Refundable security deposit",
          secured,
          `Separate from your ${our.booking} price; collected before handover if required.`,
        )
      : null,
  };
}
// The part of the total a store asks for, "25" or "12.5", unless its smallest deposit or the
// least a card can pay made it another one.
export const percentOf = (s, all, now) =>
  s.upfront === "Percentage" &&
  now < all &&
  now === Math.round((all * s.upfrontAmount) / 10000)
    ? String(s.upfrontAmount / 100)
    : "";
// "1 × Bounce house, 10 × White chair", with the first three of many. A unit that the name of
// the item has too is not said twice, as in "10 chairs × White chair".
export const unitSaid = (l) =>
  !!l.unit &&
  String(l.name).toLowerCase().split(/\W+/).includes(l.unit.toLowerCase());
export const shortLine = (l) => lineText(unitSaid(l) ? { ...l, unit: "" } : l);
export const itemsText = (lines) =>
  [
    ...lines.slice(0, 3).map(shortLine),
    ...(lines.length > 3 ? [lines.length - 3 + " more"] : []),
  ].join(", ");
// What a cart shows as money. {rows, total, first, rest, deposit, price, note}: every row has
// `id`, `label`, `amount` in cents and `text` as people read it. The amounts of `rows` add up
// to `total`. `at` is the step: "review" has the tax and the way it gets there in any case,
// "confirm" only what costs or saves something. `price` is priceOf() of the same cart, and
// `note` says what the total leaves out. Null without dates to count.
export function sums(d, cart, { far, at = "review" } = {}) {
  if (!cart.lines.length || !(duration(cart) > 0) || billDays(cart) > 366)
    return null;
  const s = d.settings,
    our = words(s),
    price = priceOf(d, cart, { far }),
    { r, all, now, open, asking, trip, unpriced } = price,
    list = less(listOf(s)),
    review = at === "review",
    // Each on its own line, with what it costs, where they are too many for one.
    each = !review && r.lines.length > 3,
    row = (id, label, amount, text = list(amount)) => ({
      id,
      label,
      amount,
      text,
    }),
    free = !r.fee && !open,
    cost = tax(r),
    named = cart.lines.map((l) => ({
      ...l,
      name: l.name || d.products.find((p) => p.id === l.id)?.name,
    })),
    rows = [
      ...(each
        ? named.map((l) => row("item-" + l.id, shortLine(l), lineTotal(l, r)))
        : [
            row(
              "items",
              review ? `${our.Booking} subtotal` : itemsText(named),
              r.lines.reduce((n, l) => n + lineTotal(l, r), 0),
            ),
          ]),
      ...r.extras.map((l) =>
        row("answer-" + l.answer, l.name, l.qty * l.amount),
      ),
      r.discount > 0 &&
        row(
          "discount",
          "Discount" + (r.applied ? ` (${r.applied})` : ""),
          -r.discount,
        ),
      (review || cart.delivery) &&
        row(
          "way",
          cart.delivery
            ? "Delivery" + (r.area ? " to " + r.area : "")
            : "Pickup",
          r.fee,
          free
            ? "Free"
            : !open
              ? list(r.fee)
              : unpriced
                ? "The store will price it"
                : trip.waiting
                  ? "Checking…"
                  : trip.missing
                    ? "By postal code"
                    : "Not priced",
        ),
      (review || cost > 0) &&
        row("tax", review ? "Tax (estimated)" : "Tax", cost),
    ].filter(Boolean),
    // Nothing of a quote is due before the store has priced it.
    due = asking
      ? { ...parts(s, { all, now: 0, deposit: r.deposit }), first: null }
      : parts(s, {
          all,
          now,
          deposit: r.deposit,
          percent: review && percentOf(s, all, now),
        });
  if (!review && due.rest) due.first.label = "Booking deposit (part of total)";
  return {
    rows,
    total: row("total", review || asking ? "Estimated total" : "Total", all),
    ...due,
    price,
    note: open ? "The delivery charge is not in this total yet." : "",
  };
}
// The same of a quote, from what the page of its link gets (linked in server/cards.mjs). Its
// rows are the ones the store sent.
export function quoteSums(d) {
  const { quote: q, paid = 0 } = d,
    list = less(listOf(d)),
    money = moneyOf(d),
    row = (label, amount) => ({ label, amount, text: list(amount) }),
    rest = q.total - paid - (q.now || 0);
  return {
    rows: d.rows.map((l) => row(l.text, l.amount)),
    total: row("Total", q.total),
    paid: paid > 0 ? row("Already paid", paid) : null,
    first:
      q.now > 0
        ? row("Due after acceptance", q.now)
        : { label: "Due after acceptance", amount: 0, text: "Nothing yet" },
    rest: rest > 0 ? row("Remaining", rest) : null,
    note: q.deposit
      ? `A separate refundable security deposit of ${money(q.deposit)} is not in this total.`
      : "",
  };
}

// ---- After sending
// What the tab of a customer may know of the request it sent. The server makes it, with the
// answer to a request and again when the tab asks how things stand (cards.mjs).
export const sentOf = (o) => ({
  id: o.id,
  status: o.status,
  asked: !!o.asked && o.status === "Draft",
  accepted: o.quote?.status === "accepted",
  start: o.start,
  end: o.end,
  timed: !!o.timed,
  fromTime: o.fromTime,
  toTime: o.toTime,
  delivery: !!o.delivery,
  total: total(o),
  now: o.upfront ?? 0,
  paid: o.paid || 0,
  deposit: o.deposit || 0,
  // The store has yet to say what bringing it costs.
  unpriced: !!o.askDelivery,
  until: Number.isFinite(lapse(o)) ? lapse(o) : null,
});
// How to reach a store: {does: "call" or "email", href, to}, or null without either.
export function reach(s) {
  const text = s.siteDesign?.contact,
    call = phoneIn(text),
    mail = s.email || contacts(text).find((v) => /^mailto:/.test(v.href))?.text;
  return call
    ? { does: "call", href: call.href, to: call.text }
    : mail
      ? { does: "email", href: "mailto:" + mail, to: mail }
      : null;
}
// What the screen after sending says. `receipt` is what the page kept of the server's answer:
// {id, asked, older, mailed, card, sign, sent, trying, nothing}, with the newest `sent` (sentOf
// above). `now` is the time in milliseconds, `returned` how somebody came back from the card page
// ("received" or "canceled"), and `waiting` what the server said last (false once a quote was
// sent, accepted or turned down). `trying` is there while nobody knows whether their payment
// worked, and `nothing` once it is known that no charge was found.
//
//   kind     "request" (the store has to confirm it), "reserved", "quote", "changed" or "over"
//   head, eyebrow, title, text   the words from top to bottom
//   notice   what came of the card page, or that it was sent before, or ""
//   later    which email comes, or "". It stands below the rest.
//   pill     {text, tone}, with a tone of the shared pills
//   steps    three of {state: "done", "now" or "next", title, text}
//   sums     {rows, note}, rows as above, or nothing
//   hold     {title, text} until when the items are held, or null
//   sign     {title, text} of the agreement that is still to be signed, or null
//   main     {does, text, amount?, href?}: "pay", "call", "email" or "continue"
//   more     the buttons below it, in the order they stand
//   contact  how to reach the store, where none of the buttons does it, or null
export function received(
  d,
  receipt,
  now = Date.now(),
  { returned, waiting } = {},
) {
  const s = d.settings,
    our = words(s),
    money = moneyOf(s),
    list = listOf(s),
    { card, sign, trying, owes: told = {} } = receipt,
    // A tab from before the answer had `sent` still knows what it owes.
    sent = receipt.sent || {
      status: receipt.asked ? "Draft" : "Requested",
      delivery: !!receipt.delivery,
      total: told.all || 0,
      now: told.now || 0,
      paid: 0,
      until: told.until,
    },
    { all, first, paid } = {
      all: sent.total,
      first: sent.now,
      paid: sent.paid,
    },
    left = Math.max(0, all - paid),
    reserved = ["Reserved", "Out", "Returned", "Archived"].includes(
      sent.status,
    ),
    // Once the store took it, a request for a quote is a booking like any other.
    asked = sent.status === "Draft" && (!!receipt.asked || sent.asked),
    // The card page took it, and Stripe tells the store in a moment.
    came = returned === "received" && !paid && !reserved,
    late = !!sent.until && sent.until <= now,
    over = sent.status === "Canceled" || (late && !paid && !reserved && !came),
    { short, way } = whenOf(sent),
    days = [short, way].filter(Boolean).join(" · "),
    no = `#${receipt.id}`,
    // The store can have stopped taking cards since this was sent.
    cards = !!d.requests?.cards,
    // Nobody is asked to pay again while the first try may have worked.
    unknown = !!trying && !trying.hold && !paid && !over,
    // What a card can pay now, the smaller amount first.
    pays =
      over || asked || paid || came || reserved || unknown || !card || !cards
        ? []
        : [card.amount, card.full].filter(Boolean),
    part = pays.length > 1,
    signs = !over && !asked && !!sign,
    agreement = `${our.booking} agreement`,
    browse = { does: "continue", text: "Continue browsing" },
    store = reach(s),
    contact = store && { ...store, text: `Contact ${s.name}` },
    pay = pays.map((amount, i) => ({
      does: "pay",
      amount,
      text: i
        ? `Pay all ${money(amount)} now`
        : `Pay ${money(amount)}${part ? " deposit" : ""} by card`,
    }));
  // Their emails know more than this page: a quote that was sent, or that they accepted.
  const changed = !over && receipt.asked && !reserved && waiting === false;
  if (over || changed)
    return {
      kind: over ? "over" : "changed",
      head: over ? "Request ended" : "Request changed",
      eyebrow: "Request " + no,
      title: over
        ? "This request has ended"
        : "There is news about your request",
      text: over
        ? `Nothing is held for you any more. Contact ${s.name} if you still want these dates.`
        : `Request ${no} has changed since. Our emails to you say how it stands.`,
      notice: "",
      later: "",
      pill: { text: over ? "Ended" : "Changed", tone: "quiet" },
      steps: [],
      sums: null,
      hold: null,
      sign: null,
      main: contact || browse,
      more: contact ? [browse] : [],
      contact: null,
    };
  const step = (state, title, text) => ({ state, title, text }),
    // It was sent twice, and the first one counts (`once` in api/route.js).
    before = receipt.older
      ? `We had this request already. What you changed since you first sent it is not in it: ask ${s.name} to change it.`
      : "",
    row = (label, amount) => ({ label, amount, text: list(amount) }),
    about = sent.deposit
      ? `Your separate ${money(sent.deposit)} refundable security deposit is not included in the ${asked ? "estimated" : our.booking} total.`
      : "";
  if (asked)
    return {
      kind: "quote",
      head: "Quote request sent",
      eyebrow: `Quote request ${no} sent`,
      title: "Your price is on its way!",
      text: `Your request is in. ${s.name} checks your dates and sends you a price to accept.`,
      notice: before,
      later: receipt.mailed
        ? `We email a copy to ${receipt.mailed}, at most ${COPIES} a day.`
        : "",
      pill: { text: "Quote requested", tone: "quiet" },
      steps: [
        step("done", "Quote request sent", days),
        step(
          "now",
          "The store sends your price",
          "Nothing is booked or charged until then.",
        ),
        step(
          "next",
          "You accept the quote",
          `That reserves your ${our.booking}, if everything is still free.`,
        ),
      ],
      sums: receipt.sent && {
        rows: [row("Estimated total", all)],
        note: [
          sent.unpriced &&
            `Delivery is not in it yet. ${s.name} will price it for you.`,
          about,
        ]
          .filter(Boolean)
          .join(" "),
      },
      hold: {
        title: `Your ${our.items} are not held yet`,
        text: "A quote request holds no dates.",
      },
      sign: null,
      main: browse,
      more: contact ? [contact] : [],
      contact: null,
    };
  const owes = first && first < all,
    confirms = !!s.autoReserve,
    // Theirs already, and a part of the price is still due first.
    due = reserved && !paid && !came && first > 0,
    // The one thing to do now, or the one that was done.
    second = paid
      ? step(
          "done",
          paid < all ? `${money(paid)} paid` : "Paid in full",
          paid < all
            ? `${money(left)} is due before your ${our.booking}.`
            : "Nothing is left to pay.",
        )
      : came
        ? step(
            "done",
            "Payment received",
            "It can take a minute until it shows here.",
          )
        : unknown
          ? step("now", unsure().title, unsure().text)
          : due
            ? step(
                "now",
                `Pay ${money(first)}${owes ? " deposit" : ""}`,
                cards
                  ? "Use the link in our email, or contact the store."
                  : "Contact the store to pay it.",
              )
            : reserved
              ? step(
                  "done",
                  "Nothing to pay now",
                  left
                    ? `${money(left)} is due before your ${our.booking}.`
                    : "",
                )
              : pays.length
                ? step(
                    "now",
                    `Pay ${money(pays[0])}${part ? " deposit" : ""} by card`,
                    part
                      ? `The other ${money(all - pays[0])} is due before your ${our.booking}.`
                      : "Your payment holds the date.",
                  )
                : !first
                  ? step(
                      "now",
                      "The store checks your request",
                      all
                        ? `Nothing to pay now. The total is due before your ${our.booking}.`
                        : "Nothing to pay.",
                    )
                  : step(
                      "now",
                      owes
                        ? `Contact the store to pay ${money(first)} deposit`
                        : "Contact the store to pay and confirm",
                      cards
                        ? "This amount is too small for a card."
                        : card
                          ? NO_CARDS
                          : "Card payments are not available here yet.",
                    ),
    third = reserved
      ? step("done", "Reservation confirmed", "The date is yours.")
      : step(
          paid || came ? "now" : "next",
          "Reservation confirmed",
          !paid && pays.length && confirms
            ? "Your payment confirms it, if everything is still free."
            : pays.length || paid || came
              ? "Payment alone does not confirm it. Wait for our confirmation."
              : "Wait for confirmation before relying on the date.",
        ),
    actions = [
      ...pay,
      // Whoever has nothing else to do here gets the store itself.
      (!reserved || due) && !pay.length && contact,
      browse,
      reserved && !due && contact,
    ].filter(Boolean);
  return {
    kind: reserved ? "reserved" : "request",
    head: reserved ? "Booking confirmed" : "Request received",
    eyebrow: reserved ? `Booking ${no} confirmed` : `Request ${no} received`,
    title: reserved ? "Your date is reserved!" : "You\u2019re one step closer!",
    text: reserved
      ? `${s.name} has your ${our.booking} for these dates.`
      : paid || came
        ? `Your payment is in. ${s.name} still needs to confirm your booking.`
        : `Your request is in. ${s.name} still needs to confirm your booking.`,
    notice:
      receipt.nothing && pays.length
        ? notFound()
        : returned === "canceled" && pays.length
          ? "Your payment was not finished. We are still holding your request for now."
          : returned === "received" && card?.mails
            ? "Our email about your payment is on its way."
            : before,
    later:
      pays.length && receipt.mailed
        ? `Not paying now? A link to pay also goes to ${receipt.mailed} by email.`
        : "",
    pill: reserved
      ? { text: "Reserved", tone: "violet" }
      : { text: "Requested", tone: "warn" },
    steps: [
      step(
        "done",
        sent.accepted
          ? "Quote accepted"
          : receipt.asked
            ? "Quote request received"
            : "Request received",
        days,
      ),
      // What is still to do stands after what is done.
      ...(due ? [third, second] : [second, third]),
    ],
    sums: {
      rows: [
        row(`${our.Booking} total`, all),
        ...(paid
          ? [row("Paid", paid), ...(left ? [row("Left to pay", left)] : [])]
          : owes && !came
            ? [
                row("Booking deposit due first", first),
                row("Remaining balance", all - first),
              ]
            : []),
      ],
      note: about,
    },
    hold:
      sent.until && !paid && !reserved && !came && !unknown
        ? holdSaid(d.zone, sent, our, pays.length > 0)
        : null,
    sign: signs
      ? {
          title: `${our.Booking} agreement`,
          text:
            paid || came || reserved
              ? `One thing is left: your ${agreement}.`
              : `Read and sign the ${agreement} here.`,
        }
      : null,
    main: actions[0],
    more: actions.slice(1),
    contact: pay.length ? contact : null,
  };
}
