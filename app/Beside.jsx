// A page that stands beside a store, such as its policies: in the store's own colors, with its
// name on top and the way back to it. `look` is {theme, accent}, `back` the address of the
// store or "" where nobody knows it, and `title` what the page is.
import * as I from "lucide-react";
import { readable } from "./lib";
import "./account.css";

// Read by the page that shows it, whichever way it gets there.
export const colors = (look) => {
  const accent = readable(look?.accent || "");
  return {
    className: "tenant " + (look?.theme || ""),
    style: { "--accent": accent, "--blue": accent },
  };
};
export default function Beside({ look, back, title, small, children }) {
  const { className, style } = colors(look);
  return (
    <main className={"beside " + className} style={style}>
      <header className="besideHead">
        {back && (
          <a href={back} aria-label="Back to the store">
            <I.ChevronLeft aria-hidden="true" />
          </a>
        )}
        <b>{title}</b>
      </header>
      <div className={"besideBody" + (small ? " small" : "")}>{children}</div>
    </main>
  );
}
