// The list of a store as a screen of its own on a phone. The dates and the search stay at the
// top, and under them the categories, which show one of them at a time: so a long list
// becomes a few short ones. The page itself scrolls, not a box in it.
import { useDeferredValue, useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { ALONE, FIRST, Find, MANY, Row, Said, hitsOf } from "./Shelf";
import { calm } from "./here";
import { useWords } from "./useWords";

// `sections` are those of Shelf.jsx. `category` is the one in the address and `choose` changes
// it. `dates` is the button to the calendar and `note` what is wrong with them. `memo` keeps
// what was looked for until somebody comes back.
export default function Rentals(props) {
  const { sections, category, choose, dates, note, memo } = props,
    our = useWords(),
    [q, type] = useState(memo.current || ""),
    asked = useDeferredValue(q).trim(),
    row = useRef(),
    all = sections.flatMap((s) => s.list),
    hits = asked && hitsOf(all, asked),
    // One that is not there any more, from an old link, is all of them.
    one = sections.find((s) => s.name === category),
    findable = all.length >= MANY,
    find = (v) => {
      memo.current = v;
      type(v);
      scrollTo({ top: 0, behavior: "instant" });
    },
    pick = (name) => {
      if (q) find("");
      choose(name);
    };
  // The chip that is on stays in view.
  useEffect(() => {
    const box = row.current,
      on = box?.querySelector("[aria-current]");
    on &&
      box.scrollTo({
        left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2,
        behavior: calm() ? "instant" : "smooth",
      });
  }, [category]);
  return (
    <div className="rentals">
      <h1 className="offscreen">{our.Goods}</h1>
      <div className={"rentalsTop" + (q ? " typed" : "")}>
        <div className="titleBar">
          {dates}
          {findable && <Find q={q} find={find} />}
        </div>
        <nav className="chips" aria-label="Categories" ref={row}>
          {[{ name: "" }, ...sections].map(({ name }) => (
            <button
              type="button"
              key={name}
              aria-current={
                !asked && name === (one?.name || "") ? "true" : undefined
              }
              onClick={() => pick(name)}
            >
              {name || "All"}
            </button>
          ))}
        </nav>
      </div>
      {note}
      {findable && <Said {...{ asked, hits }} />}
      <div className="catalog">
        {asked ? (
          <Row key="found" list={hits} first={ALONE} />
        ) : (
          (one ? [one] : sections).map((s) => (
            <section key={s.name}>
              <h2>
                {s.name} <span className="howMany">{s.list.length}</span>
              </h2>
              <Row name={s.name} list={s.list} first={one ? ALONE : FIRST} />
            </section>
          ))
        )}
      </div>
    </div>
  );
}
// The dates in the title bar: the ones somebody chose, or the way to choose.
export const DatesPill = ({ dates, ask }) => (
  <button type="button" className="datesPill" onClick={ask}>
    <I.CalendarDays aria-hidden="true" />
    <b>{dates || "Choose your date"}</b>
    <I.ChevronDown aria-hidden="true" />
  </button>
);
