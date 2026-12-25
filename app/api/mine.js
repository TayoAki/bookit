// An order the way its customer gets it in their account: nothing of what only the store
// writes down, and no amount before the store has sent one.
import { fulfillment } from "../states.js";
import { quoteState, requestText } from "../quotes.js";
import {
  asks,
  billRows,
  firstDue,
  isLate,
  lapse,
  lineTotal,
  returnable,
  total,
} from "../lib.js";

// The pill of the office, in words that fit whoever booked. What the store has yet to do or to
// write down, such as pieces nobody has counted, is not theirs to worry about.
const THEIRS = {
  "Quote request": ["Quote requested", "quiet"],
  "Quote sent": ["Quote sent", "warn"],
  "Quote out of date": ["Quote changing", "quiet"],
  "Quote accepted": ["Quote accepted", "violet"],
  "Hand-over not marked": ["Reserved", "violet"],
  Archived: ["Done", "good"],
};
export function pillOf(d, o) {
  // Whether pieces are counted or missing is between the store and its crew. The hour is the
  // store's own already.
  const { text, kind } = fulfillment(
      { zone: "UTC" },
      { ...o, missing: undefined },
      Date.parse(d.now + "Z"),
    ),
    [words, color] = THEIRS[text] || [text, kind];
  return { text: words, kind: color };
}
// `d` is the data of the store, with its day (`today`) and its hour (`now`).
export function mineOf(d, o) {
  const draft = o.status === "Draft",
    quote = draft && o.quote,
    all = !draft
      ? total(o)
      : // Without a price until the store sent one, and while it changes that.
        (o.quote || o.agreement)?.outdated
        ? null
        : (quote?.total ?? (o.agreement ? total(o) : null)),
    bill = all == null ? [] : billRows(o),
    // Only rows that come to the total they stand above.
    whole = bill.length && bill.reduce((n, v) => n + v.amount, 0) === all,
    open = !!quote && quoteState(o, d.today) === "open",
    ahead = draft || ["Requested", "Reserved"].includes(o.status);
  return {
    id: o.id,
    start: o.start,
    end: o.end,
    timed: !!o.timed,
    fromTime: o.fromTime,
    toTime: o.toTime,
    delivery: !!o.delivery,
    status: o.status,
    asking: requestText(o, d.today),
    pill: pillOf(d, o),
    late: isLate(o, d.now),
    total: all,
    paid: o.paid,
    // What they are asked for now, and whether the store asks for the rest at all: what it
    // gave back may be a gift.
    now: draft ? (open ? quote.now : 0) : firstDue(d.settings, o),
    owes: !draft && o.status !== "Canceled" && asks(o),
    // The security deposit that comes on top of the total, until the store has it.
    deposit: ahead && all != null && !o.held && !o.kept ? o.deposit || 0 : 0,
    // Until when a request is held, and until when a quote can be accepted.
    until: Number.isFinite(lapse(o)) ? lapse(o) : null,
    good: open ? quote.until : "",
    // Nothing to bring back: finished, not "returned".
    done: o.status === "Returned" && !returnable(o),
    back: returnable(o),
    lines: o.lines.map((l) => ({
      id: l.id,
      name: l.name,
      qty: l.qty,
      unit: l.unit,
      ...(whole && { amount: lineTotal(l, o) }),
    })),
    more: whole ? bill.slice(o.lines.length) : [],
  };
}
