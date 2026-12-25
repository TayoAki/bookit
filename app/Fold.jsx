// A closed section of the order page: its name, how many things are in it and, in red, what
// staff should not miss. The content is there while it is closed, so it can count itself.
import { Pill } from "./parts";
export default function Fold({ title, count, alert, children }) {
  return (
    <details className="fold">
      <summary>
        {title}
        {count > 0 && " (" + count + ")"}{" "}
        {alert && <Pill kind="bad">{alert}</Pill>}
      </summary>
      {children}
    </details>
  );
}
