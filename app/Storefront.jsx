// The page of a store: its frame, the banner and what it offers. On a phone it is an app with a
// few screens (screens.js). page.jsx keeps the cart and what is open, cartwork.jsx works out what
// the cart comes to, and Cart.jsx is the way to book.
import * as I from "lucide-react";
import { useEffect } from "react";
import Account from "./Account";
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
  restriction,
  sectionsOf,
  subtotal,
  terms,
} from "./lib";
import { pictures } from "./photos";
import Modal from "./Modal";
import SignAgreement, { unsigned } from "./Sign";
import { calm, renameStep, storeSlug } from "./here";
import { track } from "./track";
import { answerLines } from "./questions";
import { cartFull } from "./Limit.jsx";
import { dayIs, onlyClosed } from "./limit.js";
import { firstDates } from "./cart";
import { SignupForm, SignupPopup } from "./Signup";
import { heading, ownHeading } from "./words";
import { headed } from "./Shelf";
import Rentals from "./Rentals";
import { Cover, DatesButton, Explore, Tiles, Ways } from "./Home";
import Menu from "./Menu";
import Dates from "./Dates";
import { together } from "./days";
import Tabs from "./Tabs";
import { colorsOf } from "./look";
import { glide } from "./screens";
import { ItemPage } from "./Item.jsx";
import { listWork } from "./listwork";
import { listAmount, whenOf } from "./sums";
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
import { BottomBar, CartIcon, DateLine, Empty, ScreenHead } from "./parts";
import DateBoxes from "./DateBoxes";
import { cartWork } from "./cartwork";
import { useStep } from "./useStep";
import Cart from "./Cart.jsx";
import Received from "./Received";
import "./shop.css";
import "./home.css";
import "./checkout.css";
import "./list.css";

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
      guessed,
      slug,
    } = work;
  // Where Stripe sends a customer back to: received, held (a deposit) or canceled.
  const returned = new URLSearchParams(location.search).get("card") || "",
    // Paying took them away from the button to sign with.
    toSign = returned === "received" && unsigned(storeSlug());
  const pictured = products.filter((p) => pictures(p).length);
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
    dated = !guessed && duration(cart) > 0 && shortDates(cart),
    // Fields for the times that are out of sight on a phone come up when it is about them.
    ofTimes =
      !!cart.timed &&
      !!wrong &&
      (/\btimes?\b/.test(wrong) || !(duration(cart) > 0));
  // Whether there is a store to look through: not before a sign-in it asks for, and not
  // while it is paused. It stays beside the request that was just sent.
  const barred = s.accounts === "Browse" && !d.profile,
    live = !barred && !!s.open,
    // The cart and the way to book it have the page to themselves (Cart.jsx).
    { step, moved: sentBack } = useStep({
      ...all,
      live: !barred && !!s.open,
    }),
    // What the cart comes to so far, and what that leaves out.
    goods = subtotal({ ...cart, extras: answerLines(answers, cart.lines) }),
    sum = money(goods),
    before =
      cart.delivery || s.tax > 0
        ? "before " +
          [cart.delivery && "delivery", s.tax > 0 && "tax"]
            .filter(Boolean)
            .join(" and ")
        : "",
    // Whether more can come on top before it is booked: whoever picks it up now may still
    // choose delivery in the last steps.
    more = s.delivery || s.deliveryOnly || s.tax > 0,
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
  const askNow = () => askDates("page"),
    // What the list and the page of an item know of each (listwork.jsx).
    list = listWork({ ...all, guessed, askNow }),
    // The dates, and the way to change them.
    when = whenOf(cart),
    line = (
      <DateLine
        title={dated ? when.days : "Choose your dates"}
        note={dated ? when.line : "Then you see what is free."}
        edit={askNow}
      />
    ),
    photosOf = ({ items }) => items.map((p) => pictures(p)[0]).filter(Boolean),
    // From the request that was sent on to the list.
    browse = () => {
      confirm(null);
      // What the card page said when it sent them back is read by now.
      const url = new URL(location.href);
      url.searchParams.delete("card");
      renameStep(url);
      if (app && headed(list.shelves()))
        screens.go({ view: "rentals" }, { way: "in" });
    };
  const sections = live ? list.shelves() : [],
    grouped = headed(sections),
    // A short list needs no screen of its own: it is on Home. A computer has the others in
    // the head of its page.
    tabs = [
      "home",
      live && grouped && "rentals",
      live && "cart",
      app && "menu",
    ].filter(Boolean),
    // One item. The link to one that is gone just opens the store.
    item = live && screens.view === "item" && prod(screens.item),
    // The steps of a booking have the page to themselves, and no name among the tabs.
    view =
      step ||
      (item
        ? "item"
        : screens.view !== "cart" && tabs.includes(screens.view)
          ? screens.view
          : "home"),
    onHome = app && view === "home",
    // The request that was just sent has the place of Home. The other screens are as ever.
    answered = !!receipt && view === "home",
    // A screen of a phone that the bar at the bottom leads to. An item, the steps of a booking
    // and the answer to it have a head of their own with a way back.
    tabbed = !step && view !== "item" && !(onHome && receipt),
    // From the cart back to what there is to add.
    offers = { view: grouped ? "rentals" : "home" },
    leave = () => screens.go(offers, { way: "" }),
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
    // The owner's small line above the headline, or nothing.
    eyebrow = s.siteDesign?.eyebrow,
    intro = s.siteDesign?.hero || s.message,
    message =
      s.siteDesign?.hero && s.message !== s.siteDesign.hero && s.message,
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
    // What the list needs, wherever it stands.
    listed = { sections, dated: !!dated, askNow, memo: sought },
    toKind = (category) =>
      screens.go({ view: "rentals", category }, { way: "in" }),
    // From an item to where they came from, or to the list for whoever came by a link.
    leaveItem = () =>
      screens.back(
        tabs.includes("rentals")
          ? { view: "rentals", category: screens.last }
          : { view: "home" },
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
    // `name` where the bar at the bottom has a "Cart" as well.
    toCart = (open, name) => (
      <button
        type="button"
        className="iconButton"
        aria-label={name || `Cart (${picked})`}
        onClick={open}
      >
        <CartIcon />
        {picked > 0 && <em aria-hidden="true">{picked}</em>}
      </button>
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
  // The name of the browser's tab, its list of pages and a screen reader's first words: the
  // screen somebody is on, and the store.
  const named = answered
    ? receipt.asked
      ? "Quote request sent"
      : "Request received"
    : {
        review: "Cart",
        details: "Booking details",
        confirm: "Review & confirm",
        rentals: screens.category || our.Goods,
        menu: "Menu",
      }[view] ||
      (item && item.name);
  useEffect(() => {
    document.title = [named, s.siteDesign?.title || s.name]
      .filter(Boolean)
      .join(" | ");
  }, [named, s]);
  return (
    <main
      className={
        "shop tenant " +
        (s.siteDesign?.theme || "") +
        " " +
        (s.siteDesign?.font || "") +
        " " +
        (s.siteDesign?.layout || "") +
        (app ? " app" : "") +
        (app && answered ? " answered" : "")
      }
      style={{
        ...colorsOf(s.siteDesign?.accent || s.brand),
        fontFamily:
          s.siteDesign?.font === "Editorial" ? "Georgia,serif" : undefined,
      }}
    >
      {app && view === "item" && (
        <ScreenHead
          back={leaveItem}
          title={
            (our.goods === our.bookings ? our.Booking : our.Thing) + " details"
          }
        >
          {toCart(() => show("Your rental"))}
        </ScreenHead>
      )}
      {(!app || tabbed) && (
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
              <span className="word">
                {d.profile ? "My account" : "Sign in"}
              </span>
            </button>
          )}
          {live &&
            app &&
            toCart(
              () => show("Your rental"),
              "Your " + our.booking + ", " + our.count(picked, "thing"),
            )}
          {!app && !answered && !barred && (
            <button
              disabled={!s.open}
              aria-current={step === "review" ? "page" : undefined}
              className={"cart" + (picked ? " primary" : "")}
              onClick={() => show("Your rental")}
            >
              <CartIcon />
              <span className="word">Cart ({picked})</span>
              {picked > 0 && (
                <em className="phoneOnly" aria-hidden="true">
                  {picked}
                </em>
              )}
            </button>
          )}
        </header>
      )}
      {view === "home" && !receipt && (
        <>
          {news}
          <Cover
            intro={app ? s.siteDesign?.hero : intro}
            photo={front}
            {...{ eyebrow, title, cover }}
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
        <Modal
          title={d.profile && !x.link ? "My account" : "Account"}
          className="accountPage"
          aside={app ? null : undefined}
          close={close}
        >
          <Account
            link={x.link}
            d={d}
            start={{ name: typed.current.name, email: cart.email }}
            cart={cart}
            // Signing in may have opened the cart from an email, or was asked for in it.
            close={() =>
              x.back && !step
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
              await load(true, out);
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
      {step ? (
        // Whoever signs in or out starts with what is theirs.
        <Cart
          key={d.profile?.id || 0}
          {...{ ...all, step, leave, offers }}
          moved={sentBack}
        />
      ) : app && view === "menu" ? (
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
          ) : view === "item" ? (
            <ItemPage
              key={item.family || item.id}
              {...{ ...all, list, item, line, shut, askNow }}
              kind={sections.find((v) => v.items.includes(item))?.name}
              {...{ app }}
              back={leaveItem}
              review={() => show("Your rental")}
            />
          ) : view === "rentals" ? (
            <Rentals
              {...listed}
              category={screens.category}
              choose={(category) =>
                screens.go({ view, category }, { instead: true })
              }
              {...{ line }}
              note={shut}
            />
          ) : receipt ? (
            <Received
              {...all}
              {...{ returned, browse }}
              toCart={toCart(() => show("Your rental"))}
            />
          ) : app ? (
            <>
              {/* Which days near theirs are full stands in the calendar and above the list. */}
              {(!grouped || wrong || full) && shut}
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
                      <Rentals {...listed} inside="bare" />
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
                <>
                  {grouped && (
                    <Explore title="Shop by category">
                      <Tiles
                        list={kinds}
                        href={(name) => screen("rentals", name)}
                        open={(i) => toKind(kinds[i].name)}
                      />
                    </Explore>
                  )}
                  <Rentals {...listed} inside="page" choose={toKind} />
                </>
              )}
            </>
          )}
        </>
      )}
      {live && picking && (
        <Dates
          {...{ cart, guessed }}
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
      {/* There before anything is in the cart, so that a screen reader hears what "Add" did. */}
      {live && !step && view !== "item" && (
        <p role="status" className="offscreen inCart">
          {picked > 0 && our.count(picked, "thing") + " in your cart"}
        </p>
      )}
      {picked > 0 &&
        live &&
        !answered &&
        (view === "rentals" || (view === "home" && !(app && grouped))) && (
          <div className="cartBar">
            <BottomBar
              amount={listAmount(goods, s.currency)}
              note={our.count(picked, "thing") + (more ? " · Before fees" : "")}
            >
              <button className="primary" onClick={() => show("Your rental")}>
                {asking ? "Review request" : "Review booking"}
              </button>
            </BottomBar>
          </div>
        )}
      {d.signup?.footer && !answered && (!app || onHome) && (
        <section className="signupFoot">
          <SignupForm v={d.signup} slug={slug} source="Sign-up form" />
        </section>
      )}
      {d.signup?.popup && (
        <SignupPopup
          v={d.signup}
          slug={slug}
          busy={
            !!m || !!picking || !!step || !!receipt || !!d.profile?.marketing
          }
        />
      )}
      {!app && !step && (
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
      {/* An item, and what was just sent, have buttons of their own at the bottom. */}
      {app && tabbed && (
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
