"use client";
import { useState as state, useEffect, useRef } from "react";
import {
  asksTimes,
  currencyAmount,
  currencySign,
  duration,
  mayDo,
  nowIn,
  onlyDelivered,
  standIn,
  terms,
  total,
} from "./lib";
import { deliveryQuote } from "./areas";
import { useDistance } from "./useDistance";
import Modal, { mayClose, saved as savedIn } from "./Modal";
import { madeBy, meanwhile, post, typedOrder } from "./same";
import { dropOrder, keepOrder, keptOrder } from "./draft";
import {
  askEarly,
  cardRead,
  endpoint,
  here,
  keepStep,
  onStep,
  renameStep,
  reveal,
  storeSlug,
  takeEarly,
} from "./here";
import { track } from "./track";
import { dress } from "./look";
import { answerRows, questionsOf } from "./questions";
import { costs } from "./Questions.jsx";
import {
  asDelivered,
  cartFrom,
  cartHint,
  firstDates,
  ownDelivery,
  renewed,
  workday,
} from "./cart";
import { noCoupon, useCoupon } from "./Coupon";
import { fromTab, newName, toTab } from "./tab";
import { useKeptCart } from "./KeepCart";
import { words, worded } from "./words";
import { Waiting } from "./Home";
import { usePhone, useScreens } from "./screens";
import { screenIn } from "./shop";
import { Currency, Words } from "./useWords";
import Standing, { Closed } from "./Standing";
import { mayLeave } from "./Unsaved";
import { pageIn } from "./pages";
import { statusText, tooLate } from "./Status";
import { Logo } from "./parts";
import Storefront from "./Storefront";

// The staff's screens (staff.js) come together with their data, so that all of them are there
// before the first one shows. The page says in its own words when they did not.
let staff;
const bring = async () => {
  staff ??= await import("./staff").catch(() => {
    throw Error();
  });
};
// Pages and dialogs have fixed names: they stand in links (#Customers) and the code asks for
// them. Where a store reads one in its own words, this is what it reads.
const titlesFor = worded((our) => ({
  Customers: our.People,
  Customer: our.Person,
  // The card has a button of its own for money that goes back to it.
  Refund: "Record a refund",
  "Your rental": `Your ${our.booking}`,
}));
// `shop` is the slug of the store this page is, where the address does not say it (here.js).
export default function App({ shop: own }) {
  const [inventory, inv] = state("Products");
  const [d, set] = state(null),
    [shop, store] = state(false),
    [wanted, page] = state("Overview"),
    [m, modal] = state(""),
    [x, edit] = state({}),
    [q, search] = state(""),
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
    // The business that this person changed to in another tab, {name, email}. This page stays
    // what it is until they say which one to go on with.
    [other, move] = state(null),
    // What `form` needs to show a dialog again with what was typed in it (see `rebase`).
    [redo, again] = state({}),
    // The page of an order, on top of the page it was opened from: {id, place, news, fresh}
    // (Order.jsx), or null. Its address is #Orders/12.
    [at, turn] = state(null),
    [writing, write] = state(false),
    // Without dates until the store says which are the first it takes.
    [chosen, basket] = state({ lines: [], start: "", end: "" }),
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
    sought = useRef({}), // what somebody looked for in the list, and whether they see all
    // A store is a few screens (screens.js), and on a phone an app.
    narrow = usePhone(),
    app = shop && narrow,
    screens = useScreens(!!shop, !!d, shop ? storeSlug() : "");
  const edits = useRef(null),
    // What the page shows, also for the timer that asks for it again.
    shown = useRef(null);
  shown.current = d;
  const money = (v) => currencyAmount(v, d?.settings?.currency || "USD"),
    sign = currencySign(d?.settings?.currency || "USD");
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
      });
    };
  // A reload, or Back from the card page, finds all of it again.
  useEffect(() => {
    if (shop && d) remember();
  }, [shop, d, chosen, receipt, m]);
  // The request a tab shows may be paid, accepted or canceled from an email meanwhile. So it
  // asks when it opens and when somebody comes back to it, and says how it stands now.
  const mine = shop && receipt?.mine,
    paying = shop && /[?&]card=received/.test(location.search);
  // The card page they left before anybody knew whether their try to pay worked.
  const tried = useRef();
  if (receipt?.trying) tried.current = receipt.trying.id;
  const askHow = async () => {
    const r = await fetch("/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "waiting",
          key: mine.key,
          slug: mine.slug,
          id: mine.id,
          tried: tried.current,
        }),
      }).catch(() => null),
      v = r?.ok && (await r.json().catch(() => null));
    if (v?.sent)
      confirm(
        (old) =>
          old && {
            ...old,
            ...{ sent: v.sent, waiting: v.waiting },
            ...{ trying: v.trying, nothing: v.nothing },
          },
      );
    else if (v?.waiting === false) {
      confirm(null);
      gone(mine.id);
    }
    return v;
  };
  useEffect(() => {
    if (!mine?.key) return;
    let timer,
      tries = 0,
      was;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const v = await askHow();
      // The store may hear of a payment a moment after the card page sent the customer back.
      clearTimeout(timer);
      if (v?.trying) timer = setTimeout(look, 5000);
      else if (paying && v?.sent && !v.sent.paid && tries++ < 20)
        timer = setTimeout(look, 3000);
      // What is free for others changed with it.
      if (v?.waiting === false && was !== v.sent?.status) {
        was = v.sent?.status;
        load(true);
      }
    };
    look();
    const back = ["focus", "pageshow", "visibilitychange"];
    for (const k of back) window.addEventListener(k, look);
    return () => {
      clearTimeout(timer);
      for (const k of back) window.removeEventListener(k, look);
    };
  }, [mine?.key]);
  // An order has a page of its own, with an address: a reload stays there, Back leads to where
  // somebody came from, and a link to it can be sent.
  const openOrder = (id, more) => {
    if (!mayClose() || !mayLeave(edits.current)) return;
    if (leaf.current.id == null) {
      leaf.current.y = window.scrollY;
      // The button that led there. It can stand in more than one card.
      leaf.current.from = [...document.querySelectorAll(leading(id))].indexOf(
        document.activeElement,
      );
    }
    leaf.current.id = id;
    turn({ id, fresh: true, ...more });
    error("");
    modal("");
    toggle(false);
    if (location.hash !== "#Orders/" + id) location.hash = "Orders/" + id;
    if (!more?.news) window.scrollTo(0, 0);
  };
  const patch = (p) => edit((old) => ({ ...old, ...p })),
    close = () => {
      if (!busy) {
        modal("");
        error("");
      }
    },
    show = (n, r = {}, typed = {}) => {
      const [, id] = n.match(/^Order #(\d+)$/) || [];
      if (id && !shop && d.workspace.kind !== "Crew")
        return openOrder(Number(id), r.at && { place: r.at });
      if (!mayClose()) return;
      lost.current = null;
      error("");
      again(typed);
      // The cart is a screen of the store, not a dialog on it.
      if (n === "Your rental") {
        edit(r);
        modal("");
        return screens.go({ view: "cart" }, { way: app ? "in" : "" });
      }
      begun.current = n.endsWith(" order") && typedOrder(r);
      edit(r);
      modal(n);
      toggle(false);
    };
  // The page of an item of the store, and of the variation of it that was pressed.
  const openItem = (p) =>
    screens.go(
      { view: "item", item: p.id },
      {
        way: "in",
        with: () => p.family && pick((old) => ({ ...old, [p.family]: p.id })),
      },
    );
  // The page below, for whoever comes back to it: its name, which order is open on top of it
  // and how far down somebody was.
  const leaf = useRef({ tab: "Overview", id: null, y: 0 }),
    leading = (id) => `main [data-order="${id}"]`;
  const opened = useRef(false), // whether this page showed a store since it was loaded
    lost = useRef(null), // the save that got no answer, and the store it was sent to
    refusal = useRef(""), // why the last change was not saved
    looking = useRef(""), // what to look for on the page that opens next
    begun = useRef(""), // the form of an order before anything was typed in it
    // The form of the dialog, and what its fields held at first.
    typing = useRef({});
  const unread = (e) =>
      error(
        e.message ||
          "Could not load this page. Check your connection and retry.",
      ),
    // The browser's own words for this are not for people.
    offline = () => {
      throw Error();
    };
  // The store has the request, and the page shows how it stands from here on.
  function sentIn(data) {
    const { receipt: id, asked, older, mailed, mine, card, owes, sign } = data;
    confirm({
      ...{ id, asked, older, mailed, mine, card, owes, sign },
      sent: data.sent,
      delivery: cart.delivery,
    });
    typed.current = {};
    cardRead();
    // Instead of the last step: Back does not lead to a form that was sent.
    screens.go({ view: "received" }, { way: "", instead: true });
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
  // The answer to a request got lost, and then the page was opened anew: whether the store has
  // it. Their own booking may be why an item in the cart is gone.
  useEffect(() => {
    if (!shop || !d || !typed.current.lost) return;
    fetch(endpoint(true), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...{ op: "request", asks: true, once: typed.current.once },
      }),
    })
      .then(async (r) => {
        if (r.ok) sentIn(await r.json());
        else if (r.status === 404) remember({ lost: false });
      })
      .catch(() => {});
  }, [shop, !d]);
  // `left` is somebody who pressed "Sign out", and not a sign-in that ended by itself.
  async function load(pub = shop, left) {
    try {
      const said = refusal.current;
      error((text) => (text && text === said ? text : ""));
      const [res] = await Promise.all([
        takeEarly(endpoint(pub)).catch(offline),
        pub || bring(),
      ]);
      if (res.status === 401) {
        // A store shows the staff's sign-in as well.
        await bring();
        // Read before anything changes on the page, so that all of it changes at once.
        const why = await res.json().catch(() => true);
        end(opened.current);
        // What is open may have something typed in it.
        if (opened.current && document.querySelector("dialog, .pad form"))
          return;
        lock(why);
        set(null);
        return;
      }
      const data = await res.json().catch(offline);
      // Whoever has the store open already reads at the button why it goes no further.
      if (data.closed) return d ? error(data.error) : shut(data.closed);
      // An order that is open, and what somebody types, never lands in another business.
      const from = !pub && shown.current?.workspace,
        to = data.workspace || data.halted;
      if (from && to && to.space !== from.space) {
        move({ name: data.settings?.name || to.name, email: to.email });
        return;
      }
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
          lines: renewed(prev.lines, data.products),
        }));
      // Their sign-in ended meanwhile. What the checkout showed of them counts as typed, so
      // that they can go on without one.
      if (pub && d?.profile && !data.profile && !left) {
        const { name, email, phone, address } = d.profile,
          was = typed.current;
        typed.current = {
          ...{ ...was, name },
          phone: was.phone ?? phone,
          address: was.address ?? address,
        };
        inCart({ email });
        patch({ ended: true });
      }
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
        renameStep(location.pathname + location.search);
      }
      // A cart from an email. Before a sign-in that hides the store, the link stays for the
      // page after it.
      if (
        pub &&
        location.hash.startsWith("#cart=") &&
        (data.settings.accounts !== "Browse" || data.profile)
      ) {
        const link = cartFrom(location.hash, data, now);
        // Before the cart has a step of its own, or Back would find the link again. Next.js
        // would write this address once more over that step, a moment later (here.js).
        renameStep(location.pathname + location.search);
        if (data.settings.open) {
          if (link) inCart({ chose: undefined, ...link.cart });
          show("Your rental", { hint: cartHint(link, words(data.settings)) });
        }
      }
      // A link to one item. One that is gone or hidden just opens the store. Before a sign-in
      // the link stays too.
      const linked = pub && screenIn(location.search).item;
      if (linked && (data.settings.accounts !== "Browse" || data.profile)) {
        const p = data.products.find((p) => p.id === linked);
        // It can lead to one variation. Another one that was chosen since stays.
        if (p?.family) pick((old) => ({ [p.family]: p.id, ...old }));
        if (!p) screens.go({ view: "home" }, { way: "", instead: true });
      }
      if (!pub) standIn(data.workspace?.zone);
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
    error((refusal.current = ""));
    // What the save before this one said.
    tell("");
    if (shop && b.op === "request") {
      track(d.visits, "checkout_started");
      // The same name each time it is sent, so that the store makes one booking of it.
      remember({ once: typed.current.once || newName() });
      b = { ...b, once: typed.current.once };
    }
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
      if (data.elsewhere) return void (await load());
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
        if (data.coupon)
          inCart({ ...noCoupon, tried: b.code, refused: data.error });
        // The checkout says it at the field that it is about (Cart.jsx).
        if (b.op === "request") return { refused: data };
        // They can still save it, now that they know which bookings it gets in the way of.
        if (data.clash)
          return error({
            text: data.error,
            list: data.clash,
            anyway: () => send({ ...b, anyway: true }, message, stay),
          });
        // It stays in sight until the next change or page, also when the page looks for news.
        refusal.current = now
          ? "This is not saved yet: somebody else changed the same meanwhile. Check it and save again."
          : data.error;
        return error(refusal.current);
      }
      if (b.op === "login") await load(false);
      else if (b.op === "logout") {
        lock(data);
        halt(null);
        set(null);
      } else {
        if (["settings", "words"].includes(b.op)) edits.current?.done();
        set(data);
        if (data.receipt) {
          track(d.visits, data.asked ? "quote_requested" : "booking_requested");
          sentIn(data);
        }
      }
      lost.current = null;
      turn((v) => (v?.news ? { ...v, news: "" } : v));
      if (data.clash || !stay) savedIn();
      if (data.clash) show("Look at these orders", { clash: data.clash });
      else if (!stay) modal("");
      tell(message || "");
      return data;
    } catch {
      lost.current = { b, was: d };
      if (m.endsWith(" order")) keep();
      if (b.op === "request") remember({ lost: true });
      error(
        b.op === "request"
          ? "Connection interrupted. We may have your request already. Send it again: it counts only once."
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
      }).catch(() => {
        throw Error("No connection. Check your internet and try again.");
      });
      const result = await r.json().catch(() => ({}));
      if (!r.ok)
        throw Error(result.error || "Could not reach the store. Try again.");
      // A card page refuses to load inside a frame, and an owner's own website may show the
      // store in one, so the whole tab goes there.
      if (result.url) {
        tried.current = null;
        confirm((old) => old && { ...old, nothing: false });
        window.top.location.href = result.url;
      } else {
        // It is paid already.
        alert(result.message);
        if (!(await askHow())?.sent) confirm(null);
        await load();
      }
    } catch (e) {
      alert(e.message);
      // The store may take no cards any more, or the request may be over: then so does the page.
      load(true);
      askHow();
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
    turn(null);
    leaf.current = { tab: n, id: null, y: 0 };
    location.hash = n;
    toggle(false);
    search(q);
    // Unless this is the page already, `route` starts it once more.
    if (n !== tab || at) looking.current = q;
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
        paid = /[?&]card=(received|held)/.test(location.search),
        of = new URLSearchParams(location.search).get("booking");
      // A link to pay for another booking was opened in this tab.
      if (of && was.receipt && String(was.receipt.id) !== of)
        delete was.receipt;
      if (was.cart) basket(was.cart);
      typed.current = was.typed || {};
      if (paid) told(!!was.receipt?.card?.mails);
      // One that ran out is over, unless it was just paid. Not every one runs out.
      const until = was.receipt?.owes?.until;
      if (paid || !until || until >= Date.now()) confirm(was.receipt || null);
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
      const s = pageIn(location.hash),
        on = Number(location.hash.match(/^#Orders\/(\d+)$/)?.[1]) || null,
        was = leaf.current;
      if (!pub && on) {
        // The press that opened it did the rest already.
        if (on === was.id) return;
        if (e && was.id == null) was.y = window.scrollY;
        // A link to it, or a reload: the list of orders is the page below.
        if (!e) {
          page("Orders");
          was.tab = "Orders";
        }
        was.id = on;
        turn({ id: on, fresh: !!e });
        modal("");
        if (e) {
          error("");
          window.scrollTo(0, 0);
        }
        return;
      }
      // Back from an order: the page below is as it was left, with its search and its filters.
      const from = was.id,
        back = from != null && s === was.tab;
      if (from != null) turn(null);
      was.id = null;
      if (back) {
        modal("");
        error("");
        requestAnimationFrame(() => {
          window.scrollTo(0, was.y);
          const ways = document.querySelectorAll(leading(from));
          (ways[was.from] || ways[0])?.focus({ preventScroll: true });
        });
        return;
      }
      // Back in the browser, with something typed in the settings.
      if (e && s !== "Settings" && !mayLeave(edits.current)) {
        location.hash = "Settings";
        return;
      }
      page(s);
      leaf.current = { tab: s, id: null, y: 0 };
      search(looking.current);
      looking.current = "";
      modal("");
      if (e) error("");
    };
    route();
    // The dialog that was open opens again, on the step it has in the browser's history.
    if (pub && onStep) {
      const { open } = fromTab(storeSlug());
      if (open) {
        keepStep();
        modal(open);
      } else history.back();
    }
    const key = (e) => {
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
    openOrder(record.id, {
      news: `Somebody else changed order #${record.id} meanwhile, and it is now: ${statusText(record)}. What you were changing was not saved. This is how the order is now.`,
    });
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
    const as = (id) => [d, now].map((v) => v.orders.find((o) => o.id === id));
    if (!m && at) {
      const [was, record] = as(at.id);
      if (record && record.status !== was?.status)
        turn({
          ...at,
          news: "Somebody else changed this order. This is how it is now.",
        });
      return;
    }
    if (!x.id) return;
    const record = now[x.op === "document" ? "documents" : "orders"].find(
      (r) => r.id === x.id,
    );
    if (!record) return modal("");
    edit({
      ...record,
      ...(x.op ? { op: x.op } : {}),
      ...(x.leg ? { leg: x.leg } : {}),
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
      // Whoever presses this has read what was refused.
      refusal.current = "";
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
      read = async () => {
        const data = await (
          await fetch(endpoint(), { cache: "no-store" })
        ).json();
        return data.workspace || data.halted;
      },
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
    if (!same(w)) return location.replace("/");
    end(false);
    move(null);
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
        {other && !ended && (
          <staff.Elsewhere d={d} other={other} stay={signedIn} />
        )}
      </Words>
    );
  if (locked && !closed && !halted)
    return (
      <staff.Entry
        signups={locked.signups}
        ended={ended}
        alone={!!own || new URLSearchParams(location.search).has("store")}
        own={!!own}
      >
        {warning}
      </staff.Entry>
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
            !err && (
              <>
                <script dangerouslySetInnerHTML={{ __html: askEarly(own) }} />
                <p role="status">Loading…</p>
                <Waiting />
              </>
            )
          )}
          {warning}
        </article>
      </main>
    );

  const { settings: s } = d;
  // What the server would refuse this role is not offered (mayDo).
  const { standing } = d.workspace || {},
    may = (op) => !standing?.over && mayDo(d.workspace.kind, op);
  // `last` is for what nobody can take back.
  const submit = (label, off, op, last) =>
    op && !may(op) ? (
      <p>
        {standing?.over
          ? standing.title + ". " + standing.text
          : "You can look at this. Your role cannot change it."}
      </p>
    ) : (
      <button
        className={"primary" + (last ? " last" : "")}
        disabled={busy || !!x.editingBatch || !!off}
      >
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
  if (!shop && d.workspace.kind === "Crew")
    return inWords(
      // What is open belongs to one business: another one has orders with the same numbers.
      <staff.Crew
        key={d.workspace.space}
        {...{ d, send, busy, money, warning, notice, form }}
      />,
    );
  // What every screen of the store and of the staff works with.
  const core = {
    d,
    s,
    our,
    money,
    sign,
    titled,
    m,
    x,
    modal,
    show,
    close,
    edit,
    patch,
    again,
    redo,
    busy,
    wait,
    error,
    warning,
    warn,
    send,
    load,
    form,
    submit,
    may,
    standing,
    tell,
  };
  if (shop) {
    const store = {
      cart,
      basket,
      inCart,
      kept,
      checking,
      trip,
      away,
      brought,
      picks,
      pick,
      receipt,
      confirm,
      moved,
      mails,
      picking,
      askDates,
      typed,
      remember,
      toList,
      sought,
      app,
      screens,
      openItem,
      payCard,
    };
    return inWords(<Storefront {...core} {...store} />);
  }
  const office = {
    q,
    search,
    offset,
    shift,
    inventory,
    inv,
    notice,
    drawer,
    toggle,
    halted,
    writing,
    write,
    edits,
    renew,
    tab,
    hidden,
    trouble,
    go,
    at,
    orderForm,
    typedIn,
  };
  // Someone with several businesses may switch in another tab: what was narrowed down and opened
  // on a page belongs to the one it was for.
  return inWords(
    <staff.Office key={d.workspace.space} {...core} {...office} />,
  );
}
