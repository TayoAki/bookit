// The first screen of a store on a phone: its photo with the headline on it, one button for
// the dates, and what it offers as tiles, a photo with the name and the lowest price. Wide
// screens show the same tiles above the list (Storefront.jsx).
import { useLayoutEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { forStore } from "./photos";
import { headlineSize } from "./shop";
import { Cut } from "./Short";
import { useWords } from "./useWords";

// A photo that did not arrive leaves the colored ground and no broken picture.
function Photo({ v, ...rest }) {
  const [lost, lose] = useState("");
  return (
    v &&
    lost !== v.src && (
      <img alt="" src={v.src} onError={() => lose(v.src)} {...rest} />
    )
  );
}
// How many tiles stand side by side: all of them if they can, else as many as leave the fewest
// places empty in the last row.
const across = (n, most) =>
  n <= most
    ? n
    : [0, 1, 2]
        .map((v) => most - v)
        .sort((a, b) => ((a - (n % a)) % a) - ((b - (n % b)) % b))[0];
// `list` is [{name, photo, from}]. A tile is a link, so that it can also be opened in a tab
// of its own, and `open(i)` is what a press does.
export function Tiles({ list, href, open }) {
  return (
    <nav
      className="categories"
      aria-label="Categories"
      style={{
        "--across": across(list.length, 6),
        "--tablet": across(list.length, 4),
      }}
    >
      {list.map(({ name, photo, from }, i) => (
        <a
          key={name}
          className="category"
          href={href(name)}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            open(i);
          }}
        >
          <Photo
            v={photo && { ...photo, src: photo.small }}
            {...(photo && forStore(photo))}
            sizes="(max-width: 720px) 47vw, 220px"
            draggable={false}
          />
          <span>
            <b>{name}</b>
            {from && <small>From {from}</small>}
          </span>
          <I.ChevronRight aria-hidden="true" />
        </a>
      ))}
    </nav>
  );
}

// The last word stands alone, for the line that a theme draws under it.
const Headline = ({ children }) => {
  const [, before, last] = children.trim().match(/^(.*\s)?(\S+)$/s) || [];
  return last ? (
    <>
      {before}
      <span>{last}</span>
    </>
  ) : (
    children
  );
};
// The photo and the headline. A `cover` was chosen for this and fills the width. The photo of
// an item has the item in its middle, so it stands to the right, where the headline is not.
export function Cover({ eyebrow, title, photo, cover, children }) {
  const { size, wide } = headlineSize(title),
    box = useRef(),
    words = useRef();
  // The photo begins where the words end. How wide they are is known once they are set, and
  // changes with the letters of the store's font.
  useLayoutEffect(() => {
    const all = document.createRange(),
      see = () => {
        const { left, width } = box.current.getBoundingClientRect();
        all.selectNodeContents(words.current);
        box.current.style.setProperty(
          "--till",
          ((all.getBoundingClientRect().right - left) / width) * 100 + "%",
        );
      },
      sizes = new ResizeObserver(see);
    see();
    sizes.observe(words.current);
    document.fonts?.ready.then(() => box.current && see());
    return () => sizes.disconnect();
  }, [title]);
  return (
    <section
      ref={box}
      className={
        "front" +
        (cover ? " whole" : photo ? "" : " plain") +
        (wide ? " wide" : "")
      }
    >
      <Photo
        key={cover || photo?.src}
        v={cover ? { src: "/files?id=" + cover } : photo}
        fetchPriority="high"
        draggable={false}
      />
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 ref={words} style={{ "--size": size + "vw" }}>
        <Headline>{title}</Headline>
      </h1>
      {children}
    </section>
  );
}
// What a phone shows until the store is there: the shapes of its screen, without a word. A
// computer, and a store inside another website, say that it loads (shop.css).
export const Waiting = () => (
  <div className="waiting" aria-hidden="true">
    <i className="waitPhoto" />
    <i className="waitButton" />
    <i className="waitHead" />
    <div>
      {Array.from({ length: 6 }, (_, i) => (
        <i key={i} />
      ))}
    </div>
    <nav>
      {Array.from({ length: 4 }, (_, i) => (
        <i key={i} />
      ))}
    </nav>
  </div>
);
// The way to the calendar: what it is for, or the dates somebody chose.
export const DatesButton = ({ dates, ask }) => (
  <button type="button" className="primary askDates" onClick={ask}>
    <I.CalendarDays aria-hidden="true" />
    {dates ? (
      <>
        <b>{dates}</b>
        <span>Change</span>
      </>
    ) : (
      <>
        <b>Check availability</b>
        <I.ArrowRight aria-hidden="true" />
      </>
    )}
  </button>
);
// What a booking costs beside the items and when somebody is there, in one card: a line each.
// `facts` is [{icon, text}].
export function Facts({ facts, message, more }) {
  return (
    <section className="calm" aria-label="Delivery, deposit and hours">
      <ul>
        {facts.map(({ icon: Icon, text }) => (
          <li key={text}>
            <Icon aria-hidden="true" /> {text}
          </li>
        ))}
      </ul>
      {message && <Cut>{message}</Cut>}
      <button type="button" onClick={more}>
        More about us and how it works <I.ChevronRight aria-hidden="true" />
      </button>
    </section>
  );
}
// "Explore rentals", the tiles, and the way to all of it.
export function Explore({ all, children }) {
  const our = useWords();
  return (
    <section className="explore">
      <div className="row between">
        <h2>Explore {our.goods}</h2>
        {all}
      </div>
      {children}
    </section>
  );
}
