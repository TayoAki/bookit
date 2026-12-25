// The list of a store page: what it offers under its headings, a strip that leads to them and
// a search. What an entry looks like is in Item.jsx, which headings there are in lib.js.
import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import * as I from "lucide-react";
import { has } from "./find";
import { calm } from "./here";
import { useWords } from "./useWords";

// A handful is seen at a glance. Headings and a search would only stand before it.
const FEW = 8;
export const MANY = 20;
// Whether these are enough for headings, or on a phone for a screen of their own.
export const headed = (sections) =>
  sections.length > 1 && sections.reduce((n, s) => n + s.list.length, 0) >= FEW;
// How many of a heading show at first, and how many of a list without headings.
export const FIRST = 12,
  ALONE = 30;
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

// The entries of one heading, the first of them at once and the others when asked for.
export function Row({ name, list, first }) {
  const [open, show] = useState(false),
    box = useRef(),
    shown = open ? list : list.slice(0, first);
  return (
    <>
      <div className="shelf" ref={box}>
        {shown.map((v) => v.el)}
      </div>
      {shown.length < list.length && (
        <button
          type="button"
          className="allOf"
          onClick={() => {
            show(true);
            // The button is gone then. The keyboard goes on with the first one it brought.
            requestAnimationFrame(() =>
              box.current.children[first]?.querySelector(".itemName").focus(),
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
        placeholder={`Search ${our.things}`}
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
// What a search came to, in words.
export const Said = ({ asked, hits }) => {
  const our = useWords();
  return (
    <p role="status" className={asked ? "" : "offscreen"}>
      {!asked
        ? ""
        : hits.length
          ? `${our.count(hits.length, "thing")} for “${asked}”`
          : `Nothing for “${asked}”. Try another word.`}
    </p>
  );
};

// `sections` are [{name, list}], and `list` holds {name, words, el}: what an entry is found by
// and the entry itself. The search is kept here, so that a letter does not work out the price
// and the stock of every item again. `before` stands above the strip and may lead to a heading:
// `before(go)`, with go(i).
export default function Shelf({ sections, before }) {
  const [q, type] = useState(""),
    asked = useDeferredValue(q).trim(),
    box = useRef(),
    strip = useRef(),
    heads = useRef([]),
    // The heading that was pressed, until the page has come to rest at it, and one that waits
    // for the search to be over.
    aim = useRef(null),
    next = useRef(null),
    [now, at] = useState(0),
    all = sections.flatMap((s) => s.list),
    grouped = headed(sections),
    findable = all.length >= MANY,
    hits = asked && hitsOf(all, asked),
    to = (el, behavior) =>
      el.scrollIntoView({
        block: "start",
        behavior: calm() ? "instant" : behavior,
      }),
    go = (i) => {
      const head = heads.current[i];
      if (!head) {
        next.current = i;
        return type("");
      }
      aim.current = i;
      at(i);
      // A browser that does not say when it came to rest.
      setTimeout(() => (aim.current = null), 1500);
      head.focus({ preventScroll: true });
      to(head, "smooth");
    };
  useEffect(() => {
    if (asked || next.current == null) return;
    go(next.current);
    next.current = null;
  }, [asked]);
  // Which heading the visitor is under.
  useEffect(() => {
    if (!grouped) return;
    let frame;
    const look = () => {
        frame = 0;
        const line = strip.current.getBoundingClientRect().bottom + 24,
          tops = heads.current.map((el) =>
            el ? el.getBoundingClientRect().top : Infinity,
          );
        at(
          aim.current ??
            Math.max(
              0,
              tops.findLastIndex((y) => y <= line),
            ),
        );
      },
      moved = () => (frame ||= requestAnimationFrame(look)),
      rested = () => (aim.current = null);
    look();
    window.addEventListener("scroll", moved, { passive: true });
    window.addEventListener("scrollend", rested);
    window.addEventListener("wheel", rested, { passive: true });
    window.addEventListener("touchmove", rested, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", moved);
      window.removeEventListener("scrollend", rested);
      window.removeEventListener("wheel", rested);
      window.removeEventListener("touchmove", rested);
    };
  }, [grouped, sections.length, !!asked]);
  // Its button stays in view, also when the strip comes back after a search, unless the
  // keyboard is on another one.
  const reveal = useRef();
  reveal.current = (behavior) => {
    const row = strip.current?.querySelector(".groupRow"),
      on = row?.querySelector(":focus-visible") || row?.children[now];
    on?.offsetWidth &&
      row.scrollTo({
        left:
          on.offsetLeft -
          row.offsetLeft -
          (row.clientWidth - on.offsetWidth) / 2,
        behavior: calm() ? "instant" : behavior,
      });
  };
  useEffect(() => reveal.current("smooth"), [now]);
  // Where the strip does not fit, the last heading in view is cut in the middle: nobody would
  // look for more behind one that ends at the edge.
  useLayoutEffect(() => {
    const row = strip.current?.querySelector(".groupRow");
    if (!row) return;
    const fit = () => {
      for (let gap = 0; gap < 24; gap += 2) {
        row.style.columnGap = gap + "px";
        const wide = row.clientWidth;
        if (row.scrollWidth <= wide) return (row.style.columnGap = "");
        const cut = [...row.children].find(
          (v) => v.offsetLeft - row.offsetLeft + v.offsetWidth > wide,
        );
        const part =
          (wide - (cut.offsetLeft - row.offsetLeft)) / cut.offsetWidth;
        if (part > 0.3 && part < 0.75) return;
      }
      row.style.columnGap = "";
    };
    fit();
    const seen = new ResizeObserver(() => {
      fit();
      reveal.current("instant");
    });
    seen.observe(row);
    document.fonts?.ready.then(fit);
    return () => seen.disconnect();
  }, [grouped, sections.map((s) => s.name).join("\n")]);
  const find = (v) => {
    // The list gets shorter while they type. It starts below the strip, not above it.
    if (v && !q && box.current.getBoundingClientRect().top < 0)
      to(box.current, "instant");
    type(v);
  };
  return (
    <div className={"catalog" + (asked ? " searching" : "")} ref={box}>
      {grouped && before?.(go)}
      {(grouped || findable) && (
        <div className={"groups" + (q ? " typed" : "")} ref={strip}>
          {findable && <Find q={q} find={find} />}
          {grouped && (
            <nav className="groupRow" aria-label="Categories">
              {sections.map((s, i) => (
                <button
                  type="button"
                  key={s.name}
                  aria-current={!asked && i === now ? "true" : undefined}
                  onClick={() => go(i)}
                >
                  {s.name}
                </button>
              ))}
            </nav>
          )}
        </div>
      )}
      {findable && <Said {...{ asked, hits }} />}
      {asked ? (
        <Row key="found" list={hits} first={ALONE} />
      ) : grouped ? (
        sections.map((s, i) => (
          <section key={s.name}>
            <h2 tabIndex={-1} ref={(el) => void (heads.current[i] = el)}>
              {s.name} <span className="howMany">{s.list.length}</span>
            </h2>
            <Row name={s.name} list={s.list} first={FIRST} />
          </section>
        ))
      ) : (
        <Row key="all" list={all} first={ALONE} />
      )}
    </div>
  );
}
