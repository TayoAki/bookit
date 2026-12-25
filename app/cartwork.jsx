// What a cart comes to and whether the store takes it, for every screen of the store: the list,
// an item, the cart and what is in the bar below them.
import { priceOrder } from "./ops";
import {
  deposit,
  dueNow,
  nowIn,
  restriction,
  subtotal,
  total,
  untaxedFee,
} from "./lib";
import { storeSlug } from "./here";
import {
  answerLines,
  answerRows,
  applies,
  questionsOf,
  readAnswers,
} from "./questions";
import { LimitNote, NextOpen, cartFull } from "./Limit.jsx";
import { lineWork } from "./lines";

export function cartWork({ d, s, cart, basket, trip, money }) {
  const { products } = d,
    // The date and time at the store, on its page: the visitor may be anywhere.
    storeNow = nowIn(d.zone),
    today = storeNow.slice(0, 10),
    // A cart that asks for a quote: a store can offer that beside booking, or only that.
    quotesOnly = s.quotes === "Instead",
    asking = quotesOnly || (s.quotes === "Beside" && !!cart.quote),
    // Why the store does not take these dates, and why it takes no more jobs for this cart.
    unfit = restriction(s, cart.start, cart.end, cart, storeNow),
    full = cartFull(d, cart, asking),
    // The questions this cart has to answer, and what the answers add to the price.
    asked = questionsOf(s).filter((q) => applies(q, cart)),
    answers = readAnswers(s, cart, answerRows(cart.answers));
  const work = lineWork({ d, shop: true, asking, money, today, storeNow }),
    slug = storeSlug(),
    picked = work.pieces(cart);
  // What the cart comes to, the way the server will work it out.
  const bill = () => {
    const r = {
      ...cart,
      extras: answerLines(answers, cart.lines),
      feeName: "Delivery",
      fee: (!trip?.problem && trip?.fee) || 0,
      tax: d.profile?.customerTax ?? s.tax,
    };
    r.feeExempt = untaxedFee(s, r);
    if (d.profile?.discount && !r.applied) {
      const temp = {
        ...r,
        c: d.profile.id,
        code: "",
      };
      priceOrder({ ...d, people: [d.profile] }, temp);
      r.discount = temp.discount;
    }
    // Until the store has answered about the coupon of a cart that got smaller.
    r.discount = Math.min(r.discount || 0, subtotal(r));
    r.deposit = deposit(s, r, products, d.profile);
    const now = dueNow(s, r),
      all = total(r),
      // The total has no delivery in it yet.
      open = !!trip && (trip.waiting || !!trip.problem);

    return { r, now, all, open };
  };
  const { r, now, all, open } = bill(),
    // A quote can be for a place the store has no delivery price for.
    unpriced = asking && !!trip?.ask,
    wrong = unfit,
    // What is wrong with the dates, next to both pairs of date fields.
    shut = wrong ? (
      <div className="fullDays">
        <p role="alert">{wrong}</p>
        <NextOpen {...{ d, cart, asking }} now={storeNow} set={basket} />
      </div>
    ) : (
      <LimitNote {...{ d, cart, asking }} now={storeNow} set={basket} />
    ),
    quoteNote = (
      <p role="status">
        Nothing is booked or charged. {s.name} checks your dates and sends you a
        price to accept.
      </p>
    );
  return {
    ...work,
    products,
    storeNow,
    today,
    quotesOnly,
    asking,
    unfit,
    full,
    asked,
    answers,
    picked,
    r,
    now,
    all,
    open,
    unpriced,
    wrong,
    shut,
    quoteNote,
    slug,
  };
}
