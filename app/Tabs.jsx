// The bar at the bottom of a store on a phone: Home, the list, the cart and the menu. Once
// something is in the cart its tab says how much and what it comes to, so that no second bar
// has to stand on this one. It is out of the way while a dialog is open or somebody types
// (style.css).
import * as I from "lucide-react";
import { useWords } from "./useWords";

// The house with its door open, for the screen that is on: filled in, the usual one hides it.
const HouseOn = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-3.7v-5.6a1 1 0 0 0-1-1h-4.6a1 1 0 0 0-1 1V21H5a2 2 0 0 1-2-2z"
    />
  </svg>
);
// `tabs` are those this store has. `cart` is {n, sum, note, open, off}: "$425" and "before tax".
export default function Tabs({ at, tabs, href, go, cart }) {
  const our = useWords(),
    all = [
      { view: "home", name: "Home", icon: at === "home" ? HouseOn : I.House },
      { view: "rentals", name: our.Goods, icon: I.LayoutGrid },
      { view: "cart" },
      { view: "menu", name: "Menu", icon: I.Menu },
    ].filter((v) => tabs.includes(v.view));
  return (
    <nav
      className={"storeTabs" + (cart?.n ? " filled" : "")}
      aria-label="Main"
      // Four in a row, or three for a store with a short list.
      style={{ "--tabs": all.length }}
    >
      {all.map(({ view, name, icon: Icon }) =>
        view === "cart" ? (
          <button
            key={view}
            type="button"
            className={cart.n ? "cartTab" : ""}
            aria-haspopup="dialog"
            aria-label={
              `Cart (${cart.n})` +
              (cart.n ? `, ${cart.sum}${cart.note && " " + cart.note}` : "")
            }
            onClick={cart.open}
          >
            <span className="tabIcon">
              <I.ShoppingCart />
              {cart.n > 0 && <em>{cart.n}</em>}
            </span>
            <span className="word">{cart.n ? cart.sum : "Cart"}</span>
          </button>
        ) : (
          <a
            key={view}
            href={href(view)}
            aria-current={at === view ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              go(view);
            }}
          >
            <span className="tabIcon">
              <Icon />
            </span>
            <span className="word">{name}</span>
          </a>
        ),
      )}
    </nav>
  );
}
