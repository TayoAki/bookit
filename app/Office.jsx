// The staff's app around its pages: the menu, the head, the bar at the bottom of a phone, and
// which dialog is open. page.jsx has the data and saves. Every page and dialog gets all of it, with
// what is worked out here.
import * as I from "lucide-react";
import { shortages } from "./ops";
import { OrderFiles } from "./Photos.jsx";
import { active, asksTimes, date } from "./lib";
import { useEffect, useMemo, useState } from "react";
import { byPlace, townIn } from "./areas";
import Modal from "./Modal";
import { typedOrder } from "./same";
import { workday } from "./cart";
import Standing from "./Standing";
import { Empty, Logo, PageHead } from "./parts";
import Sum from "./Sum";
import {
  AddCharge,
  CancelOrder,
  ChangeReturn,
  LowerPrice,
  ClashList,
  HandOver,
  ChangeDate,
  Money,
  NotHandedOver,
  RecordDeposit,
} from "./OrderLife";
import { Workspace } from "./Workspace";
import { Modules, ModuleForm } from "./Modules";
import { Reports, CsvImport } from "./Advanced";
import Emails from "./Emails.jsx";
import Connections from "./Connections";
import CountBack from "./Returns";
import Visitors from "./Visitors";
import Table from "./Table";
import OrdersPage, { exportOrders, whole } from "./Orders";
import Order from "./Order";
import { OrderHistory, Packing } from "./OrderPapers";
import OrderForm from "./OrderForm";
import Overview from "./Overview";
import Stats from "./Stats";
import Search, { askFind } from "./Search";
import Live from "./Live";
import { attention } from "./attention";
import { rightsOf } from "./states";
import { SchedulePage } from "./Schedule";
import Dispatch from "./Dispatch";
import Inventory from "./Inventory";
import ItemForm from "./ItemForm";
import CustomersPage, { CustomerForm } from "./CustomerForm";
import SettingsPage from "./SettingsForm";
import Coupons from "./Coupons";
import { daily, intro, setup } from "./pages";
import { mayLeave } from "./Unsaved";

const icons = {
  Overview: I.House,
  Orders: I.ReceiptText,
  Schedule: I.Calendar,
  "Delivery run": I.Truck,
  Inventory: I.Package,
  Customers: I.UserRound,
  Reports: I.ChartColumn,
  Documents: I.FileText,
  Automations: I.Clock,
  Settings: I.Settings,
  Storefront: I.Store,
  Emails: I.Mail,
  Coupons: I.TicketPercent,
  Visitors: I.Eye,
  Connections: I.Cable,
};
export default function Office(props) {
  const {
    d,
    s,
    our,
    money,
    titled,
    m,
    x,
    show,
    close,
    patch,
    redo,
    busy,
    warning,
    send,
    form,
    submit,
    may,
    standing,
    tell,
    q,
    search,
    inventory,
    inv,
    notice,
    drawer,
    toggle,
    halted,
    tab,
    hidden,
    trouble,
    go,
    at,
    typedIn,
    orderForm,
  } = props;
  // The page of an order belongs to the orders, wherever it was opened.
  const on = at ? "Orders" : tab;
  const { products, orders, people } = d;
  // How the list of orders is narrowed down (Orders.jsx).
  const [list, narrow] = useState(whole);
  // What orders need and the store will not have.
  const short = useMemo(() => shortages(d), [d]);
  const today = date(),
    who = (o) => people.find((p) => p.id === o.c),
    prod = (id) => products.find((p) => p.id === id),
    activeOrders = orders.filter(active),
    // What this person may see and do. The rows of "Needs attention" are the number at Overview
    // and what the chip above the orders lists too.
    rights = rightsOf(d),
    rows = useMemo(
      () => attention(d, Date.now(), rights, { short, trouble }),
      [d, short],
    );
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
  const order = (c) => show("New order", blank(today, c || "")),
    detail = (o) => show("Order #" + o.id, o),
    person = (p) => show("Customer", p),
    item = (p) =>
      show(p ? "Edit item" : "New item", p || { stock: 1, visible: true });
  // Where a row, a figure or something that was found leads: {tab}, with what the list of orders
  // shows then, {person}, {item} or an order as states.js says it.
  function visit(open) {
    if (open.person) return person(people.find((p) => p.id === open.person));
    if (open.item) return item(prod(open.item));
    if (open.tab) {
      const { view = whole.view, status = "" } = open;
      go(open.tab);
      narrow({ ...whole, view, status });
      return;
    }
    const o = orders.find((o) => o.id === open.order);
    // The page of the order goes to the place of it that this is about.
    if (o)
      show(
        open.title,
        open.at === "edit" ? orderForm(o) : { ...o, at: open.at },
      );
  }
  // The menu opens a page from its beginning.
  const enter = (n, q) => {
    narrow(whole);
    go(n, q);
  };
  // ⌘K and Ctrl K, from anywhere but a dialog that keeps what is typed in it (show).
  useEffect(() => {
    const key = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      askFind(() => show("Search"));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const clear = q ? () => search("") : undefined,
    table = (head, rows, none, kind) => (
      <Table {...{ head, rows, none, kind, clear }} />
    ),
    price = (r, after, listed) => (
      <Sum {...{ r, after, listed, money, prod }} />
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
  const all = {
    ...props,
    products,
    orders,
    people,
    today,
    who,
    prod,
    short,
    activeOrders,
    rights,
    rows,
    visit,
    list,
    narrow,
    go: enter,
    order,
    detail,
    person,
    item,
    blank,
    remove,
    table,
    price,
  };
  function content() {
    if (["Documents", "Automations"].includes(tab))
      return (
        <Modules
          key={tab}
          {...{ tab, d, money, send, show, detail, table, who }}
        />
      );
    const Page = {
      Overview,
      Orders: OrdersPage,
      Schedule: SchedulePage,
      "Delivery run": Dispatch,
      Inventory,
      Customers: CustomersPage,
      Settings: SettingsPage,
      Coupons,
    }[tab];
    if (Page) return <Page {...all} />;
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
    return (
      <>
        <Stats {...all} />
        <Reports {...{ d, table, money }} exportCSV={() => exportOrders(all)} />
      </>
    );
  }
  function dialog() {
    if (m === "Import CSV")
      return (
        <CsvImport
          inventory={tab === "Inventory"}
          delivers={!!s.delivery}
          {...{ send, busy, warning }}
        />
      );
    if (x.packing) return <Packing {...all} />;
    if (x.clash)
      return (
        <>
          <p>
            Your change is saved. These {our.bookings} were made before it, and
            nothing about them changed. Agree another time with the {our.person}
            , or keep them as they are.
          </p>
          <ClashList
            list={x.clash}
            open={(id) => detail(orders.find((o) => o.id === id))}
          />
        </>
      );
    if (x.op)
      return (
        <ModuleForm
          {...{ x, d, patch, form, send, submit, money, warning, price }}
        />
      );
    if (m === "Search") return <Search {...all} page />;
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
    if (m === "Customer") return <CustomerForm {...all} />;
    if (m.endsWith("item")) return <ItemForm {...all} />;
    if (m === "New order" || m === "Edit order") return <OrderForm {...all} />;
    const Ask = {
      Payment: Money,
      Refund: Money,
      "Check out": HandOver,
      "Mark delivered": HandOver,
      "Not handed over": NotHandedOver,
      "Add a charge": AddCharge,
      "Lower the price": LowerPrice,
      "Change the return": ChangeReturn,
      "Record deposit": RecordDeposit,
      "Change the date": ChangeDate,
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
    if (m.startsWith("History of #")) return <OrderHistory d={d} x={x} />;
    return <CancelOrder {...all} />;
  }
  const { workspace } = d,
    // The head of a page that says in a sentence what it is for.
    [eyebrow, about] = intro(our)[tab] || [],
    initials = workspace.email.slice(0, 2).toUpperCase(),
    // What the button at the top makes: on two pages something else than an order.
    make = {
      Inventory: ["product", "New item", () => item()],
      Customers: ["customer", `New ${our.person}`, () => person({})],
    }[tab],
    newOrder = may("order") && (
      <button className="primary newOrder" onClick={() => order()}>
        <I.Plus />
        New order
      </button>
    ),
    entry = (n) => {
      const Icon = icons[n];
      return (
        !hidden(n) && (
          <button
            key={n}
            className={on === n ? "selected" : ""}
            aria-current={on === n ? "page" : undefined}
            onClick={() => enter(n)}
          >
            <Icon />
            <span>{titled(n)}</span>
            {n === "Overview" && rows.length > 0 && (
              <b>
                {rows.length}
                <span className="offscreen"> need attention</span>
              </b>
            )}
            {n === "Storefront" && <I.ArrowUpRight size={15} />}
            {n === "Connections" && trouble.length > 0 && (
              <i>
                <span className="offscreen">needs attention</span>
              </i>
            )}
          </button>
        )
      );
    };
  return (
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
        <div className="row between">
          <Logo />
          <small className="eyebrow">Office</small>
        </div>
        <button className="workspace" onClick={() => show("Workspace")}>
          <span className="grow">
            <b>{s.name}</b>
            <small>
              {[townIn(workspace.contact?.address), workspace.plan]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </span>
          <I.ChevronRight />
        </button>
        <nav>
          <small className="eyebrow">Workspace</small>
          {daily.map(entry)}
          <small className="eyebrow">Store and tools</small>
          {setup.map(entry)}
          <button onClick={() => location.assign("/console")}>
            <I.Building2 />
            <span>Business</span>
          </button>
        </nav>
        <div className="person">
          <button className="profile" onClick={() => show("Workspace")}>
            <span className="avatar">{initials}</span>
            <span className="grow">
              <b>{workspace.email}</b>
              <small>{workspace.kind}</small>
            </span>
          </button>
          <button
            className="iconButton"
            aria-label="Sign out"
            title="Sign out"
            disabled={busy}
            onClick={() =>
              mayLeave(props.edits.current) && send({ op: "logout" })
            }
          >
            <I.LogOut />
          </button>
        </div>
      </aside>
      <main>
        <header>
          <Logo tag="office" />
          <button className="identity" onClick={() => show("Workspace")}>
            <span>{s.name}</span>
          </button>
          <Search {...all} />
          <div className="grow" />
          <Live d={d} />
          <button
            className="search"
            aria-label="Search"
            onClick={() => show("Search")}
          >
            <I.Search />
          </button>
          {newOrder}
          <button
            className="portrait"
            aria-label={initials + ", your account"}
            onClick={() => show("Workspace")}
          >
            <span className="avatar">{initials}</span>
          </button>
        </header>
        {/* The page below stays as it is, for whoever goes back to it. */}
        {at && (
          <div className="body orderPage">
            {(halted || standing?.over) && (
              <Standing d={halted ? { workspace: halted } : d} />
            )}
            <Order {...all} />
          </div>
        )}
        <div className="body" hidden={!!at}>
          {(halted ||
            standing?.over ||
            (tab === "Overview" && standing?.soon)) && (
            <Standing d={halted ? { workspace: halted } : d} />
          )}
          {about && (
            <PageHead eyebrow={eyebrow} title={titled(tab)}>
              {about}
            </PageHead>
          )}
          {/* These write their own head, with their buttons. */}
          {!about &&
            !["Overview", "Orders", "Coupons", "Delivery run"].includes(
              tab,
            ) && (
              <div className="row title between">
                <div>
                  <h1>{titled(tab)}</h1>
                </div>
                {/* On a computer the button for an order stands in the head of every page. */}
                {make
                  ? may(make[0]) &&
                    (tab !== "Inventory" || inventory === "Products") && (
                      <button className="primary" onClick={make[2]}>
                        <I.Plus />
                        {make[1]}
                      </button>
                    )
                  : daily.includes(tab) &&
                    !["Documents", "Automations"].includes(tab) &&
                    newOrder}
              </div>
            )}
          {!m && !["Settings", "Delivery run"].includes(tab) && warning}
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
        {["Overview", "Orders", "Schedule", "Customers"].map((n) => {
          const Icon = icons[n];
          return (
            <button
              key={n}
              aria-current={on === n ? "page" : undefined}
              onClick={() => enter(n)}
            >
              <Icon />
              <span>{titled(n)}</span>
              {n === "Overview" && rows.length > 0 && (
                <em>
                  {rows.length}
                  <span className="offscreen"> need attention</span>
                </em>
              )}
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
          // What is asked about an order has its fields in boxes, like the checkout.
          className={/ order$|^(Payment|Refund)$| #\d+$/.test(m) ? "boxes" : ""}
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
    </div>
  );
}
