"use client";
import dynamic from "next/dynamic";
import { adjustment, adjustText, charged, inStock, paidFor } from "./lib";
import { CustomerTerms, Destination } from "./Customer";
import { counted, customerValues, moneyByDay, paymentsOf } from "./figures";
import { useState as state, useEffect, useRef } from "react";
import * as I from "lucide-react";
import { Portal, Access, AccountSettings } from "./Portal";
import { RuleLibrary, Templates, Plans, Variants } from "./Plans";
import {
  codeNote,
  priceForm,
  priceOrder,
  rainChecks,
  shortages,
  shortLine,
} from "./ops";
import { withoutCharge } from "./ops";
import { deposit, restriction, tax, untaxedFee } from "./lib";
import Art from "./Art";
import { ItemPhotos, OrderFiles, PhotosAndFiles } from "./Photos.jsx";
import { filesOfCustomer, pictures } from "./photos";
import { asksTimes, byHour, duration, howLong, spanEnd } from "./lib";
import { terms, period, lineTotal, onlyDelivered, sectionsOf } from "./lib";
import { date, days, left, total, subtotal, active } from "./lib";
import { blocked, busy as tiedUp, dueNow, freeAt, rainCheck } from "./lib";
import { afterCancel, asks, firstDue, givenBack, openBalance } from "./lib";
import { depositStands, holding, mostOff } from "./lib";
import { asBooked, savable } from "./lib";
import { clockText, currencyAmount, readable, spanText } from "./lib";
import { currencySign } from "./lib";
import { closure, fullDay, fullTime, nowIn, openDays } from "./lib";
import { comesBack, lineText, returnable, unitText } from "./lib";
import { isLate, lateFree, mayDo, stillOut } from "./lib";
import { freeFrom, handedOver, lateBy, markedLate, notHanded } from "./lib";
import { deliveryOnlyText, nowStamp, typed as typedRow } from "./lib";
import { Children, cloneElement, useMemo } from "react";
import { byPlace, deliveryQuote, farText, place, placeNote } from "./areas";
import { noTrip } from "./areas";
import { canGive, crewOf, crewsOf } from "./stops";
import { everybody, findPeople, has, searchOrders } from "./find";
import { useDistance } from "./useDistance";
import Modal, { mayClose, saved as savedIn } from "./Modal";
import { madeBy, meanwhile, post, typedOrder } from "./same";
import { dropOrder, keepOrder, keptOrder } from "./draft";
import Count from "./Count";
import SignAgreement, { Secure, unsigned } from "./Sign";
import PhoneAndTexts from "./AgreeTexts";
import { mostByHand, stillOwed } from "./refunds";
import { askedBy, requests, todo } from "./waits";
import Fold from "./Fold";
import { outdated } from "./Outdated";
import { askEarly, endpoint, here, takeEarly } from "./here";
import { keepStep, onStep, renameStep, storeSlug } from "./here";
import { track } from "./track";
import { dress } from "./look";
import {
  answerCharge,
  answerLines,
  answerRows,
  answerText,
  answersOf,
  applies,
  questionsOf,
  readAnswers,
} from "./questions";
import {
  AnswerFields,
  AnswerList,
  StaffAnswers,
  costs,
  givenRows,
  staffAnswers,
} from "./Questions.jsx";
import { quoteText, waiting } from "./quotes";
import { land, QuotePanel, QuoteReceipt } from "./Quotes.jsx";
import { cartFull, DayLoad, JobsNote, LimitNote } from "./Limit.jsx";
import { NextOpen } from "./Limit.jsx";
import { countsBy, dayText } from "./limit";
import { asDelivered, cartFrom, cartHint, firstDates } from "./cart";
import { ownDelivery, workday } from "./cart";
import Coupon, { noCoupon, toCoupon, useCoupon } from "./Coupon";
import { fromTab, toTab } from "./tab";
import KeepCart, { useKeptCart } from "./KeepCart";
import { SignupForm, SignupPopup } from "./Signup";
import { offersText } from "./emails";
import { heading, ownHeading, words, worded } from "./words";
import Shelf, { headed } from "./Shelf";
import Rentals, { DatesPill } from "./Rentals";
import { Cover, DatesButton, Explore, Facts as Short } from "./Home";
import { Tiles, Waiting } from "./Home";
import Menu from "./Menu";
import Dates from "./Dates";
import { together } from "./days";
import Tabs from "./Tabs";
import { usePhone, useScreens, glide } from "./screens";
import { Entry, ItemPage, Lazy } from "./Item.jsx";
import { Cut, DateFields, Facts } from "./Short";
import { areasText, contacts, datesText, daysText } from "./shop";
import { deliveryText, lowest, phoneIn, screenUrl, shortDates } from "./shop";
import { Currency, Words, useSign } from "./useWords";
import Standing, { Closed } from "./Standing";
import { stillDue } from "./papers";
import Unsaved, { mayLeave } from "./Unsaved";
// Only the owner opens this, so its editor is not part of the page everyone loads.
const ContractEditor = dynamic(
  () => import("./ContractEditor").catch(outdated),
  { ssr: false },
);
// The staff's screens (staff.js) come together with their data, so that all of them are there
// before the first one shows. The page says in its own words when they did not.
let staff;
const bring = async () => {
  staff ??= await import("./staff").catch(() => {
    throw Error();
  });
};
// A long form puts the reason for a refusal below what is on the screen.
const reveal = (el) => el?.scrollIntoView({ block: "nearest" });
// What was pressed is gone, such as Add, which turns into a counter: whoever works with the
// keyboard goes on from the button that came in its place, not from the top of the page.
const stay = ({ currentTarget: box }) =>
  requestAnimationFrame(() => {
    if (document.activeElement === document.body)
      [...box.querySelectorAll("button:enabled")].at(-1)?.focus();
  });
// Kept once written: the list of orders asks for thousands of them at every letter somebody
// types in the form above it, and writing one takes long.
const monthDay = { month: "short", day: "numeric" },
  written = new Map();
const fmt = (s, opt = monthDay) => {
  const kept = opt === monthDay && written.get(s);
  if (kept) return kept;
  const text = new Date(s + "T12:00:00").toLocaleDateString("en-US", opt);
  if (opt === monthDay) written.set(s, text);
  return text;
};
const when = (at) =>
  fmt(at.slice(0, 10), { weekday: "short", month: "short", day: "numeric" }) +
  " " +
  clockText(at.slice(11));
const names = [
  "Overview",
  "Orders",
  "Schedule",
  "Inventory",
  "Customers",
  "Reports",
  "Storefront",
  "Visitors",
  "Settings",
  "Emails",
  "Coupons",
  "Documents",
  "Automations",
  "Connections",
];
// Pages and dialogs have fixed names: they stand in links (#Customers) and the code asks for
// them. Where a store reads one in its own words, this is what it reads.
const titlesFor = worded((our) => ({
  Customers: our.People,
  Customer: our.Person,
  "Your rental": `Your ${our.booking}`,
}));
const icons = [
  I.LayoutDashboard,
  I.ClipboardList,
  I.CalendarDays,
  I.Package,
  I.Users,
  I.ChartNoAxesColumn,
  I.Store,
  I.Eye,
  I.Settings2,
  I.Mail,
  I.TicketPercent,
  I.Files,
  I.Workflow,
  I.Cable,
];
const agreedToTexts = "They agreed to texts about their bookings";
const labels = {
  Out: "Checked out",
  Requested: "Requested",
  Reserved: "Reserved",
  Draft: "Draft",
  Returned: "Returned",
  Canceled: "Canceled",
  Archived: "Archived",
};
// An order with nothing to bring back is done once it is handed over.
// Where an order has to be for each dialog that changes it. After that there is nothing left
// to save in it.
const during = {
  "Edit order": ["Draft", "Requested", "Reserved"],
  "Cancel order": ["Draft", "Requested", "Reserved"],
  "Check out": ["Reserved"],
  "Mark delivered": ["Reserved"],
  "Not handed over": ["Out", "Returned"],
  "Change the return": ["Out"],
  "Count back in": ["Out", "Returned"],
  "Add a charge": ["Out", "Returned"],
  "Lower the price": ["Out", "Returned"],
};
const tooLate = (dialog, o) =>
  !(during[dialog.split(" #")[0]] || [o.status]).includes(o.status);
const statusText = (o) =>
  o.status === "Returned" && !returnable(o)
    ? "Done"
    : o.declined
      ? "Declined"
      : quoteText(o) || labels[o.status];
// What the list of orders can be narrowed to beside their status.
const quoteFilters = {
  "Quote requests": (o) => waiting(o),
  "Quotes sent": (o) => /^Quote (sent|out of date|accepted)/.test(quoteText(o)),
};
const initials = (n) =>
  n
    ?.split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 36 32" width="34" aria-hidden="true">
        <path
          fill="currentColor"
          d="M0 29 14 3h8L8 29zm12 0L26 3h8L20 29zm12 0 5-9 6 9z"
        />
      </svg>
      Relay
    </div>
  );
}
const Avatar = ({ person }) => (
  <span className="avatar">{initials(person.name)}</span>
);
function Status({ o }) {
  return (
    <span
      className={
        "status " +
        // The store has something to do here.
        (waiting(o) || notHanded(o) || /accepted|out of date/.test(quoteText(o))
          ? "Requested"
          : o.status)
      }
    >
      <i />
      {notHanded(o) ? "Hand-over not marked" : statusText(o)}
      {isLate(o) ? " · Late" : ""}
    </span>
  );
}
function Spark({ values, color }) {
  let peak = Math.max(1, ...values),
    points = values.map((v, i) => [
      2 + (i * 92) / (values.length - 1),
      30 - (v / peak) * 25,
    ]);
  let d =
    "M" +
    points[0] +
    points
      .slice(1)
      .map(
        ([x, y], i) =>
          " C" +
          (x - 4) +
          " " +
          points[i][1] +
          "," +
          (x - 4) +
          " " +
          y +
          "," +
          x +
          " " +
          y,
      )
      .join("");
  return (
    <svg
      className="spark"
      viewBox="0 0 96 36"
      aria-hidden="true"
      style={{ color }}
    >
      <defs>
        <linearGradient id={color.slice(1)} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".18" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + " L94 36H2Z"} fill={"url(" + color + ")"} />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
function Empty({ children, action, text = "Clear filters" }) {
  return (
    <div className="empty">
      <I.Inbox />
      <div>{children}</div>
      {action && <button onClick={action}>{text}</button>}
    </div>
  );
}
// `shop` is the slug of the store this page is, where the address does not say it (here.js).
export default function App({ shop: own }) {
  const [inventory, inv] = state("Products");
  const [d, set] = state(null),
    [shop, store] = state(false),
    [wanted, page] = state("Overview"),
    [m, modal] = state(""),
    [x, edit] = state({}),
    [q, search] = state(""),
    [filter, choose] = state("All"),
    [offset, shift] = state(-2),
    [err, error] = state(""),
    [busy, wait] = state(false),
    [notice, tell] = state(""),
    [drawer, toggle] = state(false),
    [locked, lock] = state(false),
    [closed, shut] = state(null),
    [halted, halt] = state(null), // the owner of a store that Relay suspended
    // The sign-in ended while something was open, which waits behind a new one.
    [ended, end] = state(false),
    // What `form` needs to show a dialog again with what was typed in it (see `rebase`).
    [redo, again] = state({}),
    [writing, write] = state(false),
    [handoff, switchHandoff] = state("Today"),
    // Without dates until the store says which are the first it takes.
    [chosen, basket] = state({ lines: [], start: "", end: "" }),
    [view, look] = state("Equipment"),
    [receipt, confirm] = state(null),
    [moved, gone] = state(0), // the request that this tab showed until something became of it
    [mails, told] = state(false), // whether an email comes about what they just paid
    // The variation that is chosen in each entry of the store that has some.
    [picks, pick] = state({}),
    // The calendar of a phone, open over the "page" or over the "cart".
    [picking, askDates] = state(""),
    // The other fields of the checkout, for the next time it opens (tab.js).
    typed = useRef({}),
    toList = useRef(), // the list of a store that has it on Home
    sought = useRef(""), // what somebody looked for in the list on a phone
    // On a phone a store is an app with a few screens (screens.js).
    narrow = usePhone(),
    app = shop && narrow,
    screens = useScreens(app, !!d, shop ? storeSlug() : "");
  const edits = useRef(null);
  const money = (v) => currencyAmount(v, d?.settings?.currency || "USD"),
    sign = currencySign(d?.settings?.currency || "USD");
  // What orders need and the store will not have.
  const short = useMemo(
    () => (!d || shop || d.workspace?.kind === "Crew" ? [] : shortages(d)),
    [d],
  );
  // Pages that not everyone has: the server says who.
  const hidden = (n) =>
      ({
        Emails: !d.workspace.emails,
        Connections: !d.workspace.connections,
        Visitors: !d.workspace.visitors,
      })[n],
    tab =
      d && ["Connections", "Visitors"].includes(wanted) && hidden(wanted)
        ? "Overview"
        : wanted,
    trouble = d?.workspace?.connections?.trouble || [];
  // What the store asks of every rental (clock times, delivery) applies to the cart too, and
  // so does an item in it that is only delivered.
  const brought = shop && d ? onlyDelivered(chosen.lines, d.products) : [],
    cart = {
      ...(shop && d
        ? asDelivered(chosen, d.settings.deliveryOnly || brought.length > 0)
        : chosen),
      ...(shop && d && asksTimes(d)
        ? { timed: true, ...workday(d.settings, chosen) }
        : {}),
    };
  // Where a store order goes and what bringing it costs. A price by distance waits for the
  // server, which knows where the postal code is.
  const quoted =
      shop && d && cart.delivery && cart.lines.length
        ? deliveryQuote(d.settings, cart.zip, cart)
        : null,
    away = useDistance(
      quoted?.waiting ? { url: endpoint(true), base: d.settings.name } : null,
      cart.zip,
    ),
    trip = quoted?.waiting
      ? deliveryQuote(d.settings, cart.zip, cart, away.far)
      : quoted;
  const inCart = (v) => basket((old) => ({ ...old, ...v })),
    kept = useKeptCart(shop ? storeSlug() : "", cart, inCart),
    // The page cannot work out a coupon by itself. This is all its answer depends on.
    checking = useCoupon(
      shop && endpoint(true),
      shop && d && cart.tried && cart.lines.length && duration(cart) > 0
        ? {
            code: cart.tried,
            lines: cart.lines.map(({ id, qty }) => ({ id, qty })),
            ...Object.fromEntries(
              "start end timed fromTime toTime delivery zip"
                .split(" ")
                .map((k) => [k, cart[k]]),
            ),
            answers: answerRows(cart.answers).filter(({ q }) =>
              questionsOf(d.settings).some((v) => v.id === q && costs(v)),
            ),
            tries: cart.tries,
          }
        : null,
      inCart,
    ),
    remember = (v) => {
      Object.assign(typed.current, v);
      toTab(storeSlug(), {
        cart: chosen,
        typed: typed.current,
        receipt,
        open: m,
        item: m === "Item" ? x.id : undefined,
      });
    };
  // A reload, or Back from the card page, finds all of it again.
  useEffect(() => {
    if (shop && d) remember();
  }, [shop, d, chosen, receipt, m, x.id]);
  // The request a tab shows may be paid, accepted or canceled from an email meanwhile. So it
  // asks when it opens and when somebody comes back to it.
  const mine = shop && receipt?.mine;
  useEffect(() => {
    if (!mine?.key) return;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await fetch("/pay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            op: "waiting",
            key: mine.key,
            slug: mine.slug,
            id: mine.id,
          }),
        }).catch(() => null),
        v = r?.ok && (await r.json().catch(() => null));
      if (v?.waiting !== false) return;
      confirm(null);
      gone(mine.id);
      load(true);
    };
    look();
    const back = ["focus", "pageshow", "visibilitychange"];
    for (const k of back) window.addEventListener(k, look);
    return () => {
      for (const k of back) window.removeEventListener(k, look);
    };
  }, [mine?.key]);
  const patch = (p) => edit((old) => ({ ...old, ...p })),
    close = () => {
      if (!busy) {
        modal("");
        error("");
      }
    },
    show = (n, r = {}, typed = {}) => {
      if (!mayClose()) return;
      lost.current = null;
      error("");
      again(typed);
      begun.current = n.endsWith(" order") && typedOrder(r);
      edit(r);
      modal(n);
      toggle(false);
    };
  // The page of an item of the store. A link can lead to one of its variations.
  const openItem = (p) => {
    if (p.family) pick((old) => ({ ...old, [p.family]: p.id }));
    show("Item", { id: p.id });
  };
  const opened = useRef(false), // whether this page showed a store since it was loaded
    lost = useRef(null), // the save that got no answer, and the store it was sent to
    looking = useRef(""), // what to look for on the page that opens next
    begun = useRef(""), // the form of an order before anything was typed in it
    // The form of the dialog, and what its fields held at first.
    typing = useRef({});
  const unread = (e) =>
    error(
      e.message || "Could not load this page. Check your connection and retry.",
    );
  async function load(pub = shop) {
    try {
      error("");
      const [res] = await Promise.all([
        takeEarly(endpoint(pub)),
        pub || bring(),
      ]);
      if (res.status === 401) {
        // A store shows the staff's sign-in as well.
        await bring();
        end(opened.current);
        // What is open may have something typed in it.
        if (opened.current && document.querySelector("dialog, .pad form"))
          return;
        lock(true);
        set(null);
        return;
      }
      const data = await res.json();
      if (data.closed) return shut(data.closed);
      halt(data.halted || null);
      if (data.halted && !opened.current) return;
      if (!res.ok) throw Error(data.error);
      opened.current = !pub;
      if (pub) {
        document.title = data.settings.siteDesign?.title || data.settings.name;
        dress(storeSlug(), data.settings);
      }
      if (pub && data.settings.siteDesign?.icon) {
        const link = document.createElement("link");
        link.rel = "icon";
        link.href = "/files?id=" + data.settings.siteDesign.icon;
        document.head.append(link);
      }
      if (pub)
        basket((prev) => ({
          ...prev,
          lines: prev.lines.flatMap((l) => {
            const p = data.products.find((p) => p.id === l.id);
            return p ? [{ ...l, ...terms(p), name: p.name }] : [];
          }),
        }));
      if (pub && data.hold) {
        const { start, end, timed, fromTime, toTime, lines } = data.hold,
          { delivery, chose } = data.hold;
        basket((prev) =>
          prev.lines.length
            ? prev
            : {
                start,
                end,
                timed,
                fromTime,
                toTime,
                delivery,
                chose,
                lines: lines.flatMap((l) => {
                  const p = data.products.find((p) => p.id === l.id);
                  return p ? [{ ...l, name: p.name, ...terms(p) }] : [];
                }),
              },
        );
      }
      const now = pub && nowIn(data.zone);
      // Dates they chose stay, also when the store is loaded again. Those of an empty cart
      // that are over do not.
      if (pub)
        basket((prev) =>
          prev.start && (prev.lines.length || prev.start >= now.slice(0, 10))
            ? prev
            : {
                ...prev,
                ...firstDates(data.settings, now, asksTimes(data)),
              },
        );
      if (pub && location.hash.startsWith("#code=")) {
        const link = Object.fromEntries(
            new URLSearchParams(location.hash.slice(1)),
          ),
          // A mail app opens another tab than the one they filled their cart in.
          left = cartFrom(location.hash, data, now);
        if (left)
          basket((prev) =>
            prev.lines.length
              ? prev
              : { ...prev, chose: undefined, ...left.cart },
          );
        show("Store account", { link, back: !!left });
        history.replaceState(null, "", location.pathname + location.search);
      }
      // A cart from an email. Before a sign-in that hides the store, the link stays for the
      // page after it.
      if (
        pub &&
        location.hash.startsWith("#cart=") &&
        (data.settings.accounts !== "Browse" || data.profile)
      ) {
        const link = cartFrom(location.hash, data, now);
        if (data.settings.open) {
          if (link) inCart({ chose: undefined, ...link.cart });
          show("Your rental", { hint: cartHint(link, words(data.settings)) });
        }
        history.replaceState(null, "", location.pathname + location.search);
      }
      // A link to one item. One that is gone or hidden just opens the store. Before a sign-in
      // the link stays too.
      const at = pub && new URL(location.href),
        linked = pub && at.searchParams.get("item");
      if (linked && (data.settings.accounts !== "Browse" || data.profile)) {
        const p = data.products.find((p) => p.id === Number(linked));
        if (p && data.settings.open && !document.querySelector("dialog"))
          openItem(p);
        at.searchParams.delete("item");
        renameStep(at.pathname + at.search + at.hash);
      }
      set(data);
      lock(false);
      if (pub) track(data.visits, "visit");
      return data;
    } catch (e) {
      unread(e);
    }
  }
  // `stay` leaves the dialog open, for a change made inside it.
  async function send(b, message, stay) {
    if (busy) return;
    wait(true);
    error("");
    // What the save before this one said.
    tell("");
    if (shop && b.op === "request") track(d.visits, "checkout_started");
    let made;
    try {
      const { res, data, now } = await post(
        b.op === "logout" ? "/team" : endpoint(shop),
        b,
        d,
        async () => {
          const now = await load();
          const { op, id } = lost.current?.b || {};
          made = op === b.op && id === b.id && arrived(now);
          return made ? null : now;
        },
      );
      if (made) return done(b, made);
      if (res.status === 401) {
        if (!shop) return end(true);
        await bring();
        lock(true);
        set(null);
        modal("");
        return;
      }
      if (now && b.op !== "settings") return behind(now);
      if (!res.ok) {
        // The answer had the distance this page could not get, or a newer one.
        if (data.distance !== undefined) away.learn(data.distance);
        // An item is only delivered since this page was opened.
        if (data.deliver) await load();
        // The store's prices, tax or rules as they are now, and what the coupon takes off.
        if (data.price) {
          await load();
          inCart({ ...noCoupon, ...data.price, tried: data.price.applied });
        }
        if (data.coupon) {
          inCart({ ...noCoupon, tried: b.code, refused: data.error });
          return toCoupon();
        }
        // They can still save it, now that they know which bookings it gets in the way of.
        if (data.clash)
          return error({
            text: data.error,
            list: data.clash,
            anyway: () => send({ ...b, anyway: true }, message, stay),
          });
        return error(
          now
            ? "This is not saved yet: somebody else changed the same meanwhile. Check it and save again."
            : data.error,
        );
      }
      if (b.op === "login") await load(false);
      else if (b.op === "logout") {
        lock(true);
        halt(null);
        set(null);
      } else {
        if (["settings", "words"].includes(b.op)) edits.current?.done();
        set(data);
        if (data.receipt) {
          track(d.visits, data.asked ? "quote_requested" : "booking_requested");
          const { receipt: id, asked, mailed, mine, card, owes, sign } = data;
          confirm({
            ...{ id, asked, mailed, mine, card, owes, sign },
            delivery: cart.delivery,
          });
          typed.current = {};
          // The shorter page would open below its heading. On a phone it is on Home.
          window.scrollTo(0, 0);
          if (app) screens.go({ view: "home" }, { way: "" });
          basket({
            start: cart.start,
            end: cart.end,
            timed: cart.timed,
            fromTime: cart.fromTime,
            toTime: cart.toTime,
            delivery: ownDelivery(cart),
            lines: [],
          });
        }
      }
      lost.current = null;
      if (data.clash || !stay) savedIn();
      if (data.clash) show("Look at these orders", { clash: data.clash });
      else if (!stay) modal("");
      tell(message || "");
      return data;
    } catch {
      lost.current = { b, was: d };
      if (m.endsWith(" order")) keep();
      error(
        b.op === "request"
          ? "Connection interrupted. We may have your request already. Our email about it can take 15 minutes: look for it before you send it again."
          : "Connection interrupted. Refresh to check whether your change was saved.",
      );
    } finally {
      wait(false);
    }
  }
  async function payCard(amount) {
    wait(true);
    try {
      const { key, slug, id } = receipt.card;
      const r = await fetch("/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "online", key, slug, id, amount }),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.error);
      // Stripe refuses to load inside a frame, and an owner's own website may show the store
      // in one, so the whole tab goes to Stripe.
      if (result.url) window.top.location.href = result.url;
      else {
        // It is paid already.
        alert(result.message);
        confirm(null);
        await load();
      }
    } catch (e) {
      alert(e.message);
    } finally {
      wait(false);
    }
  }
  // `q` is what to look for there.
  function go(n, q = "") {
    if (n === "Storefront") {
      window.open(
        "/?store=" +
          d.workspace.slug +
          (d.workspace.privateStore ? "&preview" : ""),
        "_blank",
        "noopener",
      );
      toggle(false);
      return;
    }
    if (n !== wanted && !mayLeave(edits.current)) return;
    inv("Products");
    page(n);
    location.hash = n;
    toggle(false);
    search(q);
    // Unless this is the page already, `route` starts it once more.
    if (n !== tab) looking.current = q;
    choose("All");
    error("");
    modal("");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    here.slug = own || "";
    let pub = !!own || new URLSearchParams(location.search).has("store");
    store(pub);
    if (!pub && location.search.includes("welcome="))
      tell("Welcome to Relay. Open Business to continue setup.");
    if (window.innerWidth < 720) shift(0);
    if (pub) {
      const was = fromTab(storeSlug()),
        paid = /[?&]card=(received|held)/.test(location.search);
      if (was.cart) basket(was.cart);
      typed.current = was.typed || {};
      if (paid) told(!!was.receipt?.card?.mails);
      else if (!(was.receipt?.owes?.until < Date.now()))
        confirm(was.receipt || null);
    }
    if (!pub && location.hash.startsWith("#key=")) {
      bring().then(() => lock(true), unread);
      return;
    }
    load(pub);
    const route = (e) => {
      if (!pub && location.hash.startsWith("#key=")) {
        location.reload();
        return;
      }
      if (pub && /^#(code|cart)=/.test(location.hash)) {
        if (e) load(true);
        return;
      }
      let s = location.hash.slice(1);
      if (!names.includes(s)) s = "Overview";
      // Back in the browser, with something typed in the settings.
      if (e && s !== "Settings" && !mayLeave(edits.current)) {
        location.hash = "Settings";
        return;
      }
      page(s);
      search(looking.current);
      looking.current = "";
      choose("All");
      modal("");
      if (e) error("");
    };
    route();
    // The dialog that was open opens again, on the step it has in the browser's history.
    if (pub && onStep) {
      const { open, item } = fromTab(storeSlug());
      if (open) {
        keepStep();
        if (item) edit({ id: item });
        modal(open);
      } else history.back();
    }
    const key = (e) => {
      if (!pub && (e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        show("Search", { q: "" });
      }
      if (e.key === "Escape") toggle(false);
    };
    const refresh = () => {
      if (!document.querySelector("dialog,.pad form,.entry") && !pub)
        load(false);
    };
    const timer = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        !pub &&
        !document.querySelector("dialog, .entry, .pad form")
      )
        refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("hashchange", route);
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("hashchange", route);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    let t = setTimeout(() => tell(""), 3800);
    return () => clearTimeout(t);
  }, [notice]);
  // For the owner's Visitors page (track.js).
  useEffect(() => {
    if (!shop || !d) return;
    for (const l of chosen.lines) track(d.visits, "item_viewed", l.id);
    if (chosen.lines.length) track(d.visits, "cart_added");
  }, [chosen.lines, !d]);
  useEffect(() => {
    if (shop && d && m === "Store account") track(d.visits, "account");
  }, [m, !d]);
  const our = words(d?.settings);
  // The form of an order begins as this.
  const orderForm = (o) => ({
    ...o,
    news: undefined,
    // The charges of the answers come from the answers.
    extras: o.extras
      ?.filter((l) => !l.answer)
      .map((l) => ({ ...l, key: crypto.randomUUID() })),
  });
  // The dialogs people type in or count in, and the list that has what they change.
  const typedIn =
    /^(New|Edit) order$|^(Payment|Refund)$|^(Count back in|Cancel order|Check out|Mark delivered|Not handed over|Add a charge|Lower the price|Change the return|Record deposit|Change the date) #/.test(
      m,
    )
      ? "orders"
      : { "New item": "products", "Edit item": "products", Customer: "people" }[
          m
        ] ||
        (Array.isArray(d?.[x.op]) && x.op);
  // An order in a form, with the prices, the customers and the items there are now.
  const fitting = (v, r) => ({
    ...r,
    c: r.c === -1 || v.people.some((p) => p.id === r.c) ? r.c : "",
    lines: r.lines.flatMap((l) => {
      const p = v.products.find((p) => p.id === l.id);
      return p ? [{ ...l, ...terms(p), name: p.name }] : [];
    }),
  });
  // What a dialog does cannot be done to this order any more: its page says so.
  function passed(record) {
    savedIn();
    again({});
    edit({
      ...record,
      news: `Somebody else changed order #${record.id} meanwhile, and it is now: ${statusText(record)}. What you were changing was not saved. This is how the order is now.`,
    });
    modal("Order #" + record.id);
  }
  // Somebody else saved something, and `now` is the store since then. What was typed in the
  // dialog stays, on top of their change. Returns whether they changed the same record.
  function rebase(now, was = x.id && d[typedIn].find((r) => r.id === x.id)) {
    const record = x.id && now[typedIn].find((r) => r.id === x.id),
      { el, before = {} } = typing.current,
      f = el ? Object.fromEntries(new FormData(el)) : {},
      typed = Object.keys({ ...before, ...f }).filter(
        (k) => f[k] !== before[k],
      ),
      mine = Object.fromEntries(typed.map((k) => [k, f[k]])),
      goOn = (form, news) => {
        // Two parts of a customer keep to themselves what is typed in them.
        if (mine.addressBook) form.addresses = JSON.parse(mine.addressBook);
        if (mine.depositPolicy) form.depositPolicy = mine.depositPolicy;
        edit(m.endsWith(" order") ? fitting(now, form) : form);
        again({ n: (redo.n || 0) + 1, mine, news, unsaved: true });
        return !!news;
      };
    if (!x.id) return goOn(x, "");
    if (!record) {
      if (["orders", "people"].includes(typedIn)) {
        savedIn();
        modal("");
        error(`This ${our.person} was removed meanwhile.`);
        return true;
      }
      modal(m.replace("Edit", "New"));
      return goOn(
        { ...x, id: undefined },
        "Somebody else deleted “" +
          was.name +
          "” meanwhile. What you typed is still here, and saving it adds a new one.",
      );
    }
    if (tooLate(m, record)) {
      passed(record);
      return true;
    }
    const { form, news } = meanwhile(our, {
      was,
      now: record,
      begin:
        { "Edit order": orderForm }[m] ||
        (x.op && ((r) => staff.moduleForm(x.op, r))),
      mine: x,
      typed,
      lost: lost.current?.b.id === x.id,
    });
    return goOn(
      form,
      news &&
        news +
          (typedIn !== "orders"
            ? ""
            : (record.status !== was.status
                ? ` The order is now: ${statusText(record)}.`
                : "") +
              (record.paid !== was.paid
                ? ` ${money(record.paid)} of ${money(total(record))} is paid.`
                : "")) +
          " Check it and save again.",
    );
  }
  // A change was refused because somebody else changed what it rests on.
  function behind(now) {
    if (typedIn)
      return (
        rebase(now) ||
        again((v) => ({
          ...v,
          news: "Prices or settings changed meanwhile. What you typed is still here. Check the total and save again.",
        }))
      );
    seeNow(now);
    error(
      "Somebody else changed this meanwhile. You see it as it is now. Check it and try again.",
    );
  }
  // The order or document that is open, as it is in `now`.
  function seeNow(now) {
    if (!x.id) return;
    const list = x.op === "document" ? "documents" : "orders",
      was = d[list].find((r) => r.id === x.id),
      record = now[list].find((r) => r.id === x.id);
    if (!record) return modal("");
    edit({
      ...record,
      ...(x.op ? { op: x.op } : {}),
      ...(x.leg ? { leg: x.leg } : {}),
      ...(record.status !== was?.status
        ? {
            news: "Somebody else changed this order. This is how it is now.",
          }
        : {}),
    });
  }
  // What the save before made, when only its answer got lost.
  const arrived = (now) =>
    now && lost.current && madeBy(lost.current.was, now, lost.current.b);
  function done(b, made) {
    lost.current = null;
    savedIn();
    modal("");
    tell(
      b.op === "order"
        ? `Order #${made.id} was saved already`
        : b.op === "issue"
          ? `${made.kind} #${made.id} was created already`
          : b.op === "import"
            ? "This file was imported already"
            : `“${made.name}” was saved already`,
    );
    return d;
  }
  // The button Refresh. What was typed in a dialog or in a message stays.
  async function renew() {
    const now = await load();
    if (!now) return;
    const made = arrived(now);
    if (made) return done(lost.current.b, made);
    if (typedIn) rebase(now);
    else seeNow(now);
  }
  const warn = (refresh) =>
      err && (
        <div role="alert" ref={reveal}>
          {err.text || err}{" "}
          {err.list ? (
            <>
              <ul>
                {err.list.map((v) => (
                  <li key={v.id + v.text}>{v.text}</li>
                ))}
              </ul>
              <button type="button" disabled={busy} onClick={err.anyway}>
                Save anyway
              </button>
              <small>
                They then show as short of stock until you sort them out.
              </small>
            </>
          ) : (
            !locked && (
              <button type="button" onClick={refresh}>
                Refresh
              </button>
            )
          )}
        </div>
      ),
    warning = warn(() => {
      // An update of Relay may have taken them off the server: a new page has the new ones.
      if (!shop && !staff) return location.reload();
      if (!shop && typedIn) return renew();
      if (!shop) modal("");
      load();
    });
  const keep = () =>
    keepOrder(
      d,
      m,
      x,
      x.id && d.orders.find((o) => o.id === x.id),
      lost.current,
    );
  // A reload brings an order back that was being typed (draft.js).
  useEffect(() => {
    if (!d || shop || m) return;
    const kept = keptOrder(d),
      record = kept?.x.id && d.orders.find((o) => o.id === kept.x.id);
    dropOrder();
    if (!kept || (kept.x.id && !record)) return;
    const { b, last } = kept.sent || {},
      before = { orders: d.orders.filter((o) => o.id <= last) },
      made = b && madeBy(before, d, b);
    if (made) {
      done(b, made);
      return;
    }
    if (record && tooLate(kept.m, record)) {
      passed(record);
      return;
    }
    const { form, news } = record
      ? meanwhile(our, {
          was: kept.was,
          now: record,
          begin: orderForm,
          mine: kept.x,
          typed: [],
          lost: !!b,
        })
      : { form: kept.x, news: "" };
    show(kept.m, fitting(d, form), {
      unsaved: true,
      kept:
        "This order is not saved yet. " + (news || "It is as you typed it."),
    });
  }, [!d]);
  useEffect(() => {
    if (!d || shop) return;
    if (
      m.endsWith(" order") &&
      (redo.unsaved || typedOrder(x) !== begun.current)
    )
      keep();
    else dropOrder();
  }, [m, x]);
  // Whoever signed in again goes on with what is open, if it is the same person. A sign-in
  // opens their first store, which may be another one.
  async function signedIn() {
    const { space, email } = d.workspace,
      read = async () =>
        (await (await fetch(endpoint(), { cache: "no-store" })).json())
          .workspace,
      same = (w) => w?.email === email && w.space === space;
    let w = await read();
    if (w?.email === email && !same(w)) {
      await fetch("/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "switch", space }),
      });
      w = await read();
    }
    if (same(w)) end(false);
    else location.replace("/");
  }
  const titled = (name) => titlesFor(our)[name] || name,
    inWords = (page) => (
      <Words value={our}>
        <Currency value={d?.settings?.currency || "USD"}>{page}</Currency>
        {ended && (
          <Modal
            title="Sign in to go on"
            className="signedOut"
            close={() => location.reload()}
          >
            <p>
              You have been signed out. Sign in as {d.workspace.email} and go on
              where you were: what you typed is still here, but not saved yet.
            </p>
            <staff.SignIn email={d.workspace.email} done={signedIn} />
          </Modal>
        )}
      </Words>
    );
  if (!d)
    return (
      <main className="entry">
        <article>
          {!own && <Logo />}
          {closed ? (
            <Closed {...closed} />
          ) : halted ? (
            <>
              <h1>{halted.name}</h1>
              <Standing d={{ workspace: halted }} />
              <button onClick={() => send({ op: "logout" })}>Sign out</button>
            </>
          ) : (
            <>
              {locked && ended && (
                <p role="status">You have been signed out. Sign in to go on.</p>
              )}
              {locked ? (
                <staff.SignIn />
              ) : (
                !err && (
                  <>
                    <script
                      dangerouslySetInnerHTML={{ __html: askEarly(own) }}
                    />
                    <p role="status">Loading…</p>
                    <Waiting />
                  </>
                )
              )}
            </>
          )}
          {warning}
        </article>
      </main>
    );
  // Where Stripe sends a customer back to: received, held (a deposit) or canceled.
  const returned =
      shop && new URLSearchParams(location.search).get("card")
        ? new URLSearchParams(location.search).get("card")
        : "",
    // Paying took them away from the button to sign with.
    toSign = returned === "received" && unsigned(storeSlug());
  const { settings: s, products, orders, people } = d,
    // The date and time at the store, on its page: the visitor may be anywhere.
    storeNow = shop ? nowIn(d.zone) : undefined,
    today = shop ? storeNow.slice(0, 10) : date(),
    who = (o) => people.find((p) => p.id === o.c),
    prod = (id) => products.find((p) => p.id === id),
    activeOrders = orders.filter(active),
    // What waits for the store, here and in "Needs attention". Neither a visitor nor a crew
    // sees any of it.
    waits =
      shop || d.workspace.kind === "Crew"
        ? { store: [], customer: [], quotes: [] }
        : requests(d),
    pending = waits.store.length + waits.quotes.length;
  // A new order, set up the way this store works.
  // `p` is the item it starts with, which may be one that is only delivered.
  const blank = (start, c = "", p) => ({
    c,
    lines: [],
    start,
    end: asksTimes(d) ? start : date(1, start),
    ...(asksTimes(d) ? { timed: true, ...workday(s) } : {}),
    delivery: !!s.deliveryOnly || !!p?.deliveryOnly,
    ...(p?.deliveryOnly && !s.deliveryOnly && { brought: true }),
    // A price that depends on the place comes with the postal code.
    ...((s.deliveryOnly || p?.deliveryOnly) &&
      !byPlace(s) &&
      s.deliveryFee && { fee: s.deliveryFee, feeName: "Delivery" }),
  });
  // Somebody in a list to choose from. Two with one name are told apart by the rest.
  const named = (p) => ({
    id: p.id,
    name: p.name,
    note: [p.email, p.phone].filter(Boolean).join(" · ") || "No email or phone",
  });
  const order = (c) => show("New order", blank(today, c || "")),
    detail = (o) => show("Order #" + o.id, o),
    person = (p) => show("Customer", p),
    item = (p) =>
      show(p ? "Edit item" : "New item", p || { stock: 1, visible: true });
  // Sets how many of an item an order has. A line keeps its place while its number is typed.
  const add = (r, p, qty) => {
    const row = { id: p.id, name: p.name, ...terms(p), qty },
      had = r.lines.some((l) => l.id === p.id);
    return {
      ...r,
      lines: !qty
        ? r.lines.filter((l) => l.id !== p.id)
        : had
          ? r.lines.map((l) => (l.id === p.id ? row : l))
          : [...r.lines, row],
    };
  };
  // Adds `n` of a bundle on top of what the order already has.
  const addKit = (r, k, n = 1) =>
    k.ids.reduce(
      (v, id) =>
        add(
          v,
          prod(id),
          (v.lines.find((l) => l.id === id)?.qty || 0) +
            n * (k.counts?.[id] || 1),
        ),
      r,
    );
  // A cart of the store as it would be with these items too: some make it a delivery.
  const withMore = (r, ids) => ({
    ...r,
    delivery: r.delivery || ids.some((id) => prod(id)?.deliveryOnly),
    lines: [...r.lines, ...ids.map((id) => ({ id, qty: 1 }))],
  });
  // Nothing worth saying where everything is delivered.
  const alwaysBrought = (p) => p.deliveryOnly && !s.deliveryOnly;
  const kitText = (k) =>
    k.ids
      .map((id) => lineText({ ...prod(id), qty: k.counts?.[id] || 1 }))
      .join(", ");
  // How many of an item an order has, how many it could have, and when the next is free.
  function room(r, p) {
    const max = Math.max(0, left(d, p, r.start, r.end, r.id, r, storeNow)),
      // Free apart from another booking's setup, travel or cleaning time, or from what
      // should have come back by now.
      tight =
        !shop &&
        !p.service &&
        !r.rush &&
        left(d, p, r.start, r.end, r.id, { ...r, rush: true }) > max;
    return {
      qty: r.lines.find((l) => l.id === p.id)?.qty || 0,
      max,
      tight,
      late: (tight && r.start < lateFree(today) && stillOut(d, p)[0]) || null,
      free: !max && !p.service && freeAt(d, p, r, storeNow),
    };
  }
  const priced = (r, p) =>
    p.plan
      ? [
          money(lineTotal({ ...p, qty: 1 }, r)),
          (p.unit ? " / " + p.unit : "") +
            (shop ? " for your dates" : " for these times"),
        ]
      : [money(p.rate), period(p)];
  const steps = (r, p, change, { qty, max }) => (
    <Count
      name={p.name}
      unit={p.unit}
      value={qty}
      // The store may still find a way: a quote can be for more than is free.
      max={asking ? 9999 : max}
      set={(n) => change(add(r, p, n))}
    />
  );
  function line(r, p, change, terms = p) {
    const at = room(r, p),
      { qty, max, tight, late, free } = at;
    return (
      <div className="row between line" key={p.id}>
        <Art p={p} />
        <div className="grow">
          <b>{p.name}</b>
          <small className={qty > max && !asking ? "danger" : ""}>
            {priced(r, terms)}
            {p.keep && shop && " · yours to keep"}
            {alwaysBrought(p) && " · delivery only"}
            {!p.service &&
              " · " +
                (max
                  ? shop && s.hideQty
                    ? "Available"
                    : max + " available"
                  : "Not available then") +
                (late
                  ? ` · still out on #${late.id}, due back ` + dayText(late.end)
                  : tight
                    ? " · setup or cleaning time in the way"
                    : "") +
                (free ? " · free from " + clockText(free) : "")}
          </small>
        </div>
        {steps(r, p, change, at)}
      </div>
    );
  }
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
  function dates(r, fn) {
    // On a delivered rental the customer picks when they use it, not a pickup.
    const words = r.delivery
      ? ["Start date", "End date", "Start time", "End time"]
      : ["Pickup", "Return", "Pickup time", "Return time"];
    return (
      <>
        <div className="two">
          <label>
            {words[0]}
            <input
              type="date"
              required
              min={shop ? date(s.lead || 0, today) : undefined}
              value={r.start}
              onChange={(e) =>
                fn({
                  ...r,
                  start: e.target.value,
                  end:
                    e.target.value >= r.end
                      ? date(r.timed ? 0 : 1, e.target.value)
                      : r.end,
                })
              }
            />
          </label>
          <label>
            {words[1]}
            <input
              type="date"
              required
              min={r.start ? date(r.timed ? 0 : 1, r.start) : undefined}
              value={r.end}
              onChange={(e) => fn({ ...r, end: e.target.value })}
            />
          </label>
        </div>
        {!(shop && asksTimes(d)) && (
          <label className="check">
            <input
              type="checkbox"
              checked={!!r.timed}
              onChange={(e) =>
                fn({
                  ...r,
                  timed: e.target.checked,
                  end:
                    !e.target.checked && r.end <= r.start
                      ? date(1, r.start)
                      : r.end,
                  fromTime: r.fromTime || "09:00",
                  toTime: r.toTime || "17:00",
                })
              }
            />
            {r.delivery
              ? "Set start and end times"
              : "Set pickup and return times"}
          </label>
        )}
        {r.timed && (
          <div className="two">
            <label>
              {words[2]}
              <input
                required
                type="time"
                value={r.fromTime}
                onChange={(e) => fn({ ...r, fromTime: e.target.value })}
              />
            </label>
            <label>
              {words[3]}
              <input
                required
                type="time"
                value={r.toTime}
                onChange={(e) => fn({ ...r, toTime: e.target.value })}
              />
            </label>
          </div>
        )}
      </>
    );
  }
  // Items in an order: 12 feet of garland is one item, 12 chairs are twelve.
  const pieces = (r) => r.lines.reduce((n, l) => n + (l.unit ? 1 : l.qty), 0);
  // `listed`: the lines and their prices are on the page already.
  const price = (r, after, listed) => {
    if (!(duration(r) > 0)) return <p>Select a valid period</p>;
    const count = pieces(r),
      minus = (v) => "−" + money(v),
      since = adjustment(r);
    return (
      <div className="sum">
        <small>
          {howLong(r)}
          {r.stay?.for && ", charged for " + howLong(charged(r))} ·{" "}
          {our.count(count, "thing")}
        </small>
        <dl>
          {[
            ...(listed
              ? [
                  [
                    "Items",
                    money(r.lines.reduce((n, l) => n + lineTotal(l, r), 0)),
                  ],
                ]
              : r.lines.map((l) => [
                  lineText({ ...l, name: l.name || prod(l.id)?.name }),
                  money(lineTotal(l, r)),
                ])),
            ...(r.extras || []).map((l) =>
              l.section
                ? [<b key="b">{l.name}</b>, ""]
                : [
                    (l.answer ? "" : l.qty + " × ") + l.name,
                    money(l.qty * l.amount),
                  ],
            ),
            r.fee && [
              r.feeName + (r.area ? " to " + r.area : ""),
              money(r.fee),
            ],
            r.discount && ["Discount", minus(r.discount)],
            since && [adjustText, since < 0 ? minus(-since) : money(since)],
            ["Tax", money(tax(r))],
            ...(r.missing || []).map((l) => [
              "Missing or broken: " + lineText(l),
              l.amount == null ? "No charge yet" : money(l.qty * l.amount),
            ]),
            r.kept && ["Security deposit kept", money(r.kept)],
            r.covered && [
              "Missing or broken items, paid from the deposit",
              minus(r.covered),
            ],
          ]
            .filter(Boolean)
            .map(([name, amount], i) => (
              <div key={i}>
                <dt>{name}</dt>
                <dd>{amount}</dd>
              </div>
            ))}
        </dl>
        <div className="sumTotal">
          <b>{asking ? "Estimated total" : "Total"}</b>
          <h2>{money(total(r))}</h2>
        </div>
        {after}
        {depositStands(r) && (
          <small>
            Plus a refundable deposit of {money(r.deposit)}
            {/* On an order's own page also what became of it. */}
            {listed && r.held && (
              <span className="screenOnly">
                {r.holding
                  ? ": you hold " +
                    [
                      money(r.holding.amount),
                      r.holding.method,
                      r.holding.date && "since " + fullDay(r.holding.date),
                    ]
                      .filter(Boolean)
                      .join(", ")
                  : ": you hold it"}
              </span>
            )}
            {listed && !r.held && !r.kept && active(r) && (
              <b className="screenOnly danger">
                {r.holdAsked
                  ? ": you asked for it, it is not there yet"
                  : ": not taken yet"}
              </b>
            )}
          </small>
        )}
      </div>
    );
  };
  const quotesOnly = s.quotes === "Instead",
    email = (
      <label>
        Email
        <input
          type="email"
          name="email"
          autoComplete={shop ? "email" : "off"}
          required={shop}
          readOnly={shop && !!d.profile}
          defaultValue={shop ? d.profile?.email || cart.email : x.email}
          onInput={
            shop
              ? (e) => inCart({ email: e.target.value })
              : m === "Customer"
                ? (e) => patch({ typedEmail: e.target.value })
                : undefined
          }
        />
      </label>
    ),
    phone = (
      <PhoneAndTexts
        autoComplete={shop ? "tel" : "off"}
        required={!!shop && s.requirePhone}
        value={shop ? d.profile?.phone : x.phone}
        typed={shop && typed.current.phone}
        booking={!!shop}
        texts={
          shop
            ? d.texts
            : !x.id && d.workspace.texts && { label: agreedToTexts }
        }
        mine={shop ? d.profile?.texts : null}
        slug={shop && storeSlug()}
      />
    );
  const customerFields = (
    <>
      <label>
        Full name
        <input
          // In the store the cart comes first: on a phone its items would be out of sight.
          data-focus={shop ? undefined : true}
          required
          name="name"
          autoComplete={shop ? "name" : "off"}
          defaultValue={shop ? d.profile?.name || typed.current.name : x.name}
          readOnly={shop && !!d.profile}
        />
      </label>
      {shop ? (
        <>
          {email}
          {d.remember && !d.profile && (!cart.quote || quotesOnly) && (
            <KeepCart v={d.remember} {...{ cart, kept }} change={inCart} />
          )}
          {phone}
        </>
      ) : (
        <div className="two">
          {email}
          {phone}
        </div>
      )}
    </>
  );
  // What the server would refuse this role is not offered (mayDo).
  const { standing } = d.workspace || {},
    may = (op) => !standing?.over && mayDo(d.workspace.kind, op);
  const submit = (label, off, op) =>
    op && !may(op) ? (
      <p>
        {standing?.over
          ? standing.title + ". " + standing.text
          : "You can look at this. Your role cannot change it."}
      </p>
    ) : (
      <button className="primary" disabled={busy || !!x.editingBatch || !!off}>
        {busy ? "Saving…" : label}
      </button>
    );
  const form = (fn, body) => (
    <form
      key={redo.n || 0}
      // How the fields began, and once more what was typed in them (`rebase`).
      ref={(el) => {
        if (!el?.closest("dialog")) return;
        if (typing.current.el === el) return;
        typing.current = {
          el,
          before: Object.fromEntries(new FormData(el)),
        };
        for (const [k, v] of Object.entries(redo.mine || {})) {
          const field = el.elements[k];
          if (field?.type === "checkbox") field.checked = v !== undefined;
          else if (field && typeof v === "string") field.value = v;
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        fn(Object.fromEntries(new FormData(e.currentTarget)));
      }}
      // A field that needs attention may be in a closed section, where nobody sees why
      // nothing happens.
      onInvalidCapture={(e) => {
        for (
          let fold = e.target.closest("details");
          fold;
          fold = fold.parentElement.closest("details")
        )
          fold.open = true;
      }}
    >
      {redo.kept && (
        <p role="status" className="payNote">
          {redo.kept}
        </p>
      )}
      {body}
      {redo.news && (
        <p role="alert" ref={reveal}>
          {redo.news}
        </p>
      )}
      {warning}
    </form>
  );
  // A cart that asks for a quote: a store can offer that beside booking, or only that.
  const asking =
      shop &&
      (s.quotes === "Instead" || (s.quotes === "Beside" && !!cart.quote)),
    // Why the store does not take these dates, and why it takes no more jobs for this cart.
    unfit = shop && restriction(s, cart.start, cart.end, cart, storeNow),
    full = shop && cartFull(d, cart, asking),
    // The questions this cart has to answer, and what the answers add to the price.
    asked = shop ? questionsOf(s).filter((q) => applies(q, cart)) : [],
    answers = shop ? readAnswers(s, cart, answerRows(cart.answers)) : [];
  const slug = shop && storeSlug(),
    accent = shop && readable(s.siteDesign?.accent || s.brand || ""),
    pictured = shop ? products.filter((p) => pictures(p).length) : [],
    picked = pieces(cart);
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
  if (!shop && d.workspace.kind === "Crew")
    return inWords(
      <staff.Crew {...{ d, send, busy, money, warning, notice, form }} />,
    );
  if (shop) {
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
      hours = [
        openDays(s),
        s.opens &&
          s.closes &&
          clockText(s.opens) + " to " + clockText(s.closes),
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
        (/\btimes?\b/.test(wrong) || !(duration(cart) > 0)),
      quoteNote = (
        <p role="status">
          Nothing is booked or charged. {s.name} checks your dates and sends you
          a price to accept.
        </p>
      );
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
      photosOf = ({ items }) =>
        items.map((p) => pictures(p)[0]).filter(Boolean),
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
      none = !products.length && <Empty>No {our.things} listed yet.</Empty>;
    return inWords(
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
        {(!app || onHome) && (
          <header>
            {s.siteDesign?.logo && (
              <img alt="" src={"/files?id=" + s.siteDesign.logo} />
            )}
            <b className="grow storeName">{s.name}</b>
            {/* On a phone these are icons, and the words are there for a screen reader. As an
                app it has the others in its bar, and room for the word "Call". */}
            {call && app && (
              <a
                className="call"
                href={call.href}
                aria-label={`Call ${s.name} ${call.text}`}
              >
                <I.Phone /> Call
              </a>
            )}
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
            {!app && !receipt && !barred && (
              <button
                disabled={!s.open}
                className={"cart" + (picked ? " primary" : "")}
                onClick={() => show("Your rental")}
              >
                <I.ShoppingBag />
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
        {onHome && !receipt && news}
        {onHome && !receipt && <Cover {...{ title, cover }} photo={front} />}
        {!app && !receipt && (
          <section className={"siteHero" + (cover ? " photo" : "")}>
            {cover && (
              <img
                className="heroCover"
                alt=""
                src={"/files?id=" + cover}
                loading="lazy"
              />
            )}
            <div>
              <h1
                style={{
                  "--long": Math.max(...title.split(/\s/).map((v) => v.length)),
                }}
              >
                {title}
              </h1>
              {intro && <Cut>{intro}</Cut>}
            </div>
            {!cover && pictured.length > 2 && (
              <div className="heroItems" aria-hidden="true">
                {pictured.slice(0, 3).map((p) => (
                  <Art key={p.id} p={p} />
                ))}
              </div>
            )}
          </section>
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
              s.accounts &&
              s.accounts !== "Off" &&
              (() => show("Store account"))
            }
          />
        ) : barred ? (
          <article className="when">
            <h2>Sign in to browse</h2>
            <p>This store is for account holders.</p>
            <button className="primary" onClick={() => show("Store account")}>
              Open account
            </button>
          </article>
        ) : (
          <>
            {!s.open ? (
              <article className="when">
                <h2>Bookings are paused</h2>
                <p>
                  Contact <a href={"mailto:" + s.email}>{s.email}</a>.
                </p>
              </article>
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
            ) : receipt?.asked ? (
              <QuoteReceipt name={s.name} receipt={receipt} done={browse} />
            ) : receipt ? (
              <article className="receipt">
                <I.CircleCheck />
                <h1 ref={land} tabIndex={-1}>
                  Request #{receipt.id} received.
                </h1>
                {returned === "canceled" && receipt.card && (
                  <p role="status" className="payNote">
                    Your payment was not finished. We are still holding your
                    request for now.
                  </p>
                )}
                <p>
                  {receipt.card
                    ? receipt.card.full
                      ? "Pay the booking deposit of " +
                        money(receipt.card.amount) +
                        " to hold your date. The other " +
                        money(receipt.card.full - receipt.card.amount) +
                        ` is due before your ${our.booking}.`
                      : "Pay now to hold your date."
                    : "Contact " +
                      s.email +
                      (receipt.owes?.now && receipt.owes.now < receipt.owes.all
                        ? " to pay the booking deposit of " +
                          money(receipt.owes.now) +
                          " and confirm."
                        : " to confirm" +
                          (s.deliveryOnly || receipt.delivery
                            ? "."
                            : " pickup."))}
                </p>
                {receipt.sign && <SignAgreement sign={receipt.sign} />}
                {receipt.card && (
                  <div className="row payRow">
                    {[receipt.card.amount, receipt.card.full]
                      .filter(Boolean)
                      .map((amount, i) => (
                        <button
                          key={amount}
                          className={i ? "" : "primary"}
                          disabled={busy}
                          onClick={() => payCard(amount)}
                        >
                          {i
                            ? "Pay all " + money(amount) + " now"
                            : "Pay " +
                              money(amount) +
                              (receipt.card.full ? " deposit" : "") +
                              " by card"}
                        </button>
                      ))}
                  </div>
                )}
                {receipt.card && receipt.mailed && (
                  <p>
                    Not paying now? A link to pay also goes to {receipt.mailed}{" "}
                    by email.
                  </p>
                )}
                {receipt.card && <Secure store={s.name} />}
                <button onClick={browse}>Browse {our.things}</button>
              </article>
            ) : app ? (
              <>
                {!none && <DatesButton dates={dated} ask={askNow} />}
                {shut}
                {grouped ? (
                  <Explore
                    all={
                      <a
                        href={screen("rentals")}
                        onClick={(e) => {
                          e.preventDefault();
                          screens.go({ view: "rentals" }, { way: "in" });
                        }}
                      >
                        <span>
                          View all <I.ArrowUpRight aria-hidden="true" />
                        </span>
                      </a>
                    }
                  >
                    <Tiles
                      list={kinds}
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
                      <Explore>
                        <Shelf sections={sections} />
                      </Explore>
                    )}
                  </div>
                )}
                <Short
                  facts={[
                    closure(s, today) && {
                      icon: I.CalendarOff,
                      text: closure(s, today),
                    },
                    s.delivery
                      ? { icon: I.Truck, text: deliveryText(s, money, true) }
                      : s.pickup && {
                          icon: I.MapPin,
                          text: "Pickup at " + s.pickup,
                        },
                    holds && { icon: I.Wallet, text: holds },
                    short && { icon: I.Clock, text: "Open " + short },
                  ].filter(Boolean)}
                  message={s.message}
                  more={() => screens.go({ view: "menu" })}
                />
              </>
            ) : (
              <>
                <section className="when">
                  {news}
                  <h2>Choose your date</h2>
                  <DateFields
                    fields={dates(cart, basket)}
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
                </section>
                {message && <Cut className="shopPart">{message}</Cut>}
                {none || (
                  <Shelf
                    sections={sections}
                    before={(go) => (
                      <Tiles
                        list={kinds}
                        href={(name) => screen("rentals", name)}
                        open={go}
                      />
                    )}
                  />
                )}
              </>
            )}
          </>
        )}
        {live && m === "Item" && prod(x.id) && itemPage(prod(x.id))}
        {live && m === "Your rental" && (
          <Modal title={asking ? "Ask for a quote" : titled(m)} close={close}>
            {s.accounts === "Checkout" && !d.profile ? (
              <>
                <p>
                  {asking
                    ? "Sign in to ask for a quote."
                    : "Sign in to complete your booking."}
                </p>
                <button onClick={() => show("Store account", { back: true })}>
                  Open account
                </button>
              </>
            ) : (
              form(
                (f) =>
                  send({
                    ...f,
                    ...cart,
                    email: f.email,
                    op: "request",
                    quote: asking,
                    answers: answerRows(cart.answers),
                    // What the answers cost when the customer saw them.
                    charges: answerCharge(answers, cart.lines),
                    // What the customer saw, or null when we could not say.
                    feeSeen: !trip ? undefined : trip.waiting ? null : trip.fee,
                    seen: open
                      ? undefined
                      : { total: all, now, deposit: r.deposit },
                  }),
                <>
                  {x.hint && <p role="status">{x.hint}</p>}
                  {cart.lines.length > 0 && (
                    <>
                      {s.quotes === "Instead" && quoteNote}
                      {app ? (
                        <div className="cartDates">
                          <I.CalendarDays aria-hidden="true" />
                          <b>
                            {duration(cart) > 0
                              ? datesText(cart)
                              : "No dates yet"}
                          </b>
                          <button
                            type="button"
                            onClick={() => askDates("cart")}
                          >
                            Change
                            <span className="offscreen"> dates</span>
                          </button>
                        </div>
                      ) : (
                        dates(cart, basket)
                      )}
                      {shut}
                    </>
                  )}
                  <div>
                    {cart.lines.map((l) => line(cart, prod(l.id), basket))}
                  </div>
                  {s.crossSell &&
                    cart.lines.length > 0 &&
                    (() => {
                      const items = cart.lines
                          .map((l) => prod(l.id))
                          .filter(Boolean),
                        selected = (id) => items.some((p) => p.id === id);
                      const rec = products.filter(
                        (p) =>
                          !selected(p.id) &&
                          items.some((v) => v.related?.includes(p.id)),
                      );
                      const kits = (d.kits || []).filter(
                        (k) =>
                          items.some((p) => p.relatedKits?.includes(k.id)) &&
                          k.ids.every((id) => !selected(id) && prod(id)),
                      );
                      if (!rec.length && !kits.length) return null;
                      // Whether the store has not got them, or no delivery left for them.
                      const none = (ids, counts) => {
                        const more = withMore(cart, ids);
                        return (
                          !asking &&
                          (ids.some(
                            (id) =>
                              left(
                                d,
                                prod(id),
                                cart.start,
                                cart.end,
                                null,
                                more,
                                storeNow,
                              ) < (counts?.[id] || 1),
                          ) ||
                            (more.delivery !== cart.delivery &&
                              !!cartFull(d, more, asking)))
                        );
                      };
                      return (
                        <article>
                          <b>Recommended for your {our.booking}</b>
                          {rec.map((p) => (
                            <button
                              type="button"
                              key={p.id}
                              className="result"
                              disabled={none([p.id])}
                              onClick={() => basket(add(cart, p, 1))}
                            >
                              Include {p.name} · {money(p.rate)}
                              {period(p)}
                              {alwaysBrought(p) && " · delivery only"}
                            </button>
                          ))}
                          {kits.map((k) => (
                            <button
                              className="result"
                              key={k.id}
                              type="button"
                              disabled={none(k.ids, k.counts)}
                              onClick={() => basket(addKit(cart, k))}
                            >
                              Include bundle · {k.name}
                              {k.ids.some((id) => alwaysBrought(prod(id))) &&
                                " · delivery only"}
                              <small>{kitText(k)}</small>
                            </button>
                          ))}
                        </article>
                      );
                    })()}
                  {cart.lines.length ? (
                    <>
                      {s.accounts === "Optional" && !d.profile && (
                        <button
                          type="button"
                          onClick={() => show("Store account", { back: true })}
                        >
                          Sign in or create account
                        </button>
                      )}
                      {customerFields}
                      {(s.delivery || brought.length > 0) && (
                        <>
                          {s.delivery && !s.deliveryOnly && (
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={!!cart.delivery}
                                disabled={brought.length > 0}
                                aria-describedby={
                                  brought.length ? "onlyDelivered" : undefined
                                }
                                onChange={(e) =>
                                  basket({
                                    ...cart,
                                    delivery: e.target.checked,
                                  })
                                }
                              />
                              Delivery
                              {!byPlace(s)
                                ? " · " + money(s.deliveryFee || 0)
                                : !s.areas?.length && " · priced by distance"}
                            </label>
                          )}
                          {!s.deliveryOnly && brought.length > 0 && (
                            <p id="onlyDelivered" role="status">
                              {deliveryOnlyText(brought) +
                                (s.delivery
                                  ? `, so we deliver this ${our.booking}.`
                                  : ", and this store does not deliver now.")}
                            </p>
                          )}
                          {/* Only the delivery is full, so it is said where it is chosen too. */}
                          {cart.delivery &&
                            full &&
                            d.limit.counts === "Deliveries" && (
                              <p className="fullDays">{full}</p>
                            )}
                          {cart.delivery && s.delivery && (
                            <Destination
                              profile={d.profile}
                              typed={typed.current.address}
                              keep={(address) => remember({ address })}
                              zip={cart.zip}
                              setZip={
                                byPlace(s) ? (zip) => inCart({ zip }) : null
                              }
                            />
                          )}
                          {trip?.waiting && away.failed ? (
                            <div role="alert">
                              We could not check the delivery price. Check your
                              connection.{" "}
                              <button type="button" onClick={away.retry}>
                                Try again
                              </button>
                            </div>
                          ) : (
                            trip &&
                            !trip.missing && (
                              <div>
                                <p
                                  role={
                                    trip.problem && !unpriced
                                      ? "alert"
                                      : "status"
                                  }
                                >
                                  {trip.waiting
                                    ? "Checking the delivery price…"
                                    : unpriced
                                      ? "The store will price the delivery."
                                      : (trip.problem &&
                                          noTrip(trip, brought)) ||
                                        "Delivery" +
                                          (trip.area
                                            ? " to " + trip.area
                                            : "") +
                                          (trip.far === undefined
                                            ? ""
                                            : " · about " +
                                              farText(trip.far, s.miles.unit)) +
                                          " · " +
                                          (trip.fee ? money(trip.fee) : "Free")}
                                </p>
                                {trip.far !== undefined && (
                                  <small>
                                    Distance estimated from postal codes.
                                  </small>
                                )}
                              </div>
                            )
                          )}
                        </>
                      )}
                      <AnswerFields
                        list={asked}
                        value={cart.answers}
                        {...{ money, products }}
                        store={storeSlug()}
                        onChange={(q, value) =>
                          basket((v) => ({
                            ...v,
                            answers: { ...v.answers, [q.id]: value },
                          }))
                        }
                      />
                      <label>
                        {our.Booking} notes
                        <textarea
                          name="note"
                          maxLength={1500}
                          defaultValue={typed.current.note}
                        />
                      </label>
                      {/* Nobody sees it. A robot that fills in every field
                                  gives itself away. */}
                      <input
                        name="website"
                        className="offscreen"
                        tabIndex={-1}
                        autoComplete="off"
                        aria-hidden="true"
                      />
                      {!s.noCodes && (
                        <Coupon cart={cart} change={inCart} busy={checking} />
                      )}
                      {price(
                        r,
                        open && (
                          <small>
                            The delivery charge is not in this total yet.
                          </small>
                        ),
                      )}
                      {!asking && duration(r) > 0 && now < all && (
                        <p className="dueNow">
                          {now > 0 ? (
                            <>
                              <b>Booking deposit {money(now)}</b> holds your
                              date. The other {money(all - now)} is due before
                              your {our.booking}.
                            </>
                          ) : (
                            `Nothing to pay now. The total is due before your ${our.booking}.`
                          )}
                        </p>
                      )}
                      {d.profile && !asking && (
                        <>
                          <button
                            type="button"
                            disabled={busy || (!d.hold && !!full)}
                            onClick={async () => {
                              wait(true);
                              try {
                                const r = await fetch(endpoint(true), {
                                  method: "POST",
                                  headers: {
                                    "Content-Type": "application/json",
                                  },
                                  body: JSON.stringify({
                                    ...cart,
                                    op: d.hold ? "dropHold" : "cartHold",
                                  }),
                                });
                                if (!r.ok) {
                                  const v = await r.json();
                                  if (v.deliver) await load(true);
                                  return error(v.error);
                                }
                                await load(true);
                              } catch {
                                error("Could not update hold.");
                              } finally {
                                wait(false);
                              }
                            }}
                          >
                            {d.hold
                              ? "Release hold"
                              : `Hold ${our.items} for 10 minutes`}
                          </button>
                          {d.hold && (
                            <small>
                              Original selection held until{" "}
                              {new Date(d.hold.until).toLocaleTimeString()}.
                              Changes are checked at booking.
                            </small>
                          )}
                        </>
                      )}
                      {d.signup && !d.profile?.marketing && (
                        <label className="check">
                          <input type="checkbox" name="offers" />
                          {offersText(s.name)}
                        </label>
                      )}
                      {s.terms && !asking && (
                        <>
                          <p className="asTyped">{s.terms}</p>
                          <label className="check">
                            <input type="checkbox" required name="accepted" />I
                            accept the {our.booking} terms
                          </label>
                        </>
                      )}
                      {s.quotes === "Beside" && asking && quoteNote}
                      {(wrong || full) && <p role="alert">{wrong || full}</p>}
                      <div className="row between payBar">
                        <span>
                          <b>{duration(r) > 0 ? money(all) : "—"}</b>
                          <small>
                            {open
                              ? "Before delivery"
                              : asking
                                ? "Estimated total"
                                : duration(r) > 0 && now < all
                                  ? money(now) + " to pay first"
                                  : "Total"}
                          </small>
                        </span>
                        {submit(
                          asking ? "Send quote request" : "Request booking",
                          !!wrong ||
                            !!full ||
                            checking ||
                            (!!trip &&
                              (trip.waiting
                                ? !away.failed
                                : !!trip.problem &&
                                  !trip.missing &&
                                  !unpriced)),
                        )}
                      </div>
                      {s.quotes === "Beside" && (
                        <button
                          type="button"
                          className="other"
                          disabled={!asking && !!cartFull(d, cart, true)}
                          onClick={() =>
                            basket((v) => ({ ...v, quote: !asking }))
                          }
                        >
                          {asking ? "Book instead" : "Ask for a quote instead"}
                        </button>
                      )}
                    </>
                  ) : (
                    <Empty action={close} text={`Browse ${our.things}`}>
                      Your cart is empty.
                    </Empty>
                  )}
                </>,
              )
            )}
          </Modal>
        )}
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
            }}
            label={picking === "cart" ? "Use these dates" : "Show what is free"}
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
      </main>,
    );
  }
  const queue = activeOrders.filter(
    (o) =>
      o.status !== "Requested" &&
      (o.status === "Out" ? o.end <= today : o.start === today),
  );
  // Money that came in on these days, whatever its bookings are for and became.
  let income;
  const cameIn = (from, days) => {
    income ??= moneyByDay(d);
    let sum = 0;
    for (let i = 0; i < days; i++) sum += income.get(date(i, from)) || 0;
    return sum;
  };
  const inUse = activeOrders.filter((o) => o.status === "Out");

  // A store that delivers everything has no pickups or returns.
  const handing = s.deliveryOnly
    ? ["Deliveries", "Collections"]
    : ["Pickups", "Returns"];
  function stats() {
    let metrics = [
      ["Revenue", money(cameIn(date(-29), 30)), I.Wallet, "Paid, last 30 days"],
      ["Out", inUse.length, I.Box, "Active orders"],
      [
        handing[0],
        queue.filter((o) => o.status === "Reserved").length,
        I.ArrowUpRight,
        "Due today",
      ],
      [
        handing[1],
        queue.filter((o) => o.status === "Out").length,
        I.ArrowDownLeft,
        "Due or overdue",
      ],
    ];
    return (
      <section className="stats">
        {metrics.map(([t, v, Icon, desc], i) => (
          <div key={t}>
            <span className="row">
              <Icon size={18} />
              {t}
            </span>
            <strong>{v}</strong>
            <small>{desc}</small>
            <Spark
              color="#1d4fd7"
              values={Array.from({ length: 14 }, (_, j) => {
                let a = date(j - 13);
                if (!i) return Math.max(0, cameIn(a, 1));
                return orders.filter(
                  (o) =>
                    counted(o) &&
                    (i === 1
                      ? o.start <= a && spanEnd(o) > a
                      : i === 2
                        ? o.start === a
                        : o.end === a),
                ).length;
              })}
            />
          </div>
        ))}
      </section>
    );
  }
  function schedule(full = false) {
    const start = date(offset),
      end = date(offset + 7),
      week = Array.from({ length: 7 }, (_, i) => date(i, start)),
      jobs = countsBy(d, { since: start }),
      shown = products
        .filter((p) => has(q, p.name, p.category, p.barcode, p.sku))
        .slice(0, full ? undefined : 5);
    return (
      <article className="schedule">
        <div className="row between head">
          <h2>
            {full ? `Schedule of ${our.things}` : `${our.Booking} schedule`}
          </h2>
          <div className="row controls">
            <button onClick={() => shift(window.innerWidth < 720 ? 0 : -2)}>
              Today
            </button>
            <button
              aria-label="Previous week"
              onClick={() => shift(offset - 7)}
            >
              <I.ChevronLeft />
            </button>
            <b>
              {fmt(start)} – {fmt(week[6])}
            </b>
            <button aria-label="Next week" onClick={() => shift(offset + 7)}>
              <I.ChevronRight />
            </button>
          </div>
        </div>
        <div className="scroll">
          <div className="grid">
            <div className="track days">
              <div>{our.Things}</div>
              {week.map((a) => (
                <div className={a === today ? "today" : ""} key={a}>
                  {fmt(a, { weekday: "short" })} <b>{Number(a.slice(-2))}</b>
                  <DayLoad limit={s.limit} day={a} n={jobs[a]} />
                </div>
              ))}
            </div>
            {shown.map((p) => {
              let lanes = [],
                events = [
                  ...activeOrders,
                  ...d.blocks.map((b) => ({
                    ...b,
                    end: freeFrom(b),
                    status: "Downtime",
                    id: "d" + b.id,
                  })),
                ]
                  .filter((o) => holding(o, p).length)
                  .map((o) => {
                    // The days the item is tied up, setup and cleaning included.
                    const b =
                      o.status === "Downtime"
                        ? { from: o.start + "T00:00", until: o.end + "T00:00" }
                        : tiedUp(d, p, o);
                    const until = b.until.slice(0, 10);
                    return {
                      o,
                      b,
                      first: b.from.slice(0, 10),
                      last: b.until.endsWith("T00:00") ? until : date(1, until),
                    };
                  })
                  .filter((e) => e.first < end && e.last > start)
                  .sort((a, b) => a.b.from.localeCompare(b.b.from))
                  .map((e) => {
                    let j = lanes.findIndex((a) => a <= e.first);
                    if (j < 0) j = lanes.length;
                    lanes[j] = e.last;
                    return { ...e, j };
                  });
              // Late, an order is still out today, and its bar says so.
              const ends = (o) => (isLate(o) ? date(1, today) : spanEnd(o));
              // Where a stretch of days sits across the week shown.
              const across = (from, to) => ({
                left:
                  "calc(" +
                  (Math.max(0, days(start, from)) * 100) / 7 +
                  "% + 5px)",
                width:
                  "calc(" +
                  ((Math.min(7, days(start, to)) -
                    Math.max(0, days(start, from))) *
                    100) /
                    7 +
                  "% - 10px)",
              });
              // The bars start at the top, so that under them each day keeps a strip that is
              // big enough to press.
              const top = (lane) => 3 + lane * 38;
              return (
                <div
                  className="track"
                  key={p.id}
                  style={{ height: lanes.length ? top(lanes.length) + 22 : 56 }}
                >
                  <button className="asset" onClick={() => item(p)}>
                    <Art p={p} />
                    <span>{p.name}</span>
                  </button>
                  <div className="time">
                    {week.map((a) => (
                      <button
                        className={a === today ? "today" : ""}
                        key={a}
                        aria-label={"Book " + p.name + " " + a}
                        disabled={!may("order")}
                        onClick={() =>
                          show("New order", add(blank(a, "", p), p, 1))
                        }
                      />
                    ))}
                    {events.map(
                      ({ o, j, first, last }) =>
                        (first < o.start || last > ends(o)) && (
                          <span
                            key={"p" + o.id}
                            className="prep"
                            aria-hidden="true"
                            style={{
                              ...across(first, last),
                              top: top(j),
                            }}
                          />
                        ),
                    )}
                    {events
                      .filter(({ o }) => o.start < end && ends(o) > start)
                      .map(({ o, j, b }) => (
                        <button
                          key={o.id}
                          title={
                            (o.status === "Downtime" ? o.name : who(o).name) +
                            " · " +
                            (labels[o.status] || o.status) +
                            " #" +
                            o.id +
                            (o.status !== "Downtime" &&
                            (b.from < o.start + "T" + (o.fromTime || "00:00") ||
                              b.until > o.end + "T" + (o.toTime || "00:00"))
                              ? " · tied up " +
                                when(b.from) +
                                " to " +
                                when(b.until)
                              : "")
                          }
                          onClick={() =>
                            o.status === "Downtime"
                              ? (go("Inventory"), inv("Downtime"))
                              : detail(o)
                          }
                          className={"event " + o.status}
                          style={{
                            ...across(o.start, ends(o)),
                            top: top(j),
                          }}
                        >
                          <i />
                          {o.timed &&
                            clockText(o.fromTime).replace(":00", "") + " "}
                          {o.status === "Downtime" ? o.name : who(o).name}
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {!shown.length && (
          <Empty action={() => search("")}>No matching {our.things}.</Empty>
        )}
        <div className="row between legend">
          <div className="row">
            {["Reserved", "Out", "Requested"].map((n) => (
              <span className={n} key={n}>
                <i />
                {labels[n]}
              </span>
            ))}
            {s.times && (
              <span className="prepKey">
                <i />
                Setup, travel and cleaning
              </span>
            )}
            {s.limit?.day && <span>1/{s.limit.day}: jobs that day</span>}
          </div>
          {!full && (
            <button className="link" onClick={() => go("Schedule")}>
              Full schedule <I.ArrowRight />
            </button>
          )}
        </div>
      </article>
    );
  }
  // On a phone each row becomes a card, with the column's name beside the value.
  function table(head, rows, none = "No matching records.", kind = "") {
    return rows.length ? (
      <div className="scroll">
        <table className={"cards " + kind}>
          <thead>
            <tr>
              {/* By place: a store's own word can be the name of another column. */}
              {head.map((h, i) => (
                <th
                  key={i}
                  className={["Total", "Balance"].includes(h) ? "num" : ""}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) =>
              cloneElement(row, {
                children: Children.map(row.props.children, (cell, i) =>
                  cloneElement(cell, { "data-label": head[i] }),
                ),
              }),
            )}
          </tbody>
        </table>
      </div>
    ) : (
      <Empty
        action={
          q || filter !== "All"
            ? () => {
                search("");
                choose("All");
              }
            : undefined
        }
      >
        {none}
      </Empty>
    );
  }
  function orderTable(rows, none) {
    return table(
      ["Order", our.Person, "Dates", "Status", "Total", "Balance"],
      rows.map((o) => (
        <tr key={o.id} onClick={() => detail(o)}>
          <td>
            <button className="link" onClick={() => detail(o)}>
              #{o.id}
            </button>
          </td>
          <td>
            <Avatar person={who(o)} />
            {o.status === "Downtime" ? o.name : who(o).name}
          </td>
          <td>
            {fmt(o.start)}
            {o.timed && ", " + clockText(o.fromTime)} –{" "}
            {o.timed && o.end === o.start
              ? clockText(o.toTime)
              : fmt(o.end) + (o.timed ? ", " + clockText(o.toTime) : "")}
          </td>
          <td>
            <Status o={o} />
          </td>
          <td className="num">{money(total(o))}</td>
          <td className="num">
            {openBalance(o) == null ? "—" : money(openBalance(o))}
          </td>
        </tr>
      )),
      none,
      "orders",
    );
  }
  // Who does a leg of an order, for people: "" when it has none or nobody has it.
  const crewName = (o, leg) =>
    (canGive(o, leg) &&
      crewsOf(s).find((c) => c.id === crewOf(s, o, leg))?.name) ||
    "";
  const exportCSV = () =>
    staff.download(
      "relay-orders",
      [
        "Order",
        our.Person,
        "Start",
        "Return",
        "Status",
        "Total",
        "Paid",
        "Drop-off crew",
        "Collection crew",
        "Distance",
        "Answers",
      ],
      orders.map((o) => [
        o.id,
        who(o).name,
        o.start,
        o.end,
        o.status,
        total(o) / 100,
        o.paid / 100,
        crewName(o, "out"),
        crewName(o, "back"),
        o.delivery && o.distance ? o.distance.n + " " + o.distance.unit : "",
        answerText(o).replaceAll("\n", " | "),
      ]),
    );
  const lookup = (
    <label className="lookup">
      <I.Search />
      <input
        type="search"
        aria-label="Filter"
        placeholder={
          "Find " +
          (tab === "Schedule"
            ? our.things
            : tab === "Customers"
              ? our.people
              : tab.toLowerCase()) +
          "…"
        }
        value={q}
        onChange={(e) => search(e.target.value)}
      />
    </label>
  );
  const gear = products.filter((p) =>
      has(q, p.name, p.category, p.barcode, p.sku),
    ),
    clients = people.filter(findPeople(q));
  const list = searchOrders(
    d,
    orders.filter(
      (o) =>
        filter === "All" || (quoteFilters[filter]?.(o) ?? o.status === filter),
    ),
    q,
  );
  const settingsForm = form(
    () => {
      // Only what they changed. The server knows the rest (wholeForm in api/settings.js).
      const { tax, ...f } = edits.current.changed();
      for (const k of [
        "amount",
        "deliveryFee",
        "upfrontAmount",
        "upfrontMinimum",
      ])
        if (k in f) f[k] = Math.round(f[k] * 100);
      if (tax !== undefined) f.taxRate = +tax;
      send({ ...f, only: true, op: "settings" }, "Settings saved");
    },
    <>
      <h2>{our.Booking} business</h2>
      <button type="button" data-free onClick={() => show("Workspace")}>
        Workspace and staff
      </button>
      <label>
        Business name
        <input required name="name" defaultValue={s.name} />
      </label>
      <label>
        Contact email
        <input required type="email" name="email" defaultValue={s.email} />
      </label>
      <label>
        Tax rate (%)
        <input
          required
          type="number"
          inputMode="decimal"
          name="tax"
          min="0"
          max="100"
          step=".001"
          defaultValue={s.tax}
        />
      </label>
      <label>
        Sales tax on delivery
        <select
          name="taxDelivery"
          defaultValue={s.taxDelivery === false ? "no" : "yes"}
          data-saved={s.taxDelivery === false ? "no" : "yes"}
        >
          <option value="yes">Charge it</option>
          <option value="no">Do not charge it</option>
        </select>
      </label>
      <small>
        Some places tax delivery and some do not. Ask your tax office or your
        accountant if you are not sure. A changed rate or answer is for new
        bookings. The ones you have keep theirs, unless you press “Use today’s
        prices” in Edit order.
      </small>
      <label className="check">
        <input type="checkbox" name="open" defaultChecked={s.open} />
        Accept online booking requests
      </label>
      <div className="two">
        <label>
          Minimum days
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max="365"
            name="minimum"
            defaultValue={s.minimum || 1}
          />
        </label>
        <label>
          Advance notice (days)
          <input
            type="number"
            inputMode="numeric"
            min="0"
            max="365"
            name="lead"
            defaultValue={s.lead || 0}
          />
        </label>
      </div>
      <label>
        {our.Booking} terms
        <textarea name="terms" defaultValue={s.terms} />
      </label>
      {d.workspace.kind === "Owner" && (
        <div className="row between">
          <small>
            {our.People} accept these at checkout. For agreements and quotes,
            you can write full contracts with headings, tables and booking
            details.
          </small>
          <button
            type="button"
            style={{ flexShrink: 0 }}
            onClick={() => write(true)}
          >
            Contracts
          </button>
        </div>
      )}
      <staff.WordSettings {...{ d, send, busy }} />
      <RuleLibrary d={d} money={money} />
      <Templates d={d} money={money} />
      <AccountSettings d={d} />
      <staff.Options {...{ s, d, products }} />
      {may("settings") && submit("Save settings")}
      <button
        type="button"
        data-free
        onClick={() => mayLeave(edits.current) && send({ op: "logout" })}
      >
        Sign out
      </button>
    </>,
  );
  function content() {
    if (["Coupons", "Documents", "Automations"].includes(tab))
      return (
        <staff.Modules
          key={tab}
          {...{ tab, d, money, send, show, detail, table, who }}
        />
      );
    if (tab === "Inventory" && inventory !== "Products")
      return (
        <staff.Modules
          key={inventory}
          tab={inventory}
          {...{ d, money, send, show, detail, table, who }}
        />
      );
    if (tab === "Overview")
      return (
        <>
          {stats()}
          <staff.Todo
            rows={todo(d, { short, trouble }).map(({ text, tab, o }) => ({
              text,
              open: () => (tab ? go(tab) : detail(o)),
            }))}
          />
          <article>
            <div className="row between head">
              <h2>To do today</h2>
              <div className="segments">
                {["Today", "Pickups", "Returns"].map((n) => (
                  <button
                    key={n}
                    className={handoff === n ? "on" : ""}
                    onClick={() => switchHandoff(n)}
                  >
                    {{ Pickups: handing[0], Returns: handing[1] }[n] || "All"}
                  </button>
                ))}
              </div>
            </div>
            {orderTable(
              queue.filter(
                (o) =>
                  handoff === "Today" ||
                  (handoff === "Returns") === (o.status === "Out"),
              ),
              "Nothing to hand over or take back.",
            )}
          </article>
          {schedule()}
          <div className="cbcharts">
            <article className="trend">
              <div className="row between">
                <h2>{our.Booking} revenue</h2>
                <small>Last 30 days · by the day it was paid</small>
              </div>
              <div className="bars">
                {Array.from({ length: 10 }, (_, i) => {
                  const day = date(-29 + i * 3);
                  return { day, value: cameIn(day, 3) };
                }).map(({ day, value }, i, all) => (
                  <div key={day} title={fmt(day) + " · " + money(value)}>
                    <i
                      style={{
                        height:
                          Math.max(
                            2,
                            (100 * value) /
                              Math.max(1, ...all.map((x) => x.value)),
                          ) + "%",
                      }}
                    />
                    <small>{fmt(day)}</small>
                  </div>
                ))}
              </div>
              {!cameIn(date(-29), 30) && <p>Nothing was paid in this time.</p>}
            </article>
            <article>
              <h2>Order activity</h2>
              <div className="ringrow">
                <div
                  className="ring"
                  style={{
                    "--ratio":
                      (100 * inUse.length) / Math.max(1, activeOrders.length) +
                      "%",
                  }}
                >
                  <strong>{activeOrders.length}</strong>
                  <span>Active orders</span>
                </div>
                <div>
                  <b>Out</b>
                  <strong>{inUse.length}</strong>
                  <b>Other active</b>
                  <strong>{activeOrders.length - inUse.length}</strong>
                </div>
              </div>
            </article>
          </div>
        </>
      );
    if (tab === "Schedule")
      return (
        <>
          <div className="row between viewBar">
            <div className="segments">
              {Object.entries({
                Equipment: our.Things,
                "Delivery run": "Delivery run",
              }).map(([v, label]) => (
                <button
                  key={v}
                  className={v === view ? "on" : ""}
                  onClick={() => look(v)}
                >
                  {label}
                </button>
              ))}
            </div>
            {view === "Equipment" && lookup}
          </div>
          {view === "Equipment" ? (
            schedule(true)
          ) : (
            <staff.Run
              {...{ d, money, send, busy, show, detail, who, warning }}
            />
          )}
        </>
      );
    if (tab === "Settings")
      return (
        <article className="pad">
          <Unsaved
            edits={edits}
            saved={d}
            locked={
              !may("settings") &&
              (standing?.over
                ? "You can read the settings here, and change them once there is a plan again."
                : "Only the owner can change the settings. You can read them here" +
                  (may("words") ? ", and choose your words below." : "."))
            }
          >
            {settingsForm}
          </Unsaved>
          {writing && (
            <ContractEditor
              d={d}
              close={() => {
                write(false);
                load(false);
              }}
            />
          )}
        </article>
      );
    if (tab === "Emails")
      return d.workspace.emails ? (
        <staff.Emails
          {...{ d, tell, go, money }}
          open={(id) => {
            const o = orders.find((v) => v.id === id);
            if (o) detail(o);
            else tell("Order #" + id + " is not in Relay any more");
          }}
        />
      ) : (
        <Empty>Owners and managers look after emails.</Empty>
      );
    if (tab === "Connections")
      return (
        // Someone with several businesses may switch in another tab.
        <staff.Connections
          key={d.workspace.space}
          {...{ d, money, tell, go }}
        />
      );
    if (tab === "Visitors")
      return <staff.Visitors key={d.workspace.space} d={d} />;
    if (tab === "Reports")
      return (
        <>
          {stats()}
          <staff.Reports {...{ d, table, money, exportCSV }} />
        </>
      );
    return (
      <article>
        <div className="row head between">
          {lookup}
          {["Inventory", "Customers"].includes(tab) && may("import") && (
            <button onClick={() => show("Import CSV")}>Import CSV</button>
          )}
          {tab === "Customers" && (
            <button
              onClick={() =>
                staff.download(our.people, ...staff.customerSheet(d, clients))
              }
            >
              Export {our.people}
            </button>
          )}
          {tab === "Inventory" && (
            <button
              onClick={() =>
                staff.download(
                  "inventory",
                  [
                    ...["Name", "Category", "Stock", "Rate", "Barcode"],
                    "Short facts",
                    ...(s.delivery ? ["Delivery only"] : []),
                  ],
                  gear.map((p) => [
                    ...[p.name, p.category, p.stock, p.rate / 100, p.barcode],
                    p.brief,
                    ...(s.delivery ? [p.deliveryOnly ? "yes" : "no"] : []),
                  ]),
                )
              }
            >
              Export inventory
            </button>
          )}
          {tab === "Orders" && (
            <select
              aria-label="Status"
              value={filter}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="All">All statuses</option>
              {Object.keys(labels).map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
              {Object.keys(quoteFilters).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          )}
        </div>
        {tab === "Orders" ? (
          <staff.OrderTools {...{ list, orderTable, d, money, short }} />
        ) : tab === "Inventory" ? (
          table(
            [our.Things, "Category", "Rate", "Stock", "Free today", "Store"],
            gear.map((p) => (
              <tr key={p.id} onClick={() => item(p)}>
                <td>
                  <button className="asset">
                    <Art p={p} />
                    {p.name}
                  </button>
                </td>
                <td>{p.category}</td>
                <td>
                  {money(p.rate)}
                  {period(p)}
                </td>
                <td>
                  {p.service
                    ? p.keep
                      ? "Made to order"
                      : "Service"
                    : inStock(p)}
                </td>
                <td>
                  {p.service ? "Not tracked" : left(d, p, today, date(1))}
                </td>
                <td>
                  {p.visible ? "Listed" : "Hidden"}
                  {p.deliveryOnly && <small>Delivery only</small>}
                </td>
              </tr>
            )),
          )
        ) : (
          <staff.CustomerList
            {...{ d, clients, money, table, Avatar }}
            open={person}
          />
        )}
      </article>
    );
  }
  function dialog() {
    if (m === "Import CSV")
      return (
        <staff.CsvImport
          inventory={tab === "Inventory"}
          delivers={!!s.delivery}
          {...{ send, busy, warning }}
        />
      );
    if (x.packing) {
      // The crews may have changed since the order was opened.
      const now = d.orders.find((o) => o.id === x.id) || x,
        crewLine = [
          ["Drop-off", crewName(now, "out")],
          ["Collection", crewName(now, "back")],
        ]
          .filter(([, name]) => name)
          .map((v) => v.join(": "))
          .join(" · ");
      const slip = (
        <>
          <h3>{who(x).name}</h3>
          <p className="asTyped">{who(x).address}</p>
          <staff.PrintedFields order={x} kind="Packing slip" />
          <p>{spanText(x)}</p>
          {x.delivery && <p>Deliver to {place(x) || "no address yet"}</p>}
          {crewLine && <p>{crewLine}</p>}
          <AnswerList list={answersOf(x, s)} />
          {x.lines.map((l) => (
            <label className="check" key={l.id}>
              <input type="checkbox" />
              <span>
                {lineText(l)}
                {l.keep && <small>Stays with the {our.person}</small>}
              </span>
            </label>
          ))}
        </>
      );
      return (
        <>
          {slip}
          <staff.Printed>
            <staff.PaperHead
              d={d}
              title={"Packing slip · Order #" + x.id}
              day={today}
            />
            {slip}
          </staff.Printed>
          <button onClick={() => window.print()}>Print / PDF</button>
        </>
      );
    }
    if (x.clash)
      return (
        <>
          <p>
            Your change is saved. These {our.bookings} were made before it, and
            nothing about them changed. Agree another time with the {our.person}
            , or keep them as they are.
          </p>
          <staff.ClashList
            list={x.clash}
            open={(id) => detail(orders.find((o) => o.id === id))}
          />
        </>
      );
    if (x.op)
      return (
        <staff.ModuleForm
          {...{ x, d, patch, form, send, submit, money, warning, price }}
        />
      );

    const remove = (op) =>
      x.id &&
      may(op) && (
        <button
          type="button"
          className="danger"
          onClick={() =>
            window.confirm("Delete this record?") &&
            send({ id: x.id, op, remove: true }, "Record deleted")
          }
        >
          Delete
        </button>
      );
    if (m === "Search") {
      const some = 6,
        found = searchOrders(d, orders, x.q),
        clients = everybody(d).filter(findPeople(x.q));
      const results = [
        ...found
          .slice(0, some)
          .map((o) => [
            `#${o.id} · ${who(o).name}`,
            `${spanText(o)} · ${statusText(o)}`,
            () => detail(o),
          ]),
        found.length > some && [
          `All ${found.length} orders`,
          "",
          () => go("Orders", x.q),
        ],
        ...products
          .filter((p) => has(x.q, p.name, p.barcode, p.sku))
          .slice(0, some)
          .map((p) => [p.name, p.category, () => item(p)]),
        ...clients
          .slice(0, some)
          .map((p) => [
            p.name,
            [p.email, p.phone].filter(Boolean).join(" · "),
            () => person(p),
          ]),
        clients.length > some && [
          `All ${our.count(clients.length, "person")}`,
          "",
          () => go("Customers", x.q),
        ],
      ].filter(Boolean);
      return (
        <>
          <input
            data-focus
            aria-label="Search records"
            placeholder={`Search orders, ${our.things}, ${our.people}`}
            value={x.q}
            onChange={(e) => patch({ q: e.target.value })}
          />
          {results.length ? (
            results.map(([label, note, on], i) => (
              <button key={i} className="result" onClick={on}>
                {label}
                {note && <small>{note}</small>}
              </button>
            ))
          ) : (
            <Empty action={() => patch({ q: "" })}>No results</Empty>
          )}
        </>
      );
    }
    if (m === "Booking requests") {
      const rows = (list) =>
        list.map((o) => (
          <button className="result" key={o.id} onClick={() => detail(o)}>
            #{o.id} · {askedBy(d, o)}
          </button>
        ));
      return (
        <>
          {pending > 0 ? (
            rows(waits.store)
          ) : (
            <Empty>No requests are waiting for you.</Empty>
          )}
          {waits.quotes.length > 0 && (
            <>
              <h3>Quote requests</h3>
              {rows(waits.quotes)}
            </>
          )}
          {waits.customer.length > 0 && (
            <>
              <h3>Waiting for the {our.person}</h3>
              <small>
                {s.autoReserve
                  ? "Relay reserves these once they are paid, and cancels them if their time runs out first."
                  : "The card page is open, and nobody can change these until it closes."}{" "}
                There is nothing to do for you, so they are not counted.
              </small>
              {rows(waits.customer)}
            </>
          )}
        </>
      );
    }
    if (m.startsWith("Photos #"))
      return (
        <OrderFiles
          order={x.id}
          d={d}
          first={x.leg === "back" ? "damage" : "setup"}
        />
      );
    if (m.startsWith("Count back in"))
      return <staff.CountBack {...{ d, send, submit, form, money }} o={x} />;
    if (m === "Customer") {
      const worth = x.id && customerValues(d).get(x.id),
        // Every record of this person: guests get a new one with each booking.
        ids = worth?.ids || [x.id];
      return form(
        (f) =>
          send(
            {
              ...f,
              discount: Math.round(+f.discount * 100),
              id: x.id,
              op: "customer",
            },
            `${our.Person} saved`,
          ),
        <>
          {worth && <staff.CustomerValue v={worth} money={money} />}
          {customerFields}
          <CustomerTerms person={x} home={d.workspace.country} />
          <staff.OtherRecord
            d={d}
            p={{ id: x.id, email: x.typedEmail ?? x.email, same: x.same }}
            open={person}
          />
          <label>
            {our.Person} discount (%)
            <input
              name="discount"
              type="number"
              inputMode="decimal"
              min="0"
              max="100"
              step=".01"
              defaultValue={(x.discount || 0) / 100}
            />
          </label>
          <label>
            {our.Person} tags
            <input name="tags" defaultValue={x.tags} />
          </label>
          {d.workspace.kind === "Owner" && (
            <>
              <Access {...{ d, x, send }} />
              {x.id && (
                <details>
                  <summary>{our.Person} privacy</summary>
                  <p>
                    Removes contact details, account access, draft documents and
                    the files on their orders. Finalized documents, audit
                    history, financial records and backups remain.
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      let files;
                      try {
                        files = await filesOfCustomer(ids);
                      } catch (e) {
                        return error(e.message);
                      }
                      const all = {
                        customer: d.people.find((v) => v.id === x.id),
                        // Other records with the same email.
                        records: d.people.filter(
                          (v) => v.id !== x.id && ids.includes(v.id),
                        ),
                        orders: d.orders.filter((o) => ids.includes(o.c)),
                        accounts: d.clients.filter((v) => ids.includes(v.cid)),
                        files,
                      };
                      staff.saveFile(
                        our.person + "-" + x.id + ".json",
                        JSON.stringify(all, null, 2),
                        "application/json",
                      );
                    }}
                  >
                    Export {our.person} data
                  </button>
                  <button
                    className="danger"
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          "Permanently remove profile details, logins, and the photos and files of orders for " +
                            x.name +
                            (ids.length > 1
                              ? " and " + staff.others(worth)
                              : "") +
                            "?" +
                            (d.workspace.quickbooks
                              ? " Their name stays in QuickBooks. Remove it there too."
                              : ""),
                        )
                      )
                        send({ op: "erase", id: x.id }, "Profile anonymized");
                    }}
                  >
                    Anonymize {our.person}
                  </button>
                </details>
              )}
            </>
          )}
          {submit(`Save ${our.person}`, false, "customer")}
          {remove("customer")}
          {x.id && (
            <>
              {may("order") && (
                <button type="button" onClick={() => order(x.id)}>
                  Create order
                </button>
              )}
              <staff.OrderHistory
                {...{ orders, ids, labels, money }}
                id={x.id}
                open={detail}
              />
              <staff.EmailHistory customer={x.id} />
              <staff.TextHistory customer={x.id} />
            </>
          )}
        </>,
      );
    }
    if (m.endsWith("item"))
      return form(
        (f) =>
          send(
            {
              ...x,
              ...f,
              visible: !!f.visible,
              weight: Math.round(+f.weight * 1000),
              exempt: !f.taxable,
              noDiscount: !f.eligible,
              rate: Math.round(f.rate * 100),
              deposit: Math.round(+f.deposit * 100),
              replace: Math.round(+(f.replace || 0) * 100),
              op: "product",
            },
            "Inventory saved",
          ),
        <>
          <label>
            Item name
            <input
              key={x.id}
              name="name"
              data-focus
              defaultValue={x.name}
              required
            />
          </label>
          <staff.ListFields key={"l" + x.id} {...{ x, s, products }} />
          <ItemPhotos
            key={"p" + (x.id || 0)}
            {...{ x, patch }}
            workspace={d.workspace.space}
            may={["Owner", "Manager"].includes(d.workspace.kind)}
          />
          <div className="two">
            <staff.ItemType {...{ x, patch }} />
            <label>
              Pricing method
              <select
                value={x.template ? "Template" : x.basis || "Daily"}
                onChange={(e) =>
                  patch(
                    e.target.value === "Template"
                      ? { template: d.templates[0].id, basis: "Tiered" }
                      : {
                          template: null,
                          basis: e.target.value,
                          plan: x.template ? null : x.plan,
                        },
                  )
                }
              >
                {!!d.templates?.length && <option>Template</option>}
                {["Daily", "Hourly", "Weekly", "Fixed", "Free", "Tiered"].map(
                  (n) => (
                    <option key={n}>{n}</option>
                  ),
                )}
              </select>
            </label>
          </div>
          {byHour(x) && (
            <small>
              Charged by the hour, so your store asks {our.people} for a start
              and an end time.
            </small>
          )}
          {x.keep && <staff.KeptStock {...{ x, patch }} />}
          <div className="two">
            <label>
              {`${x.template ? "Base" : x.basis || "Daily"} rate (${sign})`}
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step=".01"
                name="rate"
                disabled={!x.template && ["Free", "Tiered"].includes(x.basis)}
                required
                value={x.priceText ?? (x.rate || 0) / 100}
                onChange={(e) =>
                  patch({
                    priceText: e.target.value,
                    rate: Math.round(+e.target.value * 100),
                  })
                }
              />
            </label>
            <label>
              Priced per (optional)
              <input
                name="unit"
                maxLength={20}
                placeholder="foot, person, set…"
                list="units"
                value={x.unit || ""}
                onChange={(e) => patch({ unit: e.target.value })}
              />
              <datalist id="units">
                {["foot", "yard", "person", "set", "pair", "hour"].map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </label>
          </div>
          <p>
            {/* What customers read, so the owner sees what the choices above do. */}
            {our.People} see{" "}
            <b>
              {money(x.rate || 0)}
              {period({ ...x, unit: x.unit?.trim() })}
            </b>
          </p>
          <div className="two">
            {x.service ? (
              <p>{x.keep ? "Made to order" : "Service"} · Not tracked</p>
            ) : (
              <label>
                {x.unit?.trim()
                  ? "Stock (" + unitText(2, x.unit.trim()) + ")"
                  : "Stock"}
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  required
                  name="stock"
                  defaultValue={x.stock}
                />
              </label>
            )}
          </div>
          {x.id && !x.service && <staff.Stock {...{ x, patch, money }} />}
          {x.template ? (
            <label>
              Pricing template
              <select
                aria-label="Pricing template"
                value={x.template}
                onChange={(e) => patch({ template: e.target.value })}
              >
                {d.templates.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <small>Change the shared tiers and rules in Settings.</small>
            </label>
          ) : (
            <Plans {...{ x, patch, products, money }} />
          )}
          {!!d.rulesets?.length && (
            <label>
              Pricing ruleset
              <select
                aria-label="Pricing ruleset"
                value={x.ruleset || ""}
                onChange={(e) => {
                  const r = d.rulesets.find((v) => v.id === e.target.value);
                  const tiers = x.plan?.tiers
                    ? { tiers: x.plan.tiers, extra: x.plan.extra }
                    : {};
                  patch({
                    ruleset: r?.id || null,
                    plan: { ...tiers, ...r?.plan },
                  });
                }}
              >
                <option value="">Product rules</option>
                {d.rulesets.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <small>
                Shared rules replace product adjustments. Tiers remain
                unchanged.
              </small>
            </label>
          )}
          {(!x.service || x.keep) && (
            <staff.ItemTimes key={"t" + x.id} {...{ x, patch, s }} />
          )}
          <Variants key={x.id || 0} {...{ x, patch, products }} open={item} />
          <details>
            <summary>Product settings</summary>
            <div className="two">
              <label>
                SKU
                <input name="sku" defaultValue={x.sku} />
              </label>
              <label>
                Weight (kg)
                <input
                  type="number"
                  inputMode="decimal"
                  name="weight"
                  min="0"
                  step=".001"
                  defaultValue={(x.weight || 0) / 1000}
                />
              </label>
            </div>
            <label className="check">
              <input
                type="checkbox"
                name="taxable"
                defaultChecked={!x.exempt}
              />
              Taxable
            </label>
            <label className="check">
              <input
                type="checkbox"
                name="eligible"
                defaultChecked={!x.noDiscount}
              />
              Eligible for discounts
            </label>
            <label>
              Store description
              <textarea name="description" defaultValue={x.description} />
            </label>
            <label>
              Internal notes
              <textarea name="internal" defaultValue={x.internal} />
            </label>
          </details>
          <label className="check">
            <input
              type="checkbox"
              name="visible"
              checked={!!x.visible}
              onChange={(e) => patch({ visible: e.target.checked })}
            />
            Show in storefront
          </label>
          {/* A store that delivers everything or nothing has no use for it, but whoever wants to
              switch delivery off has to take it off first. */}
          {((s.delivery && !s.deliveryOnly) ||
            x.deliveryOnly ||
            prod(x.id)?.deliveryOnly) && (
            <label className="check">
              <input
                type="checkbox"
                checked={!!x.deliveryOnly}
                onChange={(e) => patch({ deliveryOnly: e.target.checked })}
              />
              <span>
                Delivery only
                <small>
                  {our.People} cannot pick it up themselves. {our.A("booking")}{" "}
                  with it is always delivered.
                </small>
              </span>
            </label>
          )}
          <div className="two">
            <label>
              Barcode
              <input name="barcode" defaultValue={x.barcode} />
            </label>
            <label>
              Deposit per unit ({sign})
              <input
                type="number"
                inputMode="decimal"
                name="deposit"
                min="0"
                step=".01"
                defaultValue={(x.deposit || 0) / 100}
              />
            </label>
          </div>
          {!x.service && !x.keep && (
            <label>
              Charge if one is lost or broken ({sign})
              <input
                type="number"
                inputMode="decimal"
                name="replace"
                min="0"
                step=".01"
                defaultValue={(x.replace || 0) / 100}
              />
              <small>
                Filled in for you when an order comes back short. {our.People}{" "}
                do not see it before that.
              </small>
            </label>
          )}
          <label>
            What the {our.person} should have ready
            <textarea
              name="prep"
              maxLength={500}
              placeholder="A flat, clear space of 15 by 15 feet and a power outlet within 50 feet"
              defaultValue={x.prep}
            />
            <small>
              Relay emails this a few days before the event, with the rest of
              the booking.
            </small>
          </label>
          <details>
            <summary>Cross-sell</summary>
            <p>
              {s.crossSell
                ? "Recommendations appear in the cart for listed items."
                : "Enable cross-selling in storefront settings to show recommendations."}
            </p>
            {[
              ["related", products.filter((p) => p.id !== x.id)],
              ["relatedKits", d.kits],
            ].map(([key, list]) => (
              <div key={key}>
                <b>{key === "related" ? "Products" : "Bundles"}</b>
                {list.map((p) => (
                  <label key={p.id} className="check">
                    <input
                      type="checkbox"
                      checked={!!x[key]?.includes(p.id)}
                      onChange={(e) =>
                        patch({
                          [key]: e.target.checked
                            ? [...(x[key] || []), p.id]
                            : x[key].filter((i) => i !== p.id),
                        })
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </div>
            ))}
          </details>
          {x.id && (
            <details>
              <summary>Pickup and return history</summary>
              {(() => {
                const history = orders
                  .flatMap((o) => {
                    const line = o.lines.find((l) => l.id === x.id);
                    if (!line) return [];
                    const events =
                      o.handoffs ||
                      (["Out", "Returned", "Archived"].includes(o.status)
                        ? [{ status: o.status === "Out" ? "Out" : "Returned" }]
                        : []);
                    return events
                      .filter((e) => comesBack(line) || e.status === "Out")
                      .map((e) => ({
                        ...e,
                        o,
                        qty:
                          line.qty -
                          ((e.status === "Returned" &&
                            o.missing?.find((l) => l.id === x.id)?.qty) ||
                            0),
                      }));
                  })
                  .sort((a, b) => (b.at || "").localeCompare(a.at || ""));
                return history.length ? (
                  history.map(({ o, at, status, qty }, i) => (
                    <button
                      className="result"
                      type="button"
                      key={i}
                      onClick={() => detail(o)}
                    >
                      #{o.id} · {who(o).name} ·{" "}
                      {status === "Out" ? "Picked up" : "Returned"} × {qty}
                      <small>{at ? fullTime(at) : "Time unavailable"}</small>
                    </button>
                  ))
                ) : (
                  <p>No pickups or returns yet.</p>
                );
              })()}
            </details>
          )}
          {submit("Save item", false, "product")}
          {remove("product")}
        </>,
      );
    if (m === "New order" || m === "Edit order") {
      const saved = x.id && orders.find((o) => o.id === x.id),
        save = async (draft) => {
          const data = await send(
              { ...x, op: "order", draft, answers: givenRows(x) },
              draft
                ? "Draft saved"
                : saved?.status === "Reserved"
                  ? "Order saved"
                  : "Order reserved",
            ),
            now = data && draft && data.orders.find((o) => o.id === x.id);
          // The next step is on its page: send the quote, or send it again.
          if (now && (now.asked || now.quote)) detail(now);
        },
        // A draft that is changed stays a draft unless they say otherwise.
        drafting = saved?.status === "Draft",
        booked = saved && !drafting,
        // Gives its place away, so it is asked first. The server refuses it with money on it.
        undo = () =>
          window.confirm(
            `Make order #${saved.id} a draft again? Other ${our.bookings} can take its ${our.things} from then on. ${who(saved).name} is not told.`,
          ) && save(true);
      return form(
        () => save(drafting),
        <>
          {saved && !x.code && codeNote(d, saved) && (
            <div className="payNote warnNote">
              <span>
                {drafting
                  ? `The code ${saved.code} is taken off once you press Save draft at the bottom.`
                  : saved.status === "Reserved"
                    ? `The code ${saved.code} is taken off once you press Save order at the bottom.`
                    : `The code ${saved.code} is taken off once you press Reserve order at the bottom. That confirms the order too.`}
              </span>
            </div>
          )}
          <staff.Pick
            label={our.Person}
            hint="Type a name, phone or email"
            wrong={`Choose ${our.a("person")} from the list, or add a new one.`}
            find={(text) => everybody(d).filter(findPeople(text)).map(named)}
            chosen={
              x.c === -1
                ? { id: -1, name: `New ${our.person}` }
                : x.c
                  ? named(who(x))
                  : null
            }
            choose={(c, text) =>
              patch({
                c,
                // Whom nobody found is typed already.
                ...(c === -1 && text.trim()
                  ? {
                      [text.includes("@")
                        ? "email"
                        : /^[\d\s()+./-]+$/.test(text)
                          ? "phone"
                          : "name"]: text.trim(),
                    }
                  : {}),
              })
            }
            extra={(text) => ({
              id: -1,
              name: `+ New ${our.person}`,
              note: text.trim(),
            })}
          />
          {x.c === -1 && (
            <div className="two">
              <label>
                Full name
                <input
                  required
                  value={x.name || ""}
                  onChange={(e) => patch({ name: e.target.value })}
                />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={x.email || ""}
                  onChange={(e) => patch({ email: e.target.value })}
                />
              </label>
              <label>
                Phone
                <input
                  type="tel"
                  value={x.phone || ""}
                  onChange={(e) =>
                    patch({
                      phone: e.target.value,
                      ...(!e.target.value.trim() && { texts: false }),
                    })
                  }
                />
              </label>
              {d.workspace.texts && x.phone?.trim() && (
                <label className="check agree">
                  <input
                    type="checkbox"
                    checked={!!x.texts}
                    onChange={(e) => patch({ texts: e.target.checked })}
                  />
                  {agreedToTexts}
                </label>
              )}
            </div>
          )}
          <staff.Fields
            rows={x.fields || []}
            update={(fields) => patch({ fields })}
          />
          {dates(x, edit)}
          <JobsNote {...{ d, x, patch }} o={saved} />
          <staff.OrderDelivery
            {...{ x, edit, d }}
            person={x.c > 0 ? who(x) : null}
          />
          {(Object.values(s.times || {}).some(Boolean) ||
            products.some((p) => p.times) ||
            x.rush ||
            // Pieces that may be back without anybody having counted them.
            (x.start < lateFree(today) && orders.some((o) => isLate(o)))) && (
            <label className="check">
              <input
                type="checkbox"
                checked={!!x.rush}
                onChange={(e) => patch({ rush: e.target.checked })}
              />
              Allow less time between {our.bookings}
            </label>
          )}
          <input
            data-find
            placeholder={`Find ${our.things} or scan barcode`}
            aria-label={`Find ${our.things}`}
            value={x.find || ""}
            onChange={(e) => patch({ find: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const p = products.find(
                  (v) => x.find && (v.barcode === x.find || v.sku === x.find),
                );
                if (p)
                  edit({
                    ...add(
                      x,
                      p,
                      (x.lines.find((l) => l.id === p.id)?.qty || 0) + 1,
                    ),
                    find: "",
                  });
              }
            }}
          />
          {d.kits.length > 0 && (
            <div className="bundleRow" data-find>
              <input
                type="number"
                inputMode="numeric"
                aria-label="How many bundles"
                min="1"
                max="999"
                value={x.bundles ?? 1}
                onChange={(e) => patch({ bundles: e.target.value })}
              />
              <span>×</span>
              <select
                aria-label="Add bundle"
                value=""
                onChange={(e) => {
                  let kit = d.kits.find((k) => k.id === +e.target.value);
                  if (kit)
                    edit({
                      ...addKit(
                        x,
                        kit,
                        Math.max(1, Math.round(+(x.bundles ?? 1))),
                      ),
                      bundles: 1,
                    });
                }}
              >
                <option value="">Add bundle</option>
                {d.kits.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} ({kitText(k)})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="two" data-find>
            <select
              aria-label="Product filter"
              value={x.filter || ""}
              onChange={(e) => patch({ filter: e.target.value })}
            >
              <option value="">All products</option>
              <option>On this order</option>
              <option>Services</option>
              <option>Everything but services</option>
            </select>
            <select
              aria-label="Collection filter"
              value={x.collection || ""}
              onChange={(e) => patch({ collection: e.target.value })}
            >
              <option value="">All collections</option>
              {d.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div className="picker" data-find>
            {products
              .filter(
                (p) =>
                  (!x.filter ||
                    (x.filter === "On this order"
                      ? x.lines.some((l) => l.id === p.id)
                      : !!p.service === (x.filter === "Services"))) &&
                  (!x.collection ||
                    d.groups
                      .find((g) => g.id === +x.collection)
                      ?.ids.includes(p.id)),
              )
              .filter((p) =>
                has(x.find || "", p.name, p.category, p.barcode, p.sku),
              )
              .map((p) => line(x, p, edit, asBooked(p, !x.today && saved)))}
          </div>
          <div className="two">
            <label>
              Coupon code
              <input
                value={x.code || ""}
                onChange={(e) => patch({ code: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              Discount ({x.fixedMode ? sign : "%"})
              <input
                key={String(x.fixedMode)}
                type="number"
                inputMode="decimal"
                min="0"
                max={x.fixedMode ? 100000 : 100}
                step=".01"
                defaultValue={((x.fixedMode ? x.fixed : x.pct) || 0) / 100}
                onChange={(e) =>
                  patch({
                    [x.fixedMode ? "fixed" : "pct"]: Math.round(
                      +e.target.value * 100,
                    ),
                  })
                }
              />
            </label>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={!!x.fixedMode}
              onChange={(e) =>
                patch({ fixedMode: e.target.checked, fixed: 0, pct: 0 })
              }
            />
            Use fixed discount
          </label>
          <StaffAnswers {...{ s, x, saved, patch, money, products }} />
          <ExtraLines
            rows={x.extras || []}
            update={(extras) => patch({ extras })}
          />
          <details
            open={!!x.fee && x.feeName !== "Delivery"}
            hidden={!!x.delivery && (!x.fee || x.feeName === "Delivery")}
          >
            <summary>Add custom line</summary>
            <div className="two">
              <label>
                Line name
                <input
                  value={x.feeName || ""}
                  onChange={(e) => patch({ feeName: e.target.value })}
                />
              </label>
              <label>
                Amount ({sign})
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step=".01"
                  defaultValue={(x.fee || 0) / 100}
                  onChange={(e) =>
                    patch({ fee: Math.round(+e.target.value * 100) })
                  }
                />
              </label>
            </div>
          </details>
          <label>
            Tags
            <input
              value={x.tags || ""}
              onChange={(e) => patch({ tags: e.target.value })}
            />
          </label>
          <label>
            Notes
            <textarea
              value={x.note || ""}
              onChange={(e) => patch({ note: e.target.value })}
            />
          </label>
          {(() => {
            const extras = [
              ...answerLines(staffAnswers(s, x, saved), x.lines),
              ...(x.extras || []),
            ];
            try {
              const { now, other } = priceForm(d, { ...x, extras }, saved);
              return (
                <>
                  {other && (
                    <div className="payNote warnNote">
                      <span>
                        {x.today
                          ? "These are today’s prices and tax. With the ones it was saved with, this order comes to "
                          : "This order keeps the prices and tax it was saved with. With today’s it comes to "}
                        {money(total(other))}
                        {other.deposit !== now.deposit &&
                          (other.deposit
                            ? " with a security deposit of " +
                              money(other.deposit)
                            : " without a security deposit")}
                        .
                      </span>
                      <button
                        type="button"
                        onClick={() => patch({ today: !x.today })}
                      >
                        {x.today
                          ? "Keep the saved prices"
                          : "Use today’s prices"}
                      </button>
                    </div>
                  )}
                  {price(now)}
                </>
              );
            } catch (e) {
              return <p className="danger">{e.message}</p>;
            }
          })()}
          {submit(
            drafting
              ? "Save draft"
              : saved?.status === "Reserved"
                ? "Save order"
                : "Reserve order",
            x.pricing,
          )}
          {!(booked && (saved.paid > 0 || saved.held)) && (
            <button
              type="button"
              disabled={busy || !!x.pricing}
              onClick={(e) =>
                e.currentTarget.form.reportValidity() &&
                (booked ? undo() : save(!drafting))
              }
            >
              {drafting
                ? "Reserve order"
                : booked
                  ? "Back to draft"
                  : "Save draft"}
            </button>
          )}
        </>,
      );
    }
    const Ask = {
      Payment: staff.Money,
      Refund: staff.Money,
      "Check out": staff.HandOver,
      "Mark delivered": staff.HandOver,
      "Not handed over": staff.NotHandedOver,
      "Add a charge": staff.AddCharge,
      "Lower the price": staff.LowerPrice,
      "Change the return": staff.ChangeReturn,
      "Record deposit": staff.RecordDeposit,
      "Change the date": staff.ChangeDate,
    }[m.split(" #")[0]];
    if (Ask)
      return (
        <Ask
          {...{ d, form, submit, money, send }}
          o={x}
          title={m}
          refund={m === "Refund"}
          person={who(x)}
        />
      );
    if (m.startsWith("Cancel order")) {
      const until = new Date(today + "T12:00:00");
      until.setMonth(until.getMonth() + (s.rainMonths || 12));
      const rain = savable(x),
        // Nobody writes to a customer about a draft they never heard of.
        told = who(x).email && (x.status !== "Draft" || x.quote || x.agreement);
      if (!x.paid)
        return form(
          () =>
            send(
              { op: "status", id: x.id, status: "Canceled" },
              "Order canceled",
            ),
          <>
            <p>
              {who(x).name} · {spanText(x)}
            </p>
            <p>
              {told
                ? who(x).name + " gets an email that it is canceled. "
                : who(x).name + " is not told. "}
              You cannot bring a canceled order back.
            </p>
            {submit("Cancel order")}
          </>,
        );
      return form(
        (f) =>
          send(
            { op: "status", id: x.id, status: "Canceled", keep: f.keep },
            "Order canceled",
          ),
        <>
          <p>
            {who(x).name} has paid {money(x.paid)}. What happens to it?
          </p>
          {stillOwed(x) > 0 && (
            <p>
              A refund to the card failed, and {who(x).name} still waits for{" "}
              {money(stillOwed(x))} of it. Whatever you choose here also settles
              that.
            </p>
          )}
          {rain > 0 && (
            <label className="check">
              <input
                type="radio"
                name="keep"
                value="Rain check"
                defaultChecked
                data-focus
              />
              Give a rain check for {money(rain)}, good until {fullDay(until)}
              {x.kept > 0 &&
                ". The deposit of " + money(x.kept) + " stays with you."}
            </label>
          )}
          <label className="check">
            <input
              type="radio"
              name="keep"
              value="Keep"
              defaultChecked={!rain}
            />
            Keep {money(x.paid)} (non-refundable)
          </label>
          <small>
            To give some or all of it back, refund it from the order first, then
            cancel. The {our.person} is emailed what you choose.
          </small>
          {submit("Cancel order")}
        </>,
      );
    }
    // A crew counted pieces missing and nobody has decided on a charge yet.
    const undecided = x.missing?.some((l) => l.amount == null);
    // Money at Stripe is moved there, by the owner. Until an open link or a hold is settled
    // the server takes no change that could contradict it.
    const owner = d.workspace.kind === "Owner",
      byCard = x.cardPaid || 0,
      stuck = x.checkout
        ? "A card payment link is open. " +
          (x.checkout.until > Date.now()
            ? `It ends by itself ${when(nowStamp(x.checkout.until))}. `
            : "It ends by itself. ") +
          `Until then ${our.things} can go out and come back, and nothing else about this order can change. ` +
          (owner
            ? "To end it now, press “Expire link” under Stripe payments."
            : "The owner can end it now.")
        : x.authorization
          ? `The deposit is held on the ${our.whose("person")} card. Before this order can be edited or canceled, ` +
            (owner ? "release or keep it." : "the owner has to release it.")
          : "",
      atStripe = (label) => (
        <button
          onClick={() => {
            const box = document.getElementById("stripe");
            if (!box) return;
            box.open = true;
            box.scrollIntoView({ block: "center" });
            box.querySelector("summary").focus();
          }}
        >
          {label}
        </button>
      );
    const { out: wentOut, back: cameBack } = handedOver(x),
      tookLong = cameBack && !markedLate(x) && lateBy(x, nowStamp(cameBack)),
      missing = short.filter((v) => v.o.id === x.id),
      codeAgain = codeNote(d, x),
      // Nothing of it was counted back in yet.
      untouched =
        (x.status === "Out" ||
          (x.status === "Returned" && !returnable(x) && wentOut)) &&
        !x.missing?.length &&
        !x.lines.some((l) => l.still !== undefined),
      ask = (label, primary, title = label) => (
        <button
          className={primary ? "primary" : ""}
          onClick={() => show(title + " #" + x.id, x)}
        >
          {label}
        </button>
      );
    const act = (status, label, plain) => (
      <button
        disabled={busy}
        className={plain ? "" : "primary"}
        onClick={() => send({ op: "status", id: x.id, status }, labels[status])}
      >
        {label}
      </button>
    );
    return (
      <>
        <staff.Printed>
          <staff.CustomerPaper
            {...{ d, price, money }}
            kind="Invoice"
            title={"Invoice · Order #" + x.id}
            day={today}
            order={x}
            paid={x.paid}
            due={stillDue(x)}
          />
        </staff.Printed>
        {x.news && (
          <p role="alert" ref={reveal}>
            {x.news}
          </p>
        )}
        <div className="row between orderHead">
          <div>
            <button className="link" onClick={() => person(who(x))}>
              {who(x).name}
            </button>
            {who(x).phone && <a href={"tel:" + who(x).phone}>{who(x).phone}</a>}
          </div>
          {/* A quote sent from this page changes it while the page is open. */}
          <Status o={d.orders.find((o) => o.id === x.id) || x} />
        </div>
        <b>{spanText(x)}</b>
        {x.over && x.status !== "Canceled" && (
          <small className="screenOnly">Taken past your jobs limit</small>
        )}
        {isLate(x) && (
          <small>
            Still out, {lateBy(x, nowStamp())} late. Until you count it back in,
            nobody can book it for today or tomorrow. Later days stay open.
          </small>
        )}
        {notHanded(x) && (
          <div className="payNote warnNote screenOnly">
            <b>
              Nobody marked this as {x.delivery ? "delivered" : "picked up"}.
            </b>
            <span>
              If it was handed over, press{" "}
              {x.delivery ? "Mark delivered" : "Check out"} now, also when it is
              back already. If not, call the {our.person} or cancel the order.
            </span>
          </div>
        )}
        {missing.length > 0 && (
          <div className="payNote warnNote screenOnly">
            <b>You do not have enough for this order.</b>
            {missing.map((v) => (
              <span key={v.line.id}>{shortLine(v)}</span>
            ))}
          </div>
        )}
        <staff.Unmoved
          {...{ money, may, busy }}
          o={x}
          person={who(x)}
          again={owner && atStripe("Refund it again")}
          send={(b) =>
            send(b, "Nothing is left to give back", true).then(
              (v) => v && edit(v.orders.find((o) => o.id === x.id)),
            )
          }
        />
        {codeAgain && ["Draft", "Requested", "Reserved"].includes(x.status) && (
          <div className="payNote warnNote screenOnly">
            <span>{codeAgain}</span>
            {d.workspace.kind !== "Viewer" && (
              <button
                disabled={!!stuck}
                onClick={() =>
                  show("Edit order", { ...orderForm(x), code: "" })
                }
              >
                Take the code off
              </button>
            )}
          </div>
        )}
        {wentOut && (
          <small className="screenOnly">
            Marked as handed over {when(nowStamp(wentOut))}.
            {cameBack &&
              returnable(x) &&
              ` Back ${when(nowStamp(cameBack))}${tookLong ? ", " + tookLong + " late" : ""}.`}
          </small>
        )}
        {active(x) && blocked(d, x) && (
          <small>
            Tied up from {when(blocked(d, x).from)} to{" "}
            {when(blocked(d, x).until)}, with setup, travel and cleaning.
          </small>
        )}
        <QuotePanel
          {...{ d, x, send, busy, money, error }}
          warning={warn(renew)}
        />
        {x.status === "Draft" && <staff.Agreement d={d} o={x} />}
        <div>
          {x.lines.map((l) => (
            <div className="line row" key={l.id}>
              <Art p={prod(l.id)} />
              <span className="grow">
                {lineText(l)}
                {l.keep && <small>Stays with the {our.person}</small>}
                {l.still !== undefined && (
                  <small>
                    <span className={l.still ? "danger" : ""}>
                      {l.still ? l.still + " still out" : "None still out"}
                    </span>
                  </small>
                )}
              </span>
              {money(lineTotal(l, x))}
            </div>
          ))}
        </div>
        {undecided && (
          <div className="payNote warnNote">
            <b>Some of this order did not come back.</b>
            <span>
              The crew counted {x.missing.map(lineText).join(", ")} missing or
              broken. The {our.person} has not been charged.
            </span>
          </div>
        )}
        <AnswerList list={answersOf(x, s)} />
        <div className="screenFields">
          <staff.PrintedFields order={x} />
        </div>
        {x.tags && <p>Tags · {x.tags}</p>}
        {x.note && <p>{x.note}</p>}
        {x.delivery && (
          <p>
            Delivery{x.area ? " (" + x.area + ")" : ""} ·{" "}
            {place(x) || "No address yet"}
            {x.distance && (
              <span className="screenOnly">
                {" · about " + farText(x.distance.n, x.distance.unit)}
              </span>
            )}
          </p>
        )}
        {active(x) && x.status !== "Out" && placeNote(x) && (
          <p className="screenOnly">{placeNote(x)}</p>
        )}
        <staff.OrderCrews {...{ d, busy, send }} id={x.id} />
        {price(
          x,
          x.status === "Canceled" ? (
            <p>{afterCancel(x, money)}</p>
          ) : (
            <dl>
              <div>
                <dt>Paid</dt>
                <dd>{money(x.paid)}</dd>
              </div>
              {x.upfront > 0 && firstDue(s, x) < total(x) - x.paid && (
                <div>
                  <dt>Booking deposit due now</dt>
                  <dd>{money(firstDue(s, x))}</dd>
                </div>
              )}
              <div className={x.paid < total(x) ? "owed" : ""}>
                <dt>Balance</dt>
                <dd>{money(total(x) - x.paid)}</dd>
              </div>
            </dl>
          ),
          true,
        )}
        {/* By the day, like the reports. What came before there was a list is only a sum. */}
        {paymentsOf(x)
          .filter((p) => p.i >= 0)
          .map((p) => (
            <small className="paidRow" key={p.i}>
              {[
                fullDay(p.date),
                p.method,
                money(p.amount),
                p.note,
                p.deposit && p.amount > 0 && "Deposit kept",
                p.reason,
                p.card > 0 &&
                  (p.card < -p.amount ? money(p.card) + " of it for" : "For") +
                    " a card refund that failed",
                p.waived != null && "Not owed again",
                p.pending && "Stripe has not finished it yet",
              ]
                .filter(Boolean)
                .join(" · ")}
              {typedRow(p) && may("paidOn") && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="link screenOnly"
                    aria-label={
                      "Change date of " +
                      money(p.amount) +
                      ", " +
                      fullDay(p.date)
                    }
                    onClick={() =>
                      show("Change the date #" + x.id, { ...x, row: p.i })
                    }
                  >
                    Change date
                  </button>
                </>
              )}
            </small>
          ))}
        {openBalance(x) > 0 && givenBack(x) > 0 && (
          <small className="screenOnly">
            You refunded {money(givenBack(x))}, so that much is open again.{" "}
            {asks(x)
              ? "It is part of what is left to pay."
              : `Relay does not remind the ${our.person} of it.`}
          </small>
        )}
        {openBalance(x) > 0 && givenBack(x) > 0 && may("waive") && (
          <button
            className="screenOnly"
            disabled={busy}
            onClick={() =>
              send({ op: "waive", id: x.id }, "The price came down", true).then(
                (v) => v && edit(v.orders.find((o) => o.id === x.id)),
              )
            }
          >
            They do not owe {asks(x) ? money(givenBack(x)) : "that"} any more
          </button>
        )}
        {/* Before that, Edit order changes the price. */}
        {["Out", "Returned"].includes(x.status) &&
          mostOff(x) > 0 &&
          asks(x) &&
          may("waive") && (
            <button
              className="screenOnly"
              onClick={() => show("Lower the price #" + x.id, x)}
            >
              They do not owe all of that
            </button>
          )}
        {["Out", "Returned"].includes(x.status) &&
          may("charge") &&
          (x.extras || []).map(
            (l, i) =>
              l.after &&
              paidFor(x, withoutCharge(x, i)) && (
                <div className="row between screenOnly" key={i}>
                  <span className="grow">
                    {l.name} · {money(l.amount)}{" "}
                    <small>Added {fmt(l.after)}</small>
                  </span>
                  <button
                    disabled={busy}
                    aria-label={"Take back the charge for " + l.name}
                    onClick={() =>
                      window.confirm(
                        `Take back the charge for ${l.name}?` +
                          (who(x).email
                            ? ` ${who(x).name} gets an email about it, unless the one about the charge has not left yet.`
                            : ""),
                      ) &&
                      send(
                        { op: "charge", id: x.id, drop: i },
                        "Charge removed",
                      )
                    }
                  >
                    Take back
                  </button>
                </div>
              ),
          )}
        {(!["Canceled", "Draft"].includes(x.status) ||
          x.payments?.some((p) => p.remaining > 0)) && (
          <staff.Cards d={d} o={x} total={total} />
        )}
        {stuck &&
          d.workspace.kind !== "Viewer" &&
          (x.checkout ||
            ["Requested", "Draft", "Reserved"].includes(x.status)) && (
            <p className="screenOnly">{stuck}</p>
          )}
        {/* A viewer cannot change anything. */}
        {d.workspace.kind !== "Viewer" && (
          <div className="row actions">
            {["Requested", "Draft"].includes(x.status) &&
              act("Reserved", "Confirm reservation", x.status === "Draft")}
            {x.status === "Reserved" &&
              ask(x.delivery ? "Mark delivered" : "Check out", true)}
            {x.status === "Out" && (
              <button
                className="primary"
                onClick={() => show("Count back in #" + x.id, x)}
              >
                {x.lines.some((l) => l.still !== undefined)
                  ? "Count the rest"
                  : "Return " + our.things}
              </button>
            )}
            {x.status === "Out" && undecided && (
              <button onClick={() => show("Count back in #" + x.id, x)}>
                Set the charge
              </button>
            )}
            {x.status === "Out" && ask("Change the return")}
            {["Out", "Returned"].includes(x.status) && ask("Add a charge")}
            {untouched &&
              ask("Not handed over after all", false, "Not handed over")}
            {x.status === "Returned" && returnable(x) && (
              <button
                className={undecided ? "primary" : ""}
                onClick={() => show("Count back in #" + x.id, x)}
              >
                {undecided ? "Set the charge" : "Change the count"}
              </button>
            )}
            {x.status !== "Canceled" && x.paid < total(x) && (
              <>
                <button onClick={() => show("Payment", x)}>Add payment</button>
                {["Draft", "Requested", "Reserved", "Out"].includes(x.status) &&
                  rainChecks(d, x.c).map((o) => (
                    <button
                      key={o.id}
                      disabled={busy}
                      onClick={() =>
                        send(
                          { op: "credit", id: x.id, from: o.id },
                          "Rain check applied",
                        )
                      }
                    >
                      Use rain check {money(rainCheck(o))} from #{o.id}
                    </button>
                  ))}
              </>
            )}
            {mostByHand(x) > 0 && (
              <button onClick={() => show("Refund", x)}>Refund</button>
            )}
            {byCard > 0 && owner && atStripe("Refund to the card")}
            {["Requested", "Draft", "Reserved"].includes(x.status) && (
              <>
                <button
                  disabled={!!stuck}
                  onClick={() => show("Edit order", orderForm(x))}
                >
                  Edit order
                </button>
                {/* A quote request is declined further up. */}
                {!(x.asked && x.status === "Draft" && !x.paid) && (
                  <button
                    className="danger"
                    disabled={!!stuck}
                    onClick={() => show("Cancel order #" + x.id, x)}
                  >
                    Cancel order
                  </button>
                )}
              </>
            )}
            {x.authorization
              ? owner && atStripe("Release or keep the deposit")
              : null}
            {!!x.deposit &&
              x.status !== "Canceled" &&
              !x.authorization &&
              // The store kept it, or a part of it, and the rest is let go.
              !(x.kept && !x.held) &&
              may("deposit") && (
                <button
                  disabled={busy}
                  onClick={() =>
                    x.held
                      ? send({ op: "deposit", id: x.id }, "Deposit released")
                      : show("Record deposit #" + x.id, x)
                  }
                >
                  {x.held ? "Release deposit" : "Record deposit"}
                </button>
              )}
            {x.status === "Returned" && act("Archived", "Archive")}
            {x.status === "Archived" && act("Returned", "Restore")}
          </div>
        )}
        {warning}
        {x.status !== "Draft" && (x.status !== "Canceled" || x.agreement) && (
          <staff.Agreement d={d} o={x} />
        )}
        <PhotosAndFiles order={x.id} d={d} reload={load} />
        <staff.OrderMessages order={x.id} />
        <Fold title="Documents">
          <div className="row actions">
            {["Quote", "Contract", "Invoice"].map((kind) => {
              // With the store's own contract in use, open the document customers sign.
              const own = { Quote: "quote", Contract: "agreement" }[kind];
              return d.workspace.contracts?.includes(own) ? (
                <button
                  key={kind}
                  onClick={() =>
                    window.open(
                      "/contract?order=" + x.id + "&kind=" + own,
                      "_blank",
                      "noopener",
                    )
                  }
                >
                  {kind} PDF
                </button>
              ) : (
                may("issue") && (
                  <button
                    key={kind}
                    disabled={busy}
                    onClick={() =>
                      send({ op: "issue", kind, id: x.id }, kind + " created")
                    }
                  >
                    Create {kind.toLowerCase()}
                  </button>
                )
              );
            })}
            <button
              onClick={() =>
                show("Packing slip #" + x.id, { ...x, packing: true })
              }
            >
              Packing slip
            </button>
            <button onClick={() => window.print()}>Print invoice</button>
          </div>
        </Fold>
      </>
    );
  }
  return inWords(
    <div className="layout">
      {drawer && (
        <button
          aria-label="Close menu"
          className="veil"
          onClick={() => toggle(false)}
        />
      )}
      {m === "Workspace" && (
        <Modal title="Workspace" close={close}>
          <staff.Workspace d={d} go={go} />
        </Modal>
      )}
      <aside className={drawer ? "open" : ""}>
        <Logo />
        <button className="workspace" onClick={() => show("Workspace")}>
          <span>
            <I.Aperture />
          </span>
          <b>{s.name}</b>
          <I.ChevronsUpDown />
        </button>
        <nav>
          {names.map((n, i) => {
            let Icon = icons[i];
            if (hidden(n)) return null;
            return (
              <div key={n}>
                {[0, 3, 6].includes(i) && (
                  <small>
                    {["Day to day", "Manage", "Store and tools"][i / 3]}
                  </small>
                )}
                <button
                  className={tab === n ? "selected" : ""}
                  aria-current={tab === n ? "page" : undefined}
                  onClick={() => go(n)}
                >
                  <Icon />
                  <span>{titled(n)}</span>
                  {i === 1 && pending > 0 && <em>{pending}</em>}
                  {i === 6 && <I.ArrowUpRight size={15} />}
                  {n === "Connections" && trouble.length > 0 && (
                    <em className="dot">
                      <span className="offscreen">needs attention</span>
                    </em>
                  )}
                </button>
              </div>
            );
          })}
          <button onClick={() => location.assign("/console")}>
            <I.Building2 />
            Business
          </button>
        </nav>
        <button className="profile" onClick={() => show("Workspace")}>
          <span className="avatar av1">
            {d.workspace.email.slice(0, 2).toUpperCase()}
          </span>
          <span className="grow">
            {d.workspace.email}
            <small>{d.workspace.kind}</small>
          </span>
          <I.MoreHorizontal />
        </button>
      </aside>
      <main>
        <header>
          <button className="identity" onClick={() => show("Workspace")}>
            <span>{s.name}</span>
          </button>
          <button className="search" onClick={() => show("Search", { q: "" })}>
            <I.Search /> <span>Search</span>
            <kbd aria-hidden="true">⌘ K</kbd>
          </button>
          <div className="grow" />
          <button
            className="bell"
            aria-label={
              "Booking requests" + (pending ? ", " + pending + " waiting" : "")
            }
            onClick={() => show("Booking requests")}
          >
            <I.Bell />
            {pending > 0 && <i />}
          </button>
          <button
            className="portrait"
            aria-label={
              d.workspace.email.slice(0, 2).toUpperCase() + ", your account"
            }
            onClick={() => show("Workspace")}
          >
            {d.workspace.email.slice(0, 2).toUpperCase()}
          </button>
        </header>
        <div className="body">
          {(halted || standing?.over || tab === "Overview") && (
            <Standing d={halted ? { workspace: halted } : d} />
          )}
          <div className="row title between">
            <div>
              <h1>{titled(tab)}</h1>
              {tab === "Overview" && (
                <p>
                  {fmt(today, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                </p>
              )}
            </div>
            {!(
              [
                "Settings",
                "Emails",
                "Documents",
                "Coupons",
                "Automations",
                "Connections",
                "Visitors",
              ].includes(tab) ||
              (tab === "Inventory" && inventory !== "Products") ||
              !may(
                { Inventory: "product", Customers: "customer" }[tab] || "order",
              )
            ) && (
              <button
                className="primary"
                onClick={() =>
                  tab === "Inventory"
                    ? item()
                    : tab === "Customers"
                      ? person({})
                      : order()
                }
              >
                <I.Plus />
                {tab === "Inventory"
                  ? "New item"
                  : tab === "Customers"
                    ? `New ${our.person}`
                    : "New order"}
              </button>
            )}
          </div>
          {!m && tab !== "Settings" && warning}
          {tab === "Inventory" && (
            <div className="segments invTabs">
              {["Products", "Bundles", "Collections", "Downtime"].map((k) => (
                <button
                  key={k}
                  className={inventory === k ? "on" : ""}
                  onClick={() => inv(k)}
                >
                  {k}
                </button>
              ))}
            </div>
          )}
          {content()}
        </div>
      </main>
      <div className="tabbar" role="navigation" aria-label="Main">
        {names
          .slice(0, 3)
          .concat("Customers")
          .map((n) => {
            const Icon = icons[names.indexOf(n)];
            return (
              <button
                key={n}
                aria-current={tab === n ? "page" : undefined}
                onClick={() => go(n)}
              >
                <Icon />
                <span>{titled(n)}</span>
                {n === "Orders" && pending > 0 && <em>{pending}</em>}
              </button>
            );
          })}
        <button onClick={() => toggle(true)}>
          <I.Menu />
          More
        </button>
      </div>
      {m && m !== "Workspace" && (
        <Modal
          key={m + "-" + x.id}
          title={titled(m)}
          close={close}
          typed={
            m.endsWith(" order")
              ? typedOrder(x)
              : typedIn || x.op === "issue"
                ? x
                : undefined
          }
          unsaved={redo.unsaved}
          kept={m.endsWith(" order")}
        >
          {dialog()}
        </Modal>
      )}
      {notice && (
        <div role="status" className="toast">
          <I.Check />
          {notice}
        </div>
      )}
    </div>,
  );
}
function ExtraLines({ rows, update }) {
  const sign = useSign(),
    add = (section) =>
      update([
        ...rows,
        { section, name: "", qty: 1, amount: 0, key: crypto.randomUUID() },
      ]);
  return (
    <>
      <div className="row">
        <button type="button" onClick={() => add(false)}>
          + Charge
        </button>
        <button type="button" onClick={() => add(true)}>
          + Section
        </button>
      </div>
      {rows.map((r, i) => {
        const change = (v) =>
          update(rows.map((l, j) => (i === j ? { ...l, ...v } : l)));
        return (
          <article key={i}>
            <div className="row between">
              <label className="grow">
                {r.section ? "Section title" : "Charge title"}
                <input
                  value={r.name}
                  required
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
              <button
                type="button"
                aria-label={"Move line " + (i + 1) + " up"}
                disabled={!i}
                onClick={() => {
                  const a = [...rows];
                  a.splice(i - 1, 0, ...a.splice(i, 1));
                  update(a);
                }}
              >
                <I.ArrowUp />
              </button>
              <button
                type="button"
                aria-label={"Remove line " + (i + 1)}
                onClick={() => update(rows.filter((_, j) => i !== j))}
              >
                <I.Trash2 />
              </button>
            </div>
            {!r.section && (
              <div className="two">
                <label>
                  Charge quantity
                  <input
                    type="number"
                    inputMode="numeric"
                    required
                    min="1"
                    max="9999"
                    value={r.qty || ""}
                    onChange={(e) => change({ qty: +e.target.value })}
                  />
                </label>
                <label>
                  Unit amount ({sign})
                  <input
                    key={i + "-" + rows.length + "-" + (r.key || "")}
                    type="number"
                    inputMode="decimal"
                    required
                    min="0"
                    step=".01"
                    defaultValue={r.amount / 100}
                    onChange={(e) =>
                      change({ amount: Math.round(+e.target.value * 100) })
                    }
                  />
                </label>
              </div>
            )}
          </article>
        );
      })}
    </>
  );
}
