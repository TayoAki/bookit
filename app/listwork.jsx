// What the list and the page of an item show of each: what it costs, how many are there on the
// dates of the cart, why it cannot be had, and what a press does. Storefront.jsx makes one for
// each time it draws, so that an item is worked out once, whoever asks.
import {
  clockText,
  deposit,
  duration,
  lineTotal,
  period,
  sectionsOf,
} from "./lib";
import { cartFull } from "./Limit.jsx";
import { answerLines, questionsOf, readAnswers, answerRows } from "./questions";
import { Entry } from "./Item.jsx";
import { isMeasured } from "./shop";

export function listWork(props) {
  const { d, s, our, money, m, show, cart, basket, picks, pick } = props,
    { openItem, sought } = props,
    { products, guessed, askNow, asking, unfit, full, r: bill } = props,
    { add, withMore, alwaysBrought, room, steps } = props,
    known = new Map();
  // The questions of the checkout that are about this item. They can be answered here already.
  const asksOf = (p) =>
    questionsOf(s).filter(
      (q) => q.when === "Items" && q.items.includes(p.id) && q.kind !== "Photo",
    );
  function work(p) {
    const more = withMore(cart, [p.id]),
      at = room({ ...cart, delivery: more.delivery }, p),
      { qty, max, free } = at,
      // Nothing is there on days the store does not take, and a day with no deliveries left
      // has no room for what is only delivered.
      shut = unfit || (p.deliveryOnly ? cartFull(d, more, asking) : full),
      gone = !max || !!shut,
      // What cannot be booked can still be asked for, but not on a day the store is closed.
      // Before somebody chose dates, those are the first thing to ask for.
      ask =
        gone &&
        !guessed &&
        s.quotes === "Beside" &&
        !asking &&
        !unfit &&
        !cartFull(d, p.deliveryOnly ? more : cart, true),
      tiered = p.basis === "Tiered" && p.plan?.tiers?.length > 0,
      total = tiered || p.basis === "Fixed",
      sum = duration(cart) > 0 ? lineTotal({ ...p, qty: 1 }, cart) : p.rate,
      // Nobody chose dates yet: what a tier costs then is only where the prices begin.
      from =
        tiered && guessed && Math.min(...p.plan.tiers.map((v) => v.amount));
    return {
      p,
      at,
      qty,
      max,
      shut,
      ask,
      gone,
      // A quote can be for more than is free, but for no day the store does not take.
      can: !shut && (max > 0 || asking),
      // Dates that Relay filled in say nothing about what is there: nobody asked for them.
      unsure: guessed && gone && !qty,
      amount: from ? "From " + money(from) : money(tiered ? sum : p.rate),
      // What the amount is for. One for the whole of it needs no word on a small card, and
      // says it on the page of the item.
      per: !total ? period(p) : p.unit ? " / " + p.unit : "",
      whole: total && !from ? (p.keep ? " each" : " / " + our.booking) : "",
      dated:
        !guessed && !tiered && sum !== p.rate && money(sum) + " for your dates",
      count:
        guessed || gone || p.service
          ? ""
          : s.hideQty
            ? "Available"
            : max + " available",
      why:
        !guessed && gone
          ? // The rest of the store is there that day, to be picked up.
            max && !full && !unfit
            ? "No delivery then"
            : "Not available then" +
              (free ? " · free from " + clockText(free) : "")
          : "",
      also: [
        alwaysBrought(p) && "Delivery only",
        p.keep && "Yours to keep",
      ].filter(Boolean),
    };
  }
  const offerOf = (p) => {
    if (!known.has(p.id)) known.set(p.id, work(p));
    return known.get(p.id);
  };
  // What `n` of it come to on these dates, with what its questions add.
  const sumOf = (p, n) => {
    const lines = [{ ...p, qty: n }],
      r = { ...cart, lines },
      own = asksOf(p).map((q) => q.id);
    return (
      (duration(cart) > 0 ? lineTotal(lines[0], cart) : p.rate * n) +
      answerLines(
        readAnswers(s, r, answerRows(cart.answers)).filter((a) =>
          own.includes(a.q),
        ),
        lines,
      ).reduce((n, l) => n + l.qty * l.amount, 0)
    );
  };
  // What it costs for how long, where that is no price by the day: "1 day $145 · then $70 for
  // each day more". The days of the cart are only one of them.
  const tiersOf = ({ basis, plan }) => {
    if (basis !== "Tiered" || !plan?.tiers?.length) return "";
    const long = ({ count, unit }) =>
        count + " " + unit.toLowerCase().slice(0, count === 1 ? -1 : undefined),
      { extra } = plan;
    return [
      ...plan.tiers.map((v) => long(v) + " " + money(v.amount)),
      extra?.amount &&
        `then ${money(extra.amount)} for each ${long(extra).replace(/^1 /, "")} more`,
      extra?.free && "longer costs nothing more",
    ]
      .filter(Boolean)
      .join(" · ");
  };
  // The security deposit for one of them, or "".
  const securityOf = (p) => {
    const sum = deposit(
      s,
      { ...bill, extras: [], lines: [{ ...p, qty: 1 }] },
      products,
      d.profile,
    );
    return sum > 0 ? money(sum) : "";
  };
  // Puts `n` of it in the cart, or asks for a price for it.
  const take = (p, n = 1) => {
    basket({
      ...add(cart, p, n),
      ...(offerOf(p).ask ? { quote: true } : {}),
    });
    if (s.direct && !m) show("Your rental");
  };
  const counter = (p) => steps(cart, p, basket, offerOf(p).at);

  // The variations of an item, and the one that is chosen.
  const variations = (p) =>
      p.family ? products.filter((v) => v.family === p.family) : [p],
    chosenOf = (items) =>
      items.find((v) => v.id === picks[v.family]) || items[0],
    pickOf = (items) => (id) => pick((v) => ({ ...v, [items[0].family]: id })),
    // What has to be chosen before one can go in the cart is chosen on its page. Its
    // questions are not: the checkout asks them too, and lets nobody past one it needs.
    choosy = (items) => items.length > 1 || isMeasured(items[0]),
    entries = (items) => [
      ...items
        .reduce((all, p) => {
          const key = p.family || p.id;
          return all.set(key, [...(all.get(key) || []), p]);
        }, new Map())
        .values(),
    ];
  const pictured = products.some((p) => p.photos?.length || p.photo);
  // One card. `eager` is a photo of the first screen, which does not wait.
  const card = (items, eager) => {
    const p = chosenOf(items);
    return (
      <Entry
        key={items[0].family || items[0].id}
        {...{ p, items, eager, askNow, counter, take }}
        offer={offerOf(p)}
        choose={choosy(items)}
        bare={!pictured}
        open={() => {
          sought.current.opened = items[0].family || items[0].id;
          openItem(p);
        }}
      />
    );
  };
  // The list under the headings of the store: [{name, items, list: [{name, words, gone, el}]}].
  const shelves = () =>
    sectionsOf(products, s).map(({ name, items }) => ({
      name,
      items,
      list: entries(items).map((items) => ({
        key: items[0].family || items[0].id,
        name: items.map((p) => p.name).join(" "),
        words: items
          .map((p) => [p.name, p.category, p.brief, p.description])
          .join(" "),
        // One that is in the cart stays in view, whatever the dates are now.
        gone: items.every((p) => offerOf(p).gone && !offerOf(p).qty),
        el: (eager) => card(items, eager),
      })),
    }));
  return {
    ...{ offerOf, sumOf, tiersOf, securityOf, take, counter, asksOf },
    ...{ variations, chosenOf, pickOf, shelves, card, entries },
  };
}
