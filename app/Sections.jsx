// The list of a store page, on the owner's side: the line under the name of an item and the
// heading it stands under, in its form, and the order of the headings, in Settings. Which
// items end up under which heading is worked out in lib.js.
import { useState } from "react";
import * as I from "lucide-react";
import {
  BRIEF,
  headingKey,
  headingsOf,
  isUnsorted,
  sectionsOf,
  unsortedName,
} from "./lib";
import { useNewer } from "./Unsaved";

// In the form of an item. The category of one nobody sorted is empty here: what Relay keeps
// for it then is no heading, so an owner who types that very word is told.
export function ListFields({ x, s, products }) {
  const [typed, type] = useState(""),
    hidden = s.sections?.hide;
  return (
    <>
      <label>
        Short facts
        <input
          name="brief"
          maxLength={BRIEF}
          placeholder="13 x 13 ft · up to 8 children · needs an outlet"
          defaultValue={x.brief}
        />
        <small>
          One line under the name in your store: the size, how many it is for
          and what it needs.
        </small>
      </label>
      <label>
        Category
        <input
          name="category"
          list="categories"
          placeholder="Tables and chairs"
          defaultValue={isUnsorted(x.category) ? "" : x.category}
          onChange={(e) => type(e.target.value)}
        />
        <datalist id="categories">
          {headingsOf(products).map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        <small>
          {hidden
            ? "For your own lists. Your store shows no headings now."
            : `Heading in your store. Left empty, it comes last, under “${unsortedName(s)}”.`}
        </small>
        {!hidden && typed.trim() && isUnsorted(typed) && (
          <small role="status">
            For Relay “{typed.trim()}” is the same as empty. Choose another name
            to give it a heading of its own.
          </small>
        )}
      </label>
    </>
  );
}

// Settings, Storefront and checkout: whether there are headings, and which comes first.
export function SectionSettings({ s, products }) {
  const load = () => ({
      hide: !!s.sections?.hide,
      order: s.sections?.order || [],
    }),
    [value, set] = useState(load),
    [said, say] = useState("");
  useNewer(s.sections, value, load, set);
  // As the store has them. A heading over hidden items only is not there yet and comes after.
  const by = (list, order) =>
      sectionsOf(list, { ...s, sections: { hide: false, order } }),
    shown = by(
      products.filter((p) => p.visible),
      value.order,
    ),
    all = by(products, [...value.order, ...shown.map((v) => v.name)]),
    rows = all.filter((v) => !isUnsorted(v.items[0].category)),
    rest = all.find((v) => isUnsorted(v.items[0].category));
  // The variations of an item are one entry in the store.
  const count = ({ items }) => {
    const n = new Set(
      items.filter((p) => p.visible).map((p) => p.family || p.id),
    ).size;
    return n ? n + (n === 1 ? " item" : " items") : "Nothing listed yet";
  };
  const move = (i, step, button) => {
    const order = rows.map((v) => v.name);
    order.splice(i + step, 0, ...order.splice(i, 1));
    set({ ...value, order });
    say(`${rows[i].name} is number ${i + step + 1} of ${rows.length} now.`);
    // At either end of the list this button is off, and the other one takes over.
    setTimeout(
      () =>
        button.disabled &&
        button.parentElement.querySelector("button:enabled")?.focus(),
    );
  };
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={!value.hide}
          onChange={(e) => set({ ...value, hide: !e.target.checked })}
        />
        Group items by category
      </label>
      {!value.hide &&
        (all.length < 2 ? (
          <small>
            Your store shows headings once your items have two categories or
            more. You choose the category in the form of an item, in Inventory.
          </small>
        ) : (
          <>
            <small>
              Each category is a heading in your store. Put first what most
              people look for.
            </small>
            <ol className="headings">
              {rows.map((v, i) => (
                <li key={headingKey(v.name)}>
                  <span>
                    <b>{v.name}</b>
                    <small>{count(v)}</small>
                  </span>
                  <button
                    type="button"
                    aria-label={"Move " + v.name + " up"}
                    disabled={!i}
                    onClick={(e) => move(i, -1, e.currentTarget)}
                  >
                    <I.ArrowUp />
                  </button>
                  <button
                    type="button"
                    aria-label={"Move " + v.name + " down"}
                    disabled={i === rows.length - 1}
                    onClick={(e) => move(i, 1, e.currentTarget)}
                  >
                    <I.ArrowDown />
                  </button>
                </li>
              ))}
              {rest && (
                <li>
                  <span>
                    <b>{rest.name}</b>
                    <small>
                      {count(rest)}. Always last: what has no category yet.
                    </small>
                  </span>
                </li>
              )}
            </ol>
            <span role="status" className="unseen">
              {said}
            </span>
          </>
        ))}
      <input type="hidden" name="sections" value={JSON.stringify(value)} />
    </>
  );
}
