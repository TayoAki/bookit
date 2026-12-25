// The page of a store: its frame, the banner and what it offers. On a phone it is an app with a
// few screens (screens.js). page.jsx keeps the cart and what is open, cartwork.jsx works out what
// the cart comes to, and Cart.jsx is the way to book.
import * as I from "lucide-react";
import { Portal } from "./Portal";
import {
  asksTimes,
  clockText,
  closure,
  date,
  deliveryOnlyText,
  deposit,
  duration,
  lineTotal,
  openDays,
  readable,
  restriction,
  sectionsOf,
  subtotal,
  terms,
} from "./lib";
import { pictures } from "./photos";
import Modal from "./Modal";
import SignAgreement, { unsigned } from "./Sign";
import { calm, storeSlug } from "./here";
import { track } from "./track";
import { answerLines } from "./questions";
import { cartFull } from "./Limit.jsx";
import { dayIs, onlyClosed } from "./limit.js";
import { firstDates } from "./cart";
import { SignupForm, SignupPopup } from "./Signup";
import { heading, ownHeading } from "./words";
import Shelf, { headed } from "./Shelf";
import Rentals, { DatesPill } from "./Rentals";
import { Cover, DatesButton, Explore, Tiles, Ways } from "./Home";
import Menu from "./Menu";
import Dates from "./Dates";
import { together } from "./days";
import Tabs from "./Tabs";
import { glide } from "./screens";
import { Entry, ItemPage, Lazy } from "./Item.jsx";
import { Cut, DateFields, Facts } from "./Short";
import {
  areasText,
  contacts,
  datesText,
  daysText,
  deliveryText,
  feeText,
  lowest,
  phoneIn,
  screenUrl,
  shortDates,
  townIn,
  waysText,
} from "./shop";
import { Empty } from "./parts";
import DateBoxes from "./DateBoxes";
import { cartWork } from "./cartwork";
import Cart from "./Cart.jsx";
import Received from "./Received";
import "./shop.css";
import "./home.css";
import "./checkout.css";

// What was pressed is gone, such as Add, which turns into a counter: whoever works with the
// keyboard goes on from the button that came in its place, not from the top of the page.
const stay = ({ currentTarget: box }) =>
  requestAnimationFrame(() => {
    if (document.activeElement === document.body)
      [...box.querySelectorAll("button:enabled")].at(-1)?.focus();
  });
export default function Storefront(props) {
  const {
      d,
      s,
      our,
      money,
      m,
      x,
      modal,
      show,
      close,
      load,
      cart,
      basket,
      picks,
      pick,
      receipt,
      confirm,
      moved,
      mails,
      picking,
      askDates,
      brought,
      typed,
      remember,
      toList,
      sought,
      app,
      screens,
      openItem,
    } = props,
    work = cartWork(props),
    all = { ...props, ...work },
    {
      prod,
      add,
      withMore,
      alwaysBrought,
      room,
      priced,
      steps,
      products,
      storeNow,
      today,
      asking,
      unfit,
      full,
      answers,
      picked,
      r,
      wrong,
      shut,
      slug,
    } = work;
  // Where Stripe sends a customer back to: received, held (a deposit) or canceled.
  const returned = new URLSearchParams(location.search).get("card") || "",
    // Paying took them away from the button to sign with.
    toSign = returned === "received" && unsigned(storeSlug());
  // An item on the public store: what it costs and how many there are on the dates of the
  // cart, and the control that adds it. Its entry in the list and its own page (Item.jsx) say
  // the same.
  function offered(r, p, change) {
    const more = withMore(r, [p.id]),
      at = room({ ...r, delivery: more.delivery }, p),
      { qty, max, free } = at,
      [amount, per] = priced(r, p),
      sum = duration(r) > 0 ? lineTotal({ ...p, qty: 1 }, r) : p.rate,
      // Nothing is there on days the store does not take, and a day with no deliveries left
      // has no room for what is only delivered.
      shut = unfit || (p.deliveryOnly ? cartFull(d, more, asking) : full),
      // What cannot be booked can still be asked for, but not on a day the store is closed.
      ask =
        s.quotes === "Beside" &&
        !asking &&
        !unfit &&
        (!max || !!shut) &&
        !cartFull(d, p.deliveryOnly ? more : r, true);
    return {
      cost: {
        amount,
        per,
        // The rate says what a day costs, and not what these days do.
        dated: !p.plan && sum !== p.rate && money(sum) + " for your dates",
      },
      notes: [
        p.keep && { text: "Yours to keep" },
        alwaysBrought(p) && { text: "Delivery only" },
        (!p.service || (shut && !full)) &&
          (max && !shut
            ? {
                text: s.hideQty ? "Available" : max + " available",
                plenty: s.hideQty || max > 5,
              }
            : {
                gone: true,
                text:
                  // The rest of the store is there that day, to be picked up.
                  max && !full && !unfit
                    ? "No delivery then"
                    : "Not available then" +
                      (free ? " · free from " + clockText(free) : ""),
              }),
      ].filter(Boolean),
      seen: () => track(d.visits, "item_viewed", p.id),
      control: qty ? (
        steps(r, p, change, at)
      ) : (
        <div className="step">
          <button
            type="button"
            className={ask ? "ask" : "primary"}
            aria-label={ask ? "Ask for a quote for " + p.name : "Add " + p.name}
            disabled={!ask && ((!max && !asking) || !!shut)}
            onClick={() => {
              change({
                ...add(r, p, 1),
                ...(ask ? { quote: true } : {}),
              });
              if (s.direct && (!m || m === "Item")) show("Your rental");
            }}
          >
            {ask ? (
              "Ask for a quote"
            ) : (
              <>
                <I.Plus /> Add
              </>
            )}
          </button>
        </div>
      ),
    };
  }
  // The variations of an item, and the one that is chosen.
  const variations = (p) =>
      p.family ? products.filter((v) => v.family === p.family) : [p],
    chosenOf = (items) =>
      items.find((v) => v.id === picks[v.family]) || items[0],
    picksIn = (items) => (id) => pick((v) => ({ ...v, [items[0].family]: id }));
  const accent = readable(s.siteDesign?.accent || s.brand || ""),
    pictured = products.filter((p) => pictures(p).length);
  const hours = [
      openDays(s),
      s.opens && s.closes && clockText(s.opens) + " to " + clockText(s.closes),
    ]
      .filter(Boolean)
      .join(", "),
    // The same on a phone, "8 AM to 8 PM".
    short = together(hours.replaceAll(":00", "")),
    brings = deliveryText(s, money),
    call = phoneIn(s.siteDesign?.contact),
    // Relay filled in the first dates the store takes, and nobody chose any yet.
    first = firstDates(s, storeNow, asksTimes(d)),
    guessed =
      !wrong &&
      !full &&
      first.start === cart.start &&
      first.end === cart.end &&
      cart.sure !== cart.start,
    dated = !guessed && duration(cart) > 0 && shortDates(cart),
    // Fields for the times that are out of sight on a phone come up when it is about them.
    ofTimes =
      !!cart.timed &&
      !!wrong &&
      (/\btimes?\b/.test(wrong) || !(duration(cart) > 0));
  // Whether there is a store to look through: not before a sign-in it asks for, and not
  // while it is paused. A phone shows it beside the request that was just sent.
  const barred = s.accounts === "Browse" && !d.profile,
    live = !barred && !!s.open && (!receipt || app),
    // What the cart comes to so far, and what that leaves out.
    sum = money(
      subtotal({ ...cart, extras: answerLines(answers, cart.lines) }),
    ),
    before =
      cart.delivery || s.tax > 0
        ? "before " +
          [cart.delivery && "delivery", s.tax > 0 && "tax"]
            .filter(Boolean)
            .join(" and ")
        : "",
    // What holds the date, in a few words, or "" where all of it is due at once.
    holds =
      s.quotes === "Instead"
        ? "Ask for a quote: we send you a price to accept"
        : s.upfront === "Nothing"
          ? "Nothing to pay when you book"
          : ["Percentage", "Fixed amount"].includes(s.upfront)
            ? (s.upfront === "Percentage"
                ? s.upfrontAmount / 100 + "%"
                : money(s.upfrontAmount)) + " deposit holds your date"
            : "",
    rules = [
      s.minimum > 1 && "Minimum " + s.minimum + " days",
      s.lead > 0 &&
        "Book at least " +
          s.lead +
          (s.lead === 1 ? " day" : " days") +
          " ahead",
      products.some(
        (p) => !p.plan && !p.service && !["Fixed", "Free"].includes(p.basis),
      ) && "Part of a day, week or hour counts as a whole one",
    ].filter(Boolean);
  // The list, with its headings. The first photos are on the first screen.
  let soon = 4;
  const entries = (items) => [
      ...items
        .reduce((all, p) => {
          const key = p.family || p.id;
          return all.set(key, [...(all.get(key) || []), p]);
        }, new Map())
        .values(),
    ],
    // On a phone what is not there for these dates comes last under its heading, and says
    // why. On a computer it keeps its place: more of the list is in view.
    sorted = (all) => {
      if (!app) return all;
      const gone = new Set(
        all.filter((items) =>
          items.every((p) =>
            offered(cart, p, basket).notes.some((v) => v.gone),
          ),
        ),
      );
      return [...all].sort((a, b) => gone.has(a) - gone.has(b));
    },
    shelves = () =>
      sectionsOf(products, s).map(({ name, items }) => ({
        name,
        items,
        list: sorted(entries(items)).map((items) => {
          const eager = soon-- > 0;
          return {
            name: items.map((p) => p.name).join(" "),
            words: items
              .map((p) => [p.name, p.category, p.brief, p.description])
              .join(" "),
            el: (
              <Lazy
                key={items[0].family || items[0].id}
                draw={() => {
                  const p = chosenOf(items);
                  return (
                    <Entry
                      {...{ p, items, eager, stay }}
                      {...offered(cart, p, basket)}
                      bare={!pictured.length}
                      pick={picksIn(items)}
                      open={() => openItem(p)}
                    />
                  );
                }}
              />
            ),
          };
        }),
      })),
    photosOf = ({ items }) => items.map((p) => pictures(p)[0]).filter(Boolean),
    // From the request that was sent on to the list.
    browse = () => {
      confirm(null);
      if (app && headed(shelves()))
        screens.go({ view: "rentals" }, { way: "in" });
    },
    itemPage = (linked) => {
      const items = variations(linked),
        p = chosenOf(items),
        secures = deposit(
          s,
          { ...r, extras: [], lines: [{ ...p, qty: 1 }] },
          products,
          d.profile,
        );
      return (
        <ItemPage
          {...{ p, items, stay, close, slug }}
          {...offered(cart, p, basket)}
          pick={picksIn(items)}
          dates={duration(cart) > 0 && datesText(cart)}
          extra={
            secures > 0 &&
            `Plus a refundable security deposit of ${money(secures)}.`
          }
          go={
            cart.lines.some((l) => l.id === p.id) && (
              <button
                type="button"
                className="primary"
                onClick={() => show("Your rental")}
              >
                {asking ? "Review request" : "Review booking"}
              </button>
            )
          }
        />
      );
    };
  const sections = live ? shelves() : [],
    grouped = headed(sections),
    // A short list needs no screen of its own: it is on Home.
    tabs = [
      "home",
      live && grouped && "rentals",
      live && "cart",
      "menu",
    ].filter(Boolean),
    view = tabs.includes(screens.view) ? screens.view : "home",
    onHome = app && view === "home",
    // The photo with the headline, and one on the tile of each heading. Where the first
    // heading has another one, its tile does not repeat the one above it.
    { cover } = s.siteDesign || {},
    front = !cover && sections.map(photosOf).find((v) => v.length)?.[0],
    kinds = sections.map((v) => {
      const all = photosOf(v),
        from = lowest(v.items);
      return {
        name: v.name,
        photo: all[0] && all[0].src === front?.src ? all[1] || front : all[0],
        from: from && money(from),
      };
    }),
    screen = (view, category) => screenUrl(location.href, { view, category }),
    title = s.siteDesign?.heading || ownHeading(s) || heading(our),
    intro = s.siteDesign?.hero || s.message,
    message =
      s.siteDesign?.hero && s.message !== s.siteDesign.hero && s.message,
    askNow = () => askDates("page"),
    news = (
      <>
        {(moved || returned) && (
          <p role="status" className="payNote">
            {moved
              ? `Request #${moved} has changed since. Our emails to you say how it stands.`
              : returned === "received"
                ? "Thank you. Your payment is in" +
                  (mails ? ", and our email about it is on its way." : ".")
                : returned === "held"
                  ? "Thank you. Your security deposit is held on your card. You were not charged."
                  : "Your payment was not finished. We are still holding your request for now. You can pay with the link in our email, which can take half an hour to arrive."}
          </p>
        )}
        {toSign && (
          <div className="payNote row between actions">
            <p>One thing is left: your {our.booking} agreement.</p>
            <SignAgreement sign={toSign} />
          </div>
        )}
      </>
    ),
    says = !wrong && duration(cart) > 0 && (
      <>
        {!guessed
          ? "Prices and availability are for "
          : cart.start === cart.end
            ? "Prices are for our next open day, "
            : "Prices are for our next open dates, "}
        <b>{datesText(cart)}</b>.
      </>
    ),
    // A store with nothing in it yet.
    none = !products.length && <Empty>No {our.things} listed yet.</Empty>,
    // How they get it and where the store is.
    ways = (
      <Ways
        text={waysText(s)}
        place={!s.deliveryOnly && (townIn(s.pickup) || s.pickup)}
      />
    ),
    toCart = (open) => (
      <button
        type="button"
        className="iconButton"
        aria-label={"Your " + our.booking + `, ${our.count(picked, "thing")}`}
        onClick={open}
      >
        <I.ShoppingCart />
        {picked > 0 && <em aria-hidden="true">{picked}</em>}
      </button>
    ),
    // What stands in the photo card of a computer: the dates, or why there is nothing to
    // book. A phone has only the second, under its photo.
    welcome = barred ? (
      <article className="when">
        <h2>Sign in to browse</h2>
        <p>This store is for account holders.</p>
        <button className="primary" onClick={() => show("Store account")}>
          Open account
        </button>
      </article>
    ) : !s.open ? (
      <article className="when">
        <h2>Bookings are paused</h2>
        <p>
          We are not taking new {our.bookings} right now.
          {s.email && (
            <>
              {" "}
              Write to <a href={"mailto:" + s.email}>{s.email}</a>.
            </>
          )}
        </p>
      </article>
    ) : (
      !none && (
        <section className="when">
          <h2>Choose your dates</h2>
          <DateFields
            fields={
              <DateBoxes
                r={cart}
                set={basket}
                first={date(s.lead || 0, today)}
                asks={asksTimes(d)}
              />
            }
            timed={cart.timed}
            wrong={ofTimes && wrong}
            start={() =>
              basket({
                ...cart,
                timed: true,
                fromTime: cart.fromTime || "09:00",
                toTime: cart.toTime || "17:00",
              })
            }
            text={says}
          />
          {shut}
          <button
            type="button"
            className="primary"
            onClick={() =>
              document
                .querySelector(".shop > .catalog")
                ?.scrollIntoView({ behavior: calm() ? "instant" : "smooth" })
            }
          >
            See available {our.goods}
          </button>
        </section>
      )
    );
  return (
    <main
      className={
        "shop tenant " +
        (s.siteDesign?.theme || "") +
        " " +
        (s.siteDesign?.font || "") +
        " " +
        (s.siteDesign?.layout || "") +
        (app ? " app" : "")
      }
      style={{
        "--blue": accent,
        "--blue-dark": "color-mix(in srgb, " + accent + " 82%, black)",
        "--tint": "color-mix(in srgb, " + accent + " 10%, white)",
        fontFamily:
          s.siteDesign?.font === "Editorial" ? "Georgia,serif" : undefined,
      }}
      onInput={({ target: { name, value } }) => {
        if (m !== "Your rental") return;
        if (["name", "phone", "note"].includes(name))
          remember({ [name]: value });
        // That they fill in the form counts, not what they write.
        if (["name", "email", "phone"].includes(name))
          track(d.visits, "checkout_started");
      }}
    >
      <header>
        {s.siteDesign?.logo ? (
          <img alt="" src={"/files?id=" + s.siteDesign.logo} />
        ) : (
          // A store without a logo has its first letter.
          <span className="mark letter" aria-hidden="true">
            {[...s.name.trim()][0]}
          </span>
        )}
        <b className="grow storeName">{s.name}</b>
        {/* On a phone the number and the account are in its menu. In a small window of another
            website these are icons, and the words are there for a screen reader. */}
        {call && !app && (
          <a className="button call" href={call.href}>
            <I.Phone />
            <span className="offscreen">Call {s.name} </span>
            <span className="number">{call.text}</span>
          </a>
        )}
        {!app && s.accounts && s.accounts !== "Off" && (
          <button onClick={() => show("Store account")}>
            <I.CircleUserRound className="phoneOnly" />
            <span className="word">{d.profile ? "My account" : "Sign in"}</span>
          </button>
        )}
        {live && app && toCart(() => show("Your rental"))}
        {!app && !receipt && !barred && (
          <button
            disabled={!s.open}
            className={"cart" + (picked ? " primary" : "")}
            onClick={() => show("Your rental")}
          >
            <I.ShoppingCart />
            <span className="word">Cart ({picked})</span>
            {picked > 0 && (
              <em className="phoneOnly" aria-hidden="true">
                {picked}
              </em>
            )}
          </button>
        )}
      </header>
      {(!app || onHome) && !receipt && (
        <>
          {news}
          <Cover
            eyebrow={s.siteDesign?.eyebrow}
            intro={app ? s.siteDesign?.hero : intro}
            photo={front}
            {...{ title, cover }}
          >
            {!app ? (
              welcome
            ) : live && !none ? (
              <DatesButton dates={dated} ask={askNow} />
            ) : null}
          </Cover>
        </>
      )}
      {m === "Store account" && (
        <Modal title={m} close={close}>
          <Portal
            link={x.link}
            {...{ d, money }}
            start={{ name: typed.current.name, email: cart.email }}
            cart={cart}
            // Signing in may have opened the cart from an email, or was asked for in it.
            close={() =>
              x.back
                ? show("Your rental")
                : modal((v) => (v === "Store account" ? "" : v))
            }
            reload={async (out) => {
              // Whoever comes to this screen next reads nothing about them.
              if (out) {
                typed.current = {};
                basket(({ lines, start, end, timed, fromTime, toTime }) => ({
                  ...{ lines, start, end, timed, fromTime, toTime },
                }));
                confirm(null);
              }
              await load(true);
            }}
            again={(o) => {
              confirm(null);
              basket({
                ...firstDates(s, storeNow, asksTimes(d)),
                lines: o.lines.map((l) => ({
                  ...l,
                  ...terms(prod(l.id)),
                  name: prod(l.id).name,
                })),
              });
              show("Your rental");
            }}
          />
        </Modal>
      )}
      {app && view === "menu" ? (
        <Menu
          {...{ s, d, money, slug, call }}
          hours={short}
          closed={closure(s, today)}
          rules={[holds, ...rules].filter(Boolean)}
          account={
            s.accounts && s.accounts !== "Off" && (() => show("Store account"))
          }
        />
      ) : (
        <>
          {!live && !receipt ? (
            app && welcome
          ) : app && view === "rentals" ? (
            <Rentals
              {...{ sections }}
              category={screens.category}
              choose={(category) =>
                screens.go({ view, category }, { instead: true })
              }
              dates={<DatesPill dates={dated} ask={askNow} />}
              note={
                <>
                  {guessed && says && <p className="says">{says}</p>}
                  {shut}
                </>
              }
              memo={sought}
            />
          ) : receipt ? (
            <Received {...all} {...{ returned, browse }} />
          ) : app ? (
            <>
              {shut}
              {grouped ? (
                <Explore
                  title="Shop by category"
                  all={
                    <a
                      href={screen("rentals")}
                      onClick={(e) => {
                        e.preventDefault();
                        screens.go({ view: "rentals" }, { way: "in" });
                      }}
                    >
                      View all <I.ArrowRight aria-hidden="true" />
                    </a>
                  }
                >
                  {/* The rest of them are one press away, above the whole list. */}
                  <Tiles
                    list={kinds.slice(0, 4)}
                    href={(name) => screen("rentals", name)}
                    open={(i) =>
                      screens.go(
                        { view: "rentals", category: kinds[i].name },
                        { way: "in" },
                      )
                    }
                  />
                </Explore>
              ) : (
                <div ref={toList}>
                  {none || (
                    <Explore title={our.Goods}>
                      <Shelf sections={sections} />
                    </Explore>
                  )}
                </div>
              )}
              {ways}
              {closure(s, today) && (
                <p className="homeSays">{closure(s, today)}.</p>
              )}
              {s.message && <Cut className="homeSays">{s.message}</Cut>}
            </>
          ) : (
            <>
              {ways}
              <Facts
                list={[
                  brings && [brings, true, !!areasText(s, money)],
                  areasText(s, money),
                  s.deliveryOnly
                    ? "We deliver, set up and collect"
                    : s.pickup && ["Pickup at " + s.pickup, !brings],
                  holds && [holds, true],
                  hours && "Open " + hours,
                  closure(s, today) && [closure(s, today), true],
                  ...rules,
                ]
                  .filter(Boolean)
                  .map((v) => [v].flat())
                  .map(([text, first, sum]) => ({ text, first, sum }))}
              />
              {message && <Cut className="shopPart">{message}</Cut>}
              {none || (
                <Shelf
                  sections={sections}
                  before={(go) => (
                    <Explore title="Shop by category">
                      <Tiles
                        list={kinds}
                        href={(name) => screen("rentals", name)}
                        open={go}
                      />
                    </Explore>
                  )}
                />
              )}
            </>
          )}
        </>
      )}
      {live && m === "Item" && prod(x.id) && itemPage(prod(x.id))}
      {live && m === "Your rental" && <Cart {...all} />}
      {live && picking && (
        <Dates
          {...{ cart }}
          times={asksTimes(d)}
          rules={{
            s,
            now: storeNow,
            problem: (r) =>
              restriction(s, r.start, r.end, r, storeNow) ||
              cartFull(d, { ...cart, ...r }, asking),
            // A request for a quote takes no place, so no day is full for one.
            day: (day, delivery) =>
              dayIs(asking ? onlyClosed(d.limit) : d.limit, day, delivery),
            limited: !!d.limit && !asking,
          }}
          way={
            s.delivery &&
            !s.deliveryOnly && {
              text: feeText(s, money),
              only: brought.length > 0 && deliveryOnlyText(brought) + ".",
            }
          }
          basket={
            picking !== "cart"
              ? toCart(() => {
                  askDates("");
                  show("Your rental");
                })
              : null
          }
          label={
            picking === "cart"
              ? "Use these dates"
              : `See available ${our.goods}`
          }
          close={() => glide("down", () => askDates(""))}
          done={(dates) => {
            const choose = () => {
              basket({ ...cart, ...dates, sure: dates.start });
              askDates("");
            };
            if (picking === "cart") return glide("down", choose);
            if (view === "home" && grouped)
              return screens.go(
                { view: "rentals" },
                { way: "in", with: choose },
              );
            glide("down", choose, () => toList.current?.scrollIntoView());
          }}
        />
      )}
      {picked > 0 && !app && !receipt && s.open && (
        <div className="cartBar">
          <span>
            <b>
              {sum}
              {duration(cart) > 0 && <span> · {daysText(cart)}</span>}
            </b>
            <small>
              {our.count(picked, "thing") + (before && ", " + before)}
            </small>
          </span>
          <button className="primary" onClick={() => show("Your rental")}>
            {asking ? "Review request" : "Review booking"}
          </button>
        </div>
      )}
      {d.signup?.footer && !receipt && (!app || onHome) && (
        <section className="signupFoot">
          <SignupForm v={d.signup} slug={slug} source="Sign-up form" />
        </section>
      )}
      {d.signup?.popup && (
        <SignupPopup
          v={d.signup}
          slug={slug}
          busy={!!m || !!picking || !!receipt || !!d.profile?.marketing}
        />
      )}
      {!app && (
        <>
          <section className="storeInfo">
            {s.siteDesign?.about && (
              <div>
                <h2>About</h2>
                <p>{s.siteDesign.about}</p>
              </div>
            )}
            <div>
              <h2>Contact</h2>
              {s.siteDesign?.contact && (
                <p>
                  {contacts(s.siteDesign.contact).map(({ text, href }, i) =>
                    href ? (
                      <a key={i} href={href}>
                        {text}
                      </a>
                    ) : (
                      text
                    ),
                  )}
                </p>
              )}
              {hours && <p>Open {hours}</p>}
              {s.email && <a href={"mailto:" + s.email}>{s.email}</a>}
            </div>
            <div>
              <h2>Good to know</h2>
              <a href={"/policies?store=" + slug}>Store policies</a>
              {s.siteDesign?.links
                ?.split("\n")
                .filter((v) => /^https:\/\//.test(v))
                .map((url, i) => (
                  <a key={i} href={url} rel="noreferrer" target="_blank">
                    {url.split("/")[2]}
                  </a>
                ))}
            </div>
          </section>
          <footer>
            {s.siteDesign?.footer && <p>{s.siteDesign.footer}</p>}
            <small>Bookings by Relay</small>
          </footer>
        </>
      )}
      {app && (
        <Tabs
          at={view}
          tabs={tabs}
          href={(view) => screen(view)}
          go={(to) =>
            screens.go(
              {
                view: to,
                category: to === "rentals" ? screens.last : "",
              },
              { keep: true },
            )
          }
          cart={{
            n: picked,
            sum,
            note: before,
            open: () => show("Your rental"),
          }}
        />
      )}
    </main>
  );
}
