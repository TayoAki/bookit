// What a cart comes to and whether the store takes it, for every screen of the store: the list,
// an item, the cart and what is in the bar below them.
import { asksTimes, nowIn, restriction } from "./lib";
import { firstDates } from "./cart";
import { priceOf } from "./sums";
import { storeSlug } from "./here";
import { answerRows, applies, questionsOf, readAnswers } from "./questions";
import { LimitNote, NextOpen, cartFull } from "./Limit.jsx";
import { lineWork } from "./lines";

export function cartWork({ d, s, cart, basket, away, money }) {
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
    // Relay filled in the first dates the store takes, and nobody chose any yet.
    first = firstDates(s, storeNow, asksTimes(d)),
    guessed =
      !unfit &&
      !full &&
      first.start === cart.start &&
      first.end === cart.end &&
      cart.sure !== cart.start,
    // The questions this cart has to answer, and what the answers add to the price.
    asked = questionsOf(s).filter((q) => applies(q, cart)),
    answers = readAnswers(s, cart, answerRows(cart.answers));
  const work = lineWork({ d, shop: true, asking, money, today, storeNow }),
    slug = storeSlug(),
    picked = work.pieces(cart);
  // What the cart comes to, the way the server will work it out.
  const { r, now, all, open, unpriced } = priceOf(d, cart, { far: away.far }),
    wrong = unfit,
    // What is wrong with the dates, next to both pairs of date fields.
    shut = wrong ? (
      <div className="fullDays">
        <p role="alert">{wrong}</p>
        <NextOpen {...{ d, cart, asking }} now={storeNow} set={basket} />
      </div>
    ) : (
      <LimitNote
        {...{ d, cart, asking, guessed }}
        now={storeNow}
        set={basket}
      />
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
    guessed,
    slug,
  };
}
