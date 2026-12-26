// The first screen of a store: its photo with the headline on it and the way to the dates, and
// what it offers as tiles, a photo with the name and the lowest price. On a phone the dates
// have a screen of their own (Dates.jsx), on a computer their fields stand in the photo.
import { useState } from "react";
import * as I from "lucide-react";
import { Pill } from "./parts";
import { forCover, forStore } from "./photos";
import { softly } from "./shop";
import { Cut } from "./Short";
import { useWords } from "./useWords";

// A photo that did not arrive leaves the colored ground and no broken picture.
function Photo({ v, ...rest }) {
  const [lost, lose] = useState("");
  return (
    v &&
    lost !== v.src && (
      <img alt="" {...v} onError={() => lose(v.src)} {...rest} />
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
            v={photo && forStore(photo)}
            sizes="(max-width: 720px) 47vw, 280px"
            draggable={false}
          />
          <span>
            <b>{softly(name)}</b>
            {from && <small>From {from}</small>}
          </span>
        </a>
      ))}
    </nav>
  );
}

// The photo card. `cover` was chosen for this, `photo` is one of an item. `eyebrow`, `title`
// and `intro` are the owner's words, and `children` what stands under them in the photo.
export function Cover(props) {
  const { eyebrow, title, intro, photo, cover, children } = props;
  return (
    <section className={"front" + (cover || photo ? "" : " plain")}>
      <Photo
        key={cover || photo?.src}
        v={cover ? forCover(cover) : photo && { src: photo.src }}
        fetchPriority="high"
        draggable={false}
      />
      <div className="frontWords">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1
          style={{
            "--long": Math.max(...title.split(/\s/).map((v) => v.length)),
          }}
        >
          {title}
        </h1>
        {intro && <Cut>{intro}</Cut>}
      </div>
      {children}
    </section>
  );
}
// What a phone shows until the store is there: the shapes of its screen, without a word. A
// computer, and a store inside another website, say that it loads (home.css).
export const Waiting = () => (
  <div className="waiting" aria-hidden="true">
    <i className="waitTop" />
    <i className="waitPhoto" />
    <i className="waitHead" />
    <div>
      {Array.from({ length: 4 }, (_, i) => (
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
  <button type="button" className="askDates" onClick={ask}>
    <I.Calendar aria-hidden="true" />
    <b>{dates || "Check availability"}</b>
    {dates && <span>Edit</span>}
  </button>
);
// How somebody gets it and where the store is, in one line.
export const Ways = ({ text, place }) => (
  <p className="ways">
    <Pill kind="good">{text}</Pill>
    {place && <span>{place}</span>}
  </p>
);
// The heading over the tiles, and the way to all of the list.
export function Explore({ title, all, children }) {
  const our = useWords();
  return (
    <section className="explore">
      <div className="row between">
        <div>
          <h2>{title}</h2>
          <p>Choose {our.goods} for your event</p>
        </div>
        {all}
      </div>
      {children}
    </section>
  );
}
