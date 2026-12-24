import { useId, useState } from "react";
const most = 40;
// Choosing one of many by typing: a customer, an order. `find(text)` gives what fits, each
// { id, name, note }, `chosen` is the one there is now, and `extra(text)` a last entry that is
// always there, such as a new customer.
export default function Pick({
  label,
  find,
  chosen,
  choose,
  extra,
  wrong,
  hint,
}) {
  const id = useId(),
    // What is typed, or null while the name of the chosen one stands there.
    [text, type] = useState(null),
    [open, show] = useState(false),
    [at, move] = useState(0);
  const found = open ? find(text || "") : [],
    list = [
      ...found.slice(0, most),
      ...(open && extra ? [extra(text || "")] : []),
    ];
  function pick(v) {
    if (!v) return;
    choose(v.id, text || "");
    type(null);
    show(false);
  }
  function go(n) {
    move(n);
    document.getElementById(id + n)?.scrollIntoView({ block: "nearest" });
  }
  return (
    <div className="chooser" data-find>
      <label>
        {label}
        <input
          // A name that was typed and not chosen never goes with the one from before.
          ref={(el) => el?.setCustomValidity(text ? wrong : "")}
          role="combobox"
          aria-expanded={open}
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={open && list.length ? id + at : undefined}
          aria-describedby={id + "note"}
          autoComplete="off"
          placeholder={hint}
          required
          data-focus
          value={text ?? chosen?.name ?? ""}
          onChange={(e) => {
            type(e.target.value);
            show(true);
            move(0);
          }}
          onClick={(e) => {
            e.currentTarget.select();
            show(true);
          }}
          onBlur={() => {
            show(false);
            if (!text) type(null);
          }}
          onKeyDown={(e) => {
            const steps = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (steps) {
              e.preventDefault();
              if (open) go((at + steps + list.length) % list.length);
              else show(true);
            } else if (e.key === "Enter") {
              // It chooses, and does not send the form around it.
              e.preventDefault();
              if (open) pick(list[at]);
              else show(true);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              show(false);
              type(null);
            }
          }}
        />
      </label>
      <small id={id + "note"}>{!open && !text && chosen?.note}</small>
      <div id={id} role="listbox" aria-label={label} hidden={!open}>
        {list.map((v, i) => (
          <div
            key={v.id}
            id={id + i}
            role="option"
            aria-selected={v.id === chosen?.id}
            className={i === at ? "on" : ""}
            // The field keeps the focus, so it does not close the list first.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(v)}
          >
            <b>{v.name}</b>
            {v.note && <small>{v.note}</small>}
          </div>
        ))}
      </div>
      {found.length > most && (
        <small role="status">
          {found.length - most} more. Type to find them.
        </small>
      )}
    </div>
  );
}
