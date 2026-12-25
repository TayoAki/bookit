// The staff's app around its pages: the menu, the head, the bar at the bottom of a phone, and
// which dialog is open. page.jsx has the data and saves. Every page and dialog gets all of it, with
// what is worked out here.
import * as I from "lucide-react";
import { shortages } from "./ops";
import { OrderFiles } from "./Photos.jsx";
import { active, asksTimes, date } from "./lib";
import { useMemo } from "react";
import { byPlace, townIn } from "./areas";
import Modal from "./Modal";
import { typedOrder } from "./same";
import { requests, todo } from "./waits";
import { workday } from "./cart";
import Standing from "./Standing";
import { fmt } from "./written";
import { Empty, Logo, PageHead, Pill } from "./parts";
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
    pending = waits.store.length + waits.quotes.length,
    // The rows of "Needs attention". Their number stands at Overview in the menu.
    attention = useMemo(() => todo(d, { short, trouble }), [d]);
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
    attention,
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
      "Delivery run": SchedulePage,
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
  const { workspace } = d,
    // The head of a page that says in a sentence what it is for.
    [eyebrow, about] = intro(our)[tab] || [],
    initials = workspace.email.slice(0, 2).toUpperCase(),
    // What a visitor of the store meets now.
    [state, how] = workspace.privateStore
      ? ["Store private", "quiet"]
      : standing?.over
        ? ["Store closed", "bad"]
        : s.open
          ? ["Store live", "good"]
          : ["Bookings paused", "warn"],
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
            onClick={() => go(n)}
          >
            <Icon />
            <span>{titled(n)}</span>
            {n === "Overview" && attention.length > 0 && (
              <b>
                {attention.length}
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
          <button className="search" onClick={() => show("Search", { q: "" })}>
            <I.Search />{" "}
            <span>
              Search orders, {our.people}, {our.things}…
            </span>
            <kbd aria-hidden="true">⌘ K</kbd>
          </button>
          <button
            className="storeState"
            title="Open the store in a new tab"
            onClick={() => go("Storefront")}
          >
            <Pill kind={how} dot>
              {state}
            </Pill>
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
          {(halted || standing?.over || tab === "Overview") && (
            <Standing d={halted ? { workspace: halted } : d} />
          )}
          {about && (
            <PageHead eyebrow={eyebrow} title={titled(tab)}>
              {about}
            </PageHead>
          )}
          {!about && tab !== "Coupons" && (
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
              {tab === "Orders" && (
                <button
                  className="requests"
                  aria-label={
                    "Booking requests" +
                    (pending ? ", " + pending + " waiting" : "")
                  }
                  onClick={() => show("Booking requests")}
                >
                  <I.Inbox />
                  Booking requests
                  {pending > 0 && <em>{pending}</em>}
                </button>
              )}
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
        {["Overview", "Orders", "Schedule", "Customers"].map((n) => {
          const Icon = icons[n];
          return (
            <button
              key={n}
              aria-current={on === n ? "page" : undefined}
              onClick={() => go(n)}
            >
              <Icon />
              <span>{titled(n)}</span>
              {n === "Overview" && attention.length > 0 && (
                <em>{attention.length}</em>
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
