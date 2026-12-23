"use client";
import { Cards, Agreement, Workspace, SignIn, endpoint } from "./Workspace";
import Stock from "./Stock";
import dynamic from "next/dynamic";
import { inStock } from "./lib";
import { CustomerTerms, Destination } from "./Customer";
import {
  CustomerList,
  customerSheet,
  CustomerValue,
  OrderHistory,
  others,
} from "./Customers";
import { counted, customerValues } from "./figures";
import { Fields, PrintedFields } from "./Fields";
import { useState as state, useEffect } from "react";
import * as I from "lucide-react";
import { Modules, ModuleForm, OrderTools } from "./Modules";
import { Portal, Access, AccountSettings } from "./Portal";
import { RuleLibrary, Templates, Plans, Variants, Family } from "./Plans";
import { priceOrder, rainChecks } from "./ops";
import { Reports, CsvImport, download } from "./Advanced";
import { Options } from "./Advanced";
import { deposit, restriction, tax, untaxedFee } from "./lib";
import Art from "./Art";
import { Gallery, ItemPhotos, OrderFiles, PhotosAndFiles } from "./Photos";
import { filesOfCustomer, pictures } from "./photos";
import { duration, billDays, spanEnd } from "./lib";
import { terms, period, lineTotal } from "./lib";
import { date, days, left, total, subtotal, active } from "./lib";
import { blocked, busy as tiedUp, dueNow, freeAt, rainCheck } from "./lib";
import { afterCancel, asks, firstDue, givenBack, openBalance } from "./lib";
import { savable } from "./lib";
import { clockText, currencyAmount, readable, spanText } from "./lib";
import { comesBack, lineText, returnable, unitText } from "./lib";
import { isLate, mayDo, stillOut } from "./lib";
import { Children, cloneElement } from "react";
import { byPlace, deliveryQuote, farText, place, placeNote } from "./areas";
import { canGive, crewOf, crewsOf } from "./stops";
import { useDistance } from "./useDistance";
import { ItemTimes, OrderDelivery } from "./Operations";
import { OrderCrews } from "./Crews";
import Run from "./Run";
import Modal from "./Modal";
import Crew from "./Crew";
import Count from "./Count";
import CountBack from "./Returns";
import ItemType, { KeptStock } from "./ItemType";
import SignAgreement, { Secure } from "./Sign";
import Emails, { EmailHistory, OrderMessages } from "./Emails";
import TextHistory from "./TextHistory";
import PhoneAndTexts from "./AgreeTexts";
import Connections from "./Connections";
import Visitors from "./Visitors";
import Todo from "./Todo";
import Fold from "./Fold";
import { here, storeSlug } from "./here";
import { track } from "./track";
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
} from "./Questions";
import { quoteText, waiting } from "./quotes";
import { land, QuotePanel, QuoteReceipt } from "./Quotes";
import { cartFull, DayLoad, JobsNote, LimitNote } from "./Limit";
import { countsBy, dayText } from "./limit";
import { cartFrom, cartHint, workday } from "./cart";
import KeepCart, { useKeptCart } from "./KeepCart";
import { SignupForm, SignupPopup } from "./Signup";
import { offersText } from "./emails";
import { heading, ownHeading, words, worded } from "./words";
import { Words } from "./useWords";
import WordSettings from "./Words";
// Only the owner opens this, so its editor is not part of the page everyone loads.
const ContractEditor = dynamic(() => import("./ContractEditor"), {
  ssr: false,
});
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
const match = (q, ...v) =>
  v.join(" ").toLowerCase().includes(q.trim().toLowerCase());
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
        (waiting(o) || /accepted|out of date/.test(quoteText(o))
          ? "Requested"
          : o.status)
      }
    >
      <i />
      {statusText(o)}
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
    [writing, write] = state(false),
    [handoff, switchHandoff] = state("Today"),
    [chosen, basket] = state({ lines: [], start: date(), end: date(1) }),
    [view, look] = state("Equipment"),
    [receipt, confirm] = state(null);
  const money = (v) => currencyAmount(v, d?.settings?.currency || "USD");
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
  // What the store asks of every rental (clock times, delivery) applies to the cart too.
  const cart = {
    ...chosen,
    ...(shop && d?.settings.clock
      ? { timed: true, ...workday(d.settings, chosen) }
      : {}),
    ...(shop && d?.settings.deliveryOnly ? { delivery: true } : {}),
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
    kept = useKeptCart(shop ? storeSlug() : "", cart, inCart);
  const patch = (p) => edit((old) => ({ ...old, ...p })),
    close = () => {
      if (!busy) {
        modal("");
        error("");
      }
    },
    show = (n, r = {}) => {
      error("");
      edit(r);
      modal(n);
      toggle(false);
    };
  async function load(pub = shop) {
    try {
      error("");
      let res = await fetch(endpoint(pub), {
        cache: "no-store",
      });
      if (res.status === 401) {
        lock(true);
        set(null);
        return;
      }
      if (!res.ok) throw Error((await res.json()).error);
      const data = await res.json();
      if (pub)
        document.title = data.settings.siteDesign?.title || data.settings.name;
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
        const { start, end, timed, fromTime, toTime, delivery, lines } =
          data.hold;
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
                lines: lines.flatMap((l) => {
                  const p = data.products.find((p) => p.id === l.id);
                  return p ? [{ ...l, name: p.name, ...terms(p) }] : [];
                }),
              },
        );
      }
      if (pub && data.settings.minimum && data.settings.lead !== undefined)
        basket((prev) =>
          prev.lines.length
            ? prev
            : {
                ...prev,
                start: date(data.settings.lead),
                end: date(
                  data.settings.lead +
                    data.settings.minimum -
                    // With clock times, a one-day rental ends the same day.
                    (data.settings.clock ? 1 : 0),
                ),
              },
        );
      if (pub && location.hash.startsWith("#code=")) {
        const link = Object.fromEntries(
          new URLSearchParams(location.hash.slice(1)),
        );
        show("Store account", { link });
        history.replaceState(null, "", location.pathname + location.search);
      }
      // A cart from an email. Before a sign-in that hides the store, the link stays for the
      // page after it.
      if (
        pub &&
        location.hash.startsWith("#cart=") &&
        (data.settings.accounts !== "Browse" || data.profile)
      ) {
        const link = cartFrom(location.hash, data);
        if (data.settings.open) {
          if (link) inCart({ ...link.cart, discount: 0, applied: "" });
          show("Your rental", { hint: cartHint(link, words(data.settings)) });
        }
        history.replaceState(null, "", location.pathname + location.search);
      }
      set(data);
      lock(false);
      if (pub) track(data.visits, "visit");
      return data;
    } catch (e) {
      error(
        e.message ||
          "Could not load this page. Check your connection and retry.",
      );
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
    try {
      let res = await fetch(b.op === "logout" ? "/team" : endpoint(shop), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...b,
            workspace: d?.workspace?.space,
            rev: d?.rev,
          }),
        }),
        data = await res.json();
      if (res.status === 401) {
        lock(true);
        set(null);
        modal("");
        return;
      }
      if (!res.ok) {
        // The answer had the distance this page could not get, or a newer one.
        if (data.distance !== undefined) away.learn(data.distance);
        // The store's prices, tax or rules as they are now, and what the coupon takes off.
        if (data.price) {
          await load();
          inCart(data.price);
        }
        return error(data.error);
      }
      if (b.op === "estimate") {
        basket((old) => ({ ...old, discount: data.discount, applied: b.code }));
        return;
      }
      if (b.op === "login") await load(false);
      else if (b.op === "logout") {
        lock(true);
        set(null);
      } else {
        set(data);
        if (data.receipt) {
          track(d.visits, data.asked ? "quote_requested" : "booking_requested");
          confirm(data.receipt);
          // The shorter page would open below its heading.
          window.scrollTo(0, 0);
          basket({
            start: cart.start,
            end: cart.end,
            timed: cart.timed,
            fromTime: cart.fromTime,
            toTime: cart.toTime,
            delivery: cart.delivery,
            lines: [],
          });
        }
      }
      if (!stay) modal("");
      tell(message || "");
      return data;
    } catch {
      error(
        b.op === "request"
          ? "Connection interrupted. We may have your request already: look for our email before you send it again."
          : "Connection interrupted. Refresh to check whether your change was saved.",
      );
    } finally {
      wait(false);
    }
  }
  async function payCard(amount) {
    wait(true);
    try {
      const { key, slug, id } = d.card;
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
        alert(result.message);
        location.reload();
      }
    } catch (e) {
      alert(e.message);
    } finally {
      wait(false);
    }
  }
  function go(n) {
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
    inv("Products");
    page(n);
    location.hash = n;
    toggle(false);
    search("");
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
    if (!pub && location.hash.startsWith("#key=")) {
      lock(true);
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
      page(names.includes(s) ? s : "Overview");
      search("");
      choose("All");
      modal("");
    };
    route();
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
  // The same whatever order its fields come in: what a save answers has them in another one
  // than what is read later.
  const written = (r) =>
    JSON.stringify(r, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort())
        : v,
    );
  // The dialogs people type in or count in, and the list that has what they change.
  const typedIn =
    /^(New|Edit) order$|^(Payment|Refund)$|^(Count back in|Cancel order) #/.test(
      m,
    )
      ? "orders"
      : { "New item": "products", "Edit item": "products", Customer: "people" }[
          m
        ];
  // Somebody else saved something. What was typed in a dialog or in a message stays, unless
  // it is that same order, item or customer they changed.
  async function renew() {
    const list = typedIn || "orders",
      record = (v) => v[list].find((r) => r.id === x.id),
      was = x.id && record(d),
      data = await load();
    if (!data) return;
    const now = x.id && record(data);
    if (x.id && !now) modal("");
    else if (typedIn && written(now) !== written(was)) {
      if (list !== "orders") {
        modal("");
        return error(
          "Somebody else changed this meanwhile. Open it again and make your change.",
        );
      }
      show("Order #" + x.id, {
        ...now,
        news: "Somebody else changed this order. This is how it is now. Make your change again.",
      });
    } else if (typedIn) list === "orders" && patch({ tax: data.settings.tax });
    else if (now)
      edit(
        now.status === was.status
          ? now
          : {
              ...now,
              news: "Somebody else changed this order. This is how it is now.",
            },
      );
  }
  const warn = (refresh) =>
      err && (
        <div role="alert" ref={reveal}>
          {err}{" "}
          {!locked && (
            <button type="button" onClick={refresh}>
              Refresh
            </button>
          )}
        </div>
      ),
    warning = warn(() => {
      if (!shop && typedIn) return renew();
      if (!shop) modal("");
      load();
    });
  const our = words(d?.settings),
    titled = (name) => titlesFor(our)[name] || name,
    inWords = (page) => <Words value={our}>{page}</Words>;
  if (!d)
    return (
      <main className="entry">
        <article>
          {!own && <Logo />}
          {locked ? <SignIn /> : !err && <p role="status">Loading…</p>}
          {warning}
        </article>
      </main>
    );
  // Where Stripe sends a customer back to: received, held (a deposit) or canceled.
  const returned =
    shop && new URLSearchParams(location.search).get("card")
      ? new URLSearchParams(location.search).get("card")
      : "";
  const { settings: s, products, orders, people } = d,
    today = date(),
    who = (o) => people.find((p) => p.id === o.c),
    prod = (id) => products.find((p) => p.id === id),
    activeOrders = orders.filter(active),
    queued = activeOrders.filter((o) => o.status === "Requested"),
    // Quote requests nobody answered yet, the oldest first.
    unanswered = shop
      ? []
      : orders
          .filter((o) => waiting(o))
          .sort((a, b) => a.asked.localeCompare(b.asked)),
    pending = queued.length + unanswered.length;
  // A new order, set up the way this store works.
  const blank = (start, c = "") => ({
    c,
    lines: [],
    start,
    end: s.clock ? start : date(1, start),
    ...(s.clock ? { timed: true, ...workday(s) } : {}),
    delivery: !!s.deliveryOnly,
    tax: s.tax,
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
      discount: 0,
      applied: "",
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
  const kitText = (k) =>
    k.ids
      .map((id) => lineText({ ...prod(id), qty: k.counts?.[id] || 1 }))
      .join(", ");
  // How many of an item an order has, how many it could have, and when the next is free.
  function room(r, p) {
    const max = Math.max(0, left(d, p, r.start, r.end, r.id, r)),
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
      late: (tight && r.start <= today && stillOut(d, p)[0]) || null,
      free: !max && !p.service && freeAt(d, p, r, shop),
    };
  }
  const priced = (r, p) =>
    p.plan
      ? [
          money(lineTotal({ ...p, qty: 1 }, r)),
          (p.unit ? " / " + p.unit : "") + " for these times",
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
  function line(r, p, change) {
    const at = room(r, p),
      { qty, max, tight, late, free } = at;
    return (
      <div className="row between line" key={p.id}>
        <Art p={p} />
        <div className="grow">
          <b>{p.name}</b>
          <small className={qty > max && !asking ? "danger" : ""}>
            {priced(r, p)}
            {p.keep && shop && " · yours to keep"}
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
  // An item on the public store.
  function offer(r, p, change, eager) {
    const at = room(r, p),
      { qty, max, free } = at,
      [cost, per] = priced(r, p),
      // What cannot be booked can still be asked for, but not on a day the store is closed.
      ask =
        s.quotes === "Beside" &&
        !asking &&
        (!max || !!full) &&
        !cartFull(d, r, true);
    return (
      <>
        <Gallery
          key={p.id}
          {...{ p, eager }}
          opened={() => track(d.visits, "item_viewed", p.id)}
        />
        <div className="offer">
          <h3>{p.name}</h3>
          {p.description && <p>{p.description}</p>}
          {p.keep && <span className="stock">Yours to keep</span>}
          {!p.service && (
            <span className={"stock" + (max && !full ? "" : " gone")}>
              {max && !full
                ? s.hideQty
                  ? "Available"
                  : max + " available"
                : "Not available then" +
                  (free ? " · free from " + clockText(free) : "")}
            </span>
          )}
          <div className="row between offerEnd" onClick={stay}>
            <span className="price">
              <b>{cost}</b>
              <small>{per}</small>
            </span>
            {qty ? (
              steps(r, p, change, at)
            ) : (
              <div className="step">
                <button
                  type="button"
                  className={ask ? "ask" : "primary"}
                  aria-label={
                    ask ? "Ask for a quote for " + p.name : "Add " + p.name
                  }
                  disabled={!ask && ((!max && !asking) || !!full)}
                  onClick={() => {
                    change({
                      ...add(r, p, 1),
                      ...(ask ? { quote: true } : {}),
                    });
                    if (s.direct && !m) show("Your rental");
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
            )}
          </div>
        </div>
      </>
    );
  }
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
        {!(shop && s.clock) && (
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
      minus = (v) => "−" + money(v);
    return (
      <div className="sum">
        <small>
          {r.timed
            ? [
                [Math.floor(duration(r) / 60), "hour"],
                [duration(r) % 60, "minute"],
              ]
                .filter(([n]) => n)
                .map(([n, unit]) => n + " " + unit + (n === 1 ? "" : "s"))
                .join(" ")
            : billDays(r) + (billDays(r) === 1 ? " day" : " days")}{" "}
          · {our.count(count, "thing")}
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
        {!!r.deposit && r.status !== "Canceled" && (
          <small>
            Plus a refundable deposit of {money(r.deposit)}
            {/* On an order's own page also what became of it. */}
            {listed && r.held && (
              <span className="screenOnly">: you hold it</span>
            )}
            {listed && !r.held && active(r) && (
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
          onInput={shop ? (e) => inCart({ email: e.target.value }) : undefined}
        />
      </label>
    ),
    phone = (
      <PhoneAndTexts
        autoComplete={shop ? "tel" : "off"}
        required={!!shop && s.requirePhone}
        value={shop ? d.profile?.phone : x.phone}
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
          data-focus
          required
          name="name"
          autoComplete={shop ? "name" : "off"}
          defaultValue={shop ? d.profile?.name : x.name}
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
  const may = (op) => mayDo(d.workspace.kind, op);
  const submit = (label, off, op) =>
    op && !may(op) ? (
      <p>
        {op === "settings"
          ? "Only the owner can change the settings."
          : "You can look at this. Your role cannot change it."}
      </p>
    ) : (
      <button className="primary" disabled={busy || !!x.editingBatch || !!off}>
        {busy ? "Saving…" : label}
      </button>
    );
  const form = (fn, body) => (
    <form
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
      {body}
      {warning}
    </form>
  );
  // A cart that asks for a quote: a store can offer that beside booking, or only that.
  const asking =
      shop &&
      (s.quotes === "Instead" || (s.quotes === "Beside" && !!cart.quote)),
    // Why the store takes no more jobs for this cart, or "".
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
    r.deposit = deposit(s, r, products, d.profile);
    const now = dueNow(s, r),
      all = total(r),
      // The total has no delivery in it yet.
      open = !!trip && (trip.waiting || !!trip.problem);

    return { r, now, all, open };
  };
  if (!shop && d.workspace.kind === "Crew")
    return inWords(
      <Crew {...{ d, send, busy, money, warning, notice, form }} />,
    );
  if (shop) {
    const { r, now, all, open } = bill(),
      // A quote can be for a place the store has no delivery price for.
      unpriced = asking && !!trip?.ask,
      wrong = restriction(s, cart.start, cart.end, cart),
      // What is wrong with the dates, next to both pairs of date fields.
      shut = wrong ? (
        <p role="alert">{wrong}</p>
      ) : (
        <LimitNote
          {...{ d, cart, asking }}
          set={(v) => basket({ ...v, discount: 0, applied: "" })}
        />
      ),
      quoteNote = (
        <p role="status">
          Nothing is booked or charged. {s.name} checks your dates and sends you
          a price to accept.
        </p>
      );
    return inWords(
      <main
        className={
          "shop tenant " +
          (s.siteDesign?.theme || "") +
          " " +
          (s.siteDesign?.layout || "")
        }
        style={{
          "--blue": accent,
          "--blue-dark": "color-mix(in srgb, " + accent + " 82%, black)",
          "--tint": "color-mix(in srgb, " + accent + " 10%, white)",
          fontFamily:
            s.siteDesign?.font === "Editorial" ? "Georgia,serif" : undefined,
        }}
        // That they fill in the form counts, not what they write.
        onInput={(e) =>
          m === "Your rental" &&
          ["name", "email", "phone"].includes(e.target.name) &&
          track(d.visits, "checkout_started")
        }
      >
        <header>
          {s.siteDesign?.logo && (
            <img alt="" src={"/files?id=" + s.siteDesign.logo} />
          )}
          <b className="grow storeName">{s.name}</b>
          {s.accounts && s.accounts !== "Off" && (
            <button onClick={() => show("Store account")}>
              {d.profile ? "My account" : "Sign in"}
            </button>
          )}
          {!receipt && !(s.accounts === "Browse" && !d.profile) && (
            <button
              disabled={!s.open}
              className={picked ? "primary" : ""}
              onClick={() => show("Your rental")}
            >
              <I.ShoppingBag /> Cart ({picked})
            </button>
          )}
        </header>
        {!receipt && (
          <section className="siteHero">
            <div>
              <h1>{s.siteDesign?.heading || ownHeading(s) || heading(our)}</h1>
              {(s.siteDesign?.hero || s.message) && (
                <p>{s.siteDesign?.hero || s.message}</p>
              )}
            </div>
            {pictured.length > 2 && (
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
              // Signing in may have opened the cart from an email.
              close={() => modal((v) => (v === "Store account" ? "" : v))}
              reload={async () => {
                basket((v) => ({ ...v, discount: 0, applied: "", code: "" }));
                confirm(null);
                await load(true);
              }}
              again={(o) => {
                confirm(null);
                basket({
                  start: date(s.lead || 0),
                  end: date((s.lead || 0) + (s.minimum || 1)),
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
        {s.accounts === "Browse" && !d.profile ? (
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
                <p>Contact {s.email}.</p>
              </article>
            ) : receipt && d.asked ? (
              <QuoteReceipt {...{ d, receipt }} done={() => confirm(null)} />
            ) : receipt ? (
              <article className="receipt">
                <I.CircleCheck />
                <h1 ref={land} tabIndex={-1}>
                  Request #{receipt} received.
                </h1>
                <p>
                  {d.card
                    ? d.card.full
                      ? "Pay the booking deposit of " +
                        money(d.card.amount) +
                        " to hold your date. The other " +
                        money(d.card.full - d.card.amount) +
                        ` is due before your ${our.booking}.`
                      : "Pay now to hold your date."
                    : "Contact " +
                      s.email +
                      (d.owes?.now && d.owes.now < d.owes.all
                        ? " to pay the booking deposit of " +
                          money(d.owes.now) +
                          " and confirm."
                        : " to confirm" + (s.deliveryOnly ? "." : " pickup."))}
                </p>
                {d.sign && <SignAgreement sign={d.sign} />}
                {d.card && (
                  <div className="row payRow">
                    {[d.card.amount, d.card.full]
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
                              (d.card.full ? " deposit" : "") +
                              " by card"}
                        </button>
                      ))}
                  </div>
                )}
                {d.card && <Secure store={s.name} />}
                <button onClick={() => confirm(null)}>
                  Browse {our.things}
                </button>
              </article>
            ) : (
              <>
                <section className="when">
                  {returned && (
                    <p role="status" className="payNote">
                      {returned === "received"
                        ? "Thank you. Your payment is in, and a confirmation email is on its way."
                        : returned === "held"
                          ? "Thank you. Your security deposit is held on your card. You were not charged."
                          : "Your payment was not finished. We are still holding your request for now: use the payment link we emailed you to pay."}
                    </p>
                  )}
                  <h2>Choose your date</h2>
                  <div className="whenFields">
                    {dates(cart, (v) =>
                      basket({ ...v, discount: 0, applied: "" }),
                    )}
                  </div>
                  {shut}
                  <ul className="facts">
                    {[
                      s.deliveryOnly
                        ? "We deliver, set up and collect"
                        : s.pickup && "Pickup at " + s.pickup,
                      s.quotes === "Instead"
                        ? "Ask for a quote: we send you a price to accept"
                        : s.upfront === "Nothing"
                          ? "Nothing to pay when you book"
                          : ["Percentage", "Fixed amount"].includes(
                              s.upfront,
                            ) &&
                            (s.upfront === "Percentage"
                              ? s.upfrontAmount / 100 + "%"
                              : money(s.upfrontAmount)) +
                              " deposit holds your date",
                      s.minimum > 1 && "Minimum " + s.minimum + " days",
                      s.lead > 0 &&
                        "Book at least " +
                          s.lead +
                          (s.lead === 1 ? " day" : " days") +
                          " ahead",
                      products.some(
                        (p) =>
                          !p.plan &&
                          !p.service &&
                          !["Fixed", "Free"].includes(p.basis),
                      ) && "Part of a day, week or hour counts as a whole one",
                    ]
                      .filter(Boolean)
                      .map((text) => (
                        <li key={text}>
                          <I.Check size={18} /> {text}
                        </li>
                      ))}
                  </ul>
                </section>
                {s.message &&
                  s.siteDesign?.hero &&
                  s.message !== s.siteDesign.hero && (
                    <p className="shopPart">{s.message}</p>
                  )}
                <div className="catalog">
                  {Array.from(
                    [...products]
                      .sort((a, b) =>
                        s.sort === "Name"
                          ? a.name.localeCompare(b.name)
                          : s.sort === "Newest"
                            ? b.id - a.id
                            : s.sort === "Price ascending"
                              ? a.rate - b.rate
                              : s.sort === "Price descending"
                                ? b.rate - a.rate
                                : 0,
                      )
                      .reduce((groups, p) => {
                        let key = p.family || p.id;
                        if (!groups.has(key)) groups.set(key, []);
                        groups.get(key).push(p);
                        return groups;
                      }, new Map())
                      .values(),
                  ).map((items, i) => (
                    <Family
                      key={items[0].family || items[0].id}
                      items={items}
                      render={(p) => offer(cart, p, basket, i < 3)}
                    />
                  ))}
                </div>
                {!products.length && <Empty>No {our.things} listed yet.</Empty>}
                {m === "Your rental" && (
                  <Modal
                    title={asking ? "Ask for a quote" : titled(m)}
                    close={close}
                  >
                    {s.accounts === "Checkout" && !d.profile ? (
                      <>
                        <p>
                          {asking
                            ? "Sign in to ask for a quote."
                            : "Sign in to complete your booking."}
                        </p>
                        <button onClick={() => show("Store account")}>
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
                            feeSeen: !trip
                              ? undefined
                              : trip.waiting
                                ? null
                                : trip.fee,
                            seen: open
                              ? undefined
                              : { total: all, now, deposit: r.deposit },
                          }),
                        <>
                          {x.hint && <p role="status">{x.hint}</p>}
                          {cart.lines.length > 0 && (
                            <>
                              {s.quotes === "Instead" && quoteNote}
                              {dates(cart, (v) =>
                                basket({ ...v, discount: 0, applied: "" }),
                              )}
                              {shut}
                            </>
                          )}
                          <div>
                            {cart.lines.map((l) =>
                              line(cart, prod(l.id), basket),
                            )}
                          </div>
                          {s.crossSell &&
                            cart.lines.length > 0 &&
                            (() => {
                              const items = cart.lines
                                  .map((l) => prod(l.id))
                                  .filter(Boolean),
                                selected = (id) =>
                                  items.some((p) => p.id === id);
                              const rec = products.filter(
                                (p) =>
                                  !selected(p.id) &&
                                  items.some((v) => v.related?.includes(p.id)),
                              );
                              const kits = (d.kits || []).filter(
                                (k) =>
                                  items.some((p) =>
                                    p.relatedKits?.includes(k.id),
                                  ) &&
                                  k.ids.every(
                                    (id) => !selected(id) && prod(id),
                                  ),
                              );
                              if (!rec.length && !kits.length) return null;
                              return (
                                <article>
                                  <b>Recommended for your {our.booking}</b>
                                  {rec.map((p) => (
                                    <button
                                      type="button"
                                      key={p.id}
                                      className="result"
                                      disabled={
                                        !asking &&
                                        left(
                                          d,
                                          p,
                                          cart.start,
                                          cart.end,
                                          null,
                                          cart,
                                        ) < 1
                                      }
                                      onClick={() => basket(add(cart, p, 1))}
                                    >
                                      Include {p.name} · {money(p.rate)}
                                      {period(p)}
                                    </button>
                                  ))}
                                  {kits.map((k) => (
                                    <button
                                      className="result"
                                      key={k.id}
                                      type="button"
                                      disabled={k.ids.some(
                                        (id) =>
                                          !asking &&
                                          left(
                                            d,
                                            prod(id),
                                            cart.start,
                                            cart.end,
                                            null,
                                            cart,
                                          ) < (k.counts?.[id] || 1),
                                      )}
                                      onClick={() => basket(addKit(cart, k))}
                                    >
                                      Include bundle · {k.name}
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
                                  onClick={() => show("Store account")}
                                >
                                  Sign in or create account
                                </button>
                              )}
                              {customerFields}
                              {s.delivery && (
                                <>
                                  {!s.deliveryOnly && (
                                    <label className="check">
                                      <input
                                        type="checkbox"
                                        checked={!!cart.delivery}
                                        onChange={(e) =>
                                          basket({
                                            ...cart,
                                            delivery: e.target.checked,
                                            discount: 0,
                                            applied: "",
                                          })
                                        }
                                      />
                                      Delivery
                                      {!byPlace(s)
                                        ? " · " + money(s.deliveryFee || 0)
                                        : !s.areas?.length &&
                                          " · priced by distance"}
                                    </label>
                                  )}
                                  {/* Only the delivery is full, so it is said where it is chosen too. */}
                                  {cart.delivery &&
                                    full &&
                                    d.limit.counts === "Deliveries" && (
                                      <p className="fullDays">{full}</p>
                                    )}
                                  {cart.delivery && (
                                    <Destination
                                      profile={d.profile}
                                      zip={cart.zip}
                                      setZip={
                                        byPlace(s)
                                          ? (zip) =>
                                              basket((v) => ({
                                                ...v,
                                                zip,
                                                discount: 0,
                                                applied: "",
                                              }))
                                          : null
                                      }
                                    />
                                  )}
                                  {trip?.waiting && away.failed ? (
                                    <div role="alert">
                                      We could not check the delivery price.
                                      Check your connection.{" "}
                                      <button
                                        type="button"
                                        onClick={away.retry}
                                      >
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
                                              : trip.problem ||
                                                "Delivery" +
                                                  (trip.area
                                                    ? " to " + trip.area
                                                    : "") +
                                                  (trip.far === undefined
                                                    ? ""
                                                    : " · about " +
                                                      farText(
                                                        trip.far,
                                                        s.miles.unit,
                                                      )) +
                                                  " · " +
                                                  (trip.fee
                                                    ? money(trip.fee)
                                                    : "Free")}
                                        </p>
                                        {trip.far !== undefined && (
                                          <small>
                                            Distance estimated from postal
                                            codes.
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
                                    ...(costs(q)
                                      ? { discount: 0, applied: "" }
                                      : {}),
                                  }))
                                }
                              />
                              <label>
                                {our.Booking} notes
                                <textarea name="note" maxLength={1500} />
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
                                <div className="two">
                                  <label>
                                    Coupon code
                                    <input
                                      value={cart.code || ""}
                                      onChange={(e) =>
                                        basket({
                                          ...cart,
                                          code: e.target.value,
                                          applied: "",
                                          discount: 0,
                                        })
                                      }
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    disabled={!cart.code || busy}
                                    onClick={(e) =>
                                      send({
                                        ...cart,
                                        answers: answerRows(cart.answers),
                                        email:
                                          e.target.form.elements.email.value,
                                        op: "estimate",
                                      })
                                    }
                                  >
                                    {cart.applied ? "Applied" : "Apply coupon"}
                                  </button>
                                </div>
                              )}
                              {price(
                                r,
                                open && (
                                  <small>
                                    The delivery charge is not in this total
                                    yet.
                                  </small>
                                ),
                              )}
                              {!asking && duration(r) > 0 && now < all && (
                                <p className="dueNow">
                                  {now > 0 ? (
                                    <>
                                      <b>Booking deposit {money(now)}</b> holds
                                      your date. The other {money(all - now)} is
                                      due before your {our.booking}.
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
                                            op: d.hold
                                              ? "dropHold"
                                              : "cartHold",
                                          }),
                                        });
                                        if (!r.ok)
                                          return error((await r.json()).error);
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
                                      {new Date(
                                        d.hold.until,
                                      ).toLocaleTimeString()}
                                      . Changes are checked at booking.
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
                                  <p>{s.terms}</p>
                                  <label className="check">
                                    <input
                                      type="checkbox"
                                      required
                                      name="accepted"
                                    />
                                    I accept the {our.booking} terms
                                  </label>
                                </>
                              )}
                              {s.quotes === "Beside" && asking && quoteNote}
                              {full && <p role="alert">{full}</p>}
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
                                  asking
                                    ? "Send quote request"
                                    : "Request booking",
                                  !!full ||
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
                                  disabled={
                                    !asking && !!cartFull(d, cart, true)
                                  }
                                  onClick={() =>
                                    basket((v) => ({ ...v, quote: !asking }))
                                  }
                                >
                                  {asking
                                    ? "Book instead"
                                    : "Ask for a quote instead"}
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
              </>
            )}
          </>
        )}
        {picked > 0 && !receipt && s.open && (
          <div className="cartBar">
            <span>
              <b>
                {money(
                  subtotal({
                    ...cart,
                    extras: answerLines(answers, cart.lines),
                  }),
                )}
              </b>
              <small>
                {our.count(picked, "thing")}
                {(cart.delivery || s.tax > 0) &&
                  ", before " +
                    [cart.delivery && "delivery", s.tax > 0 && "tax"]
                      .filter(Boolean)
                      .join(" and ")}
              </small>
            </span>
            <button className="primary" onClick={() => show("Your rental")}>
              {asking ? "Review request" : "Review booking"}
            </button>
          </div>
        )}
        {d.signup?.footer && !receipt && (
          <section className="signupFoot">
            <SignupForm v={d.signup} slug={slug} source="Sign-up form" />
          </section>
        )}
        {d.signup?.popup && (
          <SignupPopup
            v={d.signup}
            slug={slug}
            busy={!!m || !!receipt || !!d.profile?.marketing}
          />
        )}
        <section className="storeInfo">
          {s.siteDesign?.about && (
            <div>
              <h2>About</h2>
              <p>{s.siteDesign.about}</p>
            </div>
          )}
          <div>
            <h2>Contact</h2>
            {s.siteDesign?.contact && <p>{s.siteDesign.contact}</p>}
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
      </main>,
    );
  }
  const queue = activeOrders.filter(
    (o) =>
      o.status !== "Requested" &&
      (o.status === "Out" ? o.end <= today : o.start === today),
  );
  // Money kept, or owed as a rain check, on a canceled booking was still received.
  const recent = orders.filter(
    (o) => o.paid > 0 && o.start >= date(-29) && o.start <= today,
  );
  const collected = recent.reduce((v, o) => v + o.paid, 0);
  const inUse = activeOrders.filter((o) => o.status === "Out");

  // A store that delivers everything has no pickups or returns.
  const handing = s.deliveryOnly
    ? ["Deliveries", "Collections"]
    : ["Pickups", "Returns"];
  function stats() {
    let metrics = [
      ["Revenue", money(collected), I.Wallet, "Last 30 days"],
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
                return orders
                  .filter((o) => !i || counted(o))
                  .reduce(
                    (n, o) =>
                      n +
                      (!i
                        ? o.start === a
                          ? o.paid
                          : 0
                        : Number(
                            i === 1
                              ? o.start <= a && spanEnd(o) > a
                              : i === 2
                                ? o.start === a
                                : o.end === a,
                          )),
                    0,
                  );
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
        .filter((p) => match(q, p.name, p.category, p.barcode, p.sku))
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
                    status: "Downtime",
                    id: "d" + b.id,
                  })),
                ]
                  .filter((o) => o.lines.some((l) => l.id === p.id && !l.gone))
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
                        onClick={() => show("New order", add(blank(a), p, 1))}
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
    download(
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
      match(q, p.name, p.category, p.barcode, p.sku),
    ),
    clients = people.filter((p) => match(q, p.name, p.email, p.phone, p.tags));
  const list = orders.filter(
    (o) =>
      (filter === "All" ||
        (quoteFilters[filter]?.(o) ?? o.status === filter)) &&
      match(
        q,
        who(o).name,
        o.tags,
        o.code,
        o.id,
        ...o.lines.map((l) => l.name),
      ),
  );
  const settingsForm = form(
    (f) =>
      send(
        {
          ...f,
          amount: Math.round(f.amount * 100),
          deliveryFee: Math.round(f.deliveryFee * 100),
          upfrontAmount: Math.round((f.upfrontAmount || 0) * 100),
          upfrontMinimum: Math.round((f.upfrontMinimum || 0) * 100),
          op: "settings",
          tax: Math.round(+f.tax * 100),
          taxRate: +f.tax,
          open: !!f.open,
        },
        "Settings saved",
      ),
    <>
      <h2>{our.Booking} business</h2>
      <button type="button" onClick={() => show("Workspace")}>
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
        >
          <option value="yes">Charge it</option>
          <option value="no">Do not charge it</option>
        </select>
      </label>
      <small>
        Some states tax delivery and some do not. Ask your state's tax office if
        you are not sure. This applies to new bookings, and to open ones the
        next time you save them.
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
      <WordSettings {...{ d, send, busy }} />
      <RuleLibrary key={"rules" + d.rev} d={d} money={money} />
      <Templates key={d.rev} d={d} money={money} />
      <AccountSettings d={d} />
      <Options {...{ s, d, products }} />
      {submit("Save settings", false, "settings")}
      <button type="button" onClick={() => send({ op: "logout" })}>
        Sign out
      </button>
    </>,
  );
  function content() {
    if (["Coupons", "Documents", "Automations"].includes(tab))
      return (
        <Modules
          key={tab}
          {...{ tab, d, money, send, show, detail, table, who }}
        />
      );
    if (tab === "Inventory" && inventory !== "Products")
      return (
        <Modules
          key={inventory}
          tab={inventory}
          {...{ d, money, send, show, detail, table, who }}
        />
      );
    if (tab === "Overview")
      return (
        <>
          {stats()}
          <Todo
            rows={[
              ...trouble.map((n) => ({
                rank: 1,
                text:
                  n +
                  (n === "Texts" ? " need" : " needs") +
                  " attention. Open Connections.",
                open: () => go("Connections"),
              })),
              ...(d.workspace.priceless
                ? [
                    {
                      rank: 1,
                      text:
                        `${our.People} get no delivery price. ` +
                        d.workspace.priceless,
                      open: () => go("Settings"),
                    },
                  ]
                : []),
              // They think they have a booking.
              ...orders
                .filter(
                  (o) =>
                    o.start >= today &&
                    quoteText(o) === "Quote accepted, not reserved",
                )
                .map((o) => ({
                  rank: 2,
                  text:
                    "Quote #" +
                    o.id +
                    " accepted, not reserved · " +
                    who(o).name +
                    " · " +
                    fmt(o.start).replace(" ", "\u00a0"),
                  open: () => detail(o),
                })),
              ...unanswered.map((o) => ({
                rank: 2,
                text:
                  "Quote request #" +
                  o.id +
                  " · " +
                  who(o).name +
                  " · " +
                  fmt(o.start).replace(" ", "\u00a0"),
                open: () => detail(o),
              })),
              ...(d.expiring || []).map(({ order, expires }) => ({
                rank: 3,
                text: `Certificate for #${order} runs out ${fmt(expires)}, before the ${our.booking} ends. Add a new one.`,
                open: () => detail(d.orders.find((o) => o.id === order)),
              })),
            ]}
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
                <small>Last 30 days · by start date</small>
              </div>
              <div className="bars">
                {Array.from({ length: 10 }, (_, i) => {
                  const day = date(-29 + i * 3);
                  return {
                    day,
                    value: recent
                      .filter((o) => o.start >= day && o.start <= date(2, day))
                      .reduce((n, o) => n + o.paid, 0),
                  };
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
              {!collected && <p>No revenue in this period</p>}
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
            <Run {...{ d, money, send, busy, show, detail, who, warning }} />
          )}
        </>
      );
    if (tab === "Settings")
      return (
        <article className="pad">
          {settingsForm}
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
        <Emails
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
        <Connections key={d.workspace.space} {...{ d, money, tell, go }} />
      );
    if (tab === "Visitors") return <Visitors key={d.workspace.space} d={d} />;
    if (tab === "Reports")
      return (
        <>
          {stats()}
          <Reports {...{ d, table, money, exportCSV }} />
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
              onClick={() => download(our.people, ...customerSheet(d, clients))}
            >
              Export {our.people}
            </button>
          )}
          {tab === "Inventory" && (
            <button
              onClick={() =>
                download(
                  "inventory",
                  ["Name", "Category", "Stock", "Rate", "Barcode"],
                  gear.map((p) => [
                    p.name,
                    p.category,
                    p.stock,
                    p.rate / 100,
                    p.barcode,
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
          <OrderTools {...{ list, orderTable, d, money }} />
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
                <td>{p.visible ? "Listed" : "Hidden"}</td>
              </tr>
            )),
          )
        ) : (
          <CustomerList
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
        <CsvImport
          inventory={tab === "Inventory"}
          {...{ send, busy, warning, error }}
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
      return (
        <>
          <h3>{who(x).name}</h3>
          <p>{who(x).address}</p>
          <PrintedFields order={x} kind="Packing slip" />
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
          <button onClick={() => window.print()}>Print / PDF</button>
        </>
      );
    }
    if (x.op)
      return (
        <ModuleForm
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
      let hit = (...a) => match(x.q, ...a);
      let results = [
        ...orders
          .filter((o) => hit(o.id, who(o).name))
          .slice(0, 4)
          .map((o) => ["#" + o.id + " · " + who(o).name, () => detail(o)]),
        ...products
          .filter((p) => hit(p.name))
          .map((p) => [p.name, () => item(p)]),
        ...people
          .filter((p) => hit(p.name, p.email))
          .map((p) => [p.name, () => person(p)]),
      ];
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
            results.map(([label, on], i) => (
              <button key={i} className="result" onClick={on}>
                {label}
              </button>
            ))
          ) : (
            <Empty action={() => patch({ q: "" })}>No results</Empty>
          )}
        </>
      );
    }
    if (m === "Booking requests")
      return (
        <>
          {queued.length
            ? queued.map((o) => (
                <button className="result" key={o.id} onClick={() => detail(o)}>
                  #{o.id} · {who(o).name} · {fmt(o.start)}
                </button>
              ))
            : !unanswered.length && <Empty>No pending requests.</Empty>}
          {unanswered.length > 0 && (
            <>
              <h3>Quote requests</h3>
              {unanswered.map((o) => (
                <button className="result" key={o.id} onClick={() => detail(o)}>
                  #{o.id} · {who(o).name} · {fmt(o.start)}
                </button>
              ))}
            </>
          )}
        </>
      );
    if (m.startsWith("Photos #"))
      return (
        <OrderFiles
          order={x.id}
          d={d}
          first={x.leg === "back" ? "damage" : "setup"}
        />
      );
    if (m.startsWith("Count back in"))
      return <CountBack {...{ d, send, submit, form, money }} o={x} />;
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
          {worth && <CustomerValue v={worth} money={money} />}
          {customerFields}
          <CustomerTerms person={x} />
          <label>
            {our.Person} discount (%)
            <input
              name="discount"
              type="number"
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
                      const a = document.createElement("a");
                      a.download = our.person + "-" + x.id + ".json";
                      a.href = URL.createObjectURL(
                        new Blob([
                          JSON.stringify(
                            {
                              customer: d.people.find((v) => v.id === x.id),
                              // Other records with the same email.
                              records: d.people.filter(
                                (v) => v.id !== x.id && ids.includes(v.id),
                              ),
                              orders: d.orders.filter((o) => ids.includes(o.c)),
                              accounts: d.clients.filter((v) =>
                                ids.includes(v.cid),
                              ),
                              files,
                            },
                            null,
                            2,
                          ),
                        ]),
                      );
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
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
                            (ids.length > 1 ? " and " + others(worth) : "") +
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
              <OrderHistory
                {...{ orders, ids, labels, money }}
                id={x.id}
                open={detail}
              />
              <EmailHistory customer={x.id} />
              <TextHistory customer={x.id} />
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
          <label>
            Category
            <input name="category" defaultValue={x.category} />
          </label>
          <ItemPhotos
            key={"p" + (x.id || 0)}
            {...{ x, patch }}
            workspace={d.workspace.space}
            may={["Owner", "Manager"].includes(d.workspace.kind)}
          />
          <div className="two">
            <ItemType {...{ x, patch }} />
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
          {x.keep && <KeptStock {...{ x, patch }} />}
          <div className="two">
            <label>
              {(x.template ? "Base" : x.basis || "Daily") + " rate ($)"}
              <input
                type="number"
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
                  min="0"
                  required
                  name="stock"
                  defaultValue={x.stock}
                />
              </label>
            )}
          </div>
          {x.id && !x.service && <Stock {...{ x, patch, money }} />}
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
            <ItemTimes key={"t" + x.id} {...{ x, patch, s }} />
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
          <div className="two">
            <label>
              Barcode
              <input name="barcode" defaultValue={x.barcode} />
            </label>
            <label>
              Deposit per unit ($)
              <input
                type="number"
                name="deposit"
                min="0"
                step=".01"
                defaultValue={(x.deposit || 0) / 100}
              />
            </label>
          </div>
          {!x.service && !x.keep && (
            <label>
              Charge if one is lost or broken ($)
              <input
                type="number"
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
                      <small>
                        {at
                          ? new Date(at).toLocaleString()
                          : "Time unavailable"}
                      </small>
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
          <label>
            {our.Person}
            <select
              required
              data-focus
              value={x.c}
              onChange={(e) => patch({ c: +e.target.value })}
            >
              <option value="">Select {our.person}</option>
              <option value="-1">+ New {our.person}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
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
          <Fields
            rows={x.fields || []}
            update={(fields) => patch({ fields })}
          />
          {dates(x, edit)}
          <JobsNote {...{ d, x, patch }} o={saved} />
          <OrderDelivery {...{ x, edit, d }} person={x.c > 0 ? who(x) : null} />
          {(Object.values(s.times || {}).some(Boolean) ||
            products.some((p) => p.times) ||
            x.rush ||
            // Pieces that may be back without anybody having counted them.
            (x.start <= today && orders.some((o) => isLate(o)))) && (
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
            <div className="bundleRow">
              <input
                type="number"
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
          <div className="two">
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
          <div className="picker">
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
                match(x.find || "", p.name, p.category, p.barcode, p.sku),
              )
              .map((p) => line(x, p, edit))}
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
              {x.fixedMode ? "Discount ($)" : "Discount (%)"}
              <input
                key={String(x.fixedMode)}
                type="number"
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
          <StaffAnswers {...{ s, x, patch, money, products }} />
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
                Amount ($)
                <input
                  type="number"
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
            const preview = {
              ...x,
              discount: 0,
              extras: [
                ...answerLines(staffAnswers(s, x), x.lines),
                ...(x.extras || []),
              ],
            };
            try {
              priceOrder(d, preview);
              return price(preview);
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
    // What came by card goes back to the card (Stripe payments).
    const mostBack = x.paid - (x.cardPaid || 0);
    if (m === "Payment" || m === "Refund")
      return form(
        (f) =>
          send(
            {
              op: "payment",
              id: x.id,
              amount: Math.round(f.amount * 100),
              method: f.method,
              refund: m === "Refund",
            },
            m + " recorded",
          ),
        <>
          <label>
            Amount ($)
            <input
              data-focus
              type="number"
              required
              min=".01"
              step=".01"
              name="amount"
              defaultValue={
                (m === "Payment" ? total(x) - x.paid : mostBack) / 100
              }
            />
          </label>
          <label>
            Method
            <select name="method">
              <option>Cash</option>
              <option>Bank transfer</option>
              <option>External card terminal</option>
            </select>
          </label>
          <p>Record an offline transaction. No funds will move.</p>
          {submit("Record " + m.toLowerCase())}
        </>,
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
          {rain > 0 && (
            <label className="check">
              <input
                type="radio"
                name="keep"
                value="Rain check"
                defaultChecked
                data-focus
              />
              Give a rain check for {money(rain)}, good until{" "}
              {until.toLocaleDateString("en-US")}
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
        ? "A card payment link is open. This order cannot change until it is paid or ends" +
          (owner
            ? ", or you end it under Stripe payments."
            : ". The owner can end it.")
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
        <div className="printOnly">
          <h1>{s.name}</h1>
          <p>{s.email}</p>
          <h2>Invoice #{x.id}</h2>
          <p>
            {who(x).name} · {who(x).email}
          </p>
        </div>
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
            Still out. Nobody else can book it until you count it back in.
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
        {x.status === "Draft" && <Agreement d={d} o={x} />}
        <div>
          {x.lines.map((l) => (
            <div className="line row" key={l.id}>
              <Art p={prod(l.id)} />
              <span className="grow">
                {lineText(l)}
                {l.keep && <small>Stays with the {our.person}</small>}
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
          <PrintedFields order={x} />
        </div>
        <div className="printOnly">
          <PrintedFields order={x} kind="Invoice" />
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
        <OrderCrews {...{ d, busy, send }} id={x.id} />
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
                  <dd>{money(x.upfront)}</dd>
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
        {x.payments?.map((p, i) => (
          <small key={i}>
            {[
              p.date,
              p.method,
              money(p.amount),
              p.note,
              p.pending && "Stripe has not finished it yet",
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        ))}
        {openBalance(x) > 0 && !asks(x) && (
          <small className="screenOnly">
            You refunded {money(givenBack(x))}, so that much is open again.
            Relay does not remind the {our.person} of it.
            {["Requested", "Reserved"].includes(x.status) &&
              " If they do not owe it, lower the price with Edit order."}
          </small>
        )}
        {(x.status === "Canceled"
          ? x.payments?.some((p) => p.remaining > 0)
          : x.status !== "Draft") && <Cards d={d} o={x} total={total} />}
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
            {x.status === "Reserved" && act("Out", "Check out")}
            {x.status === "Out" && (
              <button
                className="primary"
                onClick={() => show("Count back in #" + x.id, x)}
              >
                Return {our.things}
              </button>
            )}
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
            {x.paid > byCard && (
              <button onClick={() => show("Refund", x)}>Refund</button>
            )}
            {byCard > 0 && owner && atStripe("Refund to the card")}
            {["Requested", "Draft", "Reserved"].includes(x.status) && (
              <>
                <button
                  disabled={!!stuck}
                  onClick={() =>
                    show("Edit order", {
                      ...x,
                      news: undefined,
                      // The charges of the answers come from the answers.
                      extras: x.extras
                        ?.filter((l) => !l.answer)
                        .map((l) => ({
                          ...l,
                          key: crypto.randomUUID(),
                        })),
                      tax: s.tax,
                    })
                  }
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
              may("deposit") && (
                <button
                  disabled={busy}
                  onClick={() =>
                    send(
                      { op: "deposit", id: x.id },
                      x.held ? "Deposit released" : "Deposit recorded",
                    )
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
          <Agreement d={d} o={x} />
        )}
        <PhotosAndFiles order={x.id} d={d} reload={load} />
        <OrderMessages order={x.id} />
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
          <Workspace d={d} go={go} />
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
        <Modal key={m + "-" + x.id} title={titled(m)} close={close}>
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
  const add = (section) =>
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
                    required
                    min="1"
                    max="9999"
                    value={r.qty || ""}
                    onChange={(e) => change({ qty: +e.target.value })}
                  />
                </label>
                <label>
                  Unit amount ($)
                  <input
                    key={i + "-" + rows.length + "-" + (r.key || "")}
                    type="number"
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
