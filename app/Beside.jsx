// A page that stands beside a store, such as its policies: in the store's own colors, with its
// name on top and the way back to it. `look` is {theme, accent}, `back` the address of the
// store or "" where nobody knows it, and `title` what the page is.
import * as I from "lucide-react";
import { colorsOf } from "./look";
import "./account.css";

export default function Beside({ look, back, title, small, children }) {
  return (
    <main
      className={"beside tenant " + (look?.theme || "")}
      style={colorsOf(look?.accent || "")}
    >
      <header className="screenHead">
        {back && (
          <a className="iconButton" href={back} aria-label="Back to the store">
            <I.ChevronLeft aria-hidden="true" />
          </a>
        )}
        <b className="grow">{title}</b>
      </header>
      <div className={"besideBody" + (small ? " small" : "")}>{children}</div>
    </main>
  );
}
