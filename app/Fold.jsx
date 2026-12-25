// A closed part of the page of an order: what it is, how many things are in it and, in red,
// what staff should not miss. The content is there while it is closed, so it can count itself.
import * as I from "lucide-react";
import { Pill } from "./parts";
export default function Fold({ icon, title, count, alert, children }) {
  const Icon = I[icon];
  return (
    <details className="fold">
      <summary>
        {Icon && <Icon aria-hidden="true" />}
        <span className="grow">
          {title}
          {count > 0 && " (" + count + ")"}
        </span>{" "}
        {alert && <Pill kind="bad">{alert}</Pill>}
        <I.ChevronDown className="foldArrow" aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}
