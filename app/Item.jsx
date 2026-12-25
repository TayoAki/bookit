// One item on a store page: its entry in the list, and its own page, which opens over the
// store with all there is to know about it. What it costs and how many are free on the
// chosen dates comes from the page (`offered` in Storefront.jsx).
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import Modal from "./Modal";
import { Gallery } from "./Photos.jsx";
import { pictures } from "./photos";
import { useWords } from "./useWords";

// An entry is worked out only once it is on the page.
export const Lazy = ({ draw }) => draw();

// Variations are one entry, with a choice in it: "Tablecloth", and not "Tablecloth · Red".
const titleOf = (p, items) => {
  const own = " · " + p.option;
  return items.length > 1 && p.name.endsWith(own)
    ? p.name.slice(0, -own.length)
    : p.name;
};
const Choice = ({ p, items, pick, children }) =>
  items.length > 1 && (
    <label className="variation">
      {children}
      <select
        aria-label={p.familyName + " variation"}
        value={p.id}
        onChange={(e) => pick(+e.target.value)}
      >
        {items.map((v) => (
          <option key={v.id} value={v.id}>
            {v.option}
          </option>
        ))}
      </select>
    </label>
  );
// What limits it: [{text, gone, plenty}].
const Notes = ({ notes }) =>
  notes.map(({ text, gone, plenty }) => (
    <span
      key={text}
      className={"stock" + (gone ? " gone" : "") + (plenty ? " plenty" : "")}
    >
      {text}
    </span>
  ));
// `cost` is {amount, per, dated}: "$2.25", " / day" and what it comes to for the dates.
const Price = ({ amount, per, dated }) => (
  <span className="price">
    <b>{amount}</b>
    <small>{per}</small>
    {dated && <small className="dated">{dated}</small>}
  </span>
);

// `bare` is a store without any photos, where a row of initials would only take the room.
export function Entry(props) {
  const { p, items, pick, eager, bare, cost, notes, seen } = props,
    { control, stay, open } = props,
    name = useRef(),
    text = p.brief || p.description,
    // Closing it puts the focus back on what opened it, and a photo has none.
    opened = () => {
      name.current.focus({ preventScroll: true });
      open();
    };
  return (
    <article>
      {!bare && (
        <div
          className="shot"
          onClick={(e) => !e.target.closest("button") && opened()}
        >
          <Gallery key={p.id} {...{ p, eager }} opened={seen} />
        </div>
      )}
      <div className="offer">
        <h3>
          <button
            type="button"
            ref={name}
            className="itemName"
            aria-haspopup="dialog"
            onClick={opened}
          >
            {titleOf(p, items)}
          </button>
        </h3>
        {text && <p className={p.brief ? "whole" : ""}>{text}</p>}
        <div className="notes">
          <Notes notes={notes} />
        </div>
        <Choice {...{ p, items, pick }} />
        <div className="row between offerEnd" onClick={stay}>
          <Price {...cost} />
          {control}
        </div>
      </div>
    </article>
  );
}

// The address of one item, to send to somebody.
const linkTo = (id, slug) => {
  // On the store's own address nothing else says which store it is.
  const query = new URLSearchParams(location.search),
    own = !query.has("shop") && !query.has("store");
  return (
    location.origin +
    (own ? "/?item=" : `/store?shop=${encodeURIComponent(slug)}&item=`) +
    id
  );
};
function Share({ p, title, slug }) {
  const our = useWords(),
    [said, say] = useState(""),
    send = async () => {
      const url = linkTo(p.id, slug);
      // A phone has a menu of its own for this. A computer copies it.
      if (navigator.share && matchMedia("(pointer: coarse)").matches)
        return navigator.share({ title, url }).catch(() => {});
      try {
        await navigator.clipboard.writeText(url);
        say("Link copied.");
      } catch {
        say(url);
      }
    };
  return (
    <div className="share">
      <button type="button" onClick={send}>
        <I.Share2 /> Share this {our.thing}
      </button>
      <p role="status">{said}</p>
    </div>
  );
}

// `extra` is a security deposit in words, `go` the way on once it is in the cart.
export function ItemPage(props) {
  const { p, items, pick, cost, notes, dates, seen, control } = props,
    { stay, close, slug, extra, go } = props,
    title = titleOf(p, items);
  // Whoever looks at an item counts for the owner's Visitors page, once for each.
  useEffect(() => seen(), [p.id]);
  return (
    <Modal title={title} close={close} className="itemPage">
      {/* The focus starts here, so that the arrow keys move the page. */}
      <div className="itemBody" tabIndex={-1} data-focus>
        {pictures(p).length > 0 && (
          <div className="shot">
            <Gallery key={p.id} p={p} large opened={seen} />
          </div>
        )}
        <div className="itemText">
          <Price {...cost} />
          {p.brief && <p className="brief">{p.brief}</p>}
          <div className="notes">
            <Notes notes={notes} />
            {dates && <small>{dates}</small>}
          </div>
          <Choice {...{ p, items, pick }}>{p.familyName}</Choice>
          {p.description && <p className="asTyped">{p.description}</p>}
          {extra && <p>{extra}</p>}
          <Share {...{ p, title, slug }} />
        </div>
      </div>
      <div className="itemBar">
        <div className="itemMany" onClick={stay}>
          {control}
        </div>
        {go}
      </div>
    </Modal>
  );
}
