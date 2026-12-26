// The list of a store: the dates it is for, a search, the categories, which show one of them at
// a time, and the cards. It is a screen of its own, and on Home it stands `inside` the page:
// on a computer below the tiles, on a phone where a store has too little for a second screen.
import { useDeferredValue, useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { Find, MANY, Row, headed, hitsOf } from "./Shelf";
import { calm } from "./here";
import { useWords } from "./useWords";

// `sections` are those of listwork.jsx. `category` is the one that shows and `choose` changes
// it. `line` are the dates with the way to change them and `note` what is wrong with them.
// `dated` is whether somebody chose them, `askNow` opens the calendar. `memo` keeps what was
// looked for until somebody comes back.
export default function Rentals(props) {
  const { sections, category, choose, line, note, memo } = props,
    { dated, askNow, inside } = props,
    our = useWords(),
    [q, type] = useState(memo.current.q || ""),
    // What is not free on the dates is out of the way until somebody asks for it.
    [all, showAll] = useState(!!memo.current.all),
    asked = useDeferredValue(q).trim(),
    row = useRef(),
    grouped = headed(sections),
    every = sections.flatMap((s) => s.list),
    many = grouped || every.length >= MANY,
    // One that is not there any more, from an old link, is all of them.
    one = sections.find((s) => s.name === category),
    wanted = asked ? hitsOf(every, asked) : one ? one.list : every,
    // On days the store does not take nothing is free, and an empty list would say less than
    // the reason above it.
    sorts = dated && many && every.some((v) => !v.gone),
    free = wanted.filter((v) => !v.gone),
    taken = wanted.filter((v) => v.gone),
    // Before there are dates nothing is taken, and the owner's order stands.
    shown = !dated ? wanted : sorts && !all ? free : [...free, ...taken],
    hidden = wanted.length - shown.length,
    count = (n) =>
      our.goods === our.bookings
        ? our.count(n, "booking")
        : our.count(n, "thing"),
    find = (v) => {
      memo.current.q = v;
      type(v);
    },
    pick = (name) => {
      if (q) find("");
      choose(name);
    },
    see = (v) => {
      memo.current.all = v;
      showAll(v);
    },
    // A long list shows its first ones, until somebody asks for this one.
    name = asked ? "?" + asked : one?.name || "",
    [long, unfold] = useState(memo.current.long);
  // Back from an item, whoever works with the keyboard goes on where they were.
  useEffect(() => {
    const { opened } = memo.current;
    memo.current.opened = 0;
    if (opened)
      document
        .querySelector(`[data-item="${opened}"] .itemName`)
        ?.focus({ preventScroll: true });
  }, []);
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
  const Title = inside ? "h2" : "h1";
  return (
    <div
      className={
        "catalog" + (inside ? "" : " alone") + (asked ? " searching" : "")
      }
    >
      {inside !== "bare" && (
        <div className="listTitle">
          <p className="eyebrow">{our.Goods}</p>
          <Title>Find your favorites</Title>
        </div>
      )}
      {line}
      {note}
      {many && <Find q={q} find={find} />}
      {grouped && (
        <nav className="chips" aria-label="Categories" ref={row}>
          {[{ name: "" }, ...sections].map(({ name }) => (
            <button
              type="button"
              key={name}
              className="chip"
              aria-current={
                !asked && name === (one?.name || "") ? "true" : undefined
              }
              onClick={() => pick(name)}
            >
              {name || "All " + our.goods}
            </button>
          ))}
        </nav>
      )}
      {many && (
        <div className="row between listCount">
          <p role="status">
            {!asked
              ? count(shown.length)
              : wanted.length
                ? `${count(shown.length)} for “${asked}”`
                : `Nothing for “${asked}”. Try another word.`}
          </p>
          {sorts && (
            <span className="listWhich">
              <select
                aria-label="Which ones to show"
                value={all ? "all" : ""}
                onChange={(e) => see(!!e.target.value)}
              >
                <option value="">Available only</option>
                <option value="all">Show all</option>
              </select>
            </span>
          )}
        </div>
      )}
      {/* The names of the items are headings one step below this. */}
      {!inside && (
        <h2 className="offscreen">
          {asked ? "Search results" : one?.name || "All " + our.goods}
        </h2>
      )}
      <Row
        name={asked ? "" : one?.name}
        list={shown}
        open={long === name}
        show={() => {
          memo.current.long = name;
          unfold(name);
        }}
      />
      {sorts && hidden > 0 && (
        <p className="listMore">
          {shown.length
            ? `${count(hidden)} more ${hidden === 1 ? "is" : "are"} taken on your dates.`
            : wanted.length === 1
              ? "It is taken on your dates."
              : "All of them are taken on your dates."}
          <button type="button" className="link" onClick={() => see(true)}>
            Show {hidden === 1 ? "it" : "them"}
          </button>
          {!shown.length && (
            <button type="button" className="link" onClick={askNow}>
              Choose other dates
            </button>
          )}
        </p>
      )}
    </div>
  );
}
