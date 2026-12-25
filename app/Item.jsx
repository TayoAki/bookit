// One item of a store: its card in the list, and its own page with all there is to know about
// it. What it costs, how many are free on the chosen dates and why it cannot be had comes
// from listwork.jsx.
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import Count from "./Count";
import { Gallery } from "./Photos.jsx";
import { pictures } from "./photos";
import { more } from "./Questions.jsx";
import { unitText } from "./lib";
import { deliveryText } from "./shop";
import { byPlace } from "./areas";
import { ListRow, Pill } from "./parts";
import { track } from "./track";
import { useWords } from "./useWords";

// An amount of these is typed, and one of them is nothing anybody wants: 1 foot of garland.
const measured =
  /^(foot|feet|ft|yards?|yd|inch(es)?|in|met(er|re)s?|m|cm|miles?|mi|km|(square|sq|linear)\b.*)$/i;
export const isMeasured = (p) => measured.test(p.unit || "");

// Variations are one entry, with a choice in it: "Tablecloth", and not "Tablecloth · Red".
export const titleOf = (p, items) => {
  const own = " · " + p.option;
  return items.length > 1 && p.name.endsWith(own)
    ? p.name.slice(0, -own.length)
    : p.name;
};
// What was pressed is gone, such as Add, which turns into a counter: whoever works with the
// keyboard goes on from the button that came in its place, not from the top of the page.
const stay = ({ currentTarget: box }) =>
  requestAnimationFrame(() => {
    if (document.activeElement === document.body)
      [...box.querySelectorAll("button:enabled")].at(-1)?.focus();
  });
const Price = ({ amount, per, dated }) => (
  <span className="price">
    <b>{amount}</b>
    {per && <small> {per.trim()}</small>}
    {dated && <small className="dated">{dated}</small>}
  </span>
);
// What a card has room for: "Delivery" and not "Delivery only".
const short = (text) => text.replace(/^Delivery only$/, "Delivery");

// A card of the list. `offer` is what listwork.jsx says of it, `choose` whether something has
// to be chosen on its page first. `bare` is a store without any photos, where a row of
// initials would only take the room.
export function Entry(props) {
  const { p, items, offer, choose, eager, bare, open } = props,
    { counter, take, askNow } = props,
    { qty, gone, ask, unsure, count, why, also } = offer,
    title = titleOf(p, items),
    says = [count || why, ...also.map(short)].filter(Boolean).join(" · ");
  return (
    <article data-item={p.family || p.id}>
      {!bare && (
        <div
          className="shot"
          onClick={(e) => !e.target.closest("button") && open()}
        >
          <Gallery key={p.id} {...{ p, eager }} />
        </div>
      )}
      <div className="offer">
        <h3>
          <button type="button" className="itemName" onClick={open}>
            {title}
          </button>
        </h3>
        {p.brief && <p className="cardFacts">{p.brief}</p>}
        {says && (
          <p className={"stock" + (why ? " gone" : count ? "" : " plain")}>
            {says}
          </p>
        )}
        <div className="row between offerEnd" onClick={stay}>
          <Price {...offer} />
          {qty && !(choose && gone) ? (
            counter(p)
          ) : ask ? (
            <button
              type="button"
              className="add"
              aria-label={"Ask for a quote for " + p.name}
              onClick={() => take(p)}
            >
              Ask for a quote
            </button>
          ) : unsure ? (
            // The dates that Relay filled in do not suit it. Others may.
            <button
              type="button"
              className="add"
              aria-label={"Choose dates for " + p.name}
              onClick={askNow}
            >
              Choose dates
            </button>
          ) : choose ? (
            <button
              type="button"
              className="add"
              aria-label={"Choose " + title}
              onClick={open}
            >
              Choose
            </button>
          ) : (
            <button
              type="button"
              className="add"
              aria-label={"Add " + p.name}
              disabled={!offer.can}
              onClick={() => take(p)}
            >
              <span aria-hidden="true">+</span> Add
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

// The address of one item, to send to somebody.
const linkTo = (id, slug) => {
  // On the store's own address nothing else says which store it is.
  const query = new URLSearchParams(location.search),
    own = !query.has("shop") && !query.has("store");
  return (
    location.origin +
    (own ? "/?item=" : `/store?shop=${encodeURIComponent(slug)}&item=`) +
    id
  );
};
function Share({ p, title, slug }) {
  const our = useWords(),
    [said, say] = useState(""),
    send = async () => {
      const url = linkTo(p.id, slug);
      // A phone has a menu of its own for this. A computer copies it.
      if (navigator.share && matchMedia("(pointer: coarse)").matches)
        return navigator.share({ title, url }).catch(() => {});
      try {
        await navigator.clipboard.writeText(url);
        say("Link copied.");
      } catch {
        say(url);
      }
    };
  return (
    <div className="share">
      <button type="button" onClick={send}>
        <I.Share2 /> Share this {our.thing}
      </button>
      <p role="status">{said}</p>
    </div>
  );
}

// The owner's short facts in two lines, as "Up to 8 children · needs an outlet" is written:
// the first of them, and under it the others.
const factsOf = (brief) => {
  const [first, ...rest] = brief.split(/\s+·\s+/),
    text = rest.join(" · ");
  return [first, text && text[0].toUpperCase() + text.slice(1)];
};
// How somebody gets it, in the words of the settings.
function wayOf(s, p, money) {
  const fee = deliveryText(s, money, true),
    price = fee && (byPlace(s) ? fee + ", calculated at checkout." : fee + ".");
  if (p.service) return null;
  if (s.deliveryOnly || p.deliveryOnly)
    return [
      "Delivery only",
      // An item that is only delivered, at a store that stopped delivering.
      s.delivery || s.deliveryOnly
        ? price || "We bring it and pick it up."
        : "This store does not deliver now.",
    ];
  if (s.delivery) return ["Pickup or delivery", price];
  return ["Pickup", s.pickup ? "At " + s.pickup : "You pick it up from us."];
}
const Row = ({ icon: Icon, title, text }) => (
  <li>
    <Icon aria-hidden="true" />
    <span>
      <b>{title}</b>
      {text && <small>{text}</small>}
    </span>
  </li>
);

// One choice, in a box with its name inside.
const Choice = ({ name, value, onChange, children }) => (
  <label className="box">
    {name}
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {children}
    </select>
  </label>
);
// A question of the checkout that is about this item. What is answered here is filled in there.
function Asked({ q, value = "", set, products, money }) {
  const name = q.ask + (q.required ? "" : " (optional)");
  if (["Yes or no", "Choose one"].includes(q.kind))
    return (
      <Choice name={name} value={value} onChange={set}>
        <option value="">Choose</option>
        {(q.kind === "Choose one"
          ? q.options
          : [
              { id: "Yes", label: "Yes", charge: q.charge },
              { id: "No", label: "No" },
            ]
        ).map(({ id, label, charge }) => {
          const extra = more(charge, q, products, money);
          return (
            <option key={id} value={id}>
              {label + (extra ? " · " + extra : "")}
            </option>
          );
        })}
      </Choice>
    );
  return (
    <label className="box">
      {name}
      <input
        {...(q.kind === "Number"
          ? { inputMode: "numeric", maxLength: 3 }
          : { maxLength: 500 })}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}

// What goes well with an item: the owner's own choice, as cards, and bundles with it.
function Goes({
  p,
  list,
  d,
  cart,
  basket,
  addKit,
  kitText,
  alwaysBrought,
  prod,
}) {
  const { related = [], relatedKits = [] } = p,
    has = (id) => cart.lines.some((l) => l.id === id),
    cards = list.entries(
      related
        .map(prod)
        .filter((v) => v && (!p.family || v.family !== p.family)),
    ),
    kits = (d.kits || []).filter(
      (k) => relatedKits.includes(k.id) && k.ids.every(prod),
    );
  return (
    (cards.length > 0 || kits.length > 0) && (
      <section className="goesWith">
        <h2>Goes well with it</h2>
        {cards.length > 0 && (
          <div className="shelf">{cards.map((items) => list.card(items))}</div>
        )}
        {kits.map((k) => (
          <ListRow
            key={k.id}
            icon={I.Boxes}
            title={k.name}
            note={
              kitText(k) +
              (k.ids.some((id) => alwaysBrought(prod(id)))
                ? " · delivery only"
                : "")
            }
          >
            <button
              type="button"
              className="add"
              aria-label={"Add " + k.name}
              disabled={
                k.ids.every(has) ||
                k.ids.some((id) => {
                  const { can, max } = list.offerOf(prod(id));
                  return !can || max < (k.counts?.[id] || 1);
                })
              }
              onClick={() => basket(addKit(cart, k))}
            >
              <span aria-hidden="true">+</span> Add
            </button>
          </ListRow>
        ))}
      </section>
    )
  );
}

// The page of an item. `list` is what listwork.jsx knows, `line` the dates with the way to
// change them and `shut` what is wrong with those, `kind` its heading. `review` leads to the
// cart and `back` to where they came from.
export function ItemPage(props) {
  const { d, s, app, money, products, cart, basket, slug, asking } = props,
    { item, list, line, shut, kind, askNow, review, back } = props,
    our = useWords(),
    items = list.variations(item),
    p = list.chosenOf(items),
    offer = list.offerOf(p),
    { qty, gone, ask, can, count, why, also, max } = offer,
    title = titleOf(p, items),
    [n, many] = useState(1),
    measured = isMeasured(p),
    asked = list.asksOf(p),
    secures = list.securityOf(p),
    tiers = list.tiersOf(p),
    [first, rest] = p.brief ? factsOf(p.brief) : [],
    way = wayOf(s, p, money),
    head = useRef(),
    // The button that adds it becomes the one to the cart. The second press of somebody who
    // presses twice is not meant for that one.
    added = useRef(0),
    now = qty || n,
    counter = qty ? (
      list.counter(p)
    ) : (
      <Count
        name={p.name}
        less="One fewer"
        more="One more"
        unit={p.unit}
        value={n}
        least={1}
        max={asking ? 9999 : Math.max(1, max)}
        set={many}
      />
    ),
    amount = money(list.sumOf(p, now)),
    seen = () => track(d.visits, "item_viewed", p.id);
  // Whoever looks at an item counts for the owner's Visitors page, once for each.
  useEffect(() => {
    seen();
    many(1);
  }, [p.id]);
  // Another screen: a screen reader and the Tab key begin with its name.
  useEffect(() => head.current.focus({ preventScroll: true }), []);
  return (
    <div className="itemPage">
      {!app && (
        <button type="button" className="itemBack" onClick={back}>
          <I.ChevronLeft /> Back to all {our.goods}
        </button>
      )}
      <div className="itemBody">
        {pictures(p).length > 0 && (
          <div className="shot">
            <Gallery key={p.id} p={p} large opened={seen} />
          </div>
        )}
        <div className="itemText">
          <div className="itemHead">
            {kind && <p className="eyebrow">{kind}</p>}
            <h1 ref={head} tabIndex={-1}>
              {title}
            </h1>
          </div>
          <div className="row between itemPrice">
            <Price {...offer} per={offer.per || offer.whole} />
            {(count || why) && (
              <Pill kind={why ? "warn" : "good"}>{count || why}</Pill>
            )}
          </div>
          {line}
          {shut}
          {(items.length > 1 || measured) && (
            <div className="choices">
              {items.length > 1 && (
                <Choice
                  name={p.familyName || "Version"}
                  value={p.id}
                  onChange={(id) => list.pickOf(items)(+id)}
                >
                  {items.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.option +
                        (list.offerOf(v).why ? " · not available then" : "")}
                    </option>
                  ))}
                </Choice>
              )}
              {measured && (
                <div className="howMuch">
                  <span>How many {unitText(2, p.unit)}</span>
                  {counter}
                </div>
              )}
            </div>
          )}
          <div className={"itemBar" + (gone && !qty ? " gone" : "")}>
            {measured ? (
              <p className="barSum">
                <b>{amount}</b>
                <small>
                  {now} {unitText(now, p.unit)}
                </small>
              </p>
            ) : (
              (!gone || qty > 0) && (
                <div className="itemMany" onClick={stay}>
                  {counter}
                </div>
              )
            )}
            {qty ? (
              <button
                type="button"
                className="primary"
                onClick={() => Date.now() - added.current > 600 && review()}
              >
                <I.ShoppingCart />{" "}
                {asking ? "Review request" : "Review booking"}
              </button>
            ) : ask ? (
              <button
                type="button"
                className="primary"
                onClick={() => list.take(p, n)}
              >
                Ask for a quote
              </button>
            ) : !can ? (
              <button type="button" className="primary" onClick={askNow}>
                <I.Calendar /> Choose other dates
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  added.current = Date.now();
                  list.take(p, n);
                }}
              >
                <I.ShoppingCart />
                <span>Add to cart{measured ? "" : " · " + amount}</span>
              </button>
            )}
            <p role="status" className="offscreen">
              {qty > 0 && `${qty} in your cart`}
            </p>
          </div>
          <article className="itemFacts">
            {p.description && (
              <>
                <h2>About this {our.thing}</h2>
                <p className="asTyped">{p.description}</p>
              </>
            )}
            <ul>
              {first && <Row icon={I.Box} title={first} text={rest} />}
              {way && <Row icon={I.Truck} title={way[0]} text={way[1]} />}
              {also.includes("Yours to keep") && (
                <Row
                  icon={I.Gift}
                  title="Yours to keep"
                  text="Nothing to bring back."
                />
              )}
              {secures && (
                <Row
                  icon={I.ShieldCheck}
                  title={"Security deposit " + secures}
                  text="Refundable, on top of the price."
                />
              )}
              {tiers && (
                <Row icon={I.Clock} title="What it costs" text={tiers} />
              )}
            </ul>
          </article>
          {asked.length > 0 && (
            <section className="choices itemAsks">
              <h2>A few questions</h2>
              <p>Answer them now, or when you book.</p>
              {asked.map((q) => (
                <Asked
                  key={q.id}
                  {...{ q, products, money }}
                  value={cart.answers?.[q.id]}
                  set={(value) =>
                    basket((v) => ({
                      ...v,
                      answers: { ...v.answers, [q.id]: value },
                    }))
                  }
                />
              ))}
            </section>
          )}
          <Share {...{ p, title, slug }} />
        </div>
      </div>
      <Goes {...props} p={p} />
    </div>
  );
}
