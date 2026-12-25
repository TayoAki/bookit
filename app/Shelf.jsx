// What the list of a store is made of: which items a search finds, the cards of one heading
// and the field to look for something. The screen around them is Rentals.jsx, a card is in
// Item.jsx, and which headings there are is worked out in lib.js.
import { useRef } from "react";
import * as I from "lucide-react";
import { has } from "./find";
import { useWords } from "./useWords";

// A handful is seen at a glance. Headings and a search would only stand before it.
const FEW = 8;
export const MANY = 20;
// Whether these are enough for headings, and for a screen of their own.
export const headed = (sections) =>
  sections.length > 1 && sections.reduce((n, s) => n + s.list.length, 0) >= FEW;
// How many show at first.
export const FIRST = 30;
// "tents" finds a tent, and "bounce-house" a bounce house.
const found = (q, words) =>
  q
    .replace(/[-\u2010-\u2013]/g, " ")
    .trim()
    .split(/\s+/)
    .every(
      (w) => has(w, words) || (/...s$/i.test(w) && has(w.slice(0, -1), words)),
    );
// What of a list was looked for. What is called that comes before what only mentions it.
export const hitsOf = (list, q) =>
  list
    .filter((v) => found(q, v.words))
    .sort((a, b) => found(q, b.name) - found(q, a.name));

// The cards of a list, the first of them at once, and all when it is `open`. A card is drawn
// only once it is on the page, and the photos of the first ones do not wait.
export function Row({ name, list, open, show }) {
  const box = useRef(),
    shown = open ? list : list.slice(0, FIRST);
  return (
    <>
      <div className="shelf" ref={box}>
        {shown.map((v, i) => v.el(i < 4))}
      </div>
      {shown.length < list.length && (
        <button
          type="button"
          className="allOf"
          onClick={() => {
            show();
            // The button is gone then. The keyboard goes on with the first one it brought.
            requestAnimationFrame(() =>
              box.current.children[FIRST]?.querySelector(".itemName").focus(),
            );
          }}
        >
          Show all {list.length}
          {name && <span className="offscreen"> in {name}</span>}
        </button>
      )}
    </>
  );
}

// The field to look for something, `find` hears what is typed in it.
export function Find({ q, find }) {
  const our = useWords(),
    field = useRef();
  return (
    <div className="find">
      <I.Search aria-hidden="true" />
      <input
        ref={field}
        type="search"
        aria-label="Search"
        placeholder={`Search ${our.goods}`}
        enterKeyHint="search"
        value={q}
        onChange={(e) => find(e.target.value)}
        onKeyDown={(e) => {
          // The list is there already. Enter puts the phone's keyboard away.
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") find("");
        }}
      />
      {q && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            find("");
            field.current.focus();
          }}
        >
          <I.X />
        </button>
      )}
    </div>
  );
}
