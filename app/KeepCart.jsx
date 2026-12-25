// The box at checkout: "If I do not finish, email me a link to this cart". Nothing about a
// visitor leaves the page for this before they tick it, and unticking takes it back. What a
// store keeps is in server/carts.mjs.
import { useEffect, useRef, useState } from "react";
import { cartText, validEmail } from "./emails";
import { ownDelivery } from "./cart";
import { fromTab } from "./tab";
const typed = (cart) => (cart.email || "").trim();

// Keeps the cart in the store up to date while the box is ticked, also after the checkout is
// closed, and takes it back when it is unticked, emptied or booked. `cart` has `keep`,
// `email` and `cartId`, and `change` is given the ones to set. `now` says how things stand
// in the store: {how: "saved", email}, {how: "failed"} or {how: "stuck"}, when it could not
// be taken back.
export function useKeptCart(slug, cart, change) {
  const [now, tell] = useState({}),
    // One request after the other, or a cart could arrive after the box was unticked.
    line = useRef(Promise.resolve()),
    turn = useRef(0),
    id = useRef(),
    has = useRef(""), // the cart as the store has it
    sent = useRef(false), // whether the store may have one, answered or not
    trap = useRef();
  const about = JSON.stringify({
      email: typed(cart).toLowerCase(),
      lines: cart.lines.map(({ id, qty }) => ({ id, qty })),
      start: cart.start,
      end: cart.end,
      timed: !!cart.timed,
      fromTime: cart.fromTime,
      toTime: cart.toTime,
      delivery: ownDelivery(cart),
    }),
    full = cart.lines.length > 0,
    ready = !!cart.keep && full && validEmail(typed(cart));
  // Resolves to the answer, false when there is none, or undefined when something newer is
  // on its way: only the newest says how things stand.
  const post = (body) => {
    const mine = ++turn.current,
      done = line.current.then(async () => {
        const r = await fetch("/list", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slug, id: id.current, ...body }),
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) throw Error();
        return r.json();
      });
    line.current = done.catch(() => {});
    return done
      .catch(() => false)
      .then((r) => (mine === turn.current ? r : undefined));
  };
  async function save() {
    id.current = cart.cartId;
    sent.current = true;
    const r = await post({
      op: "cart",
      ...JSON.parse(about),
      website: trap.current?.value,
    });
    if (r) {
      has.current = about;
      id.current = r.id;
      if (!cart.cartId) change({ cartId: r.id });
      tell({ how: "saved", email: typed(cart) });
    } else if (r === false) tell({ how: "failed" });
  }
  async function drop() {
    const r = await post({ op: "cartDrop" });
    if (r) {
      has.current = "";
      sent.current = false;
      tell({});
    } else if (r === false && full) {
      // The box shows what is true in the store.
      change({ keep: true });
      tell({ how: "stuck" });
    }
  }
  // After a reload the page still knows of a cart that it sent before.
  useEffect(() => {
    const was = slug && fromTab(slug).cart;
    if (!was?.keep) return;
    id.current = was.cartId;
    sent.current = true;
  }, [slug]);
  useEffect(() => {
    if (sent.current && (!cart.keep || !full)) {
      drop();
      return;
    }
    if (!ready || about === has.current) return;
    const timer = setTimeout(save, sent.current ? 1500 : 300);
    return () => clearTimeout(timer);
  }, [!!cart.keep, ready, full, about]);
  return { now, trap };
}

export default function KeepCart({ v, cart, change, kept: { now, trap } }) {
  const known = validEmail(typed(cart));
  if (!cart.keep && !known) return null;
  return (
    <div className="keepCart">
      <label className="check">
        <input
          type="checkbox"
          checked={!!cart.keep}
          aria-describedby="keptHow"
          onChange={(e) =>
            change({
              keep: e.target.checked,
              // One name for it from the start, so that it can be taken back even when the
              // answer got lost. Without HTTPS a browser makes none, and the store does.
              cartId: cart.cartId || crypto.randomUUID?.(),
            })
          }
        />
        {cartText}
      </label>
      {/* Hidden from people. A robot that fills in every field gives itself away. */}
      <input
        ref={trap}
        className="offscreen"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />
      <small id="keptHow">
        One email from {v.from}, about {v.hours}{" "}
        {v.hours === 1 ? "hour" : "hours"} later. You are not added to any list.
      </small>
      <p role="status">
        {cart.keep &&
          (!known
            ? "Type your full email above first."
            : {
                saved: `Saved. We will write to ${now.email} once if you do not book.`,
                failed: "We could not save your cart. You can still book.",
                stuck:
                  "We could not take that back. Check your connection, then untick it again.",
              }[now.how])}
      </p>
    </div>
  );
}
