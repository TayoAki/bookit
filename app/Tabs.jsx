// The bar at the bottom of a store on a phone: Home, the list, the cart and the menu. The one
// that is open has a tinted pill behind its icon. How much is in the cart stands on the cart in
// the head and in the bar above this one, and here it is said to a screen reader. The bar is
// out of the way while a dialog is open or somebody types (home.css).
import * as I from "lucide-react";
import { CartIcon, HouseIcon } from "./parts";
import { useWords } from "./useWords";

// `tabs` are those this store has. `cart` is {n, sum, note, open}: "$425" and "before tax".
export default function Tabs({ at, tabs, href, go, cart }) {
  const our = useWords(),
    all = [
      { view: "home", name: "Home", icon: HouseIcon },
      { view: "rentals", name: our.Goods, icon: I.LayoutGrid },
      { view: "cart" },
      { view: "menu", name: "Menu", icon: I.Menu },
    ].filter((v) => tabs.includes(v.view));
  return (
    <nav
      className="storeTabs"
      aria-label="Main"
      // Four in a row, or three for a store with a short list.
      style={{ "--tabs": all.length }}
    >
      {all.map(({ view, name, icon: Icon }) =>
        view === "cart" ? (
          <button
            key={view}
            type="button"
            className={cart.n ? "filled" : undefined}
            aria-label={
              `Cart (${cart.n})` +
              (cart.n ? `, ${cart.sum}${cart.note && " " + cart.note}` : "")
            }
            onClick={cart.open}
          >
            <span className="tabIcon">
              <CartIcon />
            </span>
            <span className="word">Cart</span>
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
