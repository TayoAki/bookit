// The staff's app around its pages: the menu, the head, the bar at the bottom of a phone, and
// which dialog is open. page.jsx has the data and saves. Every page and dialog gets all of it, with
// what is worked out here.
import * as I from "lucide-react";
import { shortages } from "./ops";
import { OrderFiles } from "./Photos.jsx";
import { active, asksTimes, date } from "./lib";
import { useMemo } from "react";
import { byPlace } from "./areas";
import Modal from "./Modal";
import { typedOrder } from "./same";
import { requests } from "./waits";
import { workday } from "./cart";
import Standing from "./Standing";
import { fmt } from "./written";
import { Empty, Logo } from "./parts";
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
import OrdersPage, { exportOrders } from "./Orders";
import Order from "./Order";
import { OrderHistory, Packing } from "./OrderPapers";
import OrderForm from "./OrderForm";
import Overview, { Stats } from "./Overview";
import SearchAll, { Requests } from "./Search";
import { SchedulePage } from "./Schedule";
import Inventory from "./Inventory";
import ItemForm from "./ItemForm";
import CustomersPage, { CustomerForm } from "./CustomerForm";
import SettingsPage from "./SettingsForm";
import { names } from "./pages";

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
    filter,
    choose,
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
  } = props;
  // The page of an order belongs to the orders, wherever it was opened.
  const on = at ? "Orders" : tab;
  const { products, orders, people } = d;
  // What orders need and the store will not have.
  const short = useMemo(() => shortages(d), [d]);
  const today = date(),
    who = (o) => people.find((p) => p.id === o.c),
    prod = (id) => products.find((p) => p.id === id),
    activeOrders = orders.filter(active),
    // What waits for the store, here and in "Needs attention". Neither a visitor nor a crew
    // sees any of it.
    waits = requests(d),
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
  const order = (c) => show("New order", blank(today, c || "")),
    detail = (o) => show("Order #" + o.id, o),
    person = (p) => show("Customer", p),
    item = (p) =>
      show(p ? "Edit item" : "New item", p || { stock: 1, visible: true });
  const clear =
      q || filter !== "All"
        ? () => {
            search("");
            choose("All");
          }
        : undefined,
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
    waits,
    pending,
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
    if (["Coupons", "Documents", "Automations"].includes(tab))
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
      Inventory,
      Customers: CustomersPage,
      Settings: SettingsPage,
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
    if (m === "Search") return <SearchAll {...all} />;
    if (m === "Booking requests") return <Requests {...all} />;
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
                  className={on === n ? "selected" : ""}
                  aria-current={on === n ? "page" : undefined}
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
                aria-current={on === n ? "page" : undefined}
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
    </div>
  );
}
