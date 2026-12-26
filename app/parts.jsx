// The parts that every screen is made of, for the store, the staff and the crew alike. Their
// rules stand under "Shared parts" in style.css, and each has the name of its class there.
import * as I from "lucide-react";

export const initials = (n) =>
  n
    ?.split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
// Relay's own mark, or the picture a store has as its logo. `of` is the name of a store: one
// without a logo has its first letter.
export const Mark = ({ src, of }) => (
  <span
    className={"mark" + (src ? " own" : of ? " letter" : "")}
    aria-hidden="true"
  >
    {src ? (
      <img alt="" src={src} />
    ) : of ? (
      [...of.trim()][0]
    ) : (
      <I.ArrowUpRight />
    )}
  </span>
);
// `tag` says which side of Relay this is: "office" for the staff, "crew" for a crew.
export function Logo({ tag, src }) {
  return (
    <div className="logo">
      <Mark src={src} />
      <span>relay{tag && " / " + tag}</span>
    </div>
  );
}
// The first thing the Tab key reaches: past the menu to the page. No link, as an address with a
// "#" names a page here.
export const Skip = () => (
  <button
    type="button"
    className="skip"
    onClick={() => {
      const page = document.querySelector(".body:not([hidden])");
      page.tabIndex = -1;
      page.focus();
    }}
  >
    Go to the page
  </button>
);
export const Avatar = ({ person }) => (
  <span className="avatar">{initials(person.name)}</span>
);
export function Empty({ children, action, text = "Clear filters" }) {
  return (
    <div className="empty">
      <I.Inbox />
      <div>{children}</div>
      {action && <button onClick={action}>{text}</button>}
    </div>
  );
}
// A longer text of the store, such as its terms, as paragraphs. A short line that begins with
// its number and ends like a title is the heading of what follows.
export const Written = ({ text }) => (
  <div className="written">
    {text
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean)
      .map((v, i) =>
        /^\d+[.)] .{2,70}$/.test(v) && !/[.!?:;,]$/.test(v) ? (
          <p key={i}>
            <b>{v}</b>
          </p>
        ) : (
          <p key={i}>{v}</p>
        ),
      )}
  </div>
);
// The cart and the house of the store, drawn plainer than those of the other icons: they stand
// small in its head and in its bar at the bottom.
const drawn = {
  ...{ viewBox: "0 0 24 24", width: 24, height: 24, fill: "none" },
  ...{ stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" },
  ...{ strokeLinejoin: "round", "aria-hidden": true },
};
export const CartIcon = () => (
  <svg {...drawn}>
    <path d="M2.4 3h3l1.7 13h12L21.1 6H5.8" />
    <g fill="currentColor" stroke="none">
      <circle cx="8" cy="20" r="2" />
      <circle cx="17.5" cy="20" r="2" />
    </g>
  </svg>
);
export const HouseIcon = () => (
  <svg {...drawn}>
    <path d="M4 10.2 12 3.6l8 6.6v10.2H4z" />
    <path d="M9 20.4v-6h6v6" />
  </svg>
);
// The line at the top of a phone's screen: the way back or the store's mark (its logo as `mark`,
// its name as `of`), the name of the screen, and what stands at the right, such as the cart.
export function ScreenHead({ back, mark, of, title, children }) {
  return (
    <header className="screenHead">
      {back && (
        <button className="iconButton" aria-label="Back" onClick={back}>
          <I.ChevronLeft />
        </button>
      )}
      {!back && mark !== undefined && <Mark src={mark} of={of} />}
      <b className="grow">{title}</b>
      {children}
    </header>
  );
}
// What a page or a screen begins with: a small line, its name, a sentence, and a button. `as`
// is the heading it is in the order of the page.
export function PageHead({ eyebrow, title, children, action, as: H = "h1" }) {
  return (
    <div className="pageHead">
      <div className="grow">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <H>{title}</H>
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  );
}
// The name of a card, with a sentence below it and something at the right.
export function CardHead({ title, note, action, as: H = "h2" }) {
  return (
    <div className="cardHead">
      <div className="grow">
        <H>{title}</H>
        {note && <p>{note}</p>}
      </div>
      {action}
    </div>
  );
}
// `kind`: good, warn, bad, violet, or quiet, which says nothing by its color.
export const Pill = ({ kind = "quiet", dot, children }) => (
  <span className={"pill " + kind}>
    {dot && <i />}
    {children}
  </span>
);
// One of several to choose from. In a row of them, <div className="chips">, a phone scrolls.
export const Chip = ({ on, children, ...more }) => (
  <button type="button" className="chip" aria-pressed={!!on} {...more}>
    {children}
  </button>
);
// A field in a box with its small label inside. `children` is the control itself. Without this
// part a <label> with its control gets the same look from the class "box", and all labels in a
// form from "boxes" on the form. A hint and a fault stand below, and `fault` marks the box.
export function Field({ label, hint, fault, children }) {
  return (
    <div className="fieldWith">
      <label className={"box" + (fault ? " wrong" : "")}>
        {label}
        {children}
      </label>
      {hint && !fault && <small>{hint}</small>}
      {fault && (
        <small role="alert" className="fault">
          {fault}
        </small>
      )}
    </div>
  );
}
// A line of a card that somebody can change: the dates, or where it goes.
export function DateLine({ icon: Icon = I.Calendar, title, note, edit }) {
  return (
    <div className="dateLine">
      <Icon aria-hidden="true" />
      <div className="grow">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </div>
      {edit && (
        <button type="button" className="link" onClick={edit}>
          Edit
        </button>
      )}
    </div>
  );
}
// Where somebody is in a few steps. `now` counts from 0. `go` leads back to a step that is done.
export function StepBar({ steps, now, go }) {
  return (
    <ol className="stepBar" style={{ "--steps": steps.length }}>
      {steps.map((name, i) => (
        <li
          key={name}
          className={i <= now ? "done" : ""}
          aria-current={i === now ? "step" : undefined}
        >
          {go && i < now ? (
            <button type="button" onClick={() => go(i)}>
              {i + 1}. {name}
            </button>
          ) : (
            <span>
              {i + 1}. {name}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
// What something costs, line by line: [[name, amount], …], and the total in large type. The
// lines of an order come from `sumRows` in Sum.jsx.
export function MoneyRows({ rows, total }) {
  return (
    <dl className="moneyRows">
      {rows.map(([name, amount], i) => (
        <div key={i}>
          <dt>{name}</dt>
          <dd>{amount}</dd>
        </div>
      ))}
      {total && (
        <div className="total">
          <dt>{total[0]}</dt>
          <dd>{total[1]}</dd>
        </div>
      )}
    </dl>
  );
}
// Something to read before going on. `kind`: tint, warn, good or bad.
export function Note({ kind = "tint", icon: Icon, title, children, action }) {
  return (
    <div className={"note " + kind}>
      {Icon && <Icon aria-hidden="true" />}
      <div className="grow">
        {title && <b>{title}</b>}
        {children && <div>{children}</div>}
      </div>
      {action}
    </div>
  );
}
// The bar at the bottom of a phone: an amount with a small line, and the button that goes on.
// Without an amount its buttons take the whole width, one below the other.
export function BottomBar({ amount, note, children }) {
  return (
    <div className={"bottomBar" + (amount ? "" : " whole")}>
      {amount && (
        <div className="grow">
          <strong>{amount}</strong>
          {note && <small>{note}</small>}
        </div>
      )}
      {children}
    </div>
  );
}
// One line of a list: an icon or a photo, a name with a small line, and at the right a pill and
// a button. `children` are those.
export function ListRow({ icon: Icon, image, title, note, children }) {
  return (
    <div className="listRow">
      {image ||
        (Icon && (
          <span className="iconBox">
            <Icon aria-hidden="true" />
          </span>
        ))}
      <div className="grow">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </div>
      {children}
    </div>
  );
}
// Cards with one large figure each, side by side: <div className="figures">. `urgent` colors a
// figure that asks for somebody, `words` is for a value that is no number.
export const Figure = ({ label, value, note, urgent, words }) => (
  <div className={"figure" + (urgent ? " urgent" : "")}>
    <span>{label}</span>
    <strong className={words ? "few" : undefined}>{value}</strong>
    {note && <small>{note}</small>}
  </div>
);
// Words that lead on, with an arrow: a link where `href` is given, else a button.
export function Onward({ children, href, ...more }) {
  const Tag = href ? "a" : "button";
  return (
    <Tag
      className="onward"
      {...(href ? { href } : { type: "button" })}
      {...more}
    >
      {children} <I.ArrowRight aria-hidden="true" />
    </Tag>
  );
}
