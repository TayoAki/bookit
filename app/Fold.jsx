// A closed section of the order page: its name, how many things are in it and, in red, what
// staff should not miss. The content is there while it is closed, so it can count itself.
export default function Fold({ title, count, alert, children }) {
  return (
    <details className="fold">
      <summary>
        {title}
        {count > 0 && " (" + count + ")"}{" "}
        {alert && <span className="mailState bad">{alert}</span>}
      </summary>
      {children}
    </details>
  );
}
