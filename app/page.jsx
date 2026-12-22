"use client";
import { Cards, Agreement, Workspace, SignIn, endpoint } from "./Workspace";
import Stock from "./Stock";
import dynamic from "next/dynamic";
import { inStock } from "./lib";
import { CustomerTerms, Destination } from "./Customer";
import { Fields, PrintedFields } from "./Fields";
import { useState as state, useEffect, useRef } from "react";
import * as I from "lucide-react";
import { Modules, ModuleForm, OrderTools } from "./Modules";
import { Portal, Access, AccountSettings } from "./Portal";
import { RuleLibrary, Templates, Plans, Variants, Family } from "./Plans";
import { priceOrder } from "./ops";
import { Reports, CsvImport, download } from "./Advanced";
import { Options } from "./Advanced";
import { deposit, restriction, tax } from "./lib";
import Art from "./Art";
import { duration, billDays, spanEnd } from "./lib";
import { terms, period, lineTotal } from "./lib";
import { date, days, left, total, subtotal, active } from "./lib";
// Only the owner opens this, so its editor is not part of the page everyone loads.
const ContractEditor = dynamic(() => import("./ContractEditor"), {
  ssr: false,
});
const currencyAmount = (v, currency) =>
  (v / 100).toLocaleString("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: v % 100 ? 2 : 0,
  });
const fmt = (s, opt = { month: "short", day: "numeric" }) =>
  new Date(s + "T12:00:00").toLocaleDateString("en-US", opt);
const names = [
  "Overview",
  "Orders",
  "Schedule",
  "Inventory",
  "Customers",
  "Reports",
  "Storefront",
  "Settings",
  "Coupons",
  "Documents",
  "Automations",
];
const icons = [
  I.LayoutDashboard,
  I.ClipboardList,
  I.CalendarDays,
  I.Package,
  I.Users,
  I.ChartNoAxesColumn,
  I.Store,
  I.Settings2,
  I.TicketPercent,
  I.Files,
  I.Workflow,
];
const labels = {
  Out: "Checked out",
  Requested: "Requested",
  Reserved: "Reserved",
  Draft: "Draft",
  Returned: "Returned",
  Canceled: "Canceled",
  Archived: "Archived",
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
function Avatar({ person }) {
  return (
    <span className={"avatar av" + (person.id % 5)}>
      {initials(person.name)}
    </span>
  );
}
function Status({ o }) {
  return (
    <span className={"status " + o.status}>
      <i />
      {labels[o.status]}
      {o.status === "Out" && o.end < date() ? " · Late" : ""}
    </span>
  );
}
function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    el.querySelector("[data-focus]")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <div className="row between">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <I.X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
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
function photo(file, cb, error) {
  if (!file) return;
  if (
    file.size > 350000 ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  )
    return error("Choose a PNG, JPEG or WebP under 350 KB.");
  let reader = new FileReader();
  reader.onload = () => cb(reader.result);
  reader.readAsDataURL(file);
}
export default function App() {
  const [inventory, inv] = state("Products");
  const [d, set] = state(null),
    [shop, store] = state(false),
    [tab, page] = state("Overview"),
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
    [cart, basket] = state({ lines: [], start: date(), end: date(1) }),
    [receipt, confirm] = state(null);
  const money = (v) => currencyAmount(v, d?.settings?.currency || "USD");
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
      if (pub && data.settings.siteDesign?.title)
        document.title = data.settings.siteDesign.title;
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
        const { start, end, timed, fromTime, toTime, lines } = data.hold;
        basket((prev) =>
          prev.lines.length
            ? prev
            : {
                start,
                end,
                timed,
                fromTime,
                toTime,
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
                end: date(data.settings.lead + data.settings.minimum),
              },
        );
      if (pub && location.hash.startsWith("#code=")) {
        const link = Object.fromEntries(
          new URLSearchParams(location.hash.slice(1)),
        );
        show("Store account", { link });
        history.replaceState(null, "", location.pathname + location.search);
      }
      set(data);
      lock(false);
    } catch (e) {
      error(
        e.message ||
          "Could not load the rental desk. Check your connection and retry.",
      );
    }
  }
  async function send(b, message) {
    if (busy) return;
    wait(true);
    error("");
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
      if (!res.ok) return error(data.error);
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
          confirm(data.receipt);
          basket({
            start: cart.start,
            end: cart.end,
            timed: cart.timed,
            fromTime: cart.fromTime,
            toTime: cart.toTime,
            lines: [],
          });
        }
      }
      modal("");
      tell(message || "");
    } catch {
      error(
        "Connection interrupted. Refresh to check whether your change was saved.",
      );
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
    let pub = new URLSearchParams(location.search).has("store");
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
      if (pub && location.hash.startsWith("#code=")) {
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
  const warning = err && (
    <div role="alert">
      {err}{" "}
      {!locked && (
        <button
          type="button"
          onClick={() => {
            if (!shop) modal("");
            load();
          }}
        >
          Refresh
        </button>
      )}
    </div>
  );
  if (!d)
    return (
      <main className="entry">
        <article>
          <Logo />
          {locked ? <SignIn /> : !err && <p role="status">Loading rentals…</p>}
          {warning}
        </article>
      </main>
    );
  const { settings: s, products, orders, people } = d,
    today = date(),
    who = (o) => people.find((p) => p.id === o.c),
    prod = (id) => products.find((p) => p.id === id),
    activeOrders = orders.filter(active),
    queued = activeOrders.filter((o) => o.status === "Requested");
  const order = (c) =>
      show("New order", {
        c: c || "",
        lines: [],
        start: today,
        end: date(1),
        tax: s.tax,
      }),
    detail = (o) => show("Order #" + o.id, o),
    person = (p) => show("Customer", p),
    item = (p) =>
      show(
        p ? "Edit item" : "New item",
        p || { stock: 1, visible: true, art: "camera" },
      );
  const add = (r, p, qty) => ({
    ...r,
    discount: 0,
    applied: "",
    lines: [
      ...r.lines.filter((l) => l.id !== p.id),
      ...(qty ? [{ id: p.id, name: p.name, ...terms(p), qty }] : []),
    ],
  });
  function line(r, p, change) {
    let qty = r.lines.find((l) => l.id === p.id)?.qty || 0,
      max = left(d, p, r.start, r.end, r.id, r);
    return (
      <div className="row between line" key={p.id}>
        <Art p={p} />
        <div className="grow">
          <b>{p.name}</b>
          <small>
            {p.plan
              ? money(lineTotal({ ...p, qty: 1 }, r)) + " / selected period"
              : money(p.rate) + period(p)}{" "}
            ·{" "}
            {p.service
              ? "Service · Not tracked"
              : shop && s.hideQty
                ? max
                  ? "Available"
                  : "Unavailable"
                : max + " available"}
            {qty > 0 && r.start && r.end && (
              <> · {money(lineTotal({ ...p, qty }, r))}</>
            )}
          </small>
        </div>
        {shop && p.description && <small>{p.description}</small>}
        <div className="row step">
          <button
            type="button"
            aria-label={"Remove " + p.name}
            disabled={!qty}
            onClick={() => change(add(r, p, qty - 1))}
          >
            <I.Minus />
          </button>
          {qty}
          <button
            type="button"
            aria-label={"Add " + p.name}
            disabled={qty >= max}
            onClick={() => {
              change(add(r, p, qty + 1));
              if (shop && s.direct && !m) show("Your rental");
            }}
          >
            <I.Plus />
          </button>
        </div>
      </div>
    );
  }
  function dates(r, fn) {
    return (
      <>
        <div className="two">
          <label>
            Pickup
            <input
              type="date"
              required
              min={shop ? today : undefined}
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
            Return
            <input
              type="date"
              required
              min={r.start ? date(r.timed ? 0 : 1, r.start) : undefined}
              value={r.end}
              onChange={(e) => fn({ ...r, end: e.target.value })}
            />
          </label>
        </div>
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
          Set pickup and return times
        </label>
        {r.timed && (
          <div className="two">
            <label>
              Pickup time
              <input
                required
                type="time"
                value={r.fromTime}
                onChange={(e) => fn({ ...r, fromTime: e.target.value })}
              />
            </label>
            <label>
              Return time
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
  const price = (r) =>
    duration(r) > 0 ? (
      <div className="sum">
        <div>
          {r.timed
            ? Math.floor(duration(r) / 60) + "h " + (duration(r) % 60) + "m"
            : billDays(r) +
              " rental " +
              (billDays(r) === 1 ? "day" : "days")}{" "}
          · {r.lines.reduce((a, l) => a + l.qty, 0)}{" "}
          {r.lines.reduce((a, l) => a + l.qty, 0) === 1 ? "item" : "items"}
          {r.extras?.map((l, i) =>
            l.section ? (
              <b key={i} style={{ display: "block" }}>
                {l.name}
              </b>
            ) : (
              <small key={i}>
                {l.qty} × {l.name} · {money(l.qty * l.amount)}
              </small>
            ),
          )}
          {!!r.fee && (
            <small>
              {r.feeName} {money(r.fee)}
            </small>
          )}
          {!!r.discount && <small>Discount −{money(r.discount)}</small>}
          <small>Tax {money(tax(r))}</small>
          {!!r.kept && <small>Security deposit kept {money(r.kept)}</small>}
          {!!r.deposit && <small>Refundable deposit {money(r.deposit)}</small>}
        </div>
        <h2>{money(total(r))}</h2>
      </div>
    ) : (
      <p>Select a valid period</p>
    );
  const customerFields = (
    <>
      <label>
        Full name
        <input
          data-focus
          required
          name="name"
          defaultValue={shop ? d.profile?.name : x.name}
          readOnly={shop && !!d.profile}
        />
      </label>
      <div className="two">
        <label>
          Email
          <input
            type="email"
            name="email"
            required={shop}
            readOnly={shop && !!d.profile}
            defaultValue={shop ? d.profile?.email : x.email}
          />
        </label>
        <label>
          Phone
          <input
            name="phone"
            required={shop && s.requirePhone}
            defaultValue={shop ? d.profile?.phone : x.phone}
          />
        </label>
      </div>
    </>
  );
  const submit = (label) => (
    <button className="primary" disabled={busy || !!x.editingBatch}>
      {busy ? "Saving…" : label}
    </button>
  );
  const form = (fn, body) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        fn(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      {body}
      {warning}
    </form>
  );
  if (shop)
    return (
      <main
        className={
          "shop tenant " +
          (s.siteDesign?.theme || "") +
          " " +
          (s.siteDesign?.layout || "")
        }
        style={{
          "--blue": s.siteDesign?.accent || s.brand || "#285ae1",
          fontFamily:
            s.siteDesign?.font === "Editorial" ? "Georgia,serif" : undefined,
        }}
      >
        <header className="row between">
          {s.siteDesign?.logo ? (
            <img
              height="38"
              alt={s.name}
              src={"/files?id=" + s.siteDesign.logo}
            />
          ) : (
            <Logo />
          )}
          <b>{s.name}</b>
          {s.accounts && s.accounts !== "Off" && (
            <button onClick={() => show("Store account")}>
              {d.profile ? "My account" : "Sign in"}
            </button>
          )}
        </header>
        {s.siteDesign?.heading && (
          <section className="siteHero">
            <h1>{s.siteDesign.heading}</h1>
            <p>{s.siteDesign.hero}</p>
          </section>
        )}
        <div className="tenantLinks">
          {s.siteDesign?.links
            ?.split("\n")
            .filter((v) => /^https:\/\//.test(v))
            .map((url, i) => (
              <a key={i} href={url} rel="noreferrer" target="_blank">
                {url.split("/")[2]}
              </a>
            ))}
        </div>
        {s.siteDesign?.about && (
          <details>
            <summary>About</summary>
            {s.siteDesign.about}
          </details>
        )}
        {s.siteDesign?.contact && (
          <details>
            <summary>Contact</summary>
            {s.siteDesign.contact}
          </details>
        )}

        <a
          href={
            "/policies?store=" +
            new URLSearchParams(location.search).get("store")
          }
          onClick={(e) => {
            e.preventDefault();
            location.assign(
              "/policies?store=" +
                new URLSearchParams(location.search).get("store"),
            );
          }}
        >
          Store policies
        </a>
        {m === "Store account" && (
          <Modal title={m} close={close}>
            <Portal
              link={x.link}
              {...{ d, close, money }}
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
          <article>
            <h2>Sign in to browse</h2>
            <p>This store is for account holders.</p>
            <button className="primary" onClick={() => show("Store account")}>
              Open account
            </button>
          </article>
        ) : (
          <>
            <div className="row between">
              <h1>{s.headline || "Rent equipment"}</h1>
              <button
                disabled={!s.open || !!receipt}
                className="primary"
                onClick={() => show("Your rental")}
              >
                <I.ShoppingBag /> Cart (
                {cart.lines.reduce((v, l) => v + l.qty, 0)})
              </button>
            </div>
            {!s.open ? (
              <Empty>Bookings are paused. Contact {s.email}.</Empty>
            ) : receipt ? (
              <Empty text="Browse equipment" action={() => confirm(null)}>
                Request #{receipt} received. Contact {s.email} to confirm
                pickup.
                {d.sign && <SignAgreement sign={d.sign} />}
                {d.card && (
                  <button
                    className="primary"
                    onClick={async () => {
                      try {
                        const r = await fetch("/pay", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ op: "online", ...d.card }),
                        });
                        const result = await r.json();
                        if (!r.ok) throw Error(result.error);
                        if (result.url) location.assign(result.url);
                        else {
                          alert(result.message);
                          location.reload();
                        }
                      } catch (e) {
                        alert(e.message);
                      }
                    }}
                  >
                    Pay {money(d.card.amount)} by card
                  </button>
                )}
              </Empty>
            ) : (
              <>
                {dates(cart, (v) => basket({ ...v, discount: 0, applied: "" }))}
                {s.message && <p>{s.message}</p>}
                <p>
                  Partial billing periods round up. Rentals end at return.{" "}
                  {s.minimum > 1 && "Minimum " + s.minimum + " days."}{" "}
                  {s.lead > 0 && "Book " + s.lead + " days ahead."}{" "}
                  {s.pickup && "Pickup at " + s.pickup}
                </p>
                {restriction(s, cart.start, cart.end, cart) && (
                  <p role="alert">
                    {restriction(s, cart.start, cart.end, cart)}
                  </p>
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
                  ).map((items) => (
                    <Family
                      key={items[0].family || items[0].id}
                      items={items}
                      render={(p) => (
                        <>
                          <Art p={p} />
                          {line(cart, p, basket)}
                        </>
                      )}
                    />
                  ))}
                </div>
                {!products.length && <Empty>No equipment listed yet.</Empty>}
                {m === "Your rental" && (
                  <Modal title={m} close={close}>
                    {s.accounts === "Checkout" && !d.profile ? (
                      <>
                        <p>Sign in to complete your booking.</p>
                        <button onClick={() => show("Store account")}>
                          Open account
                        </button>
                      </>
                    ) : (
                      form(
                        (f) => send({ ...f, ...cart, op: "request" }),
                        <>
                          {cart.lines.map((l) =>
                            line(cart, prod(l.id), basket),
                          )}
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
                                  <b>Recommended with your rental</b>
                                  {rec.map((p) => (
                                    <button
                                      type="button"
                                      key={p.id}
                                      className="result"
                                      disabled={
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
                                          left(
                                            d,
                                            prod(id),
                                            cart.start,
                                            cart.end,
                                            null,
                                            cart,
                                          ) < 1,
                                      )}
                                      onClick={() =>
                                        basket(
                                          k.ids.reduce(
                                            (r, id) => add(r, prod(id), 1),
                                            cart,
                                          ),
                                        )
                                      }
                                    >
                                      Include bundle · {k.name}
                                      <small>
                                        {k.ids
                                          .map((id) => prod(id).name)
                                          .join(", ")}
                                      </small>
                                    </button>
                                  ))}
                                </article>
                              );
                            })()}
                          {cart.lines.length ? (
                            <>
                              {dates(cart, (v) =>
                                basket({ ...v, discount: 0, applied: "" }),
                              )}
                              {s.accounts === "Optional" && !d.profile && (
                                <button
                                  type="button"
                                  onClick={() => show("Store account")}
                                >
                                  Sign in or create account
                                </button>
                              )}
                              {customerFields}
                              {s.question && (
                                <label>
                                  {s.question}
                                  <input required={s.required} name="answer" />
                                </label>
                              )}
                              {s.delivery && (
                                <>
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
                                    Delivery · {money(s.deliveryFee)}
                                  </label>
                                  {cart.delivery && (
                                    <Destination profile={d.profile} />
                                  )}
                                </>
                              )}
                              <label>
                                Rental notes
                                <textarea name="note" />
                              </label>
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
                              {s.terms && (
                                <>
                                  <p>{s.terms}</p>
                                  <label className="check">
                                    <input
                                      type="checkbox"
                                      required
                                      name="accepted"
                                    />
                                    I accept the rental terms
                                  </label>
                                </>
                              )}
                              {(() => {
                                const r = {
                                  ...cart,
                                  feeName: "Delivery",
                                  fee: cart.delivery ? s.deliveryFee : 0,
                                  tax: d.profile?.customerTax ?? s.tax,
                                };
                                if (d.profile?.discount && !r.applied) {
                                  const temp = {
                                    ...r,
                                    c: d.profile.id,
                                    code: "",
                                  };
                                  priceOrder(
                                    { ...d, people: [d.profile] },
                                    temp,
                                  );
                                  r.discount = temp.discount;
                                }
                                return price({
                                  ...r,
                                  deposit: deposit(s, r, products, d.profile),
                                });
                              })()}
                              {d.profile && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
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
                                      : "Hold items for 10 minutes"}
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
                              {submit("Request booking")}
                            </>
                          ) : (
                            <Empty action={close} text="Browse equipment">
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
        {s.siteDesign?.footer && <footer>{s.siteDesign.footer}</footer>}
      </main>
    );
  const queue = activeOrders.filter(
    (o) =>
      o.status !== "Requested" &&
      (o.status === "Out" ? o.end <= today : o.start === today),
  );
  const recent = orders.filter(
    (o) =>
      o.status !== "Canceled" &&
      o.status !== "Draft" &&
      o.start >= date(-29) &&
      o.start <= today,
  );
  const collected = recent.reduce((v, o) => v + o.paid, 0);
  const inUse = activeOrders.filter((o) => o.status === "Out");

  function stats() {
    let metrics = [
      ["Revenue", money(collected), I.Wallet, "#3264e8", "Last 30 days"],
      ["On rent", inUse.length, I.Box, "#139b76", "Active orders"],
      [
        "Pickups",
        queue.filter((o) => o.status === "Reserved").length,
        I.ArrowUpRight,
        "#9661db",
        "Due today",
      ],
      [
        "Returns",
        queue.filter((o) => o.status === "Out").length,
        I.ArrowDownLeft,
        "#e18032",
        "Due or overdue",
      ],
    ];
    return (
      <section className="stats">
        {metrics.map(([t, v, Icon, c, desc], i) => (
          <div key={t}>
            <span className="row">
              <Icon size={16} style={{ color: c }} />
              {t}
            </span>
            <strong>{v}</strong>
            <small>{desc}</small>
            <Spark
              color={["#2a6f9a", "#269478", "#df7659", "#bd9029"][i]}
              values={Array.from({ length: 14 }, (_, j) => {
                let a = date(j - 13);
                return orders
                  .filter(
                    (o) =>
                      !["Draft", "Canceled", "Requested"].includes(o.status),
                  )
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
      shown = products
        .filter((p) => match(q, p.name, p.category, p.barcode, p.sku))
        .slice(0, full ? undefined : 5);
    return (
      <article className="schedule">
        <div className="row between head">
          <h2>{full ? "Equipment schedule" : "Rental schedule"}</h2>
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
              <div>Equipment</div>
              {week.map((a) => (
                <div className={a === today ? "today" : ""} key={a}>
                  {fmt(a, { weekday: "short" })} <b>{Number(a.slice(-2))}</b>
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
                  .filter(
                    (o) =>
                      o.start < end &&
                      spanEnd(o) > start &&
                      o.lines.some((l) => l.id === p.id),
                  )
                  .sort((a, b) => a.start.localeCompare(b.start))
                  .map((o) => {
                    let j = lanes.findIndex((a) => a <= o.start);
                    if (j < 0) j = lanes.length;
                    lanes[j] = spanEnd(o);
                    return { o, j };
                  });
              return (
                <div
                  className="track"
                  key={p.id}
                  style={{ height: Math.max(56, lanes.length * 40 + 10) }}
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
                        onClick={() =>
                          show(
                            "New order",
                            add(
                              {
                                start: a,
                                end: date(1, a),
                                c: "",
                                lines: [],
                                tax: s.tax,
                              },
                              p,
                              1,
                            ),
                          )
                        }
                      />
                    ))}
                    {events.map(({ o, j }) => (
                      <button
                        key={o.id}
                        title={
                          (o.status === "Downtime" ? o.name : who(o).name) +
                          " · " +
                          (labels[o.status] || o.status) +
                          " #" +
                          o.id
                        }
                        onClick={() =>
                          o.status === "Downtime"
                            ? (go("Inventory"), inv("Downtime"))
                            : detail(o)
                        }
                        className={"event " + o.status}
                        style={{
                          left:
                            "calc(" +
                            (Math.max(0, days(start, o.start)) * 100) / 7 +
                            "% + 5px)",
                          width:
                            "calc(" +
                            ((Math.min(7, days(start, spanEnd(o))) -
                              Math.max(0, days(start, o.start))) *
                              100) /
                              7 +
                            "% - 10px)",
                          top: lanes.length > 1 ? 8 + j * 40 : 11,
                        }}
                      >
                        <i />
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
          <Empty action={() => search("")}>No matching equipment.</Empty>
        )}
        <div className="row between legend">
          <div className="row">
            {["Reserved", "Out", "Requested"].map((n) => (
              <span className={n} key={n}>
                <i />
                {labels[n]}
              </span>
            ))}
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
  function table(head, rows) {
    return rows.length ? (
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>{rows}</tbody>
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
        No matching records.
      </Empty>
    );
  }
  function orderTable(rows) {
    return table(
      ["Order", "Customer", "Rental period", "Status", "Total", "Balance"],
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
            {fmt(o.start)} {o.timed && o.fromTime} – {fmt(o.end)}{" "}
            {o.timed && o.toTime}
          </td>
          <td>
            <Status o={o} />
          </td>
          <td>{money(total(o))}</td>
          <td>{money(total(o) - o.paid)}</td>
        </tr>
      )),
    );
  }
  function exportCSV() {
    let a = document.createElement("a");
    a.download = "relay-orders.csv";
    a.href = URL.createObjectURL(
      new Blob(
        [
          [
            "Order,Customer,Start,Return,Status,Total,Paid",
            ...orders.map((o) =>
              [
                o.id,
                '"' +
                  who(o)
                    .name.replace(/^[=+@-]/, "'$&")
                    .replaceAll('"', '""') +
                  '"',
                o.start,
                o.end,
                o.status,
                total(o) / 100,
                o.paid / 100,
              ].join(","),
            ),
          ].join("\n"),
        ],
        { type: "text/csv" },
      ),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }
  const lookup = (
    <label className="lookup">
      <I.Search />
      <input
        type="search"
        aria-label="Filter"
        placeholder={"Find " + tab.toLowerCase() + "…"}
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
      (filter === "All" || o.status === filter) &&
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
          op: "settings",
          tax: Math.round(+f.tax * 100),
          open: !!f.open,
        },
        "Settings saved",
      ),
    <>
      <h2>Rental business</h2>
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
          step=".01"
          defaultValue={s.tax}
        />
      </label>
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
        Rental terms
        <textarea name="terms" defaultValue={s.terms} />
      </label>
      {d.workspace.kind === "Owner" && (
        <div className="row between">
          <small>
            Customers accept these at checkout. For agreements and quotes, you
            can write full contracts with headings, tables and booking details.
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
      <RuleLibrary key={"rules" + d.rev} d={d} money={money} />
      <Templates key={d.rev} d={d} money={money} />
      <AccountSettings d={d} />
      <Options s={s} />
      {submit("Save settings")}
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
          <div className="cbcharts">
            <article className="ocean">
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
                  <b>On rent</b>
                  <strong>{inUse.length}</strong>
                  <b>Other active</b>
                  <strong>{activeOrders.length - inUse.length}</strong>
                </div>
              </div>
            </article>
            <article className="trend">
              <div className="row between">
                <h2>Rental revenue</h2>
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
          </div>
          {schedule()}
          <article>
            <div className="row between head">
              <h2>Handoffs</h2>
              <div className="segments">
                {["Today", "Pickups", "Returns"].map((n) => (
                  <button
                    key={n}
                    className={handoff === n ? "on" : ""}
                    onClick={() => switchHandoff(n)}
                  >
                    {n}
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
            )}
          </article>
        </>
      );
    if (tab === "Schedule")
      return (
        <>
          {lookup}
          {schedule(true)}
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
          {["Inventory", "Customers"].includes(tab) && (
            <button onClick={() => show("Import CSV")}>Import CSV</button>
          )}
          {tab === "Customers" && (
            <button
              onClick={() =>
                download(
                  "customers",
                  ["Name", "Email", "Phone", "Tags"],
                  clients.map((c) => [c.name, c.email, c.phone, c.tags]),
                )
              }
            >
              Export customers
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
              <option>All</option>
              {Object.keys(labels).map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          )}
        </div>
        {tab === "Orders" ? (
          <OrderTools {...{ list, orderTable, d, money }} />
        ) : tab === "Inventory" ? (
          table(
            ["Equipment", "Category", "Rate", "Stock", "Free today", "Store"],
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
                <td>{p.service ? "Service" : inStock(p)}</td>
                <td>
                  {p.service ? "Not tracked" : left(d, p, today, date(1))}
                </td>
                <td>{p.visible ? "Listed" : "Hidden"}</td>
              </tr>
            )),
          )
        ) : (
          table(
            ["Customer", "Email", "Phone", "Orders"],
            clients.map((p) => (
              <tr key={p.id} onClick={() => person(p)}>
                <td>
                  <button className="link">
                    <Avatar person={p} />
                    {p.name}
                  </button>
                </td>
                <td>{p.email || "No email"}</td>
                <td>{p.phone || "No phone"}</td>
                <td>{orders.filter((o) => o.c === p.id).length}</td>
              </tr>
            )),
          )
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
    if (x.packing)
      return (
        <>
          <h3>{who(x).name}</h3>
          <p>{who(x).address}</p>
          <PrintedFields order={x} kind="Packing slip" />
          <p>
            {x.start} {x.timed && x.fromTime} → {x.end} {x.timed && x.toTime}
          </p>
          {x.lines.map((l) => (
            <label className="check" key={l.id}>
              <input type="checkbox" />
              {l.qty} × {l.name}
            </label>
          ))}
          <button onClick={() => window.print()}>Print / PDF</button>
        </>
      );
    if (x.op)
      return (
        <ModuleForm
          {...{ x, d, patch, form, send, submit, money, warning, price }}
        />
      );

    const remove = (op) =>
      x.id && (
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
            placeholder="Search orders, gear, customers"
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
          {queued.length ? (
            queued.map((o) => (
              <button className="result" key={o.id} onClick={() => detail(o)}>
                #{o.id} · {who(o).name} · {fmt(o.start)}
              </button>
            ))
          ) : (
            <Empty>No pending requests.</Empty>
          )}
        </>
      );
    if (m === "Customer")
      return form(
        (f) =>
          send(
            {
              ...f,
              discount: Math.round(+f.discount * 100),
              id: x.id,
              op: "customer",
            },
            "Customer saved",
          ),
        <>
          {customerFields}
          <CustomerTerms person={x} />
          <label>
            Customer discount (%)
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
            Customer tags
            <input name="tags" defaultValue={x.tags} />
          </label>
          {d.workspace.kind === "Owner" && (
            <>
              <Access {...{ d, x, send }} />
              {x.id && (
                <details>
                  <summary>Customer privacy</summary>
                  <p>
                    Removes contact details, account access and draft documents.
                    Finalized documents, audit history, financial records and
                    backups remain.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const a = document.createElement("a");
                      a.download = "customer-" + x.id + ".json";
                      a.href = URL.createObjectURL(
                        new Blob([
                          JSON.stringify(
                            {
                              customer: d.people.find((v) => v.id === x.id),
                              orders: d.orders.filter((o) => o.c === x.id),
                              accounts: d.clients.filter((v) => v.cid === x.id),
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
                    Export customer data
                  </button>
                  <button
                    className="danger"
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          "Permanently remove profile details and logins for " +
                            x.name +
                            "?",
                        )
                      )
                        send({ op: "erase", id: x.id }, "Profile anonymized");
                    }}
                  >
                    Anonymize customer
                  </button>
                </details>
              )}
            </>
          )}
          {submit("Save customer")}
          {remove("customer")}
          {x.id && (
            <>
              <button type="button" onClick={() => order(x.id)}>
                Create order
              </button>
              <h3>Order history</h3>
              {orders
                .filter((o) => o.c === x.id)
                .map((o) => (
                  <button
                    type="button"
                    className="result"
                    key={o.id}
                    onClick={() => detail(o)}
                  >
                    #{o.id} · {fmt(o.start)} · {labels[o.status]}
                  </button>
                ))}
            </>
          )}
        </>,
      );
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
              op: "product",
            },
            "Inventory saved",
          ),
        <>
          <Art p={x} />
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
          <div className="two">
            <label>
              Product type
              <select
                disabled={!!x.id}
                value={x.service ? "Service" : "Rental product"}
                onChange={(e) =>
                  patch({
                    service: e.target.value === "Service",
                    visible: false,
                  })
                }
              >
                <option>Rental product</option>
                <option>Service</option>
              </select>
            </label>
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
            {x.service ? (
              <p>Service · Not tracked</p>
            ) : (
              <label>
                Stock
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
          <label>
            Item photo
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) =>
                photo(e.target.files[0], (v) => patch({ photo: v }), error)
              }
            />
          </label>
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
                    return events.map((e) => ({ ...e, o, qty: line.qty }));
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
          {submit("Save item")}
          {remove("product")}
        </>,
      );
    if (m === "New order" || m === "Edit order")
      return form(
        () => send({ ...x, op: "order" }, "Order reserved"),
        <>
          <label>
            Customer
            <select
              required
              data-focus
              value={x.c}
              onChange={(e) => patch({ c: +e.target.value })}
            >
              <option value="">Select customer</option>
              <option value="-1">+ New customer</option>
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
            </div>
          )}
          <Fields
            rows={x.fields || []}
            update={(fields) => patch({ fields })}
          />
          {dates(x, edit)}
          <input
            placeholder="Find equipment or scan barcode"
            aria-label="Find equipment"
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
            <select
              aria-label="Add bundle"
              value=""
              onChange={(e) => {
                let kit = d.kits.find((k) => k.id === +e.target.value);
                if (kit)
                  edit(
                    kit.ids.reduce(
                      (v, id) =>
                        add(
                          v,
                          prod(id),
                          (v.lines.find((l) => l.id === id)?.qty || 0) + 1,
                        ),
                      x,
                    ),
                  );
              }}
            >
              <option value="">Add bundle</option>
              {d.kits.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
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
              <option>Rental products</option>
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
          <ExtraLines
            rows={x.extras || []}
            update={(extras) => patch({ extras })}
          />
          <details open={!!x.fee}>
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
            const preview = { ...x, discount: 0 };
            try {
              priceOrder(d, preview);
              return price(preview);
            } catch (e) {
              return <p className="danger">{e.message}</p>;
            }
          })()}
          {submit("Reserve order")}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              send({ ...x, op: "order", draft: true }, "Draft saved")
            }
          >
            Save draft
          </button>
        </>,
      );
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
                (m === "Payment" ? total(x) - x.paid : x.paid) / 100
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
    const act = (status, label) => (
      <button
        disabled={busy}
        className={status === "Canceled" ? "danger" : "primary"}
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
        <div className="row between">
          <button className="link" onClick={() => person(who(x))}>
            {who(x).name}
          </button>
          <Status o={x} />
        </div>
        <p>
          {x.start} {x.timed && x.fromTime} → {x.end} {x.timed && x.toTime}
        </p>
        {x.lines.map((l) => (
          <div className="line row" key={l.id}>
            <Art p={prod(l.id)} />
            {l.qty} × {l.name} · {money(lineTotal(l, x))}
          </div>
        ))}
        {x.delivery && <p>Delivery · {x.address}</p>}
        <div className="screenFields">
          <PrintedFields order={x} />
        </div>
        <div className="printOnly">
          <PrintedFields order={x} kind="Invoice" />
        </div>
        {x.answer && (
          <p>
            {x.question} — {x.answer}
          </p>
        )}
        {x.tags && <p>Tags · {x.tags}</p>}
        {x.note && <p>{x.note}</p>}
        {price(x)}
        <p>
          Paid {money(x.paid)} · Balance {money(total(x) - x.paid)}
        </p>
        {!["Draft", "Canceled"].includes(x.status) && (
          <Cards d={d} o={x} total={total} />
        )}
        {(x.status !== "Canceled" || x.agreement) && <Agreement d={d} o={x} />}
        {x.payments?.map((p, i) => (
          <small key={i}>
            {p.date} · {p.method} · {money(p.amount)}
          </small>
        ))}
        <div className="row actions">
          {["Requested", "Draft"].includes(x.status) &&
            act("Reserved", "Confirm reservation")}
          {x.status === "Reserved" && act("Out", "Check out")}
          {x.status === "Out" && act("Returned", "Return equipment")}
          {x.status !== "Canceled" && x.paid < total(x) && (
            <button onClick={() => show("Payment", x)}>Add payment</button>
          )}
          {x.paid > 0 && (
            <button onClick={() => show("Refund", x)}>Refund</button>
          )}
          {["Requested", "Draft", "Reserved"].includes(x.status) && (
            <>
              <button
                onClick={() =>
                  show("Edit order", {
                    ...x,
                    extras: x.extras?.map((l) => ({
                      ...l,
                      key: crypto.randomUUID(),
                    })),
                    tax: s.tax,
                  })
                }
              >
                Edit order
              </button>
              {act("Canceled", "Cancel order")}
            </>
          )}
          {!!x.deposit && x.status !== "Canceled" && (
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
              <button
                key={kind}
                disabled={busy}
                onClick={() =>
                  send({ op: "issue", kind, id: x.id }, kind + " created")
                }
              >
                Create {kind.toLowerCase()}
              </button>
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
        {warning}
      </>
    );
  }
  return (
    <div className="layout corbel">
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
            return (
              <div key={n}>
                {[0, 3, 6].includes(i) && (
                  <small>
                    {i === 0
                      ? "Workspace"
                      : i === 3
                        ? "Management"
                        : "Channels"}
                  </small>
                )}
                <button
                  className={tab === n ? "selected" : ""}
                  onClick={() => go(n)}
                >
                  <Icon />
                  {n}
                  {i === 1 && queued.length > 0 && <em>{queued.length}</em>}
                  {i === 6 && <I.ArrowUpRight size={15} />}
                </button>
              </div>
            );
          })}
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
          <button
            className="hamb"
            aria-label="Navigation"
            onClick={() => toggle(true)}
          >
            <I.Menu />
          </button>
          <button className="identity" onClick={() => show("Workspace")}>
            <I.Layers />
            <span>
              {s.name}
              <small>Relay workspace</small>
            </span>
          </button>
          <div className="primarynav">
            {names.slice(0, 6).map((n) => (
              <button key={n} aria-pressed={tab === n} onClick={() => go(n)}>
                {n}
              </button>
            ))}
            <button onClick={() => toggle(true)}>
              More <I.ChevronDown />
            </button>
          </div>
          <div className="grow" />
          <button
            className="search"
            aria-label="Search"
            onClick={() => show("Search", { q: "" })}
          >
            <I.Search /> <span>Search</span>
            <kbd>⌘ K</kbd>
          </button>
          <button
            className="bell"
            aria-label="Booking requests"
            onClick={() => show("Booking requests")}
          >
            <I.Bell />
            {queued.length > 0 && <i />}
          </button>
          <button
            className="portrait"
            aria-label="Your account"
            onClick={() => show("Workspace")}
          >
            {d.workspace.email.slice(0, 2).toUpperCase()}
          </button>
        </header>
        <div className="rail">
          <button
            title="All tools"
            aria-label="All tools"
            onClick={() => toggle(true)}
          >
            <I.LayoutGrid />
          </button>
          <button
            title="Business"
            aria-label="Business"
            onClick={() => location.assign("/console")}
          >
            <I.Building2 />
          </button>
          <button
            title="Settings"
            aria-label="Settings"
            onClick={() => go("Settings")}
          >
            <I.Settings />
          </button>
        </div>
        <div className="body">
          <div className="row title between">
            <div>
              <h1>{tab}</h1>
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
              ["Settings", "Documents", "Coupons", "Automations"].includes(
                tab,
              ) ||
              (tab === "Inventory" && inventory !== "Products")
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
                    ? "New customer"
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
      {m && m !== "Workspace" && (
        <Modal key={m + "-" + x.id} title={m} close={close}>
          {dialog()}
        </Modal>
      )}
      {notice && (
        <div role="status" className="toast">
          <I.Check />
          {notice}
        </div>
      )}
    </div>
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

// After booking, the guest signs the rental agreement in SignuDoc's signing page,
// framed in the store. The frame says when they are done; the store then asks Relay
// to confirm the signature with SignuDoc, so the result never rests on the frame.
// SignuDoc only lets the store's own page frame it, so a store that is itself shown
// inside another site (a custom domain or an embedded widget) emails it instead.
function SignAgreement({ sign }) {
  const [url, show] = state("");
  const [done, finish] = state("");
  const framed = typeof window !== "undefined" && window.self !== window.top;
  const post = async (op) => {
    const r = await fetch("/agreement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...sign }),
    });
    const result = await r.json();
    if (!r.ok) throw Error(result.error);
    return result;
  };
  useEffect(() => {
    if (!url) return;
    const from = new URL(url).origin;
    const listen = async (event) => {
      if (event.origin !== from) return;
      const type = event.data?.type;
      if (type === "signudoc:signed") {
        show("");
        // SignuDoc seals the PDF just after the last signature; give it a moment.
        let r = {};
        for (let i = 0; i < 6 && r.status !== "signed"; i++) {
          if (i) await new Promise((done) => setTimeout(done, 1500));
          r = await post("signed").catch(() => ({}));
        }
        finish(
          r.status === "signed"
            ? "Agreement signed. A copy is on its way by email."
            : "Thank you. Your signature is being recorded.",
        );
      } else if (type === "signudoc:declined") {
        show("");
        finish("You declined the agreement. The store will be in touch.");
      } else if (type === "signudoc:error") {
        show("");
        alert("The signing page could not continue. Please try again.");
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [url]);
  if (done) return <p role="status">{done}</p>;
  if (url)
    // Full screen over the store: SignuDoc's signing page fits itself to the screen.
    return (
      <div
        role="dialog"
        aria-label="Sign the rental agreement"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 1000,
          display: "flex",
          flexDirection: "column",
          background: "#fff",
        }}
      >
        <div className="row between" style={{ padding: "8px 16px" }}>
          <b>Rental agreement</b>
          <button onClick={() => show("")}>Close</button>
        </div>
        <iframe
          src={url}
          title="Sign the rental agreement"
          style={{ flex: 1, width: "100%", border: 0 }}
        />
      </div>
    );
  return (
    <button
      className="primary"
      onClick={async () => {
        try {
          const r = await post(framed ? "email" : "embed");
          if (r.url) show(r.url);
          else finish(r.message);
        } catch (e) {
          alert(e.message);
        }
      }}
    >
      Sign the rental agreement
    </button>
  );
}
