// The first screen of a store on a phone: its photo with the headline on it, one button for
// the dates, and what it offers as tiles, a photo with the name and the lowest price. Wide
// screens show the same tiles above the list (page.jsx).
import { useState } from "react";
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
// `list` is [{name, photo, from}]. A tile is a link, so that it can also be opened in a tab
// of its own, and `open(i)` is what a press does.
export function Tiles({ list, href, open }) {
  return (
    <nav className="categories" aria-label="Categories">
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

// The photo and the headline. A `cover` was chosen for this and fills the width. The photo of
// an item has the item in its middle, so it stands to the right, where the headline is not.
export function Cover({ title, photo, cover, children }) {
  return (
    <section className={"front" + (cover ? " whole" : photo ? "" : " plain")}>
      <Photo
        key={cover || photo?.src}
        v={cover ? { src: "/files?id=" + cover } : photo}
        fetchPriority="high"
        draggable={false}
      />
      <h1 style={{ "--size": headlineSize(title) + "vw" }}>
        <span>{title}</span>
      </h1>
      {children}
    </section>
  );
}
// What a phone shows until the store is there: the shapes of its screen, without a word. A
// computer, and a store inside another website, say that it loads (style.css).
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
