// Finding an order, somebody or an item from anywhere (seek.js): as a field in the head of a
// computer, and on a phone as a page of its own. The arrow keys go through what is found.
import * as I from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { find } from "./seek";
import { Sheet } from "./icons";
import { Empty, Pill } from "./parts";

const field = "findAnything";
// ⌘K on a Mac and Ctrl K elsewhere: the field in the head, where it is there to type in, or else
// `open`, which shows the page.
export function askFind(open) {
  const el = document.getElementById(field);
  if (!el?.offsetParent || document.querySelector("dialog[open]"))
    return open();
  el.focus();
  el.select();
}
const mac = () => /Mac|iPhone|iPad/.test(navigator.platform);
const icons = { orders: Sheet, people: I.User, items: I.Box };
// `page` is the one that fills a phone.
export default function Search({ d, our, rights, visit, go, page }) {
  const [text, type] = useState(""),
    [open, show] = useState(false),
    [at, move] = useState(0),
    // Only the browser knows which keys the computer has.
    [keys, name] = useState(""),
    box = useRef(),
    // With many orders the letters come first, and what they find a moment later.
    typed = useDeferredValue(text),
    { groups, none } = useMemo(
      () => find(d, typed, rights),
      [d, typed, rights.kind],
    );
  useEffect(() => name(mac() ? "⌘ K" : "Ctrl K"), []);
  useEffect(() => {
    if (!open || page) return;
    const away = (e) => !box.current?.contains(e.target) && show(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const leave = () => {
      type("");
      show(false);
      box.current?.querySelector("input").blur();
    },
    rows = groups.flatMap((g) => [
      ...g.rows.map((r) => ({ ...r, group: g, on: () => visit(r.open) })),
      ...(g.count > g.rows.length && g.key !== "items"
        ? [
            {
              key: "all-" + g.key,
              group: g,
              title:
                g.key === "orders"
                  ? `All ${g.count} orders`
                  : "All " + our.count(g.count, "person"),
              on: () => go(g.key === "orders" ? "Orders" : "Customers", text),
            },
          ]
        : []),
    ]),
    chosen = Math.min(at, rows.length - 1),
    take = (r) => {
      leave();
      r.on();
    },
    listed = (page || open) && typed.trim() !== "";
  useEffect(() => {
    if (listed)
      document.getElementById("found-" + chosen)?.scrollIntoView({
        block: "nearest",
      });
  }, [chosen]);
  return (
    <div className={page ? "finder page" : "finder"} ref={box}>
      <label>
        <I.Search aria-hidden="true" />
        <input
          id={page ? undefined : field}
          data-focus={page ? "" : undefined}
          type="search"
          role="combobox"
          aria-label={`Search orders, ${our.people} and inventory`}
          aria-expanded={listed}
          aria-controls={listed ? "found" : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            listed && rows.length ? "found-" + chosen : undefined
          }
          autoComplete="off"
          placeholder={`Search orders, ${our.people}, inventory…`}
          value={text}
          onFocus={() => show(true)}
          onChange={(e) => {
            type(e.target.value);
            show(true);
            move(0);
          }}
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step && rows.length) {
              e.preventDefault();
              show(true);
              move((chosen + step + rows.length) % rows.length);
            } else if (e.key === "Enter" && listed && rows[chosen]) {
              e.preventDefault();
              take(rows[chosen]);
            } else if (e.key === "Escape" && !page) {
              // The first press clears, the next leaves.
              e.preventDefault();
              if (text) type("");
              else leave();
            } else if (e.key === "Tab") show(false);
          }}
        />
        {!page && keys && !text && <kbd aria-hidden="true">{keys}</kbd>}
      </label>
      {listed && (
        <div className="found">
          {none ? (
            <Empty>Nothing found for “{typed.trim()}”.</Empty>
          ) : (
            <ul id="found" role="listbox" aria-label="What was found">
              {rows.map((r, i) => {
                const Icon = icons[r.group.key];
                return (
                  <li
                    key={r.key}
                    id={"found-" + i}
                    role="option"
                    aria-selected={i === chosen}
                    onPointerMove={() => i !== chosen && move(i)}
                    onClick={() => take(r)}
                  >
                    {rows[i - 1]?.group !== r.group && (
                      <h3 aria-hidden="true">{r.group.label}</h3>
                    )}
                    <div>
                      <span className="iconBox">
                        <Icon aria-hidden="true" />
                      </span>
                      <span className="grow">
                        <b>{r.title}</b>
                        {r.line && <small>{r.line}</small>}
                      </span>
                      {r.pill && <Pill kind={r.pill.kind}>{r.pill.text}</Pill>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {page && !listed && (
        <p>
          Type an order number, a name, a phone number, a street or the name of{" "}
          {our.a("thing")}.
        </p>
      )}
    </div>
  );
}
